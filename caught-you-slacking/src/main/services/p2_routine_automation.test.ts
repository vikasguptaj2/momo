import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { P2Service } from './p2.js';
import {
  evaluateCondition,
  calculateNextRunTime,
  calculateMissedRunDecision,
  generateExecutionKey,
  sanitizeErrorMessage,
  validateConditionDepth,
  calculateConditionDepth,
  AUTOMATION_RUNTIME_DISCLAIMER,
  type P2ConditionContext
} from '../engines/workflow_engine.js';
import type { P2Condition, P2WorkflowAction, P2WorkflowStep } from '../../shared/types.js';

const dbs: Database.Database[] = [];

function createTestService() {
  const db = new Database(':memory:');
  dbs.push(db);
  const p2 = new P2Service(db, {
    encrypt: value => Buffer.from(value).toString('base64'),
    decrypt: value => Buffer.from(value, 'base64').toString('utf8')
  });
  return { p2, db };
}

afterEach(() => {
  for (const db of dbs.splice(0)) {
    try { db.close(); } catch {}
  }
});

describe('P2.19 Advanced Routine Automation', () => {
  describe('Scheduling & Recurrence Engine', () => {
    it('calculates daily, weekdays, and weekly schedules correctly', () => {
      const from = new Date('2026-03-02T08:00:00.000Z'); // Monday 08:00 UTC

      // Daily at 09:00 -> 2026-03-02T09:00:00.000Z
      const dailyNext = calculateNextRunTime({
        frequency: 'daily',
        timeOfDay: '09:00',
        timezone: 'UTC',
        fromDate: from
      });
      expect(dailyNext).toBe('2026-03-02T09:00:00.000Z');

      // Daily at 07:00 (already passed today) -> 2026-03-03T07:00:00.000Z
      const dailyNextDay = calculateNextRunTime({
        frequency: 'daily',
        timeOfDay: '07:00',
        timezone: 'UTC',
        fromDate: from
      });
      expect(dailyNextDay).toBe('2026-03-03T07:00:00.000Z');

      // Weekdays from Friday afternoon -> next Monday
      const fridayAfternoon = new Date('2026-03-06T18:00:00.000Z'); // Friday 18:00
      const weekdayNext = calculateNextRunTime({
        frequency: 'weekdays',
        timeOfDay: '09:00',
        timezone: 'UTC',
        fromDate: fridayAfternoon
      });
      expect(weekdayNext).toBe('2026-03-09T09:00:00.000Z'); // Monday morning

      // Selected weekdays: Tuesday (2) and Thursday (4) from Monday
      const weeklyNext = calculateNextRunTime({
        frequency: 'weekly',
        timeOfDay: '10:00',
        weekdays: [2, 4],
        timezone: 'UTC',
        fromDate: from
      });
      expect(weeklyNext).toBe('2026-03-03T10:00:00.000Z'); // Tuesday morning
    });

    it('handles monthly recurrence and short-month edge cases (Feb 28/29, 31st)', () => {
      // Starting in January, requesting 31st
      const jan10 = new Date('2026-01-10T10:00:00.000Z');
      const jan31 = calculateNextRunTime({
        frequency: 'monthly',
        dayOfMonth: 31,
        timeOfDay: '12:00',
        timezone: 'UTC',
        fromDate: jan10
      });
      expect(jan31).toBe('2026-01-31T12:00:00.000Z');

      // From Feb 1st, requesting 31st -> clamps to Feb 28 in non-leap year 2026
      const feb1 = new Date('2026-02-01T10:00:00.000Z');
      const febClamp = calculateNextRunTime({
        frequency: 'monthly',
        dayOfMonth: 31,
        timeOfDay: '12:00',
        timezone: 'UTC',
        fromDate: feb1
      });
      expect(febClamp).toBe('2026-02-28T12:00:00.000Z');
    });

    it('handles interval recurrence and one-time future dates', () => {
      const from = new Date('2026-05-01T10:00:00.000Z');
      const intervalNext = calculateNextRunTime({
        frequency: 'interval',
        intervalMinutes: 45,
        fromDate: from
      });
      expect(intervalNext).toBe('2026-05-01T10:45:00.000Z');

      const futureDate = '2026-12-25T09:00:00.000Z';
      const onceNext = calculateNextRunTime({
        frequency: 'once',
        scheduledAt: futureDate,
        fromDate: from
      });
      expect(onceNext).toBe(futureDate);
    });

    it('generates multi-step next-run previews for users', () => {
      const { p2 } = createTestService();
      const saved = p2.saveAutomation({
        name: 'Weekly Standup Reminder',
        triggerType: 'time',
        frequency: 'weekly',
        weekdays: [1, 3], // Mon, Wed
        timeOfDay: '09:00',
        action: { type: 'notify', message: 'Time for team standup' }
      }) as { id: string };

      const previews = p2.previewNextRuns(saved.id, 4);
      expect(previews).toHaveLength(4);
      // All preview timestamps should be sequential in the future
      for (let i = 0; i < previews.length - 1; i++) {
        expect(new Date(previews[i]!).getTime()).toBeLessThan(new Date(previews[i + 1]!).getTime());
      }
    });
  });

  describe('Missed-Run Policy & Safe Off/Sleep Recovery', () => {
    it('evaluates missed run policy according to skip vs run_once vs catch_up', () => {
      const now = new Date('2026-06-01T12:00:00.000Z');
      // Scheduled 2 hours ago (app was closed or computer asleep)
      const missedSchedule = '2026-06-01T10:00:00.000Z';

      const skipDecision = calculateMissedRunDecision(missedSchedule, 'skip', now);
      expect(skipDecision.isMissed).toBe(true);
      expect(skipDecision.shouldRun).toBe(false);

      const runOnceDecision = calculateMissedRunDecision(missedSchedule, 'run_once', now);
      expect(runOnceDecision.isMissed).toBe(true);
      expect(runOnceDecision.shouldRun).toBe(true);

      const catchUpDecision = calculateMissedRunDecision(missedSchedule, 'catch_up', now);
      expect(catchUpDecision.isMissed).toBe(true);
      expect(catchUpDecision.shouldRun).toBe(true);

      // On-time schedule (within 3 minutes)
      const onTimeSchedule = '2026-06-01T11:59:00.000Z';
      const onTimeDecision = calculateMissedRunDecision(onTimeSchedule, 'skip', now);
      expect(onTimeDecision.isMissed).toBe(false);
      expect(onTimeDecision.shouldRun).toBe(true);
    });

    it('skips execution and advances schedule when policy is skip on missed schedule', async () => {
      const { p2, db } = createTestService();
      const pastTime = new Date(Date.now() - 3600_000).toISOString();

      const item = p2.saveAutomation({
        name: 'Daily Morning Flow',
        frequency: 'daily',
        timeOfDay: '08:00',
        missedRunPolicy: 'skip',
        action: { type: 'notify', message: 'Good morning' }
      }) as { id: string };

      // Manually set next_run_at to past to simulate computer wake
      db.prepare('UPDATE p2_automations SET next_run_at=? WHERE id=?').run(pastTime, item.id);

      let actionExecuted = false;
      await p2.runDueAutomations(async () => {
        actionExecuted = true;
        return 'Executed';
      });

      expect(actionExecuted).toBe(false);
      // Run history records skip per policy
      const state = p2.getState();
      expect(state.automationRuns.length).toBeGreaterThan(0);
      const firstRun = state.automationRuns[0] as Record<string, any>;
      expect(String(firstRun.result)).toContain('Missed schedule skipped');
    });
  });

  describe('Constrained Condition Builder', () => {
    const baseContext: P2ConditionContext = {
      currentTime: new Date('2026-03-02T14:30:00.000Z'), // Monday 14:30 UTC
      timezone: 'UTC',
      focusState: 'running',
      activeWorkspacePresetId: 'preset-dev-1',
      isWorkspaceRunning: true,
      taskState: {
        hasDueTasksToday: true,
        hasUnfinishedMissions: true,
        primaryTaskCompleted: false
      }
    };

    it('evaluates time_window conditions correctly including overnight ranges', () => {
      // 09:00 to 17:00 at 14:30 -> true
      expect(evaluateCondition({
        type: 'time_window',
        afterTime: '09:00',
        beforeTime: '17:00'
      }, baseContext)).toBe(true);

      // 15:00 to 18:00 at 14:30 -> false
      expect(evaluateCondition({
        type: 'time_window',
        afterTime: '15:00',
        beforeTime: '18:00'
      }, baseContext)).toBe(false);

      // Day of week filter: Monday (1) -> true, Sunday (0) -> false
      expect(evaluateCondition({
        type: 'time_window',
        daysOfWeek: [1, 2, 3]
      }, baseContext)).toBe(true);
      expect(evaluateCondition({
        type: 'time_window',
        daysOfWeek: [0, 6]
      }, baseContext)).toBe(false);

      // Overnight window: 22:00 to 06:00
      const nightContext: P2ConditionContext = {
        ...baseContext,
        currentTime: new Date('2026-03-02T23:30:00.000Z')
      };
      expect(evaluateCondition({
        type: 'time_window',
        afterTime: '22:00',
        beforeTime: '06:00'
      }, nightContext)).toBe(true);
    });

    it('evaluates focus_state, active_workspace, and task_state leaf conditions', () => {
      expect(evaluateCondition({ type: 'focus_state', state: 'running' }, baseContext)).toBe(true);
      expect(evaluateCondition({ type: 'focus_state', state: 'none' }, baseContext)).toBe(false);
      expect(evaluateCondition({ type: 'focus_state', state: 'any' }, baseContext)).toBe(true);

      expect(evaluateCondition({ type: 'active_workspace', presetId: 'preset-dev-1', isRunning: true }, baseContext)).toBe(true);
      expect(evaluateCondition({ type: 'active_workspace', presetId: 'preset-study-2' }, baseContext)).toBe(false);

      expect(evaluateCondition({ type: 'task_state', check: 'hasDueTasksToday' }, baseContext)).toBe(true);
      expect(evaluateCondition({ type: 'task_state', check: 'primaryTaskCompleted' }, baseContext)).toBe(false);
    });

    it('evaluates safe nested AND, OR, and NOT logical structures without eval', () => {
      const complexCondition: P2Condition = {
        operator: 'and',
        conditions: [
          { type: 'focus_state', state: 'running' },
          {
            operator: 'or',
            conditions: [
              { type: 'task_state', check: 'primaryTaskCompleted' },
              { type: 'active_workspace', presetId: 'preset-dev-1' }
            ]
          },
          {
            not: { type: 'focus_state', state: 'none' }
          }
        ]
      };

      expect(evaluateCondition(complexCondition, baseContext)).toBe(true);

      // Inverted condition
      const failingCondition: P2Condition = {
        not: complexCondition
      };
      expect(evaluateCondition(failingCondition, baseContext)).toBe(false);
    });
  });

  describe('Multi-Step Workflow Engine', () => {
    it('executes ordered multi-step routines and logs step timeline audit trail', async () => {
      const { p2 } = createTestService();
      const actionsExecuted: string[] = [];

      p2.setActionExecutor(async (action, name) => {
        actionsExecuted.push(`${name}:${action.type}`);
        return `Completed ${name}`;
      });

      const steps: P2WorkflowStep[] = [
        { id: 's1', name: 'Nudge user', action: { type: 'notify', message: 'Ready to work?' } },
        { id: 's2', name: 'Start session', action: { type: 'focus', taskTitle: 'P2 Refactor', plannedMinutes: 25 } },
        { id: 's3', name: 'Take break', action: { type: 'break', plannedMinutes: 5, kind: 'short' } }
      ];

      const saved = p2.saveAutomation({
        name: 'Flow Sequence',
        triggerType: 'manual',
        steps,
        permissionGranted: true
      }) as { id: string };

      const run = await p2.triggerManualAutomation(saved.id) as {
        status: string;
        steps_timeline_json: string;
      };

      expect(run.status).toBe('completed');
      expect(actionsExecuted).toEqual([
        'Nudge user:notify',
        'Start session:focus',
        'Take break:break'
      ]);

      const timeline = JSON.parse(run.steps_timeline_json);
      expect(timeline).toHaveLength(3);
      expect(timeline[0].status).toBe('completed');
      expect(timeline[1].status).toBe('completed');
      expect(timeline[2].status).toBe('completed');
      expect(timeline[0].result).toContain('Completed Nudge user');
    });

    it('skips conditional steps whose condition fails while completing other steps', async () => {
      const { p2 } = createTestService();
      const actionsExecuted: string[] = [];

      p2.setActionExecutor(async (action, name) => {
        actionsExecuted.push(name);
        return 'OK';
      });

      p2.setContextProvider(() => ({
        currentTime: new Date(),
        timezone: 'UTC',
        focusState: 'none', // Focus is none!
        activeWorkspacePresetId: null,
        isWorkspaceRunning: false,
        taskState: { hasDueTasksToday: false, hasUnfinishedMissions: false, primaryTaskCompleted: false }
      }));

      const steps: P2WorkflowStep[] = [
        { id: 's1', name: 'Step 1 Always', action: { type: 'notify', message: 'First' } },
        {
          id: 's2',
          name: 'Step 2 Only If Running',
          action: { type: 'notify', message: 'Second' },
          condition: { type: 'focus_state', state: 'running' }
        },
        { id: 's3', name: 'Step 3 Always', action: { type: 'notify', message: 'Third' } }
      ];

      const saved = p2.saveAutomation({
        name: 'Step Skip Routine',
        triggerType: 'manual',
        steps
      }) as { id: string };

      const run = await p2.triggerManualAutomation(saved.id) as {
        status: string;
        steps_timeline_json: string;
      };

      expect(run.status).toBe('completed');
      expect(actionsExecuted).toEqual(['Step 1 Always', 'Step 3 Always']);

      const timeline = JSON.parse(run.steps_timeline_json);
      expect(timeline[0].status).toBe('completed');
      expect(timeline[1].status).toBe('skipped');
      expect(timeline[1].result).toContain('Step condition not met');
      expect(timeline[2].status).toBe('completed');
    });
  });

  describe('Reliability, Retries & Permissions', () => {
    it('retries transient failures up to retryLimit and logs backoff attempts', async () => {
      const { p2 } = createTestService();
      let attempts = 0;

      p2.setActionExecutor(async () => {
        attempts++;
        if (attempts < 3) {
          throw new Error('Network busy, please retry');
        }
        return 'Succeeded on attempt 3';
      });

      const steps: P2WorkflowStep[] = [
        {
          id: 'step-retry',
          name: 'Transient Action',
          action: { type: 'notify', message: 'Retry test' },
          retryLimit: 3,
          retryBackoffSeconds: 1
        }
      ];

      const saved = p2.saveAutomation({
        name: 'Retry Routine',
        triggerType: 'manual',
        steps
      }) as { id: string };

      const run = await p2.triggerManualAutomation(saved.id) as {
        status: string;
        steps_timeline_json: string;
      };

      expect(run.status).toBe('completed');
      expect(attempts).toBe(3);
      const timeline = JSON.parse(run.steps_timeline_json);
      expect(timeline[0].retryCount).toBe(2);
      expect(timeline[0].status).toBe('completed');
      expect(timeline[0].result).toContain('Succeeded on attempt 3');
    });

    it('fails cleanly without executing if non-notification permission is revoked', async () => {
      const { p2, db } = createTestService();

      const saved = p2.saveAutomation({
        name: 'Protected Routine',
        triggerType: 'manual',
        action: { type: 'focus', taskTitle: 'Deep Study', plannedMinutes: 50 },
        permissionGranted: true
      }) as { id: string };

      // User revokes permission in database
      db.prepare('UPDATE p2_automations SET permission_granted=0 WHERE id=?').run(saved.id);

      await expect(p2.triggerManualAutomation(saved.id)).rejects.toThrow(/permission/i);

      const state = p2.getState();
      const firstRun = state.automationRuns[0] as Record<string, any>;
      expect(firstRun.status).toBe('failed');
      expect(String(firstRun.error)).toContain('permission');
    });

    it('enforces transactional idempotency via execution_key to prevent duplicate execution', async () => {
      const { p2, db } = createTestService();
      let executionCount = 0;

      p2.setActionExecutor(async () => {
        executionCount++;
        return 'Executed';
      });

      const past = new Date(Date.now() - 1000).toISOString();
      const saved = p2.saveAutomation({
        name: 'Idempotent Schedule',
        triggerType: 'time',
        frequency: 'interval',
        intervalMinutes: 15,
        action: { type: 'notify', message: 'Tick' }
      }) as { id: string };

      db.prepare('UPDATE p2_automations SET next_run_at=? WHERE id=?').run(past, saved.id);

      // Run due automations twice with same schedule
      const first = await p2.runDueAutomations();
      expect(first).toBe(1);

      // Attempt second run without advancing next_run_at
      db.prepare('UPDATE p2_automations SET next_run_at=? WHERE id=?').run(past, saved.id);
      // But execution_key was already claimed in p2_automation_runs!
      const second = await p2.runDueAutomations();
      expect(second).toBe(0);
      expect(executionCount).toBe(1);
    });

    it('sanitizes internal system paths and errors in the timeline', () => {
      const sensitivePathError = new Error('Cannot write config to C:\\Users\\vikas\\secret\\passwords.json');
      const sanitized = sanitizeErrorMessage(sensitivePathError);
      expect(sanitized).not.toContain('C:\\Users\\vikas');
      expect(sanitized).toContain('[path]');
    });
  });

  describe('Lifecycle Controls: Pause, Resume, Cancel & Duplicate', () => {
    it('supports pause and resume at step boundaries', async () => {
      const { p2, db } = createTestService();
      const stepsRun: string[] = [];

      p2.setActionExecutor(async (_action, name) => {
        stepsRun.push(name);
        if (name === 'Step 1') {
          // Pause automation mid-workflow!
          p2.pauseAutomation(saved.id);
        }
        return 'Done';
      });

      const saved = p2.saveAutomation({
        name: 'Pausable Routine',
        triggerType: 'manual',
        steps: [
          { id: 's1', name: 'Step 1', action: { type: 'notify', message: 'One' } },
          { id: 's2', name: 'Step 2', action: { type: 'notify', message: 'Two' } }
        ]
      }) as { id: string };

      await p2.triggerManualAutomation(saved.id);

      const stateAfterPause = p2.getState();
      const runAfterPause = stateAfterPause.automationRuns[0] as Record<string, any>;
      expect(runAfterPause.status).toBe('paused');
      expect(runAfterPause.current_step_index).toBe(1);
      expect(stepsRun).toEqual(['Step 1']);

      // Now resume
      await p2.resumeAutomation(saved.id);

      const stateAfterResume = p2.getState();
      const runAfterResume = stateAfterResume.automationRuns[0] as Record<string, any>;
      expect(runAfterResume.status).toBe('completed');
      expect(stepsRun).toEqual(['Step 1', 'Step 2']);
    });

    it('cancels active and paused workflow runs cleanly', async () => {
      const { p2 } = createTestService();

      const saved = p2.saveAutomation({
        name: 'Cancellable Routine',
        triggerType: 'manual',
        steps: [
          { id: 's1', name: 'Step 1', action: { type: 'notify', message: 'One' } }
        ]
      }) as { id: string };

      p2.pauseAutomation(saved.id);
      p2.cancelAutomation(saved.id);

      const state = p2.getState();
      const autom = (state.automations as Array<Record<string, any>>).find(a => a.id === saved.id)!;
      expect(autom.execution_state).toBe('idle');
      expect(autom.active_run_id).toBeNull();
    });

    it('duplicates an automation with independent identity and reset state', () => {
      const { p2 } = createTestService();

      const original = p2.saveAutomation({
        name: 'Workday Routine',
        frequency: 'weekdays',
        timeOfDay: '09:00',
        steps: [
          { id: 's1', name: 'Step 1', action: { type: 'notify', message: 'Start' } }
        ]
      }) as { id: string; name: string };

      const duplicate = p2.duplicateAutomation(original.id) as { id: string; name: string; execution_state: string };
      expect(duplicate.id).not.toBe(original.id);
      expect(duplicate.name).toContain('Workday Routine (Copy)');
      expect(duplicate.execution_state).toBe('idle');
    });
  });

  describe('Event-Driven Triggers', () => {
    it('triggers automations on workspace_started, focus_completed, and task_completed events', async () => {
      const { p2 } = createTestService();
      const triggeredNames: string[] = [];

      p2.setActionExecutor(async (_action, name) => {
        triggeredNames.push(name);
        return 'Executed';
      });

      // Automation 1: on focus_completed
      p2.saveAutomation({
        name: 'Focus Wrapup Event',
        triggerType: 'focus_completed',
        steps: [
          { id: 's1', name: 'focus_wrapup', action: { type: 'notify', message: 'Great session!' } }
        ]
      });

      // Automation 2: on workspace_started
      p2.saveAutomation({
        name: 'Workspace Launched Event',
        triggerType: 'workspace_started',
        steps: [
          { id: 's2', name: 'workspace_launch', action: { type: 'notify', message: 'Workspace opened' } }
        ]
      });

      // Automation 3: on task_completed
      p2.saveAutomation({
        name: 'Task Celebration Event',
        triggerType: 'task_completed',
        steps: [
          { id: 's3', name: 'task_celebration', action: { type: 'notify', message: 'Task finished!' } }
        ]
      });

      await p2.triggerEventAutomations('focus_completed');
      expect(triggeredNames).toContain('focus_wrapup');

      await p2.triggerEventAutomations('workspace_started');
      expect(triggeredNames).toContain('workspace_launch');

      await p2.triggerEventAutomations('task_completed');
      expect(triggeredNames).toContain('task_celebration');
    });

    it('triggers automations on app_launch, idle_return, and calendar_event_start', async () => {
      const { p2 } = createTestService();
      const eventsFired: string[] = [];

      p2.setActionExecutor(async (_action, name) => {
        eventsFired.push(name);
        return 'Executed';
      });

      p2.saveAutomation({
        name: 'Morning App Launch',
        triggerType: 'app_launch',
        action: { type: 'notify', message: 'Welcome to your workday' }
      });

      p2.saveAutomation({
        name: 'Welcome Back From Idle',
        triggerType: 'idle_return',
        action: { type: 'notify', message: 'Welcome back!' }
      });

      p2.saveAutomation({
        name: 'Meeting Prep Routine',
        triggerType: 'calendar_event_start',
        action: { type: 'notify', message: 'Calendar event starting' }
      });

      await p2.triggerEventAutomations('app_launch');
      expect(eventsFired).toContain('notify');

      await p2.triggerEventAutomations('idle_return');
      expect(eventsFired.length).toBe(2);

      await p2.triggerEventAutomations('calendar_event_start');
      expect(eventsFired.length).toBe(3);
    });
  });

  describe('Durable Job Table & Concurrency Protection (P2.1)', () => {
    it('creates p2_routine_jobs table with required durable columns', () => {
      const { db } = createTestService();
      const columns = db.pragma('table_info(p2_routine_jobs)') as Array<{ name: string }>;
      const colNames = columns.map(c => c.name);

      expect(colNames).toContain('job_id');
      expect(colNames).toContain('routine_id');
      expect(colNames).toContain('scheduled_for');
      expect(colNames).toContain('claimed_at');
      expect(colNames).toContain('claim_token');
      expect(colNames).toContain('status');
      expect(colNames).toContain('attempts');
      expect(colNames).toContain('result');
      expect(colNames).toContain('idempotency_key');
    });

    it('ensures idempotency via routine_id + scheduled_for in durable jobs', () => {
      const { p2, db } = createTestService();
      const routineId = 'routine-abc';
      const scheduledFor = '2026-04-01T09:00:00.000Z';

      const job1 = p2.scheduleRoutineJob(routineId, scheduledFor);
      expect(job1.routine_id).toBe(routineId);
      expect(job1.idempotency_key).toBe(`${routineId}:${scheduledFor}`);

      // Attempting to schedule duplicate same-time occurrence returns existing job
      const job2 = p2.scheduleRoutineJob(routineId, scheduledFor);
      expect(job2.job_id).toBe(job1.job_id);

      const count = db.prepare('SELECT COUNT(*) n FROM p2_routine_jobs WHERE routine_id=?').get(routineId) as { n: number };
      expect(count.n).toBe(1);
    });

    it('executes transactional compare-and-set claim so concurrent ticks never double-execute', () => {
      const { p2 } = createTestService();
      const routineId = 'routine-concurrency';
      const scheduledFor = '2026-04-01T10:00:00.000Z';

      const job = p2.scheduleRoutineJob(routineId, scheduledFor);

      // Worker 1 claims with token-A
      const claimedByWorker1 = p2.claimRoutineJob(job.job_id, 'token-worker-1');
      expect(claimedByWorker1).toBe(true);

      // Concurrent Worker 2 attempts to claim same job with token-B
      const claimedByWorker2 = p2.claimRoutineJob(job.job_id, 'token-worker-2');
      expect(claimedByWorker2).toBe(false);
    });

    it('reclaims stale claimed jobs after mid-run crash/restart threshold', () => {
      const { p2, db } = createTestService();
      const routineId = 'routine-crash-recovery';
      const scheduledFor = '2026-04-01T11:00:00.000Z';

      const job = p2.scheduleRoutineJob(routineId, scheduledFor);

      // Claimed 5 minutes ago before an app crash
      const fiveMinsAgo = new Date(Date.now() - 5 * 60_000).toISOString();
      db.prepare("UPDATE p2_routine_jobs SET status='claimed', claimed_at=?, claim_token='crashed-token' WHERE job_id=?")
        .run(fiveMinsAgo, job.job_id);

      // New instance attempts compare-and-set claim
      const recovered = p2.claimRoutineJob(job.job_id, 'recovery-token');
      expect(recovered).toBe(true);

      const updated = db.prepare('SELECT * FROM p2_routine_jobs WHERE job_id=?').get(job.job_id) as Record<string, unknown>;
      expect(updated.claim_token).toBe('recovery-token');
      expect(updated.attempts).toBe(1);
    });
  });

  describe('Condition Builder & Max Depth 2 Validation (P2.1)', () => {
    it('enforces maximum depth 2 on condition trees and rejects deeper nesting', () => {
      const { p2 } = createTestService();

      // Depth 1: Single leaf condition -> valid
      const depth1Condition: P2Condition = {
        type: 'weekday',
        days: [1, 2, 3, 4, 5]
      };
      expect(calculateConditionDepth(depth1Condition)).toBe(1);
      expect(validateConditionDepth(depth1Condition, 2)).toBe(true);

      // Depth 2: AND of leaf conditions -> valid
      const depth2Condition: P2Condition = {
        operator: 'and',
        conditions: [
          { type: 'weekday', days: [1, 2, 3] },
          { type: 'time_window', afterTime: '09:00', beforeTime: '17:00' }
        ]
      };
      expect(calculateConditionDepth(depth2Condition)).toBe(2);
      expect(validateConditionDepth(depth2Condition, 2)).toBe(true);

      // Depth 3: AND containing OR of leaves -> depth 3, must be rejected
      const depth3Condition: P2Condition = {
        operator: 'and',
        conditions: [
          {
            operator: 'or',
            conditions: [
              { type: 'focus_state', state: 'running' },
              { type: 'calendar_busy', isBusy: false }
            ]
          }
        ]
      };
      expect(calculateConditionDepth(depth3Condition)).toBe(3);
      expect(validateConditionDepth(depth3Condition, 2)).toBe(false);

      // Saving routine with depth 3 throws validation error
      expect(() => {
        p2.saveAutomation({
          name: 'Too Deep Routine',
          action: { type: 'notify', message: 'Hello' },
          conditions: depth3Condition
        });
      }).toThrow(/nesting depth cannot exceed 2/i);
    });

    it('evaluates all leaf condition types correctly', () => {
      const baseContext: P2ConditionContext = {
        currentTime: new Date('2026-03-02T10:30:00.000Z'), // Monday 10:30 UTC
        timezone: 'UTC',
        focusState: 'none',
        activeWorkspacePresetId: 'coding-preset',
        isWorkspaceRunning: true,
        taskState: {
          hasDueTasksToday: true,
          hasUnfinishedMissions: true,
          primaryTaskCompleted: false
        },
        energyLevel: 4,
        activeProjectId: 'project-deepwork',
        calendarBusy: false,
        trackingEnabled: true
      };

      // 1. weekday
      expect(evaluateCondition({ type: 'weekday', days: [1, 2, 3] }, baseContext)).toBe(true);
      expect(evaluateCondition({ type: 'weekday', days: [0, 6] }, baseContext)).toBe(false);

      // 2. energy_level
      expect(evaluateCondition({ type: 'energy_level', minEnergy: 3, maxEnergy: 5 }, baseContext)).toBe(true);
      expect(evaluateCondition({ type: 'energy_level', minEnergy: 5 }, baseContext)).toBe(false);

      // 3. active_project
      expect(evaluateCondition({ type: 'active_project', projectId: 'project-deepwork' }, baseContext)).toBe(true);
      expect(evaluateCondition({ type: 'active_project', projectId: 'other-project' }, baseContext)).toBe(false);

      // 4. calendar_busy
      expect(evaluateCondition({ type: 'calendar_busy', isBusy: false }, baseContext)).toBe(true);
      expect(evaluateCondition({ type: 'calendar_busy', isBusy: true }, baseContext)).toBe(false);

      // 5. tracking_state
      expect(evaluateCondition({ type: 'tracking_state', enabled: true }, baseContext)).toBe(true);
      expect(evaluateCondition({ type: 'tracking_state', enabled: false }, baseContext)).toBe(false);
    });
  });

  describe('Action Confirmation Policy (P2.1)', () => {
    it('allows low-risk actions to auto-run without prompting', async () => {
      const { p2, db } = createTestService();
      let notifyRan = false;
      let missionBoardRan = false;

      p2.setActionExecutor(async action => {
        if (action.type === 'notify') notifyRan = true;
        if (action.type === 'open_mission_board') missionBoardRan = true;
        return 'Executed';
      });

      const saved = p2.saveAutomation({
        name: 'Low Risk Routine',
        triggerType: 'time',
        frequency: 'interval',
        intervalMinutes: 15,
        steps: [
          { id: 's1', name: 'Notify', action: { type: 'notify', message: 'Hello' } },
          { id: 's2', name: 'Open Missions', action: { type: 'open_mission_board' } }
        ]
      }) as { id: string };

      db.prepare("UPDATE p2_automations SET next_run_at=? WHERE id=?")
        .run(new Date(Date.now() - 1000).toISOString(), saved.id);

      const executed = await p2.runDueAutomations();
      expect(executed).toBe(1);
      expect(notifyRan).toBe(true);
      expect(missionBoardRan).toBe(true);
    });

    it('requires confirmation toast for workspace launch and focus start unless run without asking is set', async () => {
      const { p2, db } = createTestService();
      let workspaceLaunched = false;

      p2.setActionExecutor(async action => {
        if (action.type === 'workspace') workspaceLaunched = true;
        return 'Launched';
      });

      // Routine with high-risk action WITHOUT runWithoutAsking
      const saved = p2.saveAutomation({
        name: 'Dev Morning Prep',
        triggerType: 'time',
        frequency: 'interval',
        intervalMinutes: 30,
        runWithoutAsking: false,
        permissionGranted: false,
        steps: [
          { id: 's1', name: 'Notify', action: { type: 'notify', message: 'Time to code' } },
          { id: 's2', name: 'Launch IDE', action: { type: 'workspace', presetId: 'coding-preset' } }
        ]
      }) as { id: string };

      db.prepare("UPDATE p2_automations SET next_run_at=? WHERE id=?")
        .run(new Date(Date.now() - 1000).toISOString(), saved.id);

      await p2.runDueAutomations();

      // Workspace should NOT have launched automatically
      expect(workspaceLaunched).toBe(false);

      const state = p2.getState();
      const run = state.automationRuns[0] as Record<string, any>;
      expect(run.status).toBe('awaiting_confirmation');
      const timeline = JSON.parse(run.steps_timeline_json);
      expect(timeline[0].status).toBe('completed'); // notify ran
      expect(timeline[1].status).toBe('awaiting_confirmation'); // workspace paused for confirmation
      expect(timeline[1].requiresConfirmation).toBe(true);

      // User confirms via confirmation toast
      await p2.confirmAutomationStep(run.id, true);
      expect(workspaceLaunched).toBe(true);

      const stateAfterConfirm = p2.getState();
      const runAfterConfirm = stateAfterConfirm.automationRuns[0] as Record<string, any>;
      expect(runAfterConfirm.status).toBe('completed');
    });

    it('auto-runs high-risk actions when run without asking is enabled per routine', async () => {
      const { p2, db } = createTestService();
      let focusStarted = false;

      p2.setActionExecutor(async action => {
        if (action.type === 'focus') focusStarted = true;
        return 'Focus started';
      });

      const saved = p2.saveAutomation({
        name: 'Auto Deep Focus',
        triggerType: 'time',
        frequency: 'interval',
        intervalMinutes: 60,
        runWithoutAsking: true,
        steps: [
          { id: 's1', name: 'Start Focus', action: { type: 'focus', taskTitle: 'Writing chapter', plannedMinutes: 25 } }
        ]
      }) as { id: string };

      db.prepare("UPDATE p2_automations SET next_run_at=? WHERE id=?")
        .run(new Date(Date.now() - 1000).toISOString(), saved.id);

      const executed = await p2.runDueAutomations();
      expect(executed).toBe(1);
      expect(focusStarted).toBe(true);
    });
  });

  describe('Missed-Run Behavior While App Closed (P2.1)', () => {
    it('never back-runs silently when app was closed', async () => {
      const { p2, db } = createTestService();
      let actionExecuted = false;

      p2.setActionExecutor(async () => {
        actionExecuted = true;
        return 'Executed';
      });

      // Scheduled 2 hours ago while app was closed
      const twoHoursAgo = new Date(Date.now() - 2 * 3600_000).toISOString();
      const saved = p2.saveAutomation({
        name: 'Missed Morning Standup',
        triggerType: 'time',
        frequency: 'daily',
        timeOfDay: '08:00',
        missedRunPolicy: 'ask',
        action: { type: 'notify', message: 'Standup time' }
      }) as { id: string };

      db.prepare("UPDATE p2_automations SET next_run_at=? WHERE id=?").run(twoHoursAgo, saved.id);

      // Scheduler tick on app launch
      await p2.runDueAutomations();

      // MUST NOT execute silently!
      expect(actionExecuted).toBe(false);

      // Surfaced in missed runs summary with run now option
      const summary = p2.getMissedRunsSummary();
      expect(summary.length).toBe(1);
      expect(summary[0]!.routineName).toBe('Missed Morning Standup');
      expect(summary[0]!.policy).toBe('ask');

      // User selects "Run now"
      const resolveResult = await p2.resolveMissedRun(summary[0]!.jobId, 'run_now');
      expect(resolveResult.resolved).toBe(true);
      expect(actionExecuted).toBe(true);

      // Missed summary is now empty
      expect(p2.getMissedRunsSummary().length).toBe(0);
    });

    it('skips cleanly without back-running when missed policy is skip', async () => {
      const { p2, db } = createTestService();
      let actionExecuted = false;

      p2.setActionExecutor(async () => {
        actionExecuted = true;
        return 'Executed';
      });

      const threeHoursAgo = new Date(Date.now() - 3 * 3600_000).toISOString();
      const saved = p2.saveAutomation({
        name: 'Skipped Routine',
        triggerType: 'time',
        frequency: 'daily',
        timeOfDay: '07:00',
        missedRunPolicy: 'skip',
        action: { type: 'notify', message: 'Hello' }
      }) as { id: string };

      db.prepare("UPDATE p2_automations SET next_run_at=? WHERE id=?").run(threeHoursAgo, saved.id);

      await p2.runDueAutomations();
      expect(actionExecuted).toBe(false);
      expect(p2.getMissedRunsSummary().length).toBe(0);
    });
  });

  describe('Dry-Run & Preview Tooling (P2.1)', () => {
    it('generates dry-run preview with condition analysis, step simulation, and honest runtime copy', async () => {
      const { p2 } = createTestService();

      const saved = p2.saveAutomation({
        name: 'Daily Deep Work Ritual',
        triggerType: 'time',
        frequency: 'weekdays',
        timeOfDay: '09:00',
        runWithoutAsking: false,
        conditions: {
          operator: 'and',
          conditions: [
            { type: 'weekday', days: [1, 2, 3, 4, 5] },
            { type: 'calendar_busy', isBusy: false }
          ]
        },
        steps: [
          { id: 's1', name: 'Open Missions', action: { type: 'open_mission_board' } },
          { id: 's2', name: 'Launch Workspace', action: { type: 'workspace', presetId: 'coding' } }
        ]
      }) as { id: string };

      const dryRun = await p2.testAutomation(saved.id);
      expect(dryRun.routineId).toBe(saved.id);
      expect(dryRun.routineName).toBe('Daily Deep Work Ritual');
      expect(dryRun.conditionDetails.length).toBe(2);
      expect(dryRun.stepsPreview.length).toBe(2);

      // Low-risk action does not require confirmation
      expect(dryRun.stepsPreview[0]!.requiresConfirmation).toBe(false);
      // High-risk action requires confirmation toast
      expect(dryRun.stepsPreview[1]!.requiresConfirmation).toBe(true);

      // Honest UI notice
      expect(dryRun.runtimeNotice).toBe(AUTOMATION_RUNTIME_DISCLAIMER);
      expect(dryRun.runtimeNotice).toBe('Automations run while CaughtYouSlacking is open.');
    });
  });

  describe('Timezone & DST Recurrence Verification (P2.1)', () => {
    it('maintains consistent local wall-clock time across Daylight Saving Time spring-forward transition', () => {
      // US Eastern Time: Spring forward occurs on Sunday March 8, 2026 (2:00 AM becomes 3:00 AM)
      const tz = 'America/New_York';
      const saturdayBeforeDst = new Date('2026-03-07T14:00:00.000Z'); // Saturday 09:00 EST (UTC-5)

      // Schedule at 09:00 daily
      const nextRun1 = calculateNextRunTime({
        frequency: 'daily',
        timeOfDay: '09:00',
        timezone: tz,
        fromDate: saturdayBeforeDst
      });
      // Sunday March 8 at 09:00 EDT (UTC-4) -> 13:00 UTC
      expect(nextRun1).toBe('2026-03-08T13:00:00.000Z');

      const sundayAfterDst = new Date(nextRun1!);
      const nextRun2 = calculateNextRunTime({
        frequency: 'daily',
        timeOfDay: '09:00',
        timezone: tz,
        fromDate: sundayAfterDst
      });
      // Monday March 9 at 09:00 EDT (UTC-4) -> 13:00 UTC
      expect(nextRun2).toBe('2026-03-09T13:00:00.000Z');
    });
  });
});
