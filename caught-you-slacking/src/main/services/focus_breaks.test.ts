import { afterEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { ProductivityService } from './productivity.js';

describe('P0.5 Focus and Break Engine', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createServices() {
    if (!storage) storage = new Storage(':memory:');
    const focusEvents: Array<{ kind: string; message: string }> = [];
    const breakEvents: Array<{ kind: string; message: string }> = [];
    const focus = new FocusService(storage, (kind, message) => {
      focusEvents.push({ kind, message });
    });
    const breaks = new BreakService(storage, focus, (kind, message) => {
      breakEvents.push({ kind, message });
    });
    focus.setBreakService(breaks);
    const productivity = new ProductivityService(storage);
    return { storage, focus, breaks, productivity, focusEvents, breakEvents };
  }

  describe('Focus Lifecycle & Task Linking', () => {
    it('creates an unlinked focus session with valid planned duration', () => {
      const { focus, focusEvents } = createServices();

      const session = focus.start({
        taskTitle: 'Deep Work on Spec',
        plannedMinutes: 50
      });

      expect(session.id).toBeDefined();
      expect(session.taskId).toBeNull();
      expect(session.taskTitle).toBe('Deep Work on Spec');
      expect(session.plannedMinutes).toBe(50);
      expect(session.accumulatedSeconds).toBe(0);
      expect(session.status).toBe('running');
      expect(focusEvents).toHaveLength(1);
      expect(focusEvents[0]?.kind).toBe('focus');
    });

    it('creates a linked focus session referencing a real task', () => {
      const { focus, productivity } = createServices();
      const task = productivity.createTask({ title: 'Implement Auth Service' });

      const session = focus.start({
        taskId: task.id,
        taskTitle: task.title,
        plannedMinutes: 40
      });

      expect(session.taskId).toBe(task.id);
      expect(session.taskTitle).toBe('Implement Auth Service');
    });

    it('validates planned duration range and rejects invalid parameters', () => {
      const { focus } = createServices();

      expect(() => {
        focus.start({ taskTitle: 'Test', plannedMinutes: 0 });
      }).toThrow(/between 1 and 240 minutes/i);

      expect(() => {
        focus.start({ taskTitle: 'Test', plannedMinutes: 241 });
      }).toThrow(/between 1 and 240 minutes/i);

      expect(() => {
        focus.start({ taskTitle: 'Test', plannedMinutes: 25.5 });
      }).toThrow(/between 1 and 240 minutes/i);

      expect(() => {
        focus.start({ taskTitle: '   ', plannedMinutes: 25 });
      }).toThrow(/Task title is required/i);
    });

    it('prevents concurrent active focus sessions', () => {
      const { focus } = createServices();

      focus.start({ taskTitle: 'First Session', plannedMinutes: 25 });

      expect(() => {
        focus.start({ taskTitle: 'Second Session', plannedMinutes: 30 });
      }).toThrow(/Finish or cancel your current focus session before starting another/i);

      // Even if first session is paused, starting another is blocked until the first is ended
      focus.pause();
      expect(() => {
        focus.start({ taskTitle: 'Second Session', plannedMinutes: 30 });
      }).toThrow(/Finish or cancel your current focus session before starting another/i);
    });

    it('handles start, pause, resume, early cancellation and completion', () => {
      const { focus, focusEvents } = createServices();

      const session = focus.start({ taskTitle: 'Code Review', plannedMinutes: 30 });
      expect(session.status).toBe('running');

      const paused = focus.pause();
      expect(paused.status).toBe('paused');
      expect(paused.resumedAt).toBeNull();

      // Pausing when already paused throws
      expect(() => focus.pause()).toThrow(/no running focus session/i);

      const resumed = focus.resume();
      expect(resumed.status).toBe('running');
      expect(resumed.resumedAt).toBeDefined();

      // Resuming when already running throws
      expect(() => focus.resume()).toThrow(/no paused focus session to resume/i);

      // Completing the session
      const completed = focus.end(true);
      expect(completed.status).toBe('completed');
      expect(completed.endedAt).toBeDefined();
      expect(focus.current()).toBeNull();
      expect(focusEvents.some(e => e.kind === 'complete')).toBe(true);

      // Ending when no session is active throws (prevents duplicate completion)
      expect(() => focus.end(true)).toThrow(/no active focus session/i);
    });

    it('allows cancelling a focus session early', () => {
      const { focus } = createServices();

      focus.start({ taskTitle: 'Abandoned Idea', plannedMinutes: 60 });
      const cancelled = focus.end(false);

      expect(cancelled.status).toBe('cancelled');
      expect(cancelled.endedAt).toBeDefined();
      expect(focus.current()).toBeNull();
    });
  });

  describe('Duration Tracking & Extension', () => {
    it('tracks planned duration separately from accumulated active seconds', () => {
      const { focus, storage } = createServices();

      const session = focus.start({ taskTitle: 'Refactor DB', plannedMinutes: 45 });
      expect(session.plannedMinutes).toBe(45);
      expect(session.accumulatedSeconds).toBe(0);

      // Simulate 120 seconds of active work by updating the DB row
      storage.raw.prepare('UPDATE focus_sessions SET accumulated_seconds=120 WHERE id=?').run(session.id);

      const current = focus.current();
      expect(current?.plannedMinutes).toBe(45);
      expect(current?.accumulatedSeconds).toBe(120);
    });

    it('supports extending planned duration within validated limits', () => {
      const { focus } = createServices();

      focus.start({ taskTitle: 'Long Sprint', plannedMinutes: 50 });

      // Extending by 15 minutes
      const extended = focus.extend(15);
      expect(extended.plannedMinutes).toBe(65);

      // Extending by 10 more
      const extendedAgain = focus.extend(10);
      expect(extendedAgain.plannedMinutes).toBe(75);

      // Rejects out of bounds extensions
      expect(() => focus.extend(2)).toThrow(/between 5 and 60 minutes/i);
      expect(() => focus.extend(65)).toThrow(/between 5 and 60 minutes/i);
      expect(() => focus.extend(10.5)).toThrow(/between 5 and 60 minutes/i);
    });

    it('allows extension while session is paused', () => {
      const { focus } = createServices();

      focus.start({ taskTitle: 'Paused Sprint', plannedMinutes: 25 });
      focus.pause();

      const extended = focus.extend(20);
      expect(extended.plannedMinutes).toBe(45);
      expect(extended.status).toBe('paused');
    });
  });

  describe('Timer Expiry & Idempotent Callbacks', () => {
    it('sends timer notification on expiry without silently completing session or task', () => {
      const { focus, focusEvents, storage, productivity } = createServices();
      const task = productivity.createTask({ title: 'Complete Essay' });

      const session = focus.start({
        taskId: task.id,
        taskTitle: task.title,
        plannedMinutes: 25
      });

      // Simulate elapsed active time past the 25-minute deadline (1500 seconds)
      storage.raw.prepare('UPDATE focus_sessions SET accumulated_seconds=1505 WHERE id=?').run(session.id);

      // Call checkDeadline()
      focus.checkDeadline();

      // Verified notification was sent
      expect(focusEvents.some(e => e.kind === 'timer')).toBe(true);

      // CRITICAL INVARIANT: session must NOT be completed silently!
      const current = focus.current();
      expect(current).toBeDefined();
      expect(current?.status).toBe('running');

      // CRITICAL INVARIANT: linked task must NOT be marked complete!
      const taskAfter = productivity.listTasks().find(t => t.id === task.id);
      expect(taskAfter?.status).toBe('todo');
      expect(taskAfter?.completedAt).toBeNull();

      // Calling checkDeadline() again is strictly idempotent (no duplicate notification)
      const timerEventsBefore = focusEvents.filter(e => e.kind === 'timer').length;
      focus.checkDeadline();
      const timerEventsAfter = focusEvents.filter(e => e.kind === 'timer').length;
      expect(timerEventsAfter).toBe(timerEventsBefore);
    });

    it('re-enables deadline notification if session is extended after initial expiry', () => {
      const { focus, focusEvents, storage } = createServices();

      const session = focus.start({ taskTitle: 'Writing Code', plannedMinutes: 25 });
      storage.raw.prepare('UPDATE focus_sessions SET accumulated_seconds=1500 WHERE id=?').run(session.id);

      focus.checkDeadline();
      expect(focusEvents.filter(e => e.kind === 'timer')).toHaveLength(1);

      // User adds 15 minutes extension
      focus.extend(15);
      expect(focus.current()?.plannedMinutes).toBe(40); // 2400 seconds

      // Now at 1500s, checkDeadline() should not fire because 1500 < 2400
      focus.checkDeadline();
      expect(focusEvents.filter(e => e.kind === 'timer')).toHaveLength(1);

      // Advance to 2405s
      storage.raw.prepare('UPDATE focus_sessions SET accumulated_seconds=2405 WHERE id=?').run(session.id);
      focus.checkDeadline();
      expect(focusEvents.filter(e => e.kind === 'timer')).toHaveLength(2);
    });
  });

  describe('Break Lifecycle & Focus/Break Interactions', () => {
    it('starting a timed break automatically pauses the active focus session and links it', () => {
      const { focus, breaks } = createServices();

      const focusSession = focus.start({ taskTitle: 'Algorithm Design', plannedMinutes: 50 });
      expect(focus.current()?.status).toBe('running');

      // Start a 10-minute short break
      const breakSession = breaks.start(10, 'short');
      expect(breakSession.status).toBe('running');
      expect(breakSession.plannedMinutes).toBe(10);
      expect(breakSession.kind).toBe('short');
      expect(breakSession.focusSessionId).toBe(focusSession.id);

      // Invariant: focus session was safely paused!
      expect(focus.current()?.status).toBe('paused');
    });

    it('prevents starting or resuming focus while a break is active', () => {
      const { focus, breaks } = createServices();

      breaks.start(10, 'short');

      // Cannot start new focus session
      expect(() => {
        focus.start({ taskTitle: 'Try to work during break', plannedMinutes: 25 });
      }).toThrow(/Finish or cancel your break before starting a focus session/i);

      // Complete the break
      breaks.end(true);

      // Now starting focus succeeds
      const session = focus.start({ taskTitle: 'Back to work', plannedMinutes: 25 });
      expect(session.status).toBe('running');

      // Start another break
      breaks.start(5, 'short');

      // Cannot resume paused focus session while break is active
      expect(() => {
        focus.resume();
      }).toThrow(/Finish or cancel your active break before resuming your focus session/i);
    });

    it('requires completing or cancelling an active break before ending the linked focus session', () => {
      const { focus, breaks } = createServices();

      focus.start({ taskTitle: 'Important task', plannedMinutes: 30 });
      breaks.start(10, 'short');

      // Attempting to end focus while break is active must fail
      expect(() => {
        focus.end(true);
      }).toThrow(/Finish or cancel your active break before ending the focus session/i);

      expect(() => {
        focus.end(false);
      }).toThrow(/Finish or cancel your active break before ending the focus session/i);

      // Complete break
      breaks.end(true);

      // Now ending focus succeeds
      const ended = focus.end(true);
      expect(ended.status).toBe('completed');
    });

    it('supports break pause, resume, and optional break reflection and outcome', () => {
      const { breaks, breakEvents } = createServices();

      breaks.start(15, 'long');

      const paused = breaks.pause();
      expect(paused.status).toBe('paused');
      expect(paused.resumedAt).toBeNull();

      const resumed = breaks.resume();
      expect(resumed.status).toBe('running');
      expect(resumed.resumedAt).toBeDefined();

      // Complete break with reflection note and outcome
      const completed = breaks.end(true, {
        note: 'Walked outside and drank water',
        outcome: 'refreshed'
      });

      expect(completed.status).toBe('completed');
      expect(completed.reflectionNote).toBe('Walked outside and drank water');
      expect(completed.outcome).toBe('refreshed');
      expect(breaks.current()).toBeNull();
      expect(breakEvents.some(e => e.kind === 'welcome')).toBe(true);
    });

    it('break timer expiry sends notification without silently auto-terminating', () => {
      const { breaks, breakEvents, storage } = createServices();

      const breakSession = breaks.start(5, 'short');
      // Simulate elapsed active break time (305s > 300s)
      storage.raw.prepare('UPDATE break_sessions SET accumulated_seconds=305 WHERE id=?').run(breakSession.id);

      breaks.checkDeadline();

      expect(breakEvents.some(e => e.kind === 'welcome')).toBe(true);
      // Break is still open and running until user completes it
      expect(breaks.current()?.status).toBe('running');

      // Duplicate tick does not re-emit
      const before = breakEvents.filter(e => e.kind === 'welcome').length;
      breaks.checkDeadline();
      const after = breakEvents.filter(e => e.kind === 'welcome').length;
      expect(after).toBe(before);
    });
  });

  describe('Restart Recovery & Sleep Handling', () => {
    it('restores interrupted focus session as paused after app restart, capping time to at most 15 seconds', () => {
      const { storage, focus: focus1 } = createServices();

      const session = focus1.start({ taskTitle: 'Interrupted Task', plannedMinutes: 50 });
      // Simulate session running for 10 seconds before a crash
      storage.raw.prepare("UPDATE focus_sessions SET accumulated_seconds=10, resumed_at=datetime('now', '-2 hours') WHERE id=?").run(session.id);

      // Simulate app restart by creating a new FocusService instance against the same database
      const focusRestarted = new FocusService(storage, () => {});

      const recovered = focusRestarted.current();
      expect(recovered).toBeDefined();
      expect(recovered?.taskTitle).toBe('Interrupted Task');
      // Invariant: recovered status MUST be paused, not running!
      expect(recovered?.status).toBe('paused');
      expect(recovered?.resumedAt).toBeNull();
      // Invariant: never fabricated 2 hours while app was off; capped at +15 seconds!
      expect(recovered?.accumulatedSeconds).toBeLessThanOrEqual(25);
    });

    it('restores interrupted break session as paused after app restart', () => {
      const { storage, breaks: breaks1 } = createServices();

      breaks1.start(10, 'short');
      // Simulate crash with break running 1 hour ago
      storage.raw.prepare("UPDATE break_sessions SET accumulated_seconds=20, resumed_at=datetime('now', '-1 hour')").run();

      const focusRestarted = new FocusService(storage, () => {});
      const breaksRestarted = new BreakService(storage, focusRestarted, () => {});

      const recovered = breaksRestarted.current();
      expect(recovered).toBeDefined();
      expect(recovered?.status).toBe('paused');
      expect(recovered?.resumedAt).toBeNull();
      expect(recovered?.accumulatedSeconds).toBeLessThanOrEqual(35);
    });

    it('pauses running focus session and break on system sleep and resumes without fabricated time', () => {
      const { focus, breaks } = createServices();

      focus.start({ taskTitle: 'Sleep Test', plannedMinutes: 45 });
      expect(focus.current()?.status).toBe('running');

      // System sleep triggered
      focus.handleSleep();
      expect(focus.current()?.status).toBe('paused');

      // System resumes
      focus.handleResume();
      // Session remains paused until user explicitly resumes it
      expect(focus.current()?.status).toBe('paused');

      // Resume focus and start break
      focus.resume();
      breaks.start(10, 'short');
      expect(breaks.current()?.status).toBe('running');

      // System sleep triggered
      breaks.handleSleep();
      expect(breaks.current()?.status).toBe('paused');
    });

    it('wall-clock jump (+2h or -1h) does not corrupt accumulated monotonic focus time', () => {
      const { focus } = createServices();

      const startTime = new Date('2026-11-20T10:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(startTime);

      try {
        focus.start({ taskTitle: 'Monotonic Immunity Test', plannedMinutes: 50 });
        expect(focus.current()?.accumulatedSeconds).toBe(0);

        // Jump wall clock forward by 2 hours (simulating NTP sync or timezone adjustment)
        const twoHoursLater = new Date('2026-11-20T12:00:00.000Z');
        vi.setSystemTime(twoHoursLater);

        // Run checkpoint
        focus.checkpoint();

        // Accumulated time must NOT fabricate 7200 seconds; safely bounded to <= 15s
        const afterJump = focus.current();
        expect(afterJump?.accumulatedSeconds).toBeLessThanOrEqual(15);

        // Jump wall clock backwards by 1 hour
        const oneHourAgo = new Date('2026-11-20T11:00:00.000Z');
        vi.setSystemTime(oneHourAgo);

        focus.checkpoint();
        const afterBackJump = focus.current();
        expect(afterBackJump?.accumulatedSeconds).toBeGreaterThanOrEqual(0);
        expect(afterBackJump?.accumulatedSeconds).toBeLessThanOrEqual(30);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
