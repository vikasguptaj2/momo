import { BrowserWindow, screen } from 'electron';
import { spawn } from 'node:child_process';
import { voicePath } from './voice.js';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { CompanionEvent, WorkspaceScoutMode, UserProfile, FocusSession, ScoutMood, ScoutPersonality, ScoutPosition } from '../../shared/types.js';
import type { ScoutGesture } from '../../shared/scout_animation.js';
import type { Storage } from '../database/storage.js';
import { isWithinQuietHours, isWithinWorkHours } from '../../shared/schedule.js';
import { getScoutDialogue, resolveScoutExpression, type ScoutEventKey } from '../engines/scout_dialogue.js';
import { applyScoutPersonality } from '../engines/scout_relationship.js';
import { clampScoutPositionToDisplay } from '../engines/customization_engine.js';

export class CompanionService {
  private window: BrowserWindow | null = null;
  private workspaceMode: WorkspaceScoutMode = 'quiet';
  private workspaceModeSet = false;
  private latestEvent: CompanionEvent = {
    kind: 'welcome',
    title: 'Scout is by your side.',
    message: 'I am here. One small step at a time.',
    createdAt: new Date().toISOString(),
    workspaceMode: 'quiet',
    mood: 'happy'
  };
  private scale = 1;
  private expanded = false;
  private anchor?: { x: number; y: number };

  owns(sender: number) { return this.window?.webContents.id === sender; }

  private dimensions() {
    return {
      width: Math.round((this.expanded ? 370 : 134) * this.scale),
      height: Math.round((this.expanded ? 476 : 144) * this.scale)
    };
  }

  expand(expanded: boolean) {
    const win = this.window;
    if (!win || win.isDestroyed()) return;
    const bounds = win.getBounds();
    if (expanded && !this.expanded) this.anchor = { x: bounds.x, y: bounds.y };
    const destination = !expanded && this.anchor ? this.anchor : bounds;
    this.expanded = expanded;
    if (!expanded) this.anchor = undefined;
    const area = screen.getDisplayNearestPoint(destination).workArea;
    const dimensions = this.dimensions();
    const width = Math.min(area.width, dimensions.width);
    const height = Math.min(area.height, dimensions.height);
    win.setBounds({
      x: Math.max(area.x, Math.min(destination.x, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(destination.y, area.y + area.height - height)),
      width, height
    });
    win.webContents.setZoomFactor(this.scale);
  }
  private mutedUntil = 0;
  private focusProvider?: () => FocusSession | null;
  private displayListenersAttached = false;

  constructor(
    private storage: Storage,
    private broadcast: (event: CompanionEvent) => void,
    private getProfile: () => UserProfile
  ) {}

  setFocusProvider(provider: () => FocusSession | null) {
    this.focusProvider = provider;
  }

  isOpen(): boolean {
    return Boolean(this.window && !this.window.isDestroyed() && this.window.isVisible());
  }

  open() {
    if (this.window && !this.window.isDestroyed()) {
      this.window.show();
      this.window.focus();
      return;
    }

    const primaryDisplay = screen.getPrimaryDisplay();
    const area = primaryDisplay ? primaryDisplay.workArea : { x: 0, y: 0, width: 1440, height: 900 };
    this.expanded = false;
    const { width, height } = this.dimensions();
    let startX = Math.max(area.x, area.x + area.width - width - 20);
    let startY = Math.max(area.y, area.y + area.height - height - 30);

    // Retrieve persisted drag position
    try {
      const row = this.storage.raw.prepare("SELECT value FROM scout_preferences WHERE key='scout_position'").get() as { value: string } | undefined;
      if (row?.value) {
        const saved = JSON.parse(row.value) as ScoutPosition;
        const displays = screen.getAllDisplays();
        const clamped = clampScoutPositionToDisplay(saved, displays, width, height);
        startX = clamped.position.x;
        startY = clamped.position.y;
      }
    } catch {}

    this.window = new BrowserWindow({
      width,
      height,
      x: startX,
      y: startY,
      frame: false,
      transparent: true,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        session: BrowserWindow.getAllWindows()[0]?.webContents.session,
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    this.window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
    const win = this.window;
    if (process.platform === 'win32') {
      const presence = spawn(voicePath(), ['presence'], { windowsHide: true });
      presence.on('error', () => { /* Optional if Windows speech components are absent. */ });
      let hidden = false;
      presence.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        if (win.isDestroyed()) return;
        hidden = chunk.trim().endsWith('hide');
        if (hidden) win.hide();
        else if (!win.webContents.isLoading()) win.showInactive();
      });
      win.on('show', () => { if (hidden) win.hide(); });
      win.once('closed', () => presence.kill());
    }
    this.window.on('closed', () => {
      this.window = null;
    });

    // Persist position when moved/dragged
    this.window.on('moved', () => {
      if (this.expanded) return;
      if (!this.window || this.window.isDestroyed()) return;
      const [currentX = 0, currentY = 0] = this.window.getPosition();
      const currentDisplay = screen.getDisplayNearestPoint({ x: currentX, y: currentY });
      const relativeX = currentDisplay.workArea.width > 0 ? (currentX - currentDisplay.workArea.x) / currentDisplay.workArea.width : 0;
      const relativeY = currentDisplay.workArea.height > 0 ? (currentY - currentDisplay.workArea.y) / currentDisplay.workArea.height : 0;
      this.savePosition({
        x: currentX,
        y: currentY,
        displayId: currentDisplay.id,
        relativeX,
        relativeY
      });
    });

    if (process.env.ELECTRON_RENDERER_URL) {
      void this.window.loadURL(`${process.env.ELECTRON_RENDERER_URL}/companion.html`);
    } else {
      void this.window.loadFile(join(__dirname, '../renderer/companion.html'));
    }

    this.window.webContents.on('did-finish-load', () => {
      if (this.window && !this.window.isDestroyed()) {
        this.window.webContents.setZoomFactor(this.scale);
      }
    });

    this.window.once('ready-to-show', () => {
      if (this.window && !this.window.isDestroyed()) {
        this.window.webContents.send('companion:event', this.latestEvent);
        this.window.showInactive();
      }
    });

    this.window.webContents.on('render-process-gone', (_event, details) => {
      console.warn('[companion] Scout window process terminated:', details.reason);
      if (details.reason !== 'clean-exit') {
        win.destroy();
        this.window = null;
        setTimeout(() => {
          try {
            const config = this.storage.raw.prepare("SELECT value FROM user_settings WHERE key='showCompanion'").get() as { value: string } | undefined;
            if (config?.value && JSON.parse(config.value) === true) {
              this.open();
            }
          } catch {}
        }, 1500);
      }
    });

    // Multi-monitor change listeners: clamp to visible bounds if display disconnected (attached once)
    this.ensureDisplayListeners();
  }

  private ensureDisplayListeners() {
    if (this.displayListenersAttached) return;
    if (typeof screen !== 'undefined' && typeof screen.on === 'function') {
      this.displayListenersAttached = true;
      screen.on('display-metrics-changed', () => this.restorePositionOnDisplayChange());
      screen.on('display-removed', () => this.restorePositionOnDisplayChange());
    }
  }

  savePosition(pos: ScoutPosition): ScoutPosition {
    try {
      this.storage.raw.prepare(
        "INSERT INTO scout_preferences(key, value) VALUES('scout_position', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
      ).run(JSON.stringify(pos));
    } catch {}
    return pos;
  }

  getPlacementStatus(): {
    position: ScoutPosition;
    displays: { id: number; bounds: { x: number; y: number; width: number; height: number }; isPrimary: boolean }[];
    clamped: boolean;
    warning?: string;
  } {
    let savedPos: ScoutPosition = { x: 100, y: 100, relativeX: 0.85, relativeY: 0.85 };
    try {
      const row = this.storage.raw.prepare("SELECT value FROM scout_preferences WHERE key='scout_position'").get() as { value: string } | undefined;
      if (row?.value) savedPos = JSON.parse(row.value) as ScoutPosition;
    } catch {}

    const { width, height } = this.dimensions();
    const allDisplays = typeof screen !== 'undefined' && screen.getAllDisplays ? screen.getAllDisplays() : [];
    const primaryId = typeof screen !== 'undefined' && screen.getPrimaryDisplay ? screen.getPrimaryDisplay().id : (allDisplays[0]?.id ?? 1);

    const displays = allDisplays.map(d => ({
      id: d.id,
      bounds: d.bounds,
      isPrimary: d.id === primaryId
    }));

    const check = clampScoutPositionToDisplay(savedPos, allDisplays, width, height);
    return {
      position: check.position,
      displays,
      clamped: check.isClamped,
      warning: check.errorNote
    };
  }

  restorePositionOnDisplayChange() {
    if (!this.window || this.window.isDestroyed()) return;
    const { width, height } = this.dimensions();
    const [curX = 0, curY = 0] = this.window.getPosition();
    const displays = screen.getAllDisplays();
    const currentDisplay = screen.getDisplayNearestPoint({ x: curX, y: curY });
    const clamped = clampScoutPositionToDisplay({ x: curX, y: curY, displayId: currentDisplay?.id }, displays, width, height);
    if (clamped.isClamped) {
      this.window.setPosition(clamped.position.x, clamped.position.y);
      this.savePosition(clamped.position);
    }
  }

  close() {
    if (this.window && !this.window.isDestroyed()) {
      this.window.close();
    }
    this.window = null;
  }

  mute(minutes = 60) {
    const safeMinutes = Math.max(1, Math.min(1440, Math.floor(minutes)));
    this.mutedUntil = Date.now() + safeMinutes * 60_000;
  }

  unmute() {
    this.mutedUntil = 0;
  }

  isMuted(nowMs = Date.now()): boolean {
    return nowMs < this.mutedUntil;
  }

  triggerGesture(gesture: ScoutGesture) {
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send('companion:gesture', gesture);
    }
  }

  setScale(percent: number) {
    const next = Math.max(70, Math.min(160, Math.floor(percent))) / 100;
    this.scale = next;
    this.expand(this.expanded);
  }

  setWorkspaceMode(mode: WorkspaceScoutMode) {
    this.workspaceMode = mode;
    this.workspaceModeSet = true;
  }

  clearWorkspaceMode() {
    this.workspaceMode = 'quiet';
    this.workspaceModeSet = false;
  }

  getLatestEvent(): CompanionEvent {
    return this.latestEvent;
  }

  getState() {
    return {
      isOpen: this.isOpen(),
      isMuted: this.isMuted(),
      mutedUntil: this.mutedUntil > 0 ? this.mutedUntil : null,
      scale: this.scale,
      workspaceMode: this.workspaceMode,
      latestEvent: this.latestEvent
    };
  }

  emitAuthored(eventKey: ScoutEventKey, details: Partial<CompanionEvent> = {}) {
    let profile: UserProfile | null = null;
    try {
      profile = this.getProfile();
    } catch {
      profile = null;
    }
    const style = profile?.communicationStyle ?? 'supportive';
    const dialogue = getScoutDialogue(eventKey, style, details.title);
    const kind = eventKey === 'focus_start' ? 'focus'
      : eventKey === 'focus_paused' ? 'idle'
      : eventKey === 'focus_complete' ? 'complete'
      : eventKey === 'break_start' ? 'break'
      : eventKey === 'break_complete' ? 'welcome'
      : eventKey === 'distraction' ? 'distraction'
      : eventKey === 'recovery' ? 'recovery'
      : eventKey === 'task_complete' ? 'task_complete'
      : eventKey === 'milestone' ? 'milestone'
      : eventKey === 'daily_wrapup' ? 'wrapup'
      : eventKey === 'planning' ? 'planning'
      : 'welcome';

    this.emit(kind, dialogue.message, {
      title: dialogue.title,
      mood: dialogue.mood,
      choices: dialogue.choices,
      ...details
    });
  }

  emit(
    kind: CompanionEvent['kind'],
    message: string,
    details: Partial<Pick<CompanionEvent, 'appName' | 'canRecover' | 'mood' | 'title' | 'choices'>> = {}
  ) {
    const createdAt = new Date().toISOString();
    const eventDate = new Date(createdAt);
    const nowMs = eventDate.getTime();

    // 1. If companion is muted by user, suppress unprompted messages
    const isUnprompted = kind === 'distraction' || kind === 'idle' || kind === 'productive';
    if (this.isMuted(nowMs) && isUnprompted) {
      return;
    }

    let profile: UserProfile | null = null;
    try {
      profile = this.getProfile();
    } catch {
      profile = null;
    }

    // 2. Scout NEVER interrupts an active focus session with unnecessary ambient conversation!
    const activeFocus = this.focusProvider?.();
    if (activeFocus?.status === 'running') {
      const isAmbientChat = kind === 'idle' || kind === 'productive' || kind === 'welcome';
      if (isAmbientChat) {
        return;
      }
    }

    // 3. Quiet hours are authoritative for unprompted Scout prompts
    if (isUnprompted && profile) {
      if (isWithinQuietHours(eventDate, profile.quietStartTime, profile.quietEndTime, profile.timezone)) {
        return;
      }
    }

    // 4. Ambient reactions respect user-selected working days, hours, quiet hours and interaction frequency
    const ambient = kind === 'productive' || kind === 'idle';
    if (ambient && !this.ambientInteractionsAllowed(eventDate, profile)) {
      return;
    }

    // 5. Quiet workspace mode suppresses low-priority reactions without suppressing accountability or celebrations
    if (this.workspaceModeSet && this.workspaceMode === 'quiet' && ambient) {
      return;
    }

    const mood = resolveScoutExpression(kind, details.mood);
    const event: CompanionEvent = {
      kind,
      message: this.applyPersonality(kind, message),
      createdAt,
      workspaceMode: this.workspaceMode,
      mood,
      title: details.title,
      choices: details.choices,
      appName: details.appName,
      canRecover: details.canRecover
    };

    try {
      this.storage.raw.prepare('INSERT INTO companion_events (id, kind, message, created_at) VALUES (?, ?, ?, ?)')
        .run(randomUUID(), kind, message, event.createdAt);
    } catch {
      /* ignore logging error in ephemeral harness */
    }

    this.latestEvent = event;
    this.broadcast(event);
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send('companion:event', event);
    }
  }

  private applyPersonality(kind: CompanionEvent['kind'], message: string): string {
    try {
      let style: ScoutPersonality = 'supportive';
      try {
        const profile = this.getProfile();
        if (profile?.communicationStyle && ['supportive', 'curious', 'playful', 'cheeky'].includes(profile.communicationStyle)) {
          style = profile.communicationStyle as ScoutPersonality;
        }
      } catch { /* fallback */ }

      const row = this.storage.raw.prepare("SELECT value FROM scout_preferences WHERE key='personality'").get() as { value: string } | undefined;
      if (row) {
        const saved = JSON.parse(row.value) as string;
        if (['supportive', 'curious', 'playful', 'cheeky'].includes(saved)) {
          style = saved as ScoutPersonality;
        }
      }

      return applyScoutPersonality(style, kind, message);
    } catch { /* safe */ }
    return message;
  }

  private ambientInteractionsAllowed(now: Date, existingProfile?: UserProfile | null): boolean {
    let profile: UserProfile;
    try {
      profile = existingProfile ?? this.getProfile();
    } catch {
      return true;
    }
    if (profile.interactionFrequency === 'low' || profile.interactionFrequency === 'minimal') {
      return false;
    }

    if (!isWithinWorkHours(now, profile.workingDays, profile.workStartTime, profile.workEndTime, profile.timezone)) {
      return false;
    }
    if (isWithinQuietHours(now, profile.quietStartTime, profile.quietEndTime, profile.timezone)) {
      return false;
    }
    return true;
  }
}
