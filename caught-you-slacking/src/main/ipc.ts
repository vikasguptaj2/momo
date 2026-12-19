import { app, ipcMain as electronIpc, BrowserWindow, dialog, shell, screen, webContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { writeFile, copyFile, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import {
  taskInputSchema, taskUpdateSchema, taskListOptionsSchema, projectInputSchema, projectUpdateSchema, projectDeleteOptionsSchema, dailyPlanSchema, profileSchema,
  moodCheckinSchema, moodCheckinUpdateSchema, reflectionSchema, reflectionUpdateSchema, recoveryResponseSchema, startFocusSchema, ruleInputSchema,
  settingPatchSchema, workspaceConfigSchema, routineInputSchema, focusExtendSchema, breakStartSchema,
  breakEndSchema, breakReflectionSchema, deleteHistoryOptionsSchema, workspaceRestoreRequestSchema,
  breadcrumbInputSchema, bulkTaskActionSchema, workspaceAppGroupItemSchema
} from '../shared/validation.js';
import type { Storage } from './database/storage.js';
import { appRules } from './database/schema.js';
import type { FocusService } from './services/focus.js';
import type { BreakService } from './services/breaks.js';
import type { ActivityService } from './services/activity.js';
import type { SettingsService } from './services/settings.js';
import type { MonitorService } from './services/monitor.js';
import type { CompanionService } from './services/companion.js';
import type { MilestoneService } from './services/milestones.js';
import type { WorkspaceService } from './services/workspace.js';
import type { ProductivityService } from './services/productivity.js';
import type { RecoveryService } from './services/recovery.js';
import type { RoutineService } from './services/routines.js';
import type { P1Service } from './services/p1.js';
import type { P2Service, P2AutomationInput, P2WorkspaceAppInput, P2WebsiteRuleInput, P2ProtectionProfileInput, P2ProtectionRuleInput, P2CustomizationInput } from './services/p2.js';
import type { ReadinessService } from './services/readiness.js';
import type { BrowserBridgeService } from './services/browser_bridge.js';
import { defaultNotificationService } from './services/notifications.js';
import { ReportsService } from './services/reports.js';
import { ScoutService } from './services/scout.js';
import { WindowsVoice } from './services/voice.js';
import type { DashboardData, AppCategory, WorkspaceConfig, P1JournalInput, P1JournalUpdateInput, P1JournalQueryOptions, P1RitualInput, WeeklyReviewOptions, SaveWeeklyReviewInput, UpdateWeeklyReviewInput, WorkspaceDisplayLayout, WorkspaceRestoreRequest, ScoutPosition, NotificationCategory } from '../shared/types.js';

export interface IpcServices {
  storage: Storage; focus: FocusService; breaks: BreakService; activity: ActivityService; settings: SettingsService; monitor: MonitorService;
  companion: CompanionService; milestones: MilestoneService; workspace: WorkspaceService;
  productivity: ProductivityService; recovery: RecoveryService; routines: RoutineService; p1: P1Service; p2: P2Service;
  readiness: ReadinessService;
  browserBridge?: BrowserBridgeService;
}

export function registerIpc(services: IpcServices, broadcast: (channel: string, payload?: unknown) => void, trusted: (sender: Electron.WebContents) => boolean) {
  const companionChannels = new Set([
    'scout:ask', 'scout:preferences', 'scout:voice', 'scout:panel', 'profile:get', 'scout:remember',
    'companion:close', 'companion:state', 'companion:mute', 'companion:unmute', 'companion:action', 'recovery:respond'
  ]);
  const ipcMain: Pick<Electron.IpcMain, 'handle'> = {
    handle(channel, listener) {
      electronIpc.handle(channel, (event, ...args) => {
        if (!trusted(event.sender) || event.senderFrame !== event.sender.mainFrame ||
          (services.companion.owns(event.sender.id) && !companionChannels.has(channel))) {
          throw new Error('This action is unavailable in this window.');
        }
        return listener(event, ...args);
      });
    }
  };
  const { storage, focus, breaks, activity, settings, monitor, companion, milestones, workspace, productivity, recovery, routines, p1, p2, readiness, browserBridge } = services;
  const reports = new ReportsService(storage, focus, breaks, settings, () => productivity.getProfile());
  const refresh = () => broadcast('dashboard:updated');
  const scout = new ScoutService(services, reports, refresh);
  const voice = new WindowsVoice(services, (owner, id) => {
    const target = webContents.fromId(owner);
    if (target && !target.isDestroyed() && trusted(target)) target.send('scout:cancelled', id);
  });
  const owners = new WeakSet<Electron.WebContents>();
  const watchVoice = (sender: Electron.WebContents) => {
    if (owners.has(sender)) return;
    owners.add(sender);
    const owner = sender.id;
    const release = () => voice.reset(owner);
    sender.once('destroyed', release);
    sender.on('render-process-gone', release);
    sender.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) release();
    });
  };
  const showApp = () => {
    const main = BrowserWindow.getAllWindows().find(window => !companion.owns(window.webContents.id));
    if (main?.isMinimized()) main.restore();
    main?.show();
    main?.focus();
  };
  app.once('before-quit', () => voice.reset());
  const pendingMemory = new WeakMap<Electron.WebContents, { text: string; expires: number }>();
  ipcMain.handle('scout:remember', (event, text: unknown) => {
    const proposed = pendingMemory.get(event.sender);
    pendingMemory.delete(event.sender);
    if (!proposed || proposed.text !== text || proposed.expires < Date.now()) throw new Error('Ask Scout to remember this again before saving.');
    p1.addJournal({ kind: 'memory', memoryType: 'note', title: proposed.text, isApprovedMemory: true, scoutMayMention: true, sourceEvent: 'scout_chat' });
  });
  ipcMain.handle('scout:ask', (event, input: unknown) => {
    pendingMemory.delete(event.sender);
    const reply = scout.ask(input);
    if (reply.memory) pendingMemory.set(event.sender, { text: reply.memory, expires: Date.now() + 300000 });
    if (reply.work) {
      // Opening the workspace page unmounts the main chat. Leave its recording
      // and draft intact when the command came from floating Scout.
      if (companion.owns(event.sender.id) && voice.busyInOtherWindow(event.sender.id)) {
        return { message: 'Finish dictation in the main window, then send this again to review the workspace.',
          mood: 'curious', draft: input };
      }
      showApp();
      broadcast('work:open', reply.work);
    }
    if (!reply.memory && !reply.work && voice.offer(event.sender.id, reply.message)) {
      watchVoice(event.sender);
      reply.speak = true;
    }
    return reply;
  });
  ipcMain.handle('scout:preferences', () => p1.getPreferences());
  ipcMain.handle('scout:voice', (event, request: unknown) => {
    watchVoice(event.sender);
    return voice.handle(event.sender.id, request);
  });
  ipcMain.handle('scout:panel', (event, expanded: unknown) => {
    if (companion.owns(event.sender.id) && typeof expanded === 'boolean') companion.expand(expanded);
  });
  ipcMain.handle('work:latest', (_event, runId: unknown) => workspace.latestWork(runId));
  ipcMain.handle('work:prepare', (_event, input: unknown) => workspace.prepareWork(input));
  ipcMain.handle('work:confirm', async (_event, token: unknown) => {
    const result = await workspace.confirmWork(token);
    if (result.started && result.focusSession && !result.resuming) {
      void p2.triggerEventAutomations('workspace_started', { presetId: result.presetId });
      void p2.triggerEventAutomations('focus_started', { sessionId: result.focusSession.id, taskId: result.focusSession.taskId });
    }
    refresh();
    return result;
  });
  const celebrateMilestones = () => {
    for (const milestone of milestones.newlyUnlocked()) companion.emit('complete', `Badge unlocked: ${milestone.title}. ${milestone.description}`);
    const relationshipMilestones = p1.evaluateRelationshipMilestones();
    for (const m of relationshipMilestones) companion.emit('milestone', `Bond strengthened: ${m.title}! ${m.description}`);
    const basecampUnlocks = p1.evaluateUnlocks();
    for (const u of basecampUnlocks) companion.emit('milestone', `Basecamp reward earned: ${u.title}! ${u.description}`);
  };

  // System readiness and diagnostics (P0.0 interfaces)
  ipcMain.handle('system:readiness', () => readiness.check());
  ipcMain.handle('system:diagnostics', () => readiness.getDiagnosticBundle());
  ipcMain.handle('diagnostics:performance', () => readiness.getPerformanceDiagnostics());
  ipcMain.handle('diagnostics:interactive', () => readiness.markUiInteractive());
  ipcMain.handle('diagnostics:export', async event => {
    const report = readiness.getDiagnosticBundle();
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Export sanitized diagnostic bundle', defaultPath: `cys-diagnostics-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] };
    const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return null;
    await writeFile(result.filePath, report, 'utf8');
    return result.filePath;
  });
  ipcMain.handle('app:health', () => readiness.check());
  ipcMain.handle('app:diagnostics:preview', () => readiness.getDiagnosticBundle());
  ipcMain.handle('app:diagnostics:copy', () => readiness.getDiagnosticBundle());
  ipcMain.handle('monitor:health', () => monitor.getHealth());
  ipcMain.handle('monitor:status', () => monitor.getStatus());
  ipcMain.handle('monitor:last-sample', () => monitor.getLastSample());

  ipcMain.handle('p1:get-state', () => p1.getState());
  ipcMain.handle('p1:save-preference', (_event, key: unknown, value: unknown) => {
    const state = p1.savePreference(String(key), value);
    if ((key === 'voiceEnabled' || key === 'soundVolume') && !value) voice.stopPlayback();
    return state;
  });
  ipcMain.handle('p1:add-journal', (_event, input: unknown) => p1.addJournal(input as P1JournalInput));
  ipcMain.handle('p1:update-journal', (_event, input: unknown) => p1.updateJournal(input as P1JournalUpdateInput));
  ipcMain.handle('p1:list-journal', (_event, options?: unknown) => p1.listJournal(options as P1JournalQueryOptions));
  ipcMain.handle('p1:delete-journal', (_event, id: unknown) => p1.deleteJournal(String(id)));
  ipcMain.handle('p1:pin-journal', (_event, id: unknown, pinned: unknown) => p1.pinJournal(String(id), Boolean(pinned)));
  ipcMain.handle('p1:toggle-approved-memory', (_event, id: unknown, approved: unknown) => p1.toggleApprovedMemory(String(id), Boolean(approved)));
  ipcMain.handle('p1:toggle-mentionable', (_event, id: unknown, mentionable: unknown) => p1.toggleMentionable(String(id), Boolean(mentionable)));
  ipcMain.handle('p1:propose-memory', (_event, input: unknown) => p1.proposeMemory(input as any));
  ipcMain.handle('p1:approve-memory-proposal', (_event, id: unknown, scoutMayMention?: unknown) => p1.approveMemoryProposal(String(id), typeof scoutMayMention === 'boolean' ? scoutMayMention : true));
  ipcMain.handle('p1:edit-approve-memory-proposal', (_event, id: unknown, updates: unknown) => p1.editAndApproveMemoryProposal(String(id), updates as any));
  ipcMain.handle('p1:reject-memory-proposal', (_event, id: unknown) => p1.rejectMemoryProposal(String(id)));
  ipcMain.handle('p1:list-pending-proposals', () => p1.listPendingMemoryProposals());
  ipcMain.handle('p1:get-memory-recall', (_event, seed?: unknown) => p1.getMemoryRecallPrompt(typeof seed === 'number' ? seed : undefined));
  ipcMain.handle('p1:get-journal-prompts', () => p1.getJournalPrompts());
  ipcMain.handle('p1:save-ritual', (_event, input: unknown) => p1.saveRitual(input as P1RitualInput));
  ipcMain.handle('p1:delete-ritual', (_event, id: unknown) => p1.deleteRitual(String(id)));
  ipcMain.handle('p1:duplicate-ritual', (_event, id: unknown) => p1.duplicateRitual(String(id)));
  ipcMain.handle('p1:toggle-ritual', (_event, id: unknown, enabled: unknown) => p1.toggleRitual(String(id), Boolean(enabled)));
  ipcMain.handle('p1:reorder-rituals', (_event, ids: unknown) => p1.reorderRituals(Array.isArray(ids) ? ids.map(String) : []));
  ipcMain.handle('p1:snooze-ritual', (_event, id: unknown, minutes?: unknown) => p1.snoozeRitual(String(id), typeof minutes === 'number' ? minutes : 15));
  ipcMain.handle('p1:skip-ritual', (_event, id: unknown, reason?: unknown) => p1.skipRitual(String(id), typeof reason === 'string' ? reason : ''));
  ipcMain.handle('p1:complete-ritual', (_event, id: unknown, note?: unknown) => p1.completeRitual(String(id), String(note??'')));
  ipcMain.handle('p1:due-rituals', () => p1.getDueRituals());
  ipcMain.handle('p1:check-due-rituals', () => p1.checkAndDispatchDueRituals());
  ipcMain.handle('p1:routine-templates', () => p1.getRoutineTemplates());
  ipcMain.handle('p1:ritual-history', (_event, limit?: unknown) => p1.getRitualHistory(typeof limit === 'number' ? limit : 50));
  ipcMain.handle('p1:unlock', (_event, code: unknown) => p1.unlock(String(code)));
  ipcMain.handle('p1:equip', (_event, category: unknown, code: unknown) => {
    if (!['environment', 'accessory', 'decoration'].includes(String(category))) {
      throw new Error('Invalid equipment category.');
    }
    return p1.equip(category as 'environment' | 'accessory' | 'decoration', code ? String(code) : null);
  });
  ipcMain.handle('p1:reset-basecamp', () => p1.resetBasecamp());
  ipcMain.handle('p1:basecamp-layout-get', () => p1.getBasecampLayout());
  ipcMain.handle('p1:basecamp-layout-save', (_event, items: unknown) => {
    const res = p1.saveBasecampLayout(items as any);
    refresh();
    return res;
  });
  ipcMain.handle('p1:basecamp-layout-update', (_event, itemId: unknown, x: unknown, y: unknown, z?: unknown, hidden?: unknown) => {
    const res = p1.updateBasecampItemPosition(String(itemId), Number(x), Number(y), typeof z === 'number' ? z : 0, Boolean(hidden));
    refresh();
    return res;
  });
  ipcMain.handle('p1:basecamp-layout-reset', () => {
    const res = p1.resetBasecampLayout();
    refresh();
    return res;
  });
  ipcMain.handle('p1:evaluate-unlocks', (_event, trigger?: unknown) => {
    const list = p1.evaluateUnlocks(typeof trigger === 'string' ? trigger : undefined);
    if (list.length > 0) {
      refresh();
      for (const item of list) companion.emit('milestone', `Basecamp reward earned: ${item.title}! ${item.description}`);
    }
    return list;
  });
  ipcMain.handle('p1:weekly-review', () => p1.getWeeklyReview());
  ipcMain.handle('p1:get-weekly-review-data', (_event, options?: unknown) => p1.getWeeklyReviewData(options as WeeklyReviewOptions));
  ipcMain.handle('p1:save-weekly-review', (_event, input: unknown) => {
    const record = p1.saveWeeklyReview(input as SaveWeeklyReviewInput);
    refresh();
    companion.emit('milestone', `Weekly review and next-week plan saved! 🌅`);
    return record;
  });
  ipcMain.handle('p1:get-weekly-review-record', (_event, id: unknown) => p1.getWeeklyReviewRecord(String(id)));
  ipcMain.handle('p1:list-weekly-reviews', () => p1.listWeeklyReviews());
  ipcMain.handle('p1:update-weekly-review', (_event, input: unknown) => {
    const record = p1.updateWeeklyReview(input as UpdateWeeklyReviewInput);
    refresh();
    return record;
  });
  ipcMain.handle('p1:delete-weekly-review', (_event, id: unknown) => {
    p1.deleteWeeklyReview(String(id));
    refresh();
  });
  ipcMain.handle('p1:export-weekly-review-markdown', (_event, id: unknown) => p1.exportWeeklyReviewMarkdown(String(id)));
  ipcMain.handle('p1:adaptation:get', () => p1.getAdaptationCentre());
  ipcMain.handle('p1:adaptation:hide-insight', (_event, id: unknown) => {
    const res = p1.hideInsight(String(id));
    refresh();
    return res;
  });
  ipcMain.handle('p1:adaptation:restore-insight', (_event, id: unknown) => {
    const res = p1.restoreInsight(String(id));
    refresh();
    return res;
  });
  ipcMain.handle('p1:adaptation:restore-all-hidden', () => {
    const res = p1.restoreAllHiddenInsights();
    refresh();
    return res;
  });
  ipcMain.handle('p1:adaptation:disable-type', (_event, type: unknown) => {
    const res = p1.disableInsightType(String(type));
    refresh();
    return res;
  });
  ipcMain.handle('p1:adaptation:enable-type', (_event, type: unknown) => {
    const res = p1.enableInsightType(String(type));
    refresh();
    return res;
  });
  ipcMain.handle('p1:adaptation:set-enabled', (_event, enabled: unknown) => {
    const res = p1.setAdaptationEnabled(Boolean(enabled));
    refresh();
    return res;
  });
  ipcMain.handle('p1:adaptation:accept-suggestion', (_event, id: unknown) => {
    const res = p1.acceptSuggestion(String(id));
    refresh();
    return res;
  });
  ipcMain.handle('p1:adaptation:revert-suggestion', (_event, id: unknown) => {
    const res = p1.revertSuggestion(String(id));
    refresh();
    return res;
  });
  ipcMain.handle('p1:evaluate-milestones', (_event, trigger?: unknown) => {
    const list = p1.evaluateRelationshipMilestones(typeof trigger === 'string' ? trigger : undefined);
    if (list.length > 0) {
      refresh();
      for (const m of list) companion.emit('milestone', `Bond strengthened: ${m.title}! ${m.description}`);
    }
    return list;
  });
  ipcMain.handle('p1:get-milestones', () => p1.getMilestones());

  // P1.1: Relationship & Personality progression interfaces
  ipcMain.handle('companion:relationship:get', () => p1.getRelationshipStatus());
  ipcMain.handle('p1:get-relationship', () => p1.getRelationshipStatus());

  ipcMain.handle('companion:style:set', (_event, style: unknown) => {
    const res = p1.setStyle(style as import('../shared/types.js').ScoutPersonality);
    refresh();
    return res;
  });
  ipcMain.handle('p1:set-style', (_event, style: unknown) => {
    const res = p1.setStyle(style as import('../shared/types.js').ScoutPersonality);
    refresh();
    return res;
  });

  ipcMain.handle('companion:style:preview', (_event, style: unknown) => p1.getStylePreview(style as import('../shared/types.js').ScoutPersonality));
  ipcMain.handle('p1:get-style-preview', (_event, style: unknown) => p1.getStylePreview(style as import('../shared/types.js').ScoutPersonality));

  ipcMain.handle('companion:relationship:record', (_event, action: unknown) => {
    const a = action as { source: string; ref?: string | null; points?: number };
    const res = p1.recordRelationshipAction(a.source, a.ref, a.points);
    refresh();
    return res;
  });
  ipcMain.handle('p1:record-action', (_event, action: unknown) => {
    const a = action as { source: string; ref?: string | null; points?: number };
    const res = p1.recordRelationshipAction(a.source, a.ref, a.points);
    refresh();
    return res;
  });

  ipcMain.handle('companion:relationship:recompute', () => p1.recomputePointsFromEvents());
  ipcMain.handle('p1:recompute-points', () => p1.recomputePointsFromEvents());

  ipcMain.handle('companion:relationship:explainer', () => p1.getFriendshipExplainer());
  ipcMain.handle('p1:get-explainer', () => p1.getFriendshipExplainer());

  ipcMain.handle('companion:relationship:poll-celebration', () => p1.pollQueuedCelebration());
  ipcMain.handle('p1:poll-celebration', () => p1.pollQueuedCelebration());

  // P2: local-first advanced productivity services. All inputs are validated in their service layer.
  ipcMain.handle('p2:get-state', () => p2.getState());
  ipcMain.handle('p2:automation-save', (_event, input: unknown) => { if (!input || typeof input !== 'object') throw new Error('Invalid automation.'); return p2.saveAutomation(input as P2AutomationInput); });
  ipcMain.handle('p2:automation-delete', (_event, id: unknown) => { p2.deleteAutomation(String(id)); refresh(); });
  ipcMain.handle('p2:automation-toggle', (_event, id: unknown, enabled: unknown) => { if (typeof enabled !== 'boolean') throw new Error('Invalid automation enabled state.'); p2.setAutomationEnabled(String(id), enabled); refresh(); });
  ipcMain.handle('p2:automation-trigger', async (_event, id: unknown) => { const result = await p2.triggerManualAutomation(String(id)); refresh(); return result; });
  ipcMain.handle('p2:automation-pause', (_event, id: unknown) => { p2.pauseAutomation(String(id)); refresh(); });
  ipcMain.handle('p2:automation-resume', async (_event, id: unknown) => { const result = await p2.resumeAutomation(String(id)); refresh(); return result; });
  ipcMain.handle('p2:automation-cancel', (_event, id: unknown) => { p2.cancelAutomation(String(id)); refresh(); });
  ipcMain.handle('p2:automation-duplicate', (_event, id: unknown) => { const result = p2.duplicateAutomation(String(id)); refresh(); return result; });
  ipcMain.handle('p2:automation-preview', (_event, id: unknown, count?: unknown) => p2.previewNextRuns(String(id), typeof count === 'number' ? count : 5));
  ipcMain.handle('p2:automation-test', async (_event, id: unknown) => p2.testAutomation(String(id)));
  ipcMain.handle('p2:automation-missed-summary', () => p2.getMissedRunsSummary());
  ipcMain.handle('p2:automation-missed-resolve', async (_event, jobId: unknown, action: unknown) => {
    const res = await p2.resolveMissedRun(String(jobId), action as 'run_now' | 'skip');
    refresh();
    return res;
  });
  ipcMain.handle('p2:automation-confirm-step', async (_event, runId: unknown, approved: unknown) => {
    const res = await p2.confirmAutomationStep(String(runId), Boolean(approved));
    refresh();
    return res;
  });
  ipcMain.handle('p2:workspace-app-save', (_event, input: unknown) => {
    const item = workspaceAppGroupItemSchema.parse(input);
    if (!workspace.isApprovedApplication(item)) throw new Error('Choose the application using the file picker first.');
    const saved = p2.saveWorkspaceApp(item);
    refresh();
    return saved;
  });
  ipcMain.handle('p2:workspace-app-pick', async event => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!parent) return null;
    const result = await dialog.showOpenDialog(parent, {
      title: 'Choose an additional workspace application', properties: ['openFile'],
      filters: [{ name: 'Windows applications', extensions: ['exe'] }]
    });
    const file = result.canceled ? null : result.filePaths[0] ?? null;
    if (file) workspace.approveExecutableSelection(file);
    return file;
  });
  ipcMain.handle('p2:workspace-app-delete', (_event, id: unknown) => { p2.deleteWorkspaceApp(String(id)); refresh(); });
  ipcMain.handle('p2:workspace-app-launch', async (event, presetId: unknown) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!parent || typeof presetId !== 'string' || presetId.length > 80) throw new Error('Select a workspace.');
    const apps = () => workspace.getWorkspaceApps(presetId).filter(a => a.presetId === presetId && a.enabled);
    const selected = apps();
    if (!selected.length) throw new Error('No applications are enabled for this workspace.');
    const answer = await dialog.showMessageBox(parent, {
      type: 'question', buttons: ['Cancel', 'Open applications'], defaultId: 0, cancelId: 0,
      message: 'Open these applications?',
      detail: selected.map(a => [a.executablePath, JSON.stringify(a.arguments), a.workingDirectory].filter(Boolean).join('\n')).join('\n\n')
    });
    if (answer.response !== 1) throw new Error('Launch cancelled.');
    if (JSON.stringify(selected) !== JSON.stringify(apps())) throw new Error('Applications changed. Review again.');
    return p2.launchWorkspaceApps(presetId);
  });
  ipcMain.handle('p2:website-rule-save', (_event, input: unknown) => { if (!input || typeof input !== 'object') throw new Error('Invalid website rule.'); return p2.saveWebsiteRule(input as P2WebsiteRuleInput); });
  ipcMain.handle('p2:website-rule-delete', (_event, id: unknown) => { p2.deleteWebsiteRule(String(id)); refresh(); });
  ipcMain.handle('p2:website-exception', (_event, domain: unknown, minutes: unknown) => { const result=p2.saveWebsiteException(String(domain),Number(minutes)||15); refresh(); return result; });
  ipcMain.handle('p2:browser-token-rotate', () => p2.rotatePairingToken());
  ipcMain.handle('p2:browser-unpair', () => { const result = p2.unpairBrowser(); refresh(); return result; });
  ipcMain.handle('p2:browser-bridge-status', () => browserBridge?.getStatus() ?? {
    bound: false, port: 47831, host: '127.0.0.1', paired: Boolean(p2.getPairingToken()),
    tokenPreview: p2.getPairingToken().slice(0, 4) + '...', trackingEnabled: settings.get().trackingEnabled,
    lastReceivedAt: null, lastBrowser: null, totalEventsToday: 0, portConflict: false, lastError: null
  });
  ipcMain.handle('p2:protection-profile-save', (_event, input: unknown) => { if (!input || typeof input !== 'object') throw new Error('Invalid protection profile.'); return p2.saveProtectionProfile(input as P2ProtectionProfileInput); });
  ipcMain.handle('p2:protection-profile-toggle', (_event, id: unknown, enabled: unknown) => { if (typeof enabled !== 'boolean') throw new Error('Invalid protection profile enabled state.'); p2.setProtectionEnabled(String(id), enabled); refresh(); });
  ipcMain.handle('p2:protection-profile-activate', (_event, id: unknown, durationMinutes?: unknown) => { const res = p2.activateProtectionProfile(String(id), typeof durationMinutes === 'number' ? durationMinutes : undefined); refresh(); return res; });
  ipcMain.handle('p2:protection-profile-delete', (_event, id: unknown) => { p2.deleteProtectionProfile(String(id)); refresh(); });
  ipcMain.handle('p2:protection-pause', (_event, minutes: unknown, reason?: unknown) => { const res = p2.pauseProtection(Number(minutes), typeof reason === 'string' ? reason : undefined); refresh(); return res; });
  ipcMain.handle('p2:protection-resume', () => { const res = p2.resumeProtection(); refresh(); return res; });
  ipcMain.handle('p2:protection-override', async (_event, reason: unknown, acknowledged: unknown, durationMinutes?: unknown) => { const res = await p2.requestEmergencyOverride(String(reason), Boolean(acknowledged), typeof durationMinutes === 'number' ? durationMinutes : undefined); refresh(); return res; });
  ipcMain.handle('p2:protection-state-get', () => p2.getProtectionState());
  ipcMain.handle('p2:protection-history-get', (_event, options?: unknown) => p2.getProtectionHistory(options as { profileId?: string; eventType?: string; limit?: number } | undefined));
  ipcMain.handle('p2:protection-app-evaluate', (_event, appName: unknown, windowTitle?: unknown, isProcessVerified?: unknown) => p2.evaluateAppEnforcement(String(appName), typeof windowTitle === 'string' ? windowTitle : undefined, typeof isProcessVerified === 'boolean' ? isProcessVerified : true));
  ipcMain.handle('p2:protection-rule-save', (_event, input: unknown) => { if (!input || typeof input !== 'object') throw new Error('Invalid protection rule.'); return p2.saveProtectionRule(input as P2ProtectionRuleInput); });
  ipcMain.handle('p2:protection-rule-delete', (_event, id: unknown) => { p2.deleteProtectionRule(String(id)); refresh(); });
  ipcMain.handle('p2:calendar-configure', (_event, provider: unknown, clientId: unknown, tenantId?: unknown) => { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); return p2.configureCalendar(provider, String(clientId), typeof tenantId === 'string' ? tenantId : 'common'); });
  ipcMain.handle('p2:calendar-connect', async (_event, provider: unknown) => { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); const url = p2.beginCalendarOAuth(provider); await shell.openExternal(url); return true; });
  ipcMain.handle('p2:calendar-sync', (_event, provider: unknown) => { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); return p2.syncCalendar(provider); });
  ipcMain.handle('p2:calendar-disconnect', (_event, provider: unknown) => { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); p2.disconnectCalendar(provider); refresh(); });
  ipcMain.handle('p2:calendar-sources', (_event, provider: unknown) => { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); return p2.listCalendarSources(provider); });
  ipcMain.handle('p2:calendar-source-toggle', (_event, provider: unknown, calendarId: unknown, selected: unknown) => { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); return p2.toggleCalendarSource(provider, String(calendarId), Boolean(selected)); });
  ipcMain.handle('p2:calendar-schedule', (_event, options?: unknown) => p2.getCalendarSchedule(options as { date?: string; days?: number; bufferMinutes?: number } | undefined));
  ipcMain.handle('p2:calendar-suggestions', (_event, daysAhead?: unknown, bufferMinutes?: unknown) => p2.getFocusSuggestions(typeof daysAhead === 'number' ? daysAhead : undefined, typeof bufferMinutes === 'number' ? bufferMinutes : undefined));
  ipcMain.handle('p2:meeting-overlap-check', (_event, plannedMinutes: unknown, startAt?: unknown, bufferMinutes?: unknown) => p2.checkMeetingOverlap(Number(plannedMinutes), typeof startAt === 'string' ? startAt : undefined, typeof bufferMinutes === 'number' ? bufferMinutes : undefined));
  ipcMain.handle('p2:calendar-focus-block', (_event, provider: unknown, startAt: unknown, minutes: unknown, title?: unknown, taskId?: unknown, bufferMinutes?: unknown) => { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); return p2.createFocusBlock(provider, String(startAt), Number(minutes), typeof title === 'string' ? title : undefined, typeof taskId === 'string' ? taskId : null, typeof bufferMinutes === 'number' ? bufferMinutes : 10); });
  ipcMain.handle('p2:calendar-focus-block-delete', (_event, provider: unknown, eventId: unknown) => { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); return p2.deleteCalendarFocusBlock(provider, String(eventId)); });
  ipcMain.handle('p2:calendar-link-task', (_event, taskId: unknown, calendarEventId: unknown) => p2.linkTaskToCalendar(String(taskId), String(calendarEventId)));
  ipcMain.handle('p2:calendar-import-tasks', (_event, eventIds: unknown) => { if (!Array.isArray(eventIds)) throw new Error('Invalid event IDs.'); return p2.importTasksFromCalendar(eventIds.map(String)); });
  ipcMain.handle('p2:calendar-sync-preview', () => p2.getTaskCalendarSyncPreview());
  ipcMain.handle('p2:customization-save', (_event, input: unknown) => {
    if (!input || typeof input !== 'object') throw new Error('Invalid customization profile.');
    const saved = p2.saveCustomization(input as P2CustomizationInput);
    refresh();
    return saved;
  });
  ipcMain.handle('p2:customization-apply', (_event, id: unknown) => {
    const active = p2.activateCustomization(String(id));
    const config = active.config;
    p1.savePreference('reducedMotion', Boolean(config.reducedMotion));
    p1.savePreference('soundEnabled', Boolean(config.soundEnabled));
    if (config.textScale) p1.savePreference('textScale', config.textScale);
    if (typeof config.highContrast === 'boolean') p1.savePreference('highContrast', config.highContrast);
    settings.update({ showCompanion: Boolean(config.showScout) });
    companion.setScale(Number(config.scoutScale) || 100);
    if (config.showScout) companion.open(); else companion.close();
    refresh();
    return active;
  });
  ipcMain.handle('p2:customization-delete', (_event, id: unknown) => {
    p2.deleteCustomization(String(id));
    refresh();
  });
  ipcMain.handle('p2:customization-rename', (_event, id: unknown, name: unknown) => {
    const renamed = p2.renameCustomization(String(id), String(name));
    refresh();
    return renamed;
  });
  ipcMain.handle('p2:customization-duplicate', (_event, id: unknown) => {
    const dup = p2.duplicateCustomization(String(id));
    refresh();
    return dup;
  });
  ipcMain.handle('p2:customization-preview', (_event, target: unknown) => {
    return p2.previewCustomization(target as any);
  });
  ipcMain.handle('p2:role-preset-preview', (_event, id: unknown) => p2.previewRoleCustomizationPreset(String(id)));
  ipcMain.handle('p2:role-preset-apply', (_event, id: unknown) => {
    const active = p2.applyRoleCustomizationPreset(String(id));
    const config = active.config;
    p1.savePreference('reducedMotion', Boolean(config.reducedMotion));
    p1.savePreference('soundEnabled', Boolean(config.soundEnabled));
    if (config.textScale) p1.savePreference('textScale', config.textScale);
    if (typeof config.highContrast === 'boolean') p1.savePreference('highContrast', config.highContrast);
    settings.update({ showCompanion: Boolean(config.showScout) });
    companion.setScale(Number(config.scoutScale) || 100);
    if (config.showScout) companion.open(); else companion.close();
    refresh();
    return active;
  });
  ipcMain.handle('p2:role-preset-undo', () => {
    const active = p2.undoCustomizationPreset();
    if (active) {
      p1.savePreference('reducedMotion', Boolean(active.config.reducedMotion));
      p1.savePreference('soundEnabled', Boolean(active.config.soundEnabled));
      if (active.config.textScale) p1.savePreference('textScale', active.config.textScale);
      if (typeof active.config.highContrast === 'boolean') p1.savePreference('highContrast', active.config.highContrast);
      settings.update({ showCompanion: Boolean(active.config.showScout) });
      companion.setScale(Number(active.config.scoutScale) || 100);
      if (active.config.showScout) companion.open(); else companion.close();
    }
    refresh();
    return active;
  });
  ipcMain.handle('p2:dashboard-layout-get', () => p2.getDashboardLayout());
  ipcMain.handle('p2:dashboard-layout-save', (_event, layout: unknown) => {
    const saved = p2.saveDashboardLayout(layout);
    refresh();
    return saved;
  });
  ipcMain.handle('p2:customization-export', async (event, id?: unknown) => {
    const jsonStr = p2.exportCustomization(typeof id === 'string' ? id : undefined);
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent
      ? await dialog.showSaveDialog(parent, { title: 'Export Customization Profile', defaultPath: `cys-customization-${Date.now()}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] })
      : await dialog.showSaveDialog({ title: 'Export Customization Profile', defaultPath: `cys-customization-${Date.now()}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (result.canceled || !result.filePath) return jsonStr;
    await writeFile(result.filePath, jsonStr, 'utf8');
    return result.filePath;
  });
  ipcMain.handle('p2:customization-import', async (event, jsonStringOrPath?: unknown) => {
    let raw = typeof jsonStringOrPath === 'string' ? jsonStringOrPath.trim() : '';
    if (!raw) {
      const parent = BrowserWindow.fromWebContents(event.sender);
      const result = parent
        ? await dialog.showOpenDialog(parent, { title: 'Import Customization Profile', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] })
        : await dialog.showOpenDialog({ title: 'Import Customization Profile', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (result.canceled || !result.filePaths?.[0]) throw new Error('Import canceled');
      if ((await stat(result.filePaths[0])).size > 65_536) throw new Error('Customization profile package exceeds the 64 KB limit.');
      raw = await readFile(result.filePaths[0], 'utf8');
    } else if (raw.endsWith('.json') || raw.includes('/') || raw.includes('\\')) {
      let fileSize: number | null = null;
      try { fileSize = (await stat(raw)).size; } catch { /* The input may be pasted JSON containing slashes. */ }
      if (fileSize !== null) {
        if (fileSize > 65_536) throw new Error('Customization profile package exceeds the 64 KB limit.');
        raw = await readFile(raw, 'utf8');
      }
    }
    const profile = p2.importCustomization(raw);
    refresh();
    return profile;
  });
  ipcMain.handle('p2:customization-effective', (_event, workspaceId?: unknown) => {
    return p2.getEffectiveCustomization(typeof workspaceId === 'string' ? workspaceId : undefined);
  });
  ipcMain.handle('p2:scout-position-save', (_event, position: unknown) => {
    return companion.savePosition(position as ScoutPosition);
  });
  ipcMain.handle('p2:scout-placement-get', () => {
    return companion.getPlacementStatus();
  });
  ipcMain.handle('p2:analytics-get', (_event, options?: unknown) => {
    if (typeof options === 'number') return p2.getAnalytics(options);
    if (options && typeof options === 'object') return p2.getAnalytics(options as { days?: number; startDate?: string; endDate?: string });
    return p2.getAnalytics(7);
  });
  ipcMain.handle('p2:analytics-csv', async (event, options?: unknown) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent
      ? await dialog.showSaveDialog(parent, { title: 'Export productivity analytics', defaultPath: `caught-you-slacking-analytics-${new Date().toISOString().slice(0, 10)}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] })
      : await dialog.showSaveDialog({ title: 'Export productivity analytics', defaultPath: `caught-you-slacking-analytics-${new Date().toISOString().slice(0, 10)}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (result.canceled || !result.filePath) return null;
    const content = p2.csvReport(options as any);
    await writeFile(result.filePath, content, 'utf8');
    return result.filePath;
  });
  ipcMain.handle('p2:analytics-pdf', async (event, options?: unknown) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent
      ? await dialog.showSaveDialog(parent, { title: 'Export analytics PDF', defaultPath: `caught-you-slacking-report-${new Date().toISOString().slice(0, 10)}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
      : await dialog.showSaveDialog({ title: 'Export analytics PDF', defaultPath: `caught-you-slacking-report-${new Date().toISOString().slice(0, 10)}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (result.canceled || !result.filePath) return null;

    const report = p2.getAnalytics(options as any || 30);
    const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));

    const estimateItems = report.estimateAccuracy?.items || [];
    const estimateRows = estimateItems.slice(0, 25).map(t =>
      `<tr><td>${esc(t.title)}</td><td>${esc(t.projectName || '—')}</td><td>${t.estimatedMinutes !== null ? `${t.estimatedMinutes}m` : '—'}</td><td>${t.actualMinutes}m</td><td>${t.varianceMinutes !== null ? `${t.varianceMinutes > 0 ? `+${t.varianceMinutes}` : t.varianceMinutes}m` : '—'}</td><td><span class="badge ${esc(t.accuracyClass)}">${esc(t.accuracyClass)}</span></td></tr>`
    ).join('');

    const appRows = report.apps.slice(0, 15).map(a =>
      `<tr><td>${esc(a.app_name)}</td><td>${esc(a.category)}</td><td>${Math.round(a.seconds / 60)} min</td></tr>`
    ).join('');

    const webRows = report.websites.slice(0, 15).map(w =>
      `<tr><td>${esc(w.domain)}</td><td>${esc(w.category)}</td><td>${Math.round(w.seconds / 60)} min</td></tr>`
    ).join('');

    const projectRows = (report.projectTrends || []).map(p =>
      `<tr><td>${esc(p.name)}</td><td>${p.completedTasks}/${p.totalTasks} (${p.completionRate}%)</td><td>${p.focusMinutes} min</td><td>${esc(p.status)}</td></tr>`
    ).join('');

    const html = `<!doctype html><html><head><meta charset="utf-8">
    <title>CaughtYouSlacking Productivity Report</title>
    <style>
      body { font: 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1e293b; padding: 32px; line-height: 1.5; }
      h1 { font-size: 24px; margin-bottom: 4px; color: #0f172a; }
      .subtitle { color: #64748b; font-size: 13px; margin-bottom: 20px; }
      .caveat-box { background: #f8fafc; border-left: 4px solid #6366f1; padding: 12px 16px; margin-bottom: 24px; font-size: 12px; color: #475569; }
      .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
      .card { background: #f1f5f9; padding: 14px; border-radius: 8px; border: 1px solid #e2e8f0; }
      .card span { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600; display: block; }
      .card strong { font-size: 20px; color: #0f172a; display: block; margin-top: 4px; }
      .card small { font-size: 11px; color: #64748b; }
      h2 { font-size: 16px; margin: 24px 0 10px; color: #1e293b; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 12px; }
      th { text-align: left; padding: 8px; background: #f8fafc; border-bottom: 2px solid #cbd5e1; color: #475569; font-weight: 600; }
      td { padding: 8px; border-bottom: 1px solid #e2e8f0; color: #334155; }
      .badge { padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; text-transform: uppercase; }
      .badge.accurate { background: #dcfce7; color: #166534; }
      .badge.overestimated { background: #e0f2fe; color: #075985; }
      .badge.underestimated { background: #fef3c7; color: #92400e; }
      .badge.unestimated { background: #f1f5f9; color: #64748b; }
    </style>
    </head><body>
      <h1>CaughtYouSlacking Productivity & Portability Report</h1>
      <div class="subtitle">Reporting Period: ${esc(report.from.slice(0, 10))} to ${esc(report.to.slice(0, 10))} (${report.days} days) · Generated ${esc(new Date().toLocaleString())}</div>
      <div class="caveat-box"><strong>Methodology & Observation Caveat:</strong> ${esc(report.caveatText || 'Foreground time reflects active duration sampled locally. It does not measure deep focus quality or intellectual output.')}</div>
      <div class="cards">
        <div class="card"><span>Focus time</span><strong>${Math.round(report.focus.seconds / 60)}m</strong><small>${report.focus.sessions} sessions · ${report.focus.completed} completed</small></div>
        <div class="card"><span>Break time</span><strong>${Math.round(report.breaks.seconds / 60)}m</strong><small>${report.breaks.sessions} breaks · Ratio ${esc(report.restRhythm?.workRestRatio || '—')}</small></div>
        <div class="card"><span>Task outcomes</span><strong>${report.tasks.completed}/${report.tasks.total}</strong><small>${report.estimateAccuracy?.accuracyPercentage || 0}% estimate accuracy</small></div>
        <div class="card"><span>Distraction rate</span><strong>${report.distractionAnalysis?.distractionsPerHour || 0}/hr</strong><small>${report.distractionAnalysis?.totalDistractions || 0} total events</small></div>
      </div>
      <h2>Task Estimation & Actual Focus</h2>
      <table><thead><tr><th>Task</th><th>Project</th><th>Estimated</th><th>Actual</th><th>Variance</th><th>Accuracy</th></tr></thead><tbody>${estimateRows || '<tr><td colspan="6">No tasks recorded.</td></tr>'}</tbody></table>
      <h2>Project Progress & Focus Investment</h2>
      <table><thead><tr><th>Project</th><th>Tasks (Done/Total)</th><th>Focus Invested</th><th>Status</th></tr></thead><tbody>${projectRows || '<tr><td colspan="4">No projects recorded.</td></tr>'}</tbody></table>
      <h2>Application Usage</h2>
      <table><thead><tr><th>Application</th><th>Category</th><th>Time</th></tr></thead><tbody>${appRows || '<tr><td colspan="3">No application usage recorded.</td></tr>'}</tbody></table>
      <h2>Website Usage</h2>
      <table><thead><tr><th>Domain</th><th>Category</th><th>Time</th></tr></thead><tbody>${webRows || '<tr><td colspan="3">No website usage recorded.</td></tr>'}</tbody></table>
    </body></html>`;

    const printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      const pdf = await printWindow.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
      await writeFile(result.filePath, pdf);
      return result.filePath;
    } finally {
      if (!printWindow.isDestroyed()) printWindow.destroy();
    }
  });
  ipcMain.handle('p2:data-export-all', async event => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent
      ? await dialog.showSaveDialog(parent, { title: 'Export all CaughtYouSlacking data', defaultPath: `caught-you-slacking-export-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON Package', extensions: ['json'] }] })
      : await dialog.showSaveDialog({ title: 'Export all CaughtYouSlacking data', defaultPath: `caught-you-slacking-export-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON Package', extensions: ['json'] }] });
    if (result.canceled || !result.filePath) return null;
    const pkg = p2.exportAllData();
    await writeFile(result.filePath, JSON.stringify(pkg, null, 2), 'utf8');
    return result.filePath;
  });
  let reviewed: { token: string; owner: number; content: string; expires: number } | undefined;
  ipcMain.handle('p2:data-import-preview', async (event, raw?: unknown) => {
    reviewed = undefined;
    let content: string;
    if (typeof raw === 'string' && raw.trim().startsWith('{')) {
      content = raw;
    } else {
      const parent = BrowserWindow.fromWebContents(event.sender);
      if (!parent) return null;
      const selection = await dialog.showOpenDialog(parent, {
        title: 'Review a CaughtYouSlacking export', properties: ['openFile'],
        filters: [{ name: 'JSON package', extensions: ['json'] }]
      });
      const file = selection.filePaths[0];
      if (selection.canceled || !file) return null;
      if ((await stat(file)).size > 64 * 1024 * 1024) throw new Error('This export exceeds 64 MB. Use a database restore instead.');
      content = await readFile(file, 'utf8');
    }
    const preview = p2.previewDataImport(content);
    if (!preview.valid) return preview;
    const token = randomUUID();
    reviewed = { token, owner: event.sender.id, content, expires: Date.now() + 300000 };
    setTimeout(() => { if (reviewed?.token === token) reviewed = undefined; }, 300000).unref();
    return { ...preview, token };
  });
  ipcMain.handle('p2:data-import-execute', async (event, token: unknown, mode?: unknown) => {
    const review = reviewed;
    if (!review || token !== review.token || review.owner !== event.sender.id || Date.now() > review.expires) throw new Error('Review the file before importing it.');
    if (focus.current() || breaks.current()) throw new Error('Finish your session before importing data.');
    reviewed = undefined;
    const result = await p2.executeDataImport(review.content, mode === 'replace' ? 'replace' : 'merge');
    refresh();
    return result;
  });
  ipcMain.handle('p2:backup-list', () => p2.listDatabaseBackups());
  ipcMain.handle('p2:database-backup', async event => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent
      ? await dialog.showSaveDialog(parent, { title: 'Create SQLite backup', defaultPath: `caught-you-slacking-backup-${new Date().toISOString().slice(0, 10)}.sqlite`, filters: [{ name: 'SQLite database', extensions: ['sqlite', 'db'] }] })
      : await dialog.showSaveDialog({ title: 'Create SQLite backup', defaultPath: `caught-you-slacking-backup-${new Date().toISOString().slice(0, 10)}.sqlite`, filters: [{ name: 'SQLite database', extensions: ['sqlite', 'db'] }] });
    if (result.canceled || !result.filePath) return null;
    return p2.createDatabaseBackup(result.filePath);
  });
  ipcMain.handle('p2:backup-verify', (_event, filePath: unknown) => {
    if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('File path required.');
    return p2.verifyBackup(filePath);
  });
  ipcMain.handle('p2:backup-stage-restore', async (event, filePath?: unknown) => {
    let source = typeof filePath === 'string' ? filePath : '';
    if (!source) {
      const parent = BrowserWindow.fromWebContents(event.sender);
      const result = parent
        ? await dialog.showOpenDialog(parent, { title: 'Select a CaughtYouSlacking SQLite backup', properties: ['openFile'], filters: [{ name: 'SQLite database', extensions: ['sqlite', 'db', 'bak'] }] })
        : await dialog.showOpenDialog({ title: 'Select a CaughtYouSlacking SQLite backup', properties: ['openFile'], filters: [{ name: 'SQLite database', extensions: ['sqlite', 'db', 'bak'] }] });
      if (result.canceled || !result.filePaths[0]) return null;
      source = result.filePaths[0];
    }
    return p2.stageDatabaseRestore(source);
  });
  ipcMain.handle('p2:backup-confirm-restore', () => p2.confirmStagedDatabaseRestore());
  ipcMain.handle('p2:backup-cancel-restore', () => p2.cancelStagedRestore());

  ipcMain.handle('workspace:get-config', (_event, id?: unknown) => workspace.getConfig(typeof id === 'string' ? id : undefined));
  ipcMain.handle('workspace:list-presets', (_event, includeArchived?: unknown) => workspace.listPresets(Boolean(includeArchived)));
  ipcMain.handle('workspace:list-runs', (_event, limit?: unknown) => workspace.listRuns(typeof limit === 'number' ? limit : 20));
  ipcMain.handle('workspace:create-preset', (_event, kind: unknown) => {
    if (!['coding', 'study', 'writing', 'design', 'deep-work', 'freelance', 'custom'].includes(String(kind))) throw new Error('Invalid workspace template.');
    const result = workspace.createPreset(kind as NonNullable<WorkspaceConfig['kind']>); refresh(); return result;
  });
  ipcMain.handle('workspace:duplicate-preset', (_event, id: unknown) => {
    if (typeof id !== 'string' || id.length > 80) throw new Error('Invalid preset ID.');
    const result = workspace.duplicatePreset(id); refresh(); return result;
  });
  ipcMain.handle('workspace:rename-preset', (_event, id: unknown, name: unknown) => {
    if (typeof id !== 'string' || id.length > 80) throw new Error('Invalid preset ID.');
    if (typeof name !== 'string') throw new Error('Invalid preset name.');
    const result = workspace.renamePreset(id, name); refresh(); return result;
  });
  ipcMain.handle('workspace:archive-preset', (_event, id: unknown) => {
    if (typeof id !== 'string' || id.length > 80) throw new Error('Invalid preset ID.');
    const result = workspace.archivePreset(id); refresh(); return result;
  });
  ipcMain.handle('workspace:restore-preset', (_event, id: unknown) => {
    if (typeof id !== 'string' || id.length > 80) throw new Error('Invalid preset ID.');
    const result = workspace.restorePreset(id); refresh(); return result;
  });
  ipcMain.handle('workspace:reset-preset', (_event, id: unknown) => {
    if (typeof id !== 'string' || id.length > 80) throw new Error('Invalid preset ID.');
    const result = workspace.resetPresetToTemplate(id); refresh(); return result;
  });
  ipcMain.handle('workspace:delete-preset', (_event, id: unknown) => { if (typeof id !== 'string' || id.length > 80) throw new Error('Invalid preset ID.'); workspace.deletePreset(id); refresh(); });
  ipcMain.handle('workspace:save-config', (_event, input: unknown) => { const result = workspace.saveConfig(workspaceConfigSchema.parse(input)); refresh(); return result; });
  ipcMain.handle('workspace:preview', (_event, input: unknown) => workspace.preview(workspaceConfigSchema.parse(input)));
  ipcMain.handle('workspace:save-app-rule', (_event, input: unknown) => {
    if (!input || typeof input !== 'object') throw new Error('Invalid workspace rule.');
    const value = input as Record<string, unknown>;
    if (typeof value.presetId !== 'string' || typeof value.appName !== 'string' || !['productive', 'distracting', 'unclassified'].includes(String(value.category))) throw new Error('Invalid workspace rule.');
    workspace.saveAppRule(value.presetId, value.appName, value.category as AppCategory); refresh();
  });
  ipcMain.handle('workspace:get-app-rules', (_event, presetId: unknown) => {
    if (typeof presetId !== 'string') throw new Error('Invalid preset ID.');
    return workspace.getAppRules(presetId);
  });
  ipcMain.handle('workspace:delete-app-rule', (_event, input: unknown) => {
    if (!input || typeof input !== 'object') throw new Error('Invalid workspace rule.');
    const value = input as Record<string, unknown>;
    if (typeof value.presetId !== 'string' || typeof value.appName !== 'string') throw new Error('Invalid workspace rule.');
    workspace.deleteAppRule(value.presetId, value.appName); refresh();
  });
  ipcMain.handle('workspace:pick-executable', async event => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Choose an application', properties: ['openFile'] as Array<'openFile'>, filters: [{ name: 'Windows applications', extensions: ['exe'] }] };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const selected = result.canceled ? null : result.filePaths[0] ?? null;
    if (selected) workspace.approveExecutableSelection(selected);
    return selected;
  });
  ipcMain.handle('workspace:pick-file', async event => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!parent) return null;
    const result = await dialog.showOpenDialog(parent, {
      title: 'Choose a workspace document', properties: ['openFile'],
      filters: [{ name: 'Documents and images', extensions: ['pdf', 'txt', 'md', 'docx', 'xlsx', 'pptx', 'png', 'jpg', 'jpeg'] }]
    });
    const selected = result.canceled ? null : result.filePaths[0] ?? null;
    if (selected) workspace.approveFileSelection(selected);
    return selected;
  });
  ipcMain.handle('workspace:pick-folder', async event => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Choose a project or working folder', properties: ['openDirectory'] as Array<'openDirectory'> };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const selected = result.canceled ? null : result.filePaths[0] ?? null;
    if (selected) workspace.approveFolderSelection(selected);
    return selected;
  });
  ipcMain.handle('workspace:export', (_event, id: unknown, options?: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid preset ID.');
    const opt = options && typeof options === 'object' ? (options as { shareable?: boolean }) : undefined;
    return workspace.exportPreset(id, opt);
  });
  ipcMain.handle('workspace:import', (_event, pkg: unknown) => {
    const res = workspace.importPreset(pkg);
    refresh();
    return res;
  });
  ipcMain.handle('workspace:create-profile', (_event, baseWorkspaceId: unknown, name: unknown, overrides?: unknown) => {
    if (typeof baseWorkspaceId !== 'string' || !baseWorkspaceId) throw new Error('Base workspace ID is required.');
    if (typeof name !== 'string' || !name.trim()) throw new Error('Profile name is required.');
    const res = workspace.createProfile(baseWorkspaceId, name, (overrides && typeof overrides === 'object') ? overrides as any : undefined);
    refresh();
    return res;
  });
  ipcMain.handle('workspace:get-effective-config', (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid preset ID.');
    return workspace.getEffectiveConfig(id);
  });
  ipcMain.handle('workspace:dependency-report', (_event, input: unknown) => {
    return workspace.getDependencyReport(input as any);
  });
  ipcMain.handle('workspace:state-snapshot', async (_event, runId: unknown) => {
    if (typeof runId !== 'string') throw new Error('Invalid run ID.');
    let displays: WorkspaceDisplayLayout[] = [];
    try {
      displays = screen.getAllDisplays().map(d => ({
        id: d.id,
        bounds: d.bounds,
        isPrimary: d.bounds.x === 0 && d.bounds.y === 0,
        scaleFactor: d.scaleFactor
      }));
    } catch {}
    return workspace.captureRunStateSnapshot(runId, displays);
  });
  ipcMain.handle('workspace:state-restore', async (_event, request: unknown) => {
    const parsed = workspaceRestoreRequestSchema.parse(request);
    return workspace.restoreRunState(parsed as WorkspaceRestoreRequest);
  });
  ipcMain.handle('workspace:analytics', (_event, days?: unknown) => {
    return workspace.getAnalytics(typeof days === 'number' ? days : 30);
  });
  ipcMain.handle('workspace:cancel-launch', (_event, runId: unknown) => {
    if (typeof runId !== 'string') throw new Error('Invalid run ID.');
    const result = workspace.cancelRun(runId);
    refresh();
    return result;
  });

  ipcMain.handle('dashboard:get', (): DashboardData & { settings: ReturnType<typeof settings.get> } => {
    const config = settings.get();
    const todayPlan = productivity.getDailyPlan();
    const lastMood = productivity.getMoodHistory(1)[0] ?? null;
    return {
      tasks: productivity.listTasks({ limit: 20 }),
      activeSession: focus.current(), activeBreak: breaks.current(), today: activity.todaySummary(), recentActivity: activity.getRecentActivity(8),
      rules: storage.db.select().from(appRules).all().map(x => ({ appName: x.appName, category: x.category as AppCategory, updatedAt: x.updatedAt })),
      milestones: milestones.list(), trackingEnabled: config.trackingEnabled, monitorStatus: monitor.getStatus(),
      profile: productivity.getProfile(), todayPlan, projects: productivity.listProjects(), lastMood,
      dashboardLayout: p2.getDashboardLayout(), settings: config
    };
  });

  // Profile and daily planning
  ipcMain.handle('profile:get', () => productivity.getProfile());
  ipcMain.handle('profile:save', (_event, input: unknown) => { const parsed = profileSchema.parse(input); const result = productivity.saveProfile(parsed); refresh(); return result; });
  ipcMain.handle('profile:reset', () => { const result = productivity.resetProfile(); refresh(); return result; });
  ipcMain.handle('daily-plan:get', (_event, date?: unknown) => productivity.getDailyPlan(typeof date === 'string' ? date : undefined));
  ipcMain.handle('daily-plan:save', (_event, input: unknown) => { const parsed = dailyPlanSchema.parse(input); const result = productivity.saveDailyPlan({ date: parsed.date, taskIds: parsed.taskIds, primaryTaskId: parsed.primaryTaskId || null }); companion.emitAuthored('planning'); refresh(); return result; });
  ipcMain.handle('daily-plan:carry-forward', (_event, fromDate: unknown, toDate?: unknown) => { if (typeof fromDate !== 'string' || (toDate !== undefined && typeof toDate !== 'string')) throw new Error('Invalid plan dates.'); const result = productivity.carryForwardDailyPlan(fromDate, typeof toDate === 'string' ? toDate : undefined); refresh(); return result; });

  // Projects and tasks
  ipcMain.handle('projects:list', (_event, includeArchived?: unknown) => productivity.listProjects(includeArchived === true));
  ipcMain.handle('projects:create', (_event, input: unknown) => { const result = productivity.createProject(projectInputSchema.parse(input)); refresh(); return result; });
  ipcMain.handle('projects:update', (_event, input: unknown) => { const result = productivity.updateProject(projectUpdateSchema.parse(input)); refresh(); return result; });
  ipcMain.handle('projects:archive', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid project ID.'); const result = productivity.archiveProject(id); refresh(); return result; });
  ipcMain.handle('projects:restore', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid project ID.'); const result = productivity.restoreProject(id); refresh(); return result; });
  ipcMain.handle('projects:delete', (_event, id: unknown, options?: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid project ID.');
    const parsedOptions = options ? projectDeleteOptionsSchema.parse(options) : undefined;
    productivity.deleteProject(id, parsedOptions);
    refresh();
  });
  ipcMain.handle('tasks:list', (_event, options?: unknown) => {
    const parsed = options ? taskListOptionsSchema.parse(options) : undefined;
    return productivity.listTasks(parsed);
  });
  ipcMain.handle('task:create', (_event, input: unknown) => { const result = productivity.createTask(taskInputSchema.parse(input)); void p2.triggerEventAutomations('task_created', { taskId: result.id }); refresh(); return result; });
  ipcMain.handle('task:update', (_event, input: unknown) => { const result = productivity.updateTask(taskUpdateSchema.parse(input)); celebrateMilestones(); refresh(); return result; });
  ipcMain.handle('task:reopen', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid task ID.'); const result = productivity.reopenTask(id); refresh(); return result; });
  ipcMain.handle('task:archive', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid task ID.'); const result = productivity.archiveTask(id); refresh(); return result; });
  ipcMain.handle('task:restore', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid task ID.'); const result = productivity.restoreTask(id); refresh(); return result; });
  ipcMain.handle('task:history', (_event, taskId: unknown) => { if (typeof taskId !== 'string') throw new Error('Invalid task ID.'); return productivity.getTaskHistory(taskId); });
  ipcMain.handle('task:delete', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid task ID.'); productivity.deleteTask(id); refresh(); });
  ipcMain.handle('task:complete', (_event, taskId: unknown) => { if (typeof taskId !== 'string') throw new Error('Invalid task ID.'); productivity.completeTask(taskId); celebrateMilestones(); companion.emitAuthored('task_complete'); void p2.triggerEventAutomations('task_completed', { taskId }); refresh(); });
  ipcMain.handle('tasks:quick-capture', (_event, text: unknown, projectId?: unknown) => { const result = productivity.quickCapture(String(text), typeof projectId === 'string' ? projectId : null); refresh(); return result; });
  ipcMain.handle('tasks:search-fts', (_event, query: unknown, limit?: unknown) => productivity.searchTasksFts(String(query ?? ''), typeof limit === 'number' ? limit : 20));
  ipcMain.handle('tasks:bulk-action', (_event, input: unknown) => { const parsed = bulkTaskActionSchema.parse(input); const result = productivity.applyBulkTaskAction(parsed); refresh(); return result; });
  ipcMain.handle('tasks:bulk-undo', (_event, undoId: unknown) => { const result = productivity.undoBulkAction(String(undoId)); refresh(); return result; });

  // P0.12 Work Breadcrumbs & Return Ramp
  ipcMain.handle('breadcrumbs:create', (_event, input: unknown) => { const parsed = breadcrumbInputSchema.parse(input); return productivity.createBreadcrumb(parsed); });
  ipcMain.handle('breadcrumbs:list', (_event, taskId?: unknown, limit?: unknown) => productivity.listBreadcrumbs(typeof taskId === 'string' ? taskId : undefined, typeof limit === 'number' ? limit : 20));
  ipcMain.handle('breadcrumbs:latest', (_event, taskId: unknown) => productivity.getLatestBreadcrumb(String(taskId)));
  ipcMain.handle('return-ramp:check', (_event, thresholdDays?: unknown) => productivity.checkReturnRamp(typeof thresholdDays === 'number' ? thresholdDays : 3));
  ipcMain.handle('return-ramp:record-active', (_event, timestamp?: unknown) => productivity.recordLastActiveAt(typeof timestamp === 'string' ? timestamp : undefined));

  // P0.13 Notification History
  ipcMain.handle('notifications:list', (_event, limit?: unknown, category?: unknown) => defaultNotificationService.listHistory(typeof limit === 'number' ? limit : 50, typeof category === 'string' ? category as NotificationCategory : undefined));
  ipcMain.handle('notifications:clear', (_event, category?: unknown) => defaultNotificationService.clearHistory(typeof category === 'string' ? category as NotificationCategory : undefined));
  ipcMain.handle('notifications:mark-read', (_event, id?: unknown) => defaultNotificationService.markAsRead(typeof id === 'string' ? id : undefined));

  // Mood check-ins, session reflections and recovery
  ipcMain.handle('mood:create', (_event, input: unknown) => { const result = productivity.createMoodCheckin(moodCheckinSchema.parse(input)); companion.emit('checkin', moodMessage(result.mood, result.energy)); refresh(); return result; });
  ipcMain.handle('mood:update', (_event, input: unknown) => { const result = productivity.updateMoodCheckin(moodCheckinUpdateSchema.parse(input)); refresh(); return result; });
  ipcMain.handle('mood:delete', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid check-in ID.'); productivity.deleteMoodCheckin(id); refresh(); });
  ipcMain.handle('mood:history', (_event, limit?: unknown) => productivity.getMoodHistory(typeof limit === 'number' ? limit : 14));
  ipcMain.handle('reflection:save', (_event, input: unknown) => { const result = productivity.saveSessionReflection(reflectionSchema.parse(input)); refresh(); return result; });
  ipcMain.handle('reflection:update', (_event, input: unknown) => { const result = productivity.updateSessionReflection(reflectionUpdateSchema.parse(input)); refresh(); return result; });
  ipcMain.handle('reflection:delete', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid reflection ID.'); productivity.deleteSessionReflection(id); refresh(); });
  ipcMain.handle('reflection:get', (_event, sessionId: unknown) => { if (typeof sessionId !== 'string') throw new Error('Invalid session ID.'); return productivity.getSessionReflection(sessionId); });
  ipcMain.handle('reflection:list', (_event, limit?: unknown) => productivity.listSessionReflections(typeof limit === 'number' ? limit : 30));
  ipcMain.handle('recovery:respond', (_event, input: unknown) => { const parsed = recoveryResponseSchema.parse(input); const result = recovery.respond(parsed.action, parsed.appName, parsed.minutes); refresh(); return result; });
  ipcMain.handle('recovery:history', (_event, limit?: unknown) => productivity.getRecoveryHistory(typeof limit === 'number' ? limit : 20));
  ipcMain.handle('recovery:summary', (_event, date?: unknown) => productivity.getRecoverySummary(typeof date === 'string' ? date : undefined));

  // Manually started routines guide users through repeatable work sequences.
  ipcMain.handle('routines:list', () => routines.list());
  ipcMain.handle('routines:create', (_event, input: unknown) => { const result = routines.create(routineInputSchema.parse(input)); refresh(); return result; });
  ipcMain.handle('routines:delete', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid routine ID.'); routines.delete(id); refresh(); });
  ipcMain.handle('routines:start', (_event, id: unknown) => { if (typeof id !== 'string') throw new Error('Invalid routine ID.'); if (focus.current() || breaks.current()) throw new Error('Finish your current focus session or break before starting a routine.'); const result = routines.start(id); refresh(); return result; });
  ipcMain.handle('routines:current', () => routines.current());
  ipcMain.handle('routines:history', (_event, limit?: unknown) => routines.history(typeof limit === 'number' ? limit : 20));
  ipcMain.handle('routines:complete-step', () => { const currentRoutine = routines.current(); const currentStep = currentRoutine?.steps[currentRoutine.currentStepIndex]; if (currentStep?.kind === 'focus' && focus.current()) throw new Error('Finish the focus session before completing this routine step.'); if (currentStep?.kind === 'break' && breaks.current()) throw new Error('Finish the timed break before completing this routine step.'); const result = routines.completeCurrentStep(); refresh(); return result; });
  ipcMain.handle('routines:cancel', () => { routines.cancelCurrent(); refresh(); });

  ipcMain.handle('focus:start', (_event, input: unknown) => { const parsed = startFocusSchema.parse(input); if (breaks.current()) throw new Error('Finish your break before starting a focus session.'); if (parsed.workspaceRunId) throw new Error('Use workspace preview to start linked focus.'); companion.clearWorkspaceMode(); const result = focus.start(parsed); void p2.triggerEventAutomations('focus_started', { sessionId: result.id, taskId: result.taskId }); refresh(); return result; });
  ipcMain.handle('focus:pause', () => { const result = focus.pause(); void p2.triggerEventAutomations('focus_paused'); refresh(); return result; });
  ipcMain.handle('focus:resume', () => { if (breaks.current()) throw new Error('Finish your break before resuming focus.'); const result = focus.resume(); refresh(); return result; });
  ipcMain.handle('focus:end', (_event, completed: unknown) => { if (typeof completed !== 'boolean') throw new Error('Invalid completion flag.'); if (breaks.current()) throw new Error('Finish or cancel your break before ending the focus session.'); const result = focus.end(completed); companion.clearWorkspaceMode(); if (completed) { celebrateMilestones(); void p2.triggerEventAutomations('focus_completed'); } refresh(); return result; });
  ipcMain.handle('focus:extend', (_event, minutes: unknown) => { const parsed = focusExtendSchema.parse(minutes); const result = focus.extend(parsed); refresh(); return result; });
  ipcMain.handle('break:start', (_event, input: unknown) => { const parsed = breakStartSchema.parse(input); const result = breaks.start(parsed.plannedMinutes, parsed.kind ?? 'short'); refresh(); return result; });
  ipcMain.handle('break:pause', () => { const result = breaks.pause(); refresh(); return result; });
  ipcMain.handle('break:resume', () => { const result = breaks.resume(); refresh(); return result; });
  ipcMain.handle('break:end', (_event, input: unknown) => {
    if (typeof input === 'boolean') {
      const result = breaks.end(input);
      refresh();
      return result;
    }
    const parsed = breakEndSchema.parse(input);
    const result = breaks.end(parsed.completed, parsed.reflection);
    refresh();
    return result;
  });
  ipcMain.handle('break:reflection', (_event, input: unknown) => {
    const parsed = breakReflectionSchema.parse(input);
    const result = breaks.saveReflection(parsed.breakId, { note: parsed.note, outcome: parsed.outcome });
    refresh();
    return result;
  });

  ipcMain.handle('tracking:set', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid tracking state.');
    settings.update({ trackingEnabled: enabled });
    if (enabled) monitor.start(settings.get().captureWindowTitles); else { monitor.stop(); activity.reset(); }
    refresh(); return enabled;
  });
  ipcMain.handle('rule:save', (_event, input: unknown) => {
    const parsed = ruleInputSchema.parse(input); const appName = parsed.appName.toLowerCase().replace(/\.exe$/i, '') + '.exe';
    const row = { appName, category: parsed.category, updatedAt: new Date().toISOString() };
    storage.db.insert(appRules).values(row).onConflictDoUpdate({ target: appRules.appName, set: { category: row.category, updatedAt: row.updatedAt } }).run();
    refresh(); return row;
  });
  ipcMain.handle('rule:delete', (_event, appName: string) => { storage.db.delete(appRules).where(eq(appRules.appName, appName)).run(); refresh(); });
  ipcMain.handle('report:get', (_event, date?: unknown, timezone?: unknown) => {
    activity.flush();
    return reports.generateDailyReport(
      typeof date === 'string' ? date : undefined,
      typeof timezone === 'string' ? timezone : undefined
    );
  });
  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('setup:complete', (_event, input: unknown) => {
    const before = settings.get();
    if (before.onboardingCompleted) throw new Error('Setup is already complete. Use Settings for changes.');
    const draft = z.object({
      preferredName: z.string().trim().max(60), goal: z.string().trim().max(240),
      userType: profileSchema.shape.userType, communicationStyle: profileSchema.shape.communicationStyle,
      taskTitle: z.string().trim().max(160), taskMinutes: z.int().min(5).max(240),
      enableTracking: z.boolean(), captureWindowTitles: z.boolean()
    }).nullable().parse(input);
    const result = storage.raw.transaction(() => {
      let taskId: string | undefined;
      if (draft) {
        productivity.saveProfile({
          preferredName: draft.preferredName || 'Friend', currentGoal: draft.goal, userType: draft.userType,
          communicationStyle: draft.communicationStyle, defaultFocusMinutes: draft.taskMinutes
        });
        if (draft.taskTitle) {
          const plan = productivity.getDailyPlan();
          if (plan.items.length >= 30) throw new Error('Today is full. Leave the first task empty for now.');
          const task = productivity.createTask(taskInputSchema.parse({ title: draft.taskTitle, estimatedMinutes: draft.taskMinutes }));
          taskId = task.id;
          productivity.saveDailyPlan({
            date: plan.date, primaryTaskId: plan.primaryTaskId ?? task.id, taskIds: [...plan.items.map(t => t.taskId), task.id]
          });
        }
      }
      const updated = settings.update({
        onboardingCompleted: true, trackingEnabled: !!draft?.enableTracking,
        captureWindowTitles: !!(draft?.enableTracking && draft.captureWindowTitles)
      });
      return { settings: updated, taskId };
    })();
    if (before.trackingEnabled || result.settings.trackingEnabled) {
      monitor.stop();
      activity.reset();
      if (result.settings.trackingEnabled) monitor.start(result.settings.captureWindowTitles);
    }
    if (result.taskId) void p2.triggerEventAutomations('task_created', { taskId: result.taskId });
    refresh();
    return result;
  });
  ipcMain.handle('settings:update', (_event, patch: unknown) => {
    const parsed = settingPatchSchema.parse(patch); const before = settings.get(); const after = settings.update(parsed);
    if (before.showCompanion !== after.showCompanion) { if (after.showCompanion) companion.open(); else companion.close(); }
    if (before.trackingEnabled !== after.trackingEnabled || before.captureWindowTitles !== after.captureWindowTitles) {
      monitor.stop(); activity.reset(); if (after.trackingEnabled) monitor.start(after.captureWindowTitles);
    }
    refresh(); return after;
  });
  ipcMain.handle('history:delete', (_event, options?: unknown) => {
    activity.reset();
    const parsed = options ? deleteHistoryOptionsSchema.parse(options) : undefined;
    const result = reports.deleteHistory(parsed);
    refresh();
    return result;
  });
  ipcMain.handle('data:export', async event => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Export CaughtYouSlacking data', defaultPath: `caught-you-slacking-export-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON backup', extensions: ['json'] }] };
    const selection = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (selection.canceled || !selection.filePath) return null;
    const payload = reports.generateExport();
    await writeFile(selection.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return selection.filePath;
  });
  ipcMain.handle('companion:open', () => companion.open());
  ipcMain.handle('companion:close', () => companion.close());
  ipcMain.handle('companion:mute', (_event, minutes?: unknown) => {
    voice.stopPlayback();
    return companion.mute(typeof minutes === 'number' ? minutes : 60);
  });
  ipcMain.handle('companion:unmute', () => companion.unmute());
  ipcMain.handle('companion:state', () => companion.getState());
  ipcMain.handle('app:navigate', (_event, page: unknown) => {
    if (typeof page === 'string') {
      showApp();
      broadcast('app:navigate', page);
    }
  });
  ipcMain.handle('companion:action', (_event, action: unknown, targetPage?: unknown) => {
    if (typeof action !== 'string') throw new Error('Invalid companion action.');
    const navigateTo = (page: string) => {
      showApp();
      broadcast('app:navigate', page);
    };

    if (action === 'start-short-focus') {
      scout.ask('Start focus');
      return focus.current();
    }
    if (action === 'take-break') {
      scout.ask('Take a break');
      return;
    }
    if (action === 'resume-focus') {
      recovery.respond('restart');
      return;
    }
    if (action === 'celebrate') {
      companion.emitAuthored('milestone');
      celebrateMilestones();
      refresh();
      return;
    }
    if (action === 'motivate') {
      companion.emitAuthored('motivate');
      return;
    }
    if (action === 'open-dashboard') {
      navigateTo(typeof targetPage === 'string' ? targetPage : 'overview');
      return;
    }
    if (action === 'open-missions') {
      navigateTo('missions');
      return;
    }
    if (action === 'open-workspaces') {
      navigateTo('workspaces');
      return;
    }
    if (action === 'open-focus') {
      navigateTo('focus');
      return;
    }
    if (action === 'open-journal') {
      navigateTo('p1');
      return;
    }
    if (action === 'open-reports') {
      navigateTo('reports');
      return;
    }
    if (action === 'mute-1h') {
      companion.mute(60);
      refresh();
      return;
    }
    if (action === 'unmute') {
      companion.unmute();
      refresh();
      return;
    }
    if (action === 'help-start') {
      companion.emitAuthored('welcome', { title: "Let's make starting easier." });
      return;
    }
    throw new Error('Unsupported companion action.');
  });
  ipcMain.handle('companion:gesture', (_event, gesture: unknown) => {
    if (typeof gesture !== 'string') throw new Error('Invalid companion gesture.');
    companion.triggerGesture(gesture as any);
  });
  return voice;
}

function moodMessage(mood: string, energy: number): string {
  if (mood === 'overwhelmed') return 'Thank you for telling me. We can make the next step smaller.';
  if (mood === 'tired' || energy <= 2) return 'I hear you. Let us keep things gentle and make room for a proper break.';
  if (mood === 'frustrated') return 'That sounds difficult. We can pause and work out one next step when you are ready.';
  if (mood === 'motivated') return 'I love that energy. Let us turn it into one meaningful win.';
  return 'Thanks for checking in. I will follow your lead today.';
}
