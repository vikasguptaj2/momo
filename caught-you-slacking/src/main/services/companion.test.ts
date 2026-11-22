import { afterEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { CompanionService } from './companion.js';
import { getScoutDialogue, resolveScoutExpression, SCOUT_DIALOGUE_CATALOGUE } from '../engines/scout_dialogue.js';
import type { CompanionEvent, FocusSession, UserProfile } from '../../shared/types.js';

describe('P0.8 Deterministic Scout & Companion Service', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness(options?: {
    profile?: Partial<UserProfile>;
    focusSession?: FocusSession | null;
  }) {
    if (!storage) storage = new Storage(':memory:');
    const emittedEvents: CompanionEvent[] = [];

    const defaultProfile: UserProfile = {
      id: 'profile-1',
      preferredName: 'Developer',
      userType: 'developer',
      currentGoal: 'Ship software',
      shortTermObjective: 'Complete sprint',
      workingDays: [1, 2, 3, 4, 5],
      workStartTime: '09:00',
      workEndTime: '18:00',
      breakStartTime: '12:00',
      breakEndTime: '13:00',
      quietStartTime: options?.profile?.quietStartTime ?? '02:00',
      quietEndTime: options?.profile?.quietEndTime ?? '04:00',
      timezone: 'UTC',
      communicationStyle: options?.profile?.communicationStyle ?? 'supportive',
      interactionFrequency: options?.profile?.interactionFrequency ?? 'normal',
      defaultFocusMinutes: 25,
      defaultBreakMinutes: 5,
      preferredRhythm: 'pomodoro',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...options?.profile
    };

    let currentFocus = options?.focusSession ?? null;

    const companion = new CompanionService(
      storage,
      event => emittedEvents.push(event),
      () => defaultProfile
    );

    companion.setFocusProvider(() => currentFocus);

    return {
      storage,
      companion,
      emittedEvents,
      setFocus: (f: FocusSession | null) => { currentFocus = f; }
    };
  }

  describe('Authored Dialogue Catalogue & Deterministic Expression Mapping', () => {
    it('covers all required P0.8 lifecycle states deterministically', () => {
      const keys = Object.keys(SCOUT_DIALOGUE_CATALOGUE);
      expect(keys).toContain('welcome');
      expect(keys).toContain('welcome_back');
      expect(keys).toContain('planning');
      expect(keys).toContain('focus_start');
      expect(keys).toContain('focus_paused');
      expect(keys).toContain('focus_complete');
      expect(keys).toContain('distraction');
      expect(keys).toContain('recovery');
      expect(keys).toContain('break_start');
      expect(keys).toContain('break_complete');
      expect(keys).toContain('task_complete');
      expect(keys).toContain('milestone');
      expect(keys).toContain('daily_wrapup');
      expect(keys).toContain('motivate');
      expect(keys).toContain('overwhelmed');
    });

    it('maps events to expressive Scout moods with graceful defaults', () => {
      expect(resolveScoutExpression('focus')).toBe('focused');
      expect(resolveScoutExpression('complete')).toBe('celebrating');
      expect(resolveScoutExpression('distraction')).toBe('concerned');
      expect(resolveScoutExpression('idle')).toBe('resting');
      expect(resolveScoutExpression('break')).toBe('resting');
      expect(resolveScoutExpression('productive')).toBe('encouraging');
      expect(resolveScoutExpression('recovery')).toBe('encouraging');
      expect(resolveScoutExpression('planning')).toBe('thoughtful');
      expect(resolveScoutExpression('milestone')).toBe('celebrating');
      expect(resolveScoutExpression('task_complete')).toBe('celebrating');
      expect(resolveScoutExpression('welcome')).toBe('happy');
      // Explicit mood override
      expect(resolveScoutExpression('welcome', 'curious')).toBe('curious');
    });

    it('adapts tone deterministically across communication styles without changing intent', () => {
      const supportive = getScoutDialogue('focus_start', 'supportive');
      const direct = getScoutDialogue('focus_start', 'direct');
      const playful = getScoutDialogue('focus_start', 'playful');
      const quiet = getScoutDialogue('focus_start', 'quiet');

      expect(supportive.message).toContain('work at your pace');
      expect(direct.message).toContain('Keep your attention');
      expect(playful.message).toContain('🐾');
      expect(quiet.message).toBe('Focus running.');
    });

    it('contains authored branch choices for key workflows', () => {
      const welcome = getScoutDialogue('welcome');
      expect(welcome.choices).toBeDefined();
      expect(welcome.choices?.map(c => c.action)).toContain('help-start');
      expect(welcome.choices?.map(c => c.action)).toContain('open-missions');

      const planning = getScoutDialogue('planning');
      expect(planning.choices?.map(c => c.action)).toContain('start-short-focus');

      const distraction = getScoutDialogue('distraction');
      expect(distraction.choices?.map(c => c.action)).toContain('resume-focus');
      expect(distraction.choices?.map(c => c.action)).toContain('take-break');
    });
  });

  describe('Focus Session Protection (Never Interrupting Deep Work)', () => {
    it('strictly suppresses ambient chatter when a focus session is running', () => {
      const { companion, emittedEvents, setFocus } = createHarness();

      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-05-12T11:00:00.000Z')); // 11:00 UTC during workday

      try {
        // Simulate active focus session running
        setFocus({
          id: 'f-1',
          taskId: 't-1',
          taskTitle: 'Refactoring Engine',
          startedAt: new Date().toISOString(),
          resumedAt: new Date().toISOString(),
          endedAt: null,
          plannedMinutes: 50,
          accumulatedSeconds: 600,
          status: 'running'
        });

        // Ambient events (idle, productive) must be suppressed during focus
        companion.emit('idle', 'Stepped away?');
        companion.emit('productive', 'Good job coding!');
        expect(emittedEvents).toHaveLength(0);

        // Essential alerts (distraction, timer expiry) MUST still emit
        companion.emit('distraction', 'You have been on twitter.exe for a while.');
        expect(emittedEvents).toHaveLength(1);
        expect(emittedEvents[0]?.kind).toBe('distraction');
      } finally {
        vi.useRealTimers();
      }
    });

    it('allows ambient reactions when no focus session is active', () => {
      const { companion, emittedEvents, setFocus } = createHarness();
      setFocus(null);

      // Tuesday at 11:00 UTC (during work hours)
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-05-12T11:00:00.000Z'));

      companion.emit('productive', 'Nice work on code.exe');
      expect(emittedEvents).toHaveLength(1);
      expect(emittedEvents[0]?.kind).toBe('productive');

      vi.useRealTimers();
    });
  });

  describe('Quiet Hours & Interaction Frequency Gates', () => {
    it('authoritatively suppresses unprompted alerts during quiet hours', () => {
      const { companion, emittedEvents } = createHarness({
        profile: {
          quietStartTime: '22:00',
          quietEndTime: '08:00',
          timezone: 'UTC'
        }
      });

      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-05-12T23:30:00.000Z')); // Quiet hours

      companion.emit('distraction', 'Off track?');
      companion.emit('idle', 'Stepped away?');
      companion.emit('productive', 'Good work');

      expect(emittedEvents).toHaveLength(0);

      vi.useRealTimers();
    });

    it('suppresses ambient reactions when user selects low or minimal interaction mode', () => {
      const { companion, emittedEvents } = createHarness({
        profile: {
          interactionFrequency: 'minimal'
        }
      });

      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-05-12T11:00:00.000Z')); // Normal work hours

      companion.emit('productive', 'Great progress');
      companion.emit('idle', 'Taking a rest');

      expect(emittedEvents).toHaveLength(0);

      vi.useRealTimers();
    });
  });

  describe('Mute, Dismissal & Companion State', () => {
    it('supports muting Scout for a configured duration and unmuting', () => {
      const { companion, emittedEvents } = createHarness();

      const now = Date.now();
      expect(companion.isMuted(now)).toBe(false);

      // Mute for 60 minutes
      companion.mute(60);
      expect(companion.isMuted(now)).toBe(true);
      expect(companion.isMuted(now + 30 * 60_000)).toBe(true);

      // Unprompted events must be suppressed while muted
      companion.emit('distraction', 'Off track?');
      companion.emit('idle', 'Stepped away?');
      expect(emittedEvents).toHaveLength(0);

      // Unmute restores Scout
      companion.unmute();
      expect(companion.isMuted(now)).toBe(false);

      // After unmute, events can emit
      companion.emit('welcome', 'Scout is back.');
      expect(emittedEvents).toHaveLength(1);
    });

    it('reports accurate live state through getState()', () => {
      const { companion } = createHarness();

      companion.setWorkspaceMode('playful');
      companion.setScale(120);
      companion.mute(30);

      const state = companion.getState();
      expect(state.scale).toBe(1.2);
      expect(state.workspaceMode).toBe('playful');
      expect(state.isMuted).toBe(true);
      expect(state.mutedUntil).toBeGreaterThan(Date.now());
      expect(state.latestEvent.kind).toBe('welcome');
    });

    it('clamps scale factor safely between 70% and 160%', () => {
      const { companion } = createHarness();

      companion.setScale(40); // Too small
      expect(companion.getState().scale).toBe(0.7);

      companion.setScale(250); // Too large
      expect(companion.getState().scale).toBe(1.6);

      companion.setScale(100);
      expect(companion.getState().scale).toBe(1.0);
    });
  });

  describe('Non-Coercive Ethics & Task State Integrity', () => {
    it('celebrating milestone does not auto-complete focus sessions or tasks', () => {
      const { companion, storage, setFocus } = createHarness();

      const session: FocusSession = {
        id: 'f-running',
        taskId: 't-running',
        taskTitle: 'Important Architecture Work',
        startedAt: new Date().toISOString(),
        resumedAt: new Date().toISOString(),
        endedAt: null,
        plannedMinutes: 50,
        accumulatedSeconds: 1200,
        status: 'running'
      };
      setFocus(session);

      // Create a task in 'todo' status
      storage.raw.prepare("INSERT INTO tasks (id, title, status, sort_order, created_at) VALUES ('t-running', 'Important Architecture Work', 'todo', 0, '2026-01-01')").run();

      // Emit milestone celebration
      companion.emitAuthored('milestone');

      // The task MUST remain 'todo' and session MUST remain 'running'!
      const task = storage.raw.prepare("SELECT status FROM tasks WHERE id='t-running'").get() as { status: string };
      expect(task.status).toBe('todo');
      expect(session.status).toBe('running');
    });

    it('contains no manipulative guilt, streak loss warnings, or affection penalties in catalogue', () => {
      for (const [key, dialogue] of Object.entries(SCOUT_DIALOGUE_CATALOGUE)) {
        for (const [style, msg] of Object.entries(dialogue.messages)) {
          const lower = msg.toLowerCase();
          expect(lower).not.toContain('streak lost');
          expect(lower).not.toContain('broken your streak');
          expect(lower).not.toContain('disappointed');
          expect(lower).not.toContain('penalty');
          expect(lower).not.toContain('shame');
          expect(lower).not.toContain('you failed');
        }
      }
    });
  });
});
