import { app, BrowserWindow, dialog, Menu, Tray, nativeImage, ipcMain, powerMonitor, safeStorage, session } from 'electron';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { AccountService, publicConfig } from './accounts.js';
import { secureDesktopSession } from './window_security.js';
import { registerCloud } from './cloud/index.js';
import { Storage, hasDeviceProfile } from './database/storage.js';
import { SettingsService } from './services/settings.js';
import { FocusService } from './services/focus.js';
import { ActivityService } from './services/activity.js';
import { MonitorService } from './services/monitor.js';
import { CompanionService } from './services/companion.js';
import { MilestoneService } from './services/milestones.js';
import { WorkspaceService } from './services/workspace.js';
import { ProductivityService } from './services/productivity.js';
import { RecoveryService } from './services/recovery.js';
import { RoutineService } from './services/routines.js';
import { BreakService } from './services/breaks.js';
import { registerIpc } from './ipc.js';
import { notify, defaultNotificationService } from './services/notifications.js';
import { P1Service } from './services/p1.js';
import { P2Service } from './services/p2.js';
import { ReadinessService, recordDiagnosticsError } from './services/readiness.js';
import { BrowserBridgeService } from './services/browser_bridge.js';

const mainModuleStartedAt = performance.now();
const startupPhases: Record<string, number> = { mainModuleLoaded: 0 };
const markStartupPhase = (name: string) => { startupPhases[name] = Math.round(performance.now() - mainModuleStartedAt); };
const probePath = process.env.CYS_DIAGNOSTICS_USER_DATA;
const performanceProbe = !app.isPackaged && process.env.CYS_PERF_PROBE === '1' && !!probePath &&
  dirname(resolve(probePath)) === resolve(tmpdir()) && /^cys-perf-probe-[A-Za-z0-9]{6}$/.test(basename(probePath));
if (performanceProbe && process.env.CYS_DIAGNOSTICS_USER_DATA) {
  // The probe always uses a throwaway profile so startup measurement cannot open a user's data.
  app.setPath('userData', resolve(process.env.CYS_DIAGNOSTICS_USER_DATA));
  app.setPath('sessionData', resolve(process.env.CYS_DIAGNOSTICS_USER_DATA));
}

// Catch and log any unhandled rejections to prevent silent main-process exits
process.on('unhandledRejection', reason => {
  recordDiagnosticsError('Unhandled rejection', reason);
  console.error('[main] Unhandled rejection. See diagnostics for the error type.');
});
process.on('uncaughtException', error => {
  recordDiagnosticsError('Uncaught exception', error);
  console.error('[main] Uncaught exception. See diagnostics for the error type.');
});

// Single instance lock to avoid duplicate background schedulers, ports, or SQLite corruption
const isSingleInstance = app.requestSingleInstanceLock();
if (!isSingleInstance) {
  console.info('Another instance of CaughtYouSlacking is already running. Quitting duplicate instance.');
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let browserBridge: BrowserBridgeService | undefined;
const windows = new Set<BrowserWindow>();

function broadcast(channel: string, payload?: unknown) {
  if (channel === 'dashboard:updated') browserBridge?.notifyRulesChanged();
  for (const win of windows) if (!win.isDestroyed()) win.webContents.send(channel, payload);
}


declare const __CYS_SUPABASE_URL__: string;
declare const __CYS_SUPABASE_KEY__: string;
let profileSession: Electron.Session;
let switching = false;
let disposeCloud: (() => void) | undefined;
let desktopVoice: ReturnType<typeof registerIpc> | undefined;

// Each profile owns a process lifetime. No second profile can inherit live IPC,
// SQLite handles, scheduled work, notification providers or a browser session.
function switchProfile(revocation?: Promise<unknown>) {
  desktopVoice?.reset();
  desktopVoice = undefined;
  switching = true;
  disposeCloud?.();
  disposeCloud = undefined;
  tray?.destroy();
  tray = null;
  for (const win of BrowserWindow.getAllWindows()) win.destroy();
  void Promise.resolve(revocation).finally(() => {
    app.relaunch();
    app.quit();
  });
}

if (isSingleInstance) void app.whenReady().then(() => {
  markStartupPhase('electronReady');
  const root = app.getPath('userData');
  const auth = new AccountService(root, publicConfig(__CYS_SUPABASE_URL__, __CYS_SUPABASE_KEY__),
    safeStorage, performanceProbe || hasDeviceProfile(root), switchProfile);
  const account = auth.account;
  const unlocked = auth.status().mode !== 'locked';
  profileSession = account ? session.fromPartition('persist:cys-' + account.replica)
    : unlocked ? session.defaultSession : session.fromPartition('sign-in');
  const trusted = secureDesktopSession(profileSession, unlocked, owner => desktopVoice?.canCapture(owner) === true);
  markStartupPhase('profileSelected');
  const isMain = (sender: Electron.WebContents) => !switching && sender === mainWindow?.webContents && trusted(sender);
  ipcMain.handle('account:request', (event, request: unknown) => {
    if (!isMain(event.sender) || event.senderFrame !== event.sender.mainFrame) throw new Error('Account access denied.');
    return auth.handle(request);
  });

  app.on('second-instance', () => {
    if (!switching && mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // The partition and account checks are in place. Start the sandboxed
  // renderer alongside SQLite, then navigate once its guarded IPC is ready.
  const firstWindow = createMainWindow();
  if (!unlocked) {
    navigateMain(firstWindow);
    return;
  }
  const storage = new Storage(undefined, account ? {
    directory: join(root, 'accounts', account.replica), replica: account.replica, vault: safeStorage
  } : undefined);
  if (account) {
    disposeCloud = registerCloud(storage.raw, account, isMain, () => broadcast('dashboard:updated'));
    const checkSession = () => void account.accessToken().catch(() => console.warn('Could not renew the account session.'));
    checkSession();
    const refresh = setInterval(checkSession, 60_000);
    refresh.unref();
    app.once('before-quit', () => clearInterval(refresh));
  }
  startDesktop(storage, sender => !switching && trusted(sender), firstWindow);
}).catch(() => {
  console.error('[main] The desktop profile could not be opened.');
  if (!performanceProbe) dialog.showErrorBox('CaughtYouSlacking', 'Your profile could not be opened. Check the Windows account and access to the app data folder, then restart.');
  app.quit();
});

app.on('window-all-closed', () => {
  if (!switching && process.platform !== 'darwin') { quitting = true; app.quit(); }
});

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 940, minWidth: 900, minHeight: 560,
    title: 'CaughtYouSlacking', show: false, backgroundColor: '#f7f9f5',
    icon: app.isPackaged ? join(process.resourcesPath, 'icon.ico') : join(app.getAppPath(), 'resources', 'icon.ico'),
    webPreferences: { session: profileSession, preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  windows.add(mainWindow);
  markStartupPhase('windowCreated');
  mainWindow.webContents.once('dom-ready', () => markStartupPhase('rendererDomReady'));
  mainWindow.on('closed', () => { if (mainWindow) windows.delete(mainWindow); mainWindow = null; });
  mainWindow.removeMenu();
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[main] Renderer process terminated unexpectedly:', details.reason);
    broadcast('monitor:status', 'error');
    if (details.reason !== 'clean-exit' && mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          console.info('[main] Reloading window after renderer process termination...');
          if (process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
          else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
        }
      }, 1000);
    }
  });
  return mainWindow;
}

function navigateMain(win: BrowserWindow, ready?: () => void) {
  win.once('ready-to-show', () => { markStartupPhase('windowReady'); ready?.(); if (!performanceProbe) win.show(); });
  win.on('close', event => { if (ready && !quitting && process.platform === 'win32') { event.preventDefault(); win.hide(); } });
  markStartupPhase('navigationStart');
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
}

function startDesktop(storage: Storage, trusted: (sender: Electron.WebContents) => boolean, firstWindow: BrowserWindow) {
  const openDesktop = (win = createMainWindow()) => navigateMain(win, () => readiness.markWindowReady());
  markStartupPhase('databaseInitialized');
  const settings = new SettingsService(storage);
  const p1 = new P1Service(storage.raw);
  const productivity = new ProductivityService(storage);
  defaultNotificationService.setProfileProvider(() => productivity.getProfile());
  defaultNotificationService.setStorage(storage);
  defaultNotificationService.setSettingsProvider(() => ({
    showPrivatePreviews: Boolean((settings.get() as any)?.showPrivatePreviews)
  }));
  let monitor: MonitorService;
  const companion = new CompanionService(storage, event => broadcast('companion:event', event), () => productivity.getProfile());
  const milestones = new MilestoneService(storage);
  const focus = new FocusService(storage, (kind, message) => {
    companion.emit(kind, message);
    notify(kind === 'complete' ? 'Focus session complete' : kind === 'timer' ? 'Focus time reached' : 'Focus session started', message, { isCritical: true });
    if (kind === 'complete') {
      const cur = focus.current();
      p1.recordRelationshipAction('focus_complete', cur?.id ?? null);
      const queued = p1.pollQueuedCelebration();
      if (queued) {
        companion.emit('milestone', `${queued.title} — ${queued.description}`);
      }
    }
    broadcast('dashboard:updated');
  });
  const breaks = new BreakService(storage, focus, (kind, message) => {
    companion.emit(kind, message);
    notify(kind === 'break' ? 'Break time' : 'Ready when you are', message, { isCritical: true });
    if (kind === 'break') {
      p1.recordRelationshipAction('break_complete', breaks.current()?.id ?? null);
    }
    broadcast('dashboard:updated');
  });
  focus.setBreakService(breaks);
  companion.setFocusProvider(() => focus.current());
  p1.setFocusProvider(() => focus.current());
  const workspace = new WorkspaceService(storage, focus, settings, companion, breaks);
  const p2 = new P2Service(storage.raw, {
    encrypt: value => { if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable.'); return safeStorage.encryptString(value).toString('base64'); },
    decrypt: value => { if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable.'); return safeStorage.decryptString(Buffer.from(value, 'base64')); }
  }, storage, { workspace, p1 });
  markStartupPhase('servicesInitialized');

  p2.setContextProvider(async () => {
    const profile = productivity.getProfile();
    const activeFocus = focus.current();
    const activeBreak = breaks.current();
    const todayPlan = productivity.getDailyPlan();
    const primaryTask = todayPlan.items.find(i => i.kind === 'primary');
    const unfinishedCount = todayPlan.items.filter(i => i.status !== 'completed').length;
    const today = new Date().toISOString().slice(0, 10);
    const tasks = productivity.listTasks({ limit: 50 });
    const dueToday = tasks.some(t => t.dueAt && t.dueAt.startsWith(today) && t.status !== 'completed');

    let activePresetId: string | null = null;
    let isWsRunning = false;
    if (activeFocus?.workspaceRunId) {
      const run = storage.raw.prepare('SELECT preset_id, status FROM workspace_runs WHERE id=?').get(activeFocus.workspaceRunId) as { preset_id: string | null; status: string } | undefined;
      if (run) {
        activePresetId = run.preset_id;
        isWsRunning = run.status === 'running';
      }
    }

    return {
      currentTime: new Date(),
      timezone: profile.timezone || 'UTC',
      focusState: activeFocus ? (activeFocus.status === 'paused' ? 'paused' : 'running') : 'none',
      activeWorkspacePresetId: activePresetId,
      isWorkspaceRunning: isWsRunning,
      taskState: {
        hasDueTasksToday: dueToday,
        hasUnfinishedMissions: unfinishedCount > 0,
        primaryTaskCompleted: Boolean(primaryTask && primaryTask.status === 'completed')
      }
    };
  });

  p2.setActionExecutor(async (action, stepName) => {
    if (action.type === 'notify') {
      notify('Routine step', action.message);
      companion.emit('welcome', action.message);
      return `Notification: ${action.message}`;
    }
    if (action.type === 'focus') {
      if (focus.current() || breaks.current()) throw new Error('An existing focus session or break is currently active.');
      const session = focus.start({ taskTitle: action.taskTitle, plannedMinutes: action.plannedMinutes });
      companion.emit('focus', `Focused routine step started: ${action.taskTitle}.`);
      broadcast('dashboard:updated');
      return `Started ${session.plannedMinutes}-minute focus session on "${action.taskTitle}".`;
    }
    if (action.type === 'break') {
      if (breaks.current()) throw new Error('A break session is already active.');
      const session = breaks.start(action.plannedMinutes, action.kind ?? 'short');
      companion.emit('break', `Break routine step started: ${action.plannedMinutes} min.`);
      broadcast('dashboard:updated');
      return `Started ${session.plannedMinutes}-minute break.`;
    }
    if (action.type === 'workspace') {
      const preview = await workspace.prepareWork({ presetId: action.presetId });
      if (!preview.ready || !preview.token) throw new Error(preview.blockingIssues.join(' ') || 'Workspace is not ready to launch.');
      const result = await workspace.confirmWork(preview.token);
      if (!result.started) throw new Error(result.message);
      broadcast('dashboard:updated');
      return result.message;
    }
    if (action.type === 'workspace_apps') {
      const apps = await p2.launchWorkspaceApps(action.presetId);
      return `Launched ${apps.filter(x => x.status === 'launched').length} workspace application(s).`;
    }
    if (action.type === 'task_create') {
      const created = productivity.createTask({
        title: action.taskTitle,
        priority: action.priority,
        estimatedMinutes: action.estimatedMinutes
      });
      broadcast('dashboard:updated');
      return `Created task "${created.title}".`;
    }
    if (action.type === 'task_select') {
      broadcast('dashboard:updated');
      return `Task selected: ${action.taskId ?? 'primary'}.`;
    }
    return 'Action completed.';
  });
  const routines = new RoutineService(storage, focus, breaks);
  const activity = new ActivityService(storage, settings, focus, (appName, message) => {
    companion.emit('distraction', message, { appName, canRecover: true });
    notify('A gentle nudge', message, { isCritical: false });
    broadcast('dashboard:updated');
  }, () => broadcast('dashboard:updated'), (kind, message) => companion.emit(kind, message), () => productivity.getProfile());
  activity.setProtectionEvaluator((appName, windowTitle) => p2.evaluateAppEnforcement(appName, windowTitle, true));
  const recovery = new RecoveryService(
    productivity, focus, companion, () => broadcast('dashboard:updated'),
    minutes => activity.snoozeDistractions(minutes),
    appName => activity.ignoreDistractionAppUntilSwitch(appName), breaks
  );
  monitor = new MonitorService(sample => activity.sample(sample), status => {
    broadcast('monitor:status', status);
    broadcast('dashboard:updated');
  });
  browserBridge = new BrowserBridgeService(p2, settings, broadcast, 47831);
  const readiness = new ReadinessService(storage, settings, monitor, p2, 47831, isSingleInstance, () => browserBridge!.getStatus(), mainModuleStartedAt, performanceProbe);
  desktopVoice = registerIpc({ storage, focus, breaks, activity, settings, monitor, companion, milestones, workspace, productivity, recovery, routines, p1, p2, readiness, browserBridge }, broadcast, trusted);
  readiness.setStartupPhaseProvider(() => ({ ...startupPhases }));
  markStartupPhase('ipcRegistered');

  function createTray() {
    const iconPath = app.isPackaged ? join(process.resourcesPath, 'icon.ico') : join(app.getAppPath(), 'resources', 'icon.ico');
    const icon = nativeImage.createFromPath(iconPath);
    tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
    tray.setToolTip('CaughtYouSlacking — accountability companion');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open CaughtYouSlacking', click: () => { if (!mainWindow) openDesktop(); mainWindow?.show(); mainWindow?.focus(); } },
      { label: 'Open companion', click: () => companion.open() },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit(); } }
    ]));
    tray.on('double-click', () => { mainWindow?.show(); mainWindow?.focus(); });
  }

  let focusCheckpoint: NodeJS.Timeout | null = null;
  let automationCheckpoint: NodeJS.Timeout | null = null;
  let calendarCheckpoint: NodeJS.Timeout | null = null;
  let ritualCheckpoint: NodeJS.Timeout | null = null;
  let backupCheckpoint: NodeJS.Timeout | null = null;
  let protectionCheckpoint: NodeJS.Timeout | null = null;
  let diagnosticsCheckpoint: NodeJS.Timeout | null = null;
  let calendarSyncRunning = false;
  readiness.setSchedulerStatusProvider(() => ({
    focus: Boolean(focusCheckpoint), automations: Boolean(automationCheckpoint), calendarSync: Boolean(calendarCheckpoint),
    routines: Boolean(ritualCheckpoint), backups: Boolean(backupCheckpoint), protection: Boolean(protectionCheckpoint)
  }));
  openDesktop(firstWindow);
  readiness.sampleRuntimeMetrics();
  diagnosticsCheckpoint = setInterval(() => readiness.sampleRuntimeMetrics(), 15000);
  diagnosticsCheckpoint.unref();
  if (!performanceProbe) void browserBridge.start();
  const runScheduledBackup = () => {
    void storage.createScheduledBackupIfDue().then(result => {
      if (result) console.info(`[backup] Scheduled local backup created: ${result.fileName}`);
    }).catch(error => console.warn('[backup] Scheduled local backup failed:', error));
  };
  runScheduledBackup();
  backupCheckpoint = setInterval(runScheduledBackup, 60 * 60_000);
  backupCheckpoint.unref();
  const syncCalendars = async () => {
    if (calendarSyncRunning) return;
    calendarSyncRunning = true;
    try {
      const results = await p2.syncConnectedCalendars();
      if (results.length) broadcast('dashboard:updated');
    }
    catch (error) { console.warn('Calendar synchronization error:', error); }
    finally { calendarSyncRunning = false; }
  };
  void syncCalendars();
  calendarCheckpoint = setInterval(() => { void syncCalendars(); }, 15 * 60_000);
  calendarCheckpoint.unref();
  automationCheckpoint = setInterval(() => {
    void p2.runDueAutomations().then(count => {
      if (count) broadcast('dashboard:updated');
    }).catch(error => console.warn('Automation scheduler error:', error));
  }, 15000);
  automationCheckpoint.unref();
  focusCheckpoint = setInterval(() => { try { focus.checkpoint(); focus.checkDeadline(); breaks.checkpoint(); breaks.checkDeadline(); } catch (error) { console.warn('Could not checkpoint focus session:', error); } }, 10000);
  focusCheckpoint.unref();
  protectionCheckpoint = setInterval(() => browserBridge?.notifyRulesChanged(), 10000);
  protectionCheckpoint.unref();

  const pollDueRituals = () => {
    try {
      const { due, notified } = p1.checkAndDispatchDueRituals(new Date(), (ritual, occurrenceDate) => {
        const dedupeKey = `ritual:${ritual.id}:${occurrenceDate}`;
        const wasNotified = defaultNotificationService.notify(
          'Scout Ritual',
          `Time for your ${ritual.name} ritual. Complete when ready, snooze, or skip with zero guilt.`,
          {
            category: 'routines',
            dedupeKey,
            isCritical: false
          }
        );
        if (wasNotified) {
          companion.emit('checkin', `Time for your ${ritual.name} ritual.`, {
            title: ritual.name,
            choices: [
              { title: 'Open Ritual', action: 'open-journal', targetPage: 'p1' }
            ]
          });
        }
        return wasNotified;
      });
      if (notified.length > 0) {
        broadcast('dashboard:updated');
        broadcast('rituals:due', due);
      }
    } catch (error) {
      console.warn('[rituals] Error polling due rituals:', error);
    }
  };
  pollDueRituals();
  ritualCheckpoint = setInterval(pollDueRituals, 60_000);
  ritualCheckpoint.unref();

  if (process.platform === 'win32' && !performanceProbe) createTray();
  const activeCustomization = p2.getActiveCustomization();
  if (activeCustomization) {
    try {
      const prefs=activeCustomization.config;
      p1.writePreference('reducedMotion',Boolean(prefs.reducedMotion));
      p1.writePreference('soundEnabled',Boolean(prefs.soundEnabled));
      settings.update({showCompanion:Boolean(prefs.showScout)});
      companion.setScale(Number(prefs.scoutScale)||100);
    } catch (error) { console.warn('Could not apply saved personalization profile:',error); }
  }
  const config = settings.get();
  const savedSession = focus.current();
  if (savedSession?.workspaceRunId) {
    const run = storage.raw.prepare('SELECT preset_id FROM workspace_runs WHERE id=?').get(savedSession.workspaceRunId) as { preset_id: string | null } | undefined;
    if (run?.preset_id) companion.setWorkspaceMode(workspace.getConfig(run.preset_id).scoutMode);
  }
  if (config.trackingEnabled) monitor.start(config.captureWindowTitles);
  if (config.showCompanion && !performanceProbe) companion.open();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) openDesktop(); else mainWindow?.show(); });

  powerMonitor.on('suspend', () => {
    desktopVoice?.reset();
    try { focus.handleSleep(); breaks.handleSleep(); } catch (error) { console.warn('Could not pause sessions before suspend:', error); }
    activity?.reset();
    monitor?.stop();
    broadcast('dashboard:updated');
  });

  powerMonitor.on('resume', () => {
    focus.handleResume();
    breaks.handleResume();
    if (settings.get().trackingEnabled) monitor?.start(settings.get().captureWindowTitles);
    broadcast('dashboard:updated');
  });

  app.on('before-quit', () => {
    quitting = true;
    if (focusCheckpoint) clearInterval(focusCheckpoint);
    if (automationCheckpoint) clearInterval(automationCheckpoint);
    if (calendarCheckpoint) clearInterval(calendarCheckpoint);
    if (ritualCheckpoint) clearInterval(ritualCheckpoint);
    if (backupCheckpoint) clearInterval(backupCheckpoint);
    if (protectionCheckpoint) clearInterval(protectionCheckpoint);
    if (diagnosticsCheckpoint) clearInterval(diagnosticsCheckpoint);
    disposeCloud?.();
    void browserBridge?.stop();
    try { if (focus.current()?.status === 'running') focus.pause(); if (breaks.current()?.status === 'running') breaks.pause(); } catch (error) { console.warn('Could not pause sessions before quit:', error); }
    monitor?.stop();
    activity?.reset();
    companion?.close();
    storage?.close();
  });
}
