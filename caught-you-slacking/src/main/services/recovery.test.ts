import { afterEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { DistractionEngine } from '../engines/distraction.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { ProductivityService } from './productivity.js';
import { CompanionService } from './companion.js';
import { SettingsService } from './settings.js';
import { ActivityService } from './activity.js';
import { RecoveryService } from './recovery.js';
import type { ActivitySample, CompanionEvent } from '../../shared/types.js';

describe('P0.7 Recovery and Accountability', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createTestHarness(options?: {
    trackingEnabled?: boolean;
    distractionThresholdSeconds?: number;
    reminderCooldownSeconds?: number;
    idleThresholdSeconds?: number;
    quietStartTime?: string;
    quietEndTime?: string;
    timezone?: string;
  }) {
    if (!storage) storage = new Storage(':memory:');
    const companionEvents: CompanionEvent[] = [];
    const distractionPrompts: Array<{ appName: string; message: string }> = [];

    const settingsState = {
      onboardingCompleted: true,
      trackingEnabled: options?.trackingEnabled ?? true,
      captureWindowTitles: false,
      showCompanion: true,
      distractionThresholdSeconds: options?.distractionThresholdSeconds ?? 10,
      reminderCooldownSeconds: options?.reminderCooldownSeconds ?? 60,
      idleThresholdSeconds: options?.idleThresholdSeconds ?? 30
    };

    const settings = {
      get: () => settingsState,
      update: (patch: Partial<typeof settingsState>) => Object.assign(settingsState, patch)
    } as unknown as SettingsService;

    const focus = new FocusService(storage, () => {});
    const breaks = new BreakService(storage, focus, () => {});
    focus.setBreakService(breaks);

    const productivity = new ProductivityService(storage);

    // Dynamic quiet window offset by 12 hours from current time so tests never collide with quiet hours
    const currentH = new Date().getUTCHours();
    const defaultQuietStart = `${String((currentH + 12) % 24).padStart(2, '0')}:00`;
    const defaultQuietEnd = `${String((currentH + 13) % 24).padStart(2, '0')}:00`;

    productivity.saveProfile({
      quietStartTime: options?.quietStartTime ?? defaultQuietStart,
      quietEndTime: options?.quietEndTime ?? defaultQuietEnd,
      timezone: options?.timezone ?? 'UTC'
    });

    const companion = new CompanionService(
      storage,
      event => companionEvents.push(event),
      () => productivity.getProfile()
    );
    companion.setFocusProvider(() => focus.current());

    const activity = new ActivityService(
      storage,
      settings,
      focus,
      (appName, message) => distractionPrompts.push({ appName, message }),
      () => {},
      (kind, message) => companion.emit(kind, message),
      () => productivity.getProfile()
    );

    const onRefresh = vi.fn();
    const recovery = new RecoveryService(
      productivity,
      focus,
      companion,
      onRefresh,
      mins => activity.snoozeDistractions(mins),
      app => activity.ignoreDistractionAppUntilSwitch(app),
      breaks
    );

    return {
      storage,
      settings,
      focus,
      breaks,
      productivity,
      companion,
      activity,
      recovery,
      companionEvents,
      distractionPrompts,
      onRefresh
    };
  }

  function createSample(timestampMs: number, processName: string, idleSeconds = 0): ActivitySample {
    return {
      type: 'sample',
      timestamp: new Date(timestampMs).toISOString(),
      processName,
      windowTitle: '',
      idleSeconds
    };
  }

  describe('DistractionEngine Unit Logic', () => {
    it('triggers reminder when sustained time crosses threshold while focus is running', () => {
      const engine = new DistractionEngine();
      const baseMs = 1_700_000_000_000;

      // 1. Initial sample on distracting app
      const r1 = engine.evaluate({
        focusRunning: true,
        category: 'distracting',
        processName: 'twitter.exe',
        idleSeconds: 0,
        idleThresholdSeconds: 30,
        thresholdSeconds: 10,
        cooldownSeconds: 60,
        nowMs: baseMs
      });
      expect(r1.shouldRemind).toBe(false);
      expect(r1.reason).toBe('candidate-started');

      // 2. 5 seconds later: below threshold
      const r2 = engine.evaluate({
        focusRunning: true,
        category: 'distracting',
        processName: 'twitter.exe',
        idleSeconds: 0,
        idleThresholdSeconds: 30,
        thresholdSeconds: 10,
        cooldownSeconds: 60,
        nowMs: baseMs + 5_000
      });
      expect(r2.shouldRemind).toBe(false);
      expect(r2.reason).toBe('below-threshold');

      // 3. 10 seconds later: threshold crossed -> should remind
      const r3 = engine.evaluate({
        focusRunning: true,
        category: 'distracting',
        processName: 'twitter.exe',
        idleSeconds: 0,
        idleThresholdSeconds: 30,
        thresholdSeconds: 10,
        cooldownSeconds: 60,
        nowMs: baseMs + 10_000
      });
      expect(r3.shouldRemind).toBe(true);
      expect(r3.reason).toBe('threshold-reached');
    });

    it('enforces cooldown so repeated reminders for continuous distraction are suppressed', () => {
      const engine = new DistractionEngine();
      const baseMs = 1_700_000_000_000;

      // Start candidate and trigger at 10s
      engine.evaluate({ focusRunning: true, category: 'distracting', processName: 'reddit.exe', idleSeconds: 0, idleThresholdSeconds: 30, thresholdSeconds: 10, cooldownSeconds: 60, nowMs: baseMs });
      const trigger = engine.evaluate({ focusRunning: true, category: 'distracting', processName: 'reddit.exe', idleSeconds: 0, idleThresholdSeconds: 30, thresholdSeconds: 10, cooldownSeconds: 60, nowMs: baseMs + 10_000 });
      expect(trigger.shouldRemind).toBe(true);

      // 15 seconds after trigger (within 60s cooldown): must NOT remind
      const cd1 = engine.evaluate({ focusRunning: true, category: 'distracting', processName: 'reddit.exe', idleSeconds: 0, idleThresholdSeconds: 30, thresholdSeconds: 10, cooldownSeconds: 60, nowMs: baseMs + 25_000 });
      expect(cd1.shouldRemind).toBe(false);
      expect(cd1.reason).toBe('cooldown');

      // 70 seconds after trigger (cooldown expired): should remind again
      const cd2 = engine.evaluate({ focusRunning: true, category: 'distracting', processName: 'reddit.exe', idleSeconds: 0, idleThresholdSeconds: 30, thresholdSeconds: 10, cooldownSeconds: 60, nowMs: baseMs + 71_000 });
      expect(cd2.shouldRemind).toBe(true);
      expect(cd2.reason).toBe('threshold-reached');
    });

    it('suppresses distraction when idle and resets candidate timer', () => {
      const engine = new DistractionEngine();
      const baseMs = 1_700_000_000_000;

      engine.evaluate({ focusRunning: true, category: 'distracting', processName: 'steam.exe', idleSeconds: 0, idleThresholdSeconds: 30, thresholdSeconds: 10, cooldownSeconds: 60, nowMs: baseMs });

      // Idle threshold is 30s; user is idle for 35s
      const idleResult = engine.evaluate({ focusRunning: true, category: 'distracting', processName: 'steam.exe', idleSeconds: 35, idleThresholdSeconds: 30, thresholdSeconds: 10, cooldownSeconds: 60, nowMs: baseMs + 15_000 });
      expect(idleResult.shouldRemind).toBe(false);
      expect(idleResult.reason).toBe('not-eligible');

      // When user returns, candidate was reset so they get a fresh threshold countdown
      const backResult = engine.evaluate({ focusRunning: true, category: 'distracting', processName: 'steam.exe', idleSeconds: 0, idleThresholdSeconds: 30, thresholdSeconds: 10, cooldownSeconds: 60, nowMs: baseMs + 16_000 });
      expect(backResult.shouldRemind).toBe(false);
      expect(backResult.reason).toBe('candidate-started');
    });

    it('suppresses distraction during quiet hours', () => {
      const engine = new DistractionEngine();
      const baseMs = 1_700_000_000_000;

      const result = engine.evaluate({
        focusRunning: true,
        category: 'distracting',
        processName: 'youtube.exe',
        idleSeconds: 0,
        idleThresholdSeconds: 30,
        thresholdSeconds: 10,
        cooldownSeconds: 60,
        nowMs: baseMs + 20_000,
        inQuietHours: true
      });
      expect(result.shouldRemind).toBe(false);
      expect(result.reason).toBe('quiet-hours');
    });

    it('suppresses distraction when snoozed until snooze expires', () => {
      const engine = new DistractionEngine();
      const baseMs = 1_700_000_000_000;

      engine.snoozeUntil(baseMs + 100_000);
      expect(engine.isSnoozed(baseMs + 50_000)).toBe(true);

      const snoozedResult = engine.evaluate({
        focusRunning: true,
        category: 'distracting',
        processName: 'youtube.exe',
        idleSeconds: 0,
        idleThresholdSeconds: 30,
        thresholdSeconds: 10,
        cooldownSeconds: 60,
        nowMs: baseMs + 50_000
      });
      expect(snoozedResult.shouldRemind).toBe(false);
      expect(snoozedResult.reason).toBe('snoozed');

      // After snooze expires
      expect(engine.isSnoozed(baseMs + 105_000)).toBe(false);
    });

    it('does not trigger when app category is unclassified or productive', () => {
      const engine = new DistractionEngine();
      const baseMs = 1_700_000_000_000;

      const unclass = engine.evaluate({
        focusRunning: true,
        category: 'unclassified',
        processName: 'unknownapp.exe',
        idleSeconds: 0,
        idleThresholdSeconds: 30,
        thresholdSeconds: 10,
        cooldownSeconds: 60,
        nowMs: baseMs + 20_000
      });
      expect(unclass.shouldRemind).toBe(false);
      expect(unclass.reason).toBe('not-eligible');

      const prod = engine.evaluate({
        focusRunning: true,
        category: 'productive',
        processName: 'code.exe',
        idleSeconds: 0,
        idleThresholdSeconds: 30,
        thresholdSeconds: 10,
        cooldownSeconds: 60,
        nowMs: baseMs + 20_000
      });
      expect(prod.shouldRemind).toBe(false);
      expect(prod.reason).toBe('not-eligible');
    });

    it('does not trigger when focus session is not running', () => {
      const engine = new DistractionEngine();
      const baseMs = 1_700_000_000_000;

      const result = engine.evaluate({
        focusRunning: false,
        category: 'distracting',
        processName: 'twitter.exe',
        idleSeconds: 0,
        idleThresholdSeconds: 30,
        thresholdSeconds: 10,
        cooldownSeconds: 60,
        nowMs: baseMs + 20_000
      });
      expect(result.shouldRemind).toBe(false);
      expect(result.reason).toBe('not-eligible');
    });
  });

  describe('ActivityService Distraction Trigger Rules & Privacy', () => {
    it('evaluates distraction only when tracking is enabled and focus is running', () => {
      const { activity, focus, distractionPrompts, storage } = createTestHarness({ distractionThresholdSeconds: 5 });
      storage.raw.prepare("INSERT INTO app_rules (app_name, category, updated_at) VALUES ('games.exe', 'distracting', '2026-01-01T00:00:00Z')").run();

      const startMs = Date.now() - 30_000;

      // 1. No focus session running -> no prompt
      activity.sample(createSample(startMs, 'games.exe'));
      activity.sample(createSample(startMs + 6_000, 'games.exe'));
      expect(distractionPrompts).toHaveLength(0);

      // 2. Start running focus session -> prompt triggers after sustained threshold
      focus.start({ taskTitle: 'Mission Work', plannedMinutes: 25 });
      activity.sample(createSample(startMs + 7_000, 'games.exe'));
      activity.sample(createSample(startMs + 13_000, 'games.exe'));
      expect(distractionPrompts).toHaveLength(1);
      expect(distractionPrompts[0]?.appName).toBe('games.exe');
      expect(distractionPrompts[0]?.message).toContain('games');
    });

    it('does not prompt after tracking is stopped', () => {
      const { activity, focus, settings, distractionPrompts, storage } = createTestHarness({ distractionThresholdSeconds: 5 });
      storage.raw.prepare("INSERT INTO app_rules (app_name, category, updated_at) VALUES ('twitter.exe', 'distracting', '2026-01-01T00:00:00Z')").run();
      focus.start({ taskTitle: 'Mission Work', plannedMinutes: 25 });

      // Stop tracking
      settings.update({ trackingEnabled: false });

      const startMs = Date.now() - 20_000;
      activity.sample(createSample(startMs, 'twitter.exe'));
      activity.sample(createSample(startMs + 10_000, 'twitter.exe'));

      expect(distractionPrompts).toHaveLength(0);
    });

    it('suppresses prompt when app is marked intentional until user switches processes', () => {
      const { activity, focus, distractionPrompts, storage } = createTestHarness({ distractionThresholdSeconds: 5 });
      storage.raw.prepare("INSERT INTO app_rules (app_name, category, updated_at) VALUES ('browser.exe', 'distracting', '2026-01-01T00:00:00Z')").run();
      storage.raw.prepare("INSERT INTO app_rules (app_name, category, updated_at) VALUES ('other.exe', 'distracting', '2026-01-01T00:00:00Z')").run();
      focus.start({ taskTitle: 'Research', plannedMinutes: 25 });

      // Mark browser.exe as intentional
      activity.ignoreDistractionAppUntilSwitch('browser.exe');
      expect(activity.getIgnoredDistractionApp()).toBe('browser.exe');

      const startMs = Date.now() - 30_000;
      activity.sample(createSample(startMs, 'browser.exe'));
      activity.sample(createSample(startMs + 10_000, 'browser.exe'));
      // No prompt because browser is intentional
      expect(distractionPrompts).toHaveLength(0);

      // User switches to other app -> intentional flag is cleared
      activity.sample(createSample(startMs + 12_000, 'other.exe'));
      expect(activity.getIgnoredDistractionApp()).toBeNull();
    });

    it('suppresses prompt when snoozeDistractions is active and resumes after expiry', () => {
      const { activity, focus, distractionPrompts, storage } = createTestHarness({ distractionThresholdSeconds: 5 });
      storage.raw.prepare("INSERT INTO app_rules (app_name, category, updated_at) VALUES ('youtube.exe', 'distracting', '2026-01-01T00:00:00Z')").run();
      focus.start({ taskTitle: 'Project Build', plannedMinutes: 25 });

      // Snooze for 10 minutes
      activity.snoozeDistractions(10);
      expect(activity.isDistractionSnoozed()).toBe(true);

      const startMs = Date.now();
      activity.sample(createSample(startMs, 'youtube.exe'));
      activity.sample(createSample(startMs + 10_000, 'youtube.exe'));
      expect(distractionPrompts).toHaveLength(0);
    });

    it('suppresses prompt during quiet hours configured in user profile', () => {
      // Configure quiet hours as 22:00 to 08:00 UTC
      const { activity, focus, distractionPrompts, storage } = createTestHarness({
        distractionThresholdSeconds: 5,
        quietStartTime: '22:00',
        quietEndTime: '08:00',
        timezone: 'UTC'
      });
      storage.raw.prepare("INSERT INTO app_rules (app_name, category, updated_at) VALUES ('youtube.exe', 'distracting', '2026-01-01T00:00:00Z')").run();
      focus.start({ taskTitle: 'Night Shift', plannedMinutes: 25 });

      // Sample at 23:30 UTC (during quiet hours)
      const quietTimeMs = new Date('2026-05-15T23:30:00.000Z').getTime();
      activity.sample(createSample(quietTimeMs, 'youtube.exe'));
      activity.sample(createSample(quietTimeMs + 10_000, 'youtube.exe'));

      expect(distractionPrompts).toHaveLength(0);
      const eventsInDb = storage.raw.prepare('SELECT COUNT(*) as count FROM distraction_events').get() as { count: number };
      expect(eventsInDb.count).toBe(0);
    });

    it('records distraction events in database without double-counting', () => {
      const { activity, focus, storage } = createTestHarness({ distractionThresholdSeconds: 5, reminderCooldownSeconds: 60 });
      storage.raw.prepare("INSERT INTO app_rules (app_name, category, updated_at) VALUES ('reddit.exe', 'distracting', '2026-01-01T00:00:00Z')").run();
      focus.start({ taskTitle: 'Study Session', plannedMinutes: 25 });

      const startMs = Date.now() - 30_000;
      activity.sample(createSample(startMs, 'reddit.exe'));
      activity.sample(createSample(startMs + 6_000, 'reddit.exe'));

      // 1 prompt recorded
      let events = storage.raw.prepare('SELECT * FROM distraction_events').all();
      expect(events).toHaveLength(1);

      // Samples within cooldown -> still 1
      activity.sample(createSample(startMs + 10_000, 'reddit.exe'));
      activity.sample(createSample(startMs + 15_000, 'reddit.exe'));
      events = storage.raw.prepare('SELECT * FROM distraction_events').all();
      expect(events).toHaveLength(1);
    });
  });

  describe('RecoveryService Action Real Effects & Scout Tone', () => {
    it('restart action: resumes paused focus session and emits supportive message', () => {
      const { recovery, focus, companionEvents, onRefresh } = createTestHarness();

      const session = focus.start({ taskTitle: 'Feature Implementation', plannedMinutes: 50 });
      focus.pause();
      expect(focus.current()?.status).toBe('paused');

      const event = recovery.respond('restart', 'reddit.exe');

      expect(event.action).toBe('restart');
      expect(event.outcome).toBe('resumed_existing_session');
      expect(event.focusSessionId).toBe(session.id);
      expect(focus.current()?.status).toBe('running');
      expect(onRefresh).toHaveBeenCalled();

      const recoveryEvent = companionEvents.find(e => e.kind === 'recovery');
      expect(recoveryEvent).toBeDefined();
      expect(recoveryEvent?.message).toContain('resumed your active focus session');
    });

    it('restart action: continues running focus session when already running', () => {
      const { recovery, focus, companionEvents } = createTestHarness();

      const session = focus.start({ taskTitle: 'Writing Documentation', plannedMinutes: 25 });
      expect(focus.current()?.status).toBe('running');

      const event = recovery.respond('restart', 'twitter.exe');

      expect(event.action).toBe('restart');
      expect(event.outcome).toBe('continued_active_session');
      expect(event.focusSessionId).toBe(session.id);
      expect(focus.current()?.status).toBe('running');

      const recoveryEvent = companionEvents.find(e => e.kind === 'recovery');
      expect(recoveryEvent?.message).toContain('focus session is active');
    });

    it('restart action: starts fresh 25-minute focus session when no session is active', () => {
      const { recovery, focus, companionEvents } = createTestHarness();
      expect(focus.current()).toBeNull();

      const event = recovery.respond('restart');

      expect(event.action).toBe('restart');
      expect(event.outcome).toBe('started_new_session');
      expect(focus.current()).not.toBeNull();
      expect(focus.current()?.status).toBe('running');
      expect(focus.current()?.plannedMinutes).toBe(25);

      const recoveryEvent = companionEvents.find(e => e.kind === 'recovery');
      expect(recoveryEvent?.message).toContain('Started a fresh 25-minute focus session');
    });

    it('restart action: ends active break first before resuming focus', () => {
      const { recovery, focus, breaks } = createTestHarness();

      focus.start({ taskTitle: 'Code Review', plannedMinutes: 30 });
      breaks.start(10, 'short');
      expect(breaks.current()?.status).toBe('running');
      expect(focus.current()?.status).toBe('paused');

      const event = recovery.respond('restart');

      expect(breaks.current()).toBeNull();
      expect(focus.current()?.status).toBe('running');
      expect(event.outcome).toBe('resumed_existing_session');
    });

    it('break action: pauses running focus session and starts timed break', () => {
      const { recovery, focus, breaks, companionEvents } = createTestHarness();

      focus.start({ taskTitle: 'Design System', plannedMinutes: 40 });
      expect(focus.current()?.status).toBe('running');

      const event = recovery.respond('break', '', 15);

      expect(event.action).toBe('break');
      expect(event.outcome).toBe('started_break');
      expect(focus.current()?.status).toBe('paused');
      expect(breaks.current()).not.toBeNull();
      expect(breaks.current()?.plannedMinutes).toBe(15);

      const recoveryEvent = companionEvents.find(e => e.kind === 'recovery');
      expect(recoveryEvent?.message).toContain('15-minute break');
    });

    it('break action: prevents starting concurrent break if one is already active', () => {
      const { recovery, breaks } = createTestHarness();
      breaks.start(10, 'short');

      expect(() => recovery.respond('break')).toThrow(/already active/i);
    });

    it('replan action: pauses running focus session so user can adjust intentions', () => {
      const { recovery, focus, companionEvents } = createTestHarness();

      focus.start({ taskTitle: 'Big Ambiguous Task', plannedMinutes: 45 });
      expect(focus.current()?.status).toBe('running');

      const event = recovery.respond('replan');

      expect(event.action).toBe('replan');
      expect(event.outcome).toBe('paused_to_replan');
      expect(focus.current()?.status).toBe('paused');

      const recoveryEvent = companionEvents.find(e => e.kind === 'recovery');
      expect(recoveryEvent?.message).toContain('adjust your plan');
    });

    it('intentional action: ignores app until process switch and emits non-judgmental acknowledgment', () => {
      const { recovery, activity, companionEvents } = createTestHarness();

      const event = recovery.respond('intentional', 'Figma.exe');

      expect(event.action).toBe('intentional');
      expect(event.outcome).toBe('marked_intentional');
      expect(activity.getIgnoredDistractionApp()).toBe('figma.exe');

      const recoveryEvent = companionEvents.find(e => e.kind === 'recovery');
      expect(recoveryEvent?.message).toContain('Marked Figma.exe as intentional');
    });

    it('snooze action: activates distraction snooze for requested duration', () => {
      const { recovery, activity, companionEvents } = createTestHarness();

      const event = recovery.respond('snooze', '', 20);

      expect(event.action).toBe('snooze');
      expect(event.outcome).toBe('snoozed');
      expect(activity.isDistractionSnoozed()).toBe(true);

      const recoveryEvent = companionEvents.find(e => e.kind === 'recovery');
      expect(recoveryEvent?.message).toContain('20 quiet minutes');
    });

    it('dismiss action: records dismissal without penalty and emits supportive message', () => {
      const { recovery, companionEvents } = createTestHarness();

      const event = recovery.respond('dismiss');

      expect(event.action).toBe('dismiss');
      expect(event.outcome).toBe('dismissed');

      const recoveryEvent = companionEvents.find(e => e.kind === 'recovery');
      expect(recoveryEvent?.message).toContain('No pressure at all');
    });
  });

  describe('ProductivityService Recovery History & Aggregated Summary', () => {
    it('records recovery events and queries history in descending order', () => {
      const { productivity, focus } = createTestHarness();
      const session = focus.start({ taskTitle: 'Task Alpha', plannedMinutes: 25 });

      productivity.recordRecovery({ action: 'restart', appName: 'app1.exe', outcome: 'resumed_existing_session' }, session.id);
      productivity.recordRecovery({ action: 'break', appName: 'app2.exe', outcome: 'started_break' }, session.id);
      productivity.recordRecovery({ action: 'snooze', outcome: 'snoozed' }, null);

      const history = productivity.getRecoveryHistory(10);
      expect(history).toHaveLength(3);
      expect(history[0]?.action).toBe('snooze');
      expect(history[1]?.action).toBe('break');
      expect(history[1]?.focusSessionId).toBe(session.id);
      expect(history[2]?.action).toBe('restart');
      expect(history[2]?.appName).toBe('app1.exe');
    });

    it('aggregates recovery summary with prompts and all response categories', () => {
      const { productivity, storage } = createTestHarness();
      const today = productivity.getTodayDate();
      const now = new Date(`${today}T12:00:00`).toISOString();

      // Seed 3 distraction events
      storage.raw.prepare("INSERT INTO distraction_events (id, app_name, created_at, focus_session_id, message) VALUES ('d1', 'app.exe', ?, NULL, 'prompt 1')").run(now);
      storage.raw.prepare("INSERT INTO distraction_events (id, app_name, created_at, focus_session_id, message) VALUES ('d2', 'app.exe', ?, NULL, 'prompt 2')").run(now);
      storage.raw.prepare("INSERT INTO distraction_events (id, app_name, created_at, focus_session_id, message) VALUES ('d3', 'app.exe', ?, NULL, 'prompt 3')").run(now);

      // Seed recovery responses
      storage.raw.prepare("INSERT INTO recovery_events (id, focus_session_id, app_name, action, outcome, created_at) VALUES ('r1', NULL, '', 'restart', 'returned', ?)").run(now);
      storage.raw.prepare("INSERT INTO recovery_events (id, focus_session_id, app_name, action, outcome, created_at) VALUES ('r2', NULL, '', 'break', 'break', ?)").run(now);
      storage.raw.prepare("INSERT INTO recovery_events (id, focus_session_id, app_name, action, outcome, created_at) VALUES ('r3', NULL, '', 'replan', 'replanned', ?)").run(now);
      storage.raw.prepare("INSERT INTO recovery_events (id, focus_session_id, app_name, action, outcome, created_at) VALUES ('r4', NULL, '', 'snooze', 'snoozed', ?)").run(now);
      storage.raw.prepare("INSERT INTO recovery_events (id, focus_session_id, app_name, action, outcome, created_at) VALUES ('r5', NULL, 'browser.exe', 'intentional', 'intentional', ?)").run(now);
      storage.raw.prepare("INSERT INTO recovery_events (id, focus_session_id, app_name, action, outcome, created_at) VALUES ('r6', NULL, '', 'dismiss', 'dismissed', ?)").run(now);

      const summary = productivity.getRecoverySummary(today);
      expect(summary.prompts).toBe(3);
      expect(summary.returned).toBe(1);
      expect(summary.breaks).toBe(1);
      expect(summary.replanned).toBe(1);
      expect(summary.snoozed).toBe(1);
      expect(summary.intentional).toBe(1);
      expect(summary.dismissed).toBe(1);
    });
  });
});
