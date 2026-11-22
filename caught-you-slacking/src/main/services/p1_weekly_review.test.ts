import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { SettingsService } from './settings.js';
import { ReportsService } from './reports.js';
import {
  getTrailingWeekRange,
  getCalendarWeekRange,
  shiftDateString,
  computeWeeklyReviewMetrics,
  exportWeeklyReviewMarkdown
} from '../engines/weekly_review_engine.js';

describe('P1.17 Weekly Review & Planning Service', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);
    const focus = new FocusService(storage, () => {});
    const breaks = new BreakService(storage, focus, () => {});
    const settings = new SettingsService(storage);
    const reports = new ReportsService(storage, focus, breaks, settings);
    return { storage, p1, focus, breaks, settings, reports };
  }

  describe('Trailing 7-Day Window & Timezone/DST Boundaries', () => {
    it('accurately computes 7 local calendar days for UTC and custom timezones', () => {
      const rangeUtc = getTrailingWeekRange('2026-11-20', 'UTC');
      expect(rangeUtc.fromDate).toBe('2026-11-14');
      expect(rangeUtc.toDate).toBe('2026-11-20');
      expect(rangeUtc.prevFromDate).toBe('2026-11-07');
      expect(rangeUtc.prevToDate).toBe('2026-11-13');
      expect(rangeUtc.startIso).toBe('2026-11-14T00:00:00.000Z');
      expect(rangeUtc.endIso).toBe('2026-11-21T00:00:00.000Z');

      const rangeNy = getTrailingWeekRange('2026-11-20', 'America/New_York');
      expect(rangeNy.fromDate).toBe('2026-11-14');
      expect(rangeNy.toDate).toBe('2026-11-20');
      expect(rangeNy.timeZone).toBe('America/New_York');
      // In Nov (EST, UTC-5), midnight local is 05:00:00 UTC
      expect(rangeNy.startIso).toBe('2026-11-14T05:00:00.000Z');
      expect(rangeNy.endIso).toBe('2026-11-21T05:00:00.000Z');
    });

    it('handles daylight saving time boundary transitions seamlessly', () => {
      // US Fall Back: Nov 1, 2026 (EDT UTC-4 -> EST UTC-5)
      const rangeDst = getTrailingWeekRange('2026-11-03', 'America/New_York');
      expect(rangeDst.fromDate).toBe('2026-10-28');
      expect(rangeDst.toDate).toBe('2026-11-03');
      expect(new Date(rangeDst.startIso).getTime()).toBeLessThan(new Date(rangeDst.endIso).getTime());

      // 7 days between start and end
      const diffHours = (new Date(rangeDst.endIso).getTime() - new Date(rangeDst.startIso).getTime()) / 3600000;
      // Due to fall back gaining 1 hour, interval is exactly 169 hours instead of 168
      expect(diffHours).toBe(169);
    });

    it('shifts date strings safely without floating point or UTC day leaks', () => {
      expect(shiftDateString('2026-11-20', -6)).toBe('2026-11-14');
      expect(shiftDateString('2026-03-01', -1)).toBe('2026-02-28');
      expect(shiftDateString('2024-03-01', -1)).toBe('2024-02-29'); // Leap year
      expect(shiftDateString('2026-12-31', 1)).toBe('2027-01-01');
    });
  });

  describe('Empty Data & Neutral Representation', () => {
    it('returns clean, neutral metrics when zero records exist in the 7-day interval', () => {
      const { storage } = createHarness();
      const { metrics, suggestedUnfinishedTasks } = computeWeeklyReviewMetrics(storage.raw, {
        date: '2026-11-20',
        timezone: 'UTC'
      });

      expect(metrics.fromDate).toBe('2026-11-14');
      expect(metrics.toDate).toBe('2026-11-20');
      expect(metrics.totalSessions).toBe(0);
      expect(metrics.completedSessions).toBe(0);
      expect(metrics.accumulatedFocusSeconds).toBe(0);
      expect(metrics.plannedMissions).toBe(0);
      expect(metrics.completedMissions).toBe(0);
      expect(metrics.carriedForwardMissions).toBe(0);
      expect(metrics.totalBreaks).toBe(0);
      expect(metrics.ritualsCompleted).toBe(0);
      expect(metrics.ritualsSkipped).toBe(0);
      expect(metrics.recoveryPrompts).toBe(0);
      expect(metrics.successfulReturns).toBe(0);
      expect(metrics.tasksCompleted).toBe(0);
      expect(suggestedUnfinishedTasks).toEqual([]);

      // Prior week warning for sparse history
      expect(metrics.hasAdequatePreviousData).toBe(false);
      expect(metrics.previousWeekWarning).toContain('Previous week has limited local history');

      // Scout reflection prompts are present and non-judgmental
      expect(metrics.reflectionPrompts.length).toBeGreaterThanOrEqual(4);
      expect(metrics.reflectionPrompts[0]).toContain('What helped you begin');
    });
  });

  describe('Focus Sessions, Missions, Tasks, and Recovery Calculations', () => {
    it('calculates planned vs completed missions and carried-forward missions', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      // Create tasks
      db.prepare("INSERT INTO tasks (id, title, status, created_at, completed_at) VALUES ('t1', 'Task 1', 'completed', '2026-11-10T10:00:00Z', '2026-11-15T12:00:00Z')").run();
      db.prepare("INSERT INTO tasks (id, title, status, created_at, completed_at) VALUES ('t2', 'Task 2', 'todo', '2026-11-10T10:00:00Z', null)").run();
      db.prepare("INSERT INTO tasks (id, title, status, created_at, completed_at) VALUES ('t3', 'Task 3', 'todo', '2026-11-10T10:00:00Z', null)").run();

      // Schedule t1 on 2026-11-15 (within week)
      db.prepare("INSERT INTO daily_plan_items (task_id, date, kind, sort_order, created_at) VALUES ('t1', '2026-11-15', 'task', 0, '2026-11-15T00:00:00Z')").run();
      // Schedule t2 on 2026-11-12 (before week) AND on 2026-11-16 (within week) -> carried forward!
      db.prepare("INSERT INTO daily_plan_items (task_id, date, kind, sort_order, created_at) VALUES ('t2', '2026-11-12', 'task', 0, '2026-11-12T00:00:00Z')").run();
      db.prepare("INSERT INTO daily_plan_items (task_id, date, kind, sort_order, created_at) VALUES ('t2', '2026-11-16', 'task', 0, '2026-11-16T00:00:00Z')").run();
      // Schedule t3 on 2026-11-18 (within week)
      db.prepare("INSERT INTO daily_plan_items (task_id, date, kind, sort_order, created_at) VALUES ('t3', '2026-11-18', 'task', 0, '2026-11-18T00:00:00Z')").run();

      const { metrics } = p1.getWeeklyReviewData({ date: '2026-11-20', timezone: 'UTC' });

      expect(metrics.plannedMissions).toBe(3); // t1 on 15th, t2 on 16th, t3 on 18th
      expect(metrics.completedMissions).toBe(1); // t1 completed
      expect(metrics.carriedForwardMissions).toBe(1); // t2 was on plan prior to 2026-11-14
      expect(metrics.dailyMissions.length).toBe(7);
    });

    it('calculates focus sessions breakdown and accumulated focus time', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      // 1 completed session (25m planned, 1500s accumulated)
      db.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fs1', 'Focus 1', 25, 1500, 'completed', '2026-11-15T09:00:00Z', '2026-11-15T09:25:00Z')
      `).run();

      // 1 paused session (30m planned, 600s accumulated)
      db.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at)
        VALUES ('fs2', 'Focus 2', 30, 600, 'paused', '2026-11-16T14:00:00Z')
      `).run();

      // 1 session ended early (50m planned, 300s accumulated)
      db.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fs3', 'Focus 3', 50, 300, 'cancelled', '2026-11-17T11:00:00Z', '2026-11-17T11:05:00Z')
      `).run();

      // 1 session outside the week window (should be excluded)
      db.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fs_out', 'Focus Out', 25, 1500, 'completed', '2026-11-05T09:00:00Z', '2026-11-05T09:25:00Z')
      `).run();

      const { metrics } = p1.getWeeklyReviewData({ date: '2026-11-20', timezone: 'UTC' });

      expect(metrics.totalSessions).toBe(3);
      expect(metrics.completedSessions).toBe(1);
      expect(metrics.pausedSessions).toBe(1);
      expect(metrics.endedEarlySessions).toBe(1);
      expect(metrics.accumulatedFocusSeconds).toBe(1500 + 600 + 300);
      expect(metrics.plannedFocusSeconds).toBe((25 + 30 + 50) * 60);
    });

    it('calculates tasks and project progress', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      db.prepare("INSERT INTO projects (id, name, description, status, color, created_at, updated_at) VALUES ('p1', 'Alpha Project', '', 'active', '#fff', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')").run();
      db.prepare("INSERT INTO tasks (id, title, project_id, status, created_at, completed_at) VALUES ('t1', 'Alpha Doc', 'p1', 'completed', '2026-11-15T00:00:00Z', '2026-11-16T10:00:00Z')").run();
      db.prepare("INSERT INTO tasks (id, title, project_id, status, created_at) VALUES ('t2', 'Alpha Code', 'p1', 'in_progress', '2026-11-17T00:00:00Z')").run();

      const { metrics } = p1.getWeeklyReviewData({ date: '2026-11-20', timezone: 'UTC' });

      expect(metrics.tasksCompleted).toBe(1);
      expect(metrics.tasksCreated).toBe(2);
      expect(metrics.projectProgress.length).toBe(1);
      expect(metrics.projectProgress[0]?.projectName).toBe('Alpha Project');
      expect(metrics.projectProgress[0]?.tasksCompleted).toBe(1);
      expect(metrics.projectProgress[0]?.activeTasks).toBe(1);
    });

    it('calculates breaks and recovery events without moral score', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      db.prepare("INSERT INTO break_sessions (id, planned_minutes, accumulated_seconds, status, started_at) VALUES ('b1', 5, 300, 'completed', '2026-11-15T10:00:00Z')").run();
      db.prepare("INSERT INTO distraction_events (id, app_name, message, created_at) VALUES ('d1', 'browser.exe', 'Social Media', '2026-11-16T10:00:00Z')").run();
      db.prepare("INSERT INTO distraction_events (id, app_name, message, created_at) VALUES ('d2', 'game.exe', 'Game', '2026-11-16T11:00:00Z')").run();
      db.prepare("INSERT INTO recovery_events (id, app_name, action, outcome, created_at) VALUES ('r1', 'browser.exe', 'restart', 'restarted', '2026-11-16T10:01:00Z')").run();
      db.prepare("INSERT INTO recovery_events (id, app_name, action, outcome, created_at) VALUES ('r2', 'game.exe', 'break', 'break', '2026-11-16T11:01:00Z')").run();

      const { metrics } = p1.getWeeklyReviewData({ date: '2026-11-20', timezone: 'UTC' });

      expect(metrics.totalBreaks).toBe(1);
      expect(metrics.completedBreaks).toBe(1);
      expect(metrics.accumulatedBreakSeconds).toBe(300);
      expect(metrics.recoveryPrompts).toBe(2);
      expect(metrics.successfulReturns).toBe(2); // restart + break outcome
      expect(metrics.recoveryActions.restart).toBe(1);
      expect(metrics.recoveryActions.break).toBe(1);
    });

    it('calculates completed and skipped rituals neutrally', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      db.prepare("INSERT INTO scout_rituals (id, name, ritual_type, enabled, created_at, last_skipped_at) VALUES ('r1', 'Morning Spark', 'morning', 1, '2026-11-01T00:00:00Z', '2026-11-16T08:00:00Z')").run();
      db.prepare("INSERT INTO scout_ritual_completions (id, ritual_id, completed_at, occurrence_date, note) VALUES ('c1', 'r1', '2026-11-15T08:00:00Z', '2026-11-15', 'Feeling grounded')").run();

      const { metrics } = p1.getWeeklyReviewData({ date: '2026-11-20', timezone: 'UTC' });

      expect(metrics.ritualsCompleted).toBe(1);
      expect(metrics.ritualsSkipped).toBe(1);
      expect(metrics.completedRitualItems[0]?.ritualName).toBe('Morning Spark');
      expect(metrics.completedRitualItems[0]?.note).toBe('Feeling grounded');
    });
  });

  describe('Optional Data Inclusion (Highlights and Mood/Energy)', () => {
    it('includes user-authored highlights when requested and excludes when disabled', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      db.prepare("INSERT INTO scout_journal (id, kind, title, body, created_at) VALUES ('j1', 'note', 'Weekly Insight', 'Break things into smaller steps', '2026-11-16T12:00:00Z')").run();
      db.prepare("INSERT INTO session_reflections (id, session_id, outcome, note, created_at) VALUES ('ref1', 's1', 'completed', 'Good steady pacing', '2026-11-16T13:00:00Z')").run();

      // Default: highlights included
      const withHighlights = p1.getWeeklyReviewData({ date: '2026-11-20', includeHighlights: true });
      expect(withHighlights.metrics.highlightsIncluded).toBe(true);
      expect(withHighlights.metrics.journalHighlights.length).toBe(1);
      expect(withHighlights.metrics.journalHighlights[0]?.title).toBe('Weekly Insight');
      expect(withHighlights.metrics.reflections.length).toBe(1);
      expect(withHighlights.metrics.reflections[0]?.note).toBe('Good steady pacing');

      // Disabled highlights
      const withoutHighlights = p1.getWeeklyReviewData({ date: '2026-11-20', includeHighlights: false });
      expect(withoutHighlights.metrics.highlightsIncluded).toBe(false);
      expect(withoutHighlights.metrics.journalHighlights.length).toBe(0);
      expect(withoutHighlights.metrics.reflections.length).toBe(0);
    });

    it('strictly excludes mood and energy data unless explicitly opted in', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      db.prepare("INSERT INTO mood_checkins (id, mood, energy, motivation, support_style, note, created_at) VALUES ('mc1', 'calm', 4, 4, 'gentle', 'Peaceful morning', '2026-11-16T08:00:00Z')").run();
      db.prepare("INSERT INTO mood_checkins (id, mood, energy, motivation, support_style, note, created_at) VALUES ('mc2', 'focused', 5, 4, 'direct', 'Ready to sprint', '2026-11-17T09:00:00Z')").run();

      // By default: mood/energy is excluded!
      const defaultRun = p1.getWeeklyReviewData({ date: '2026-11-20' });
      expect(defaultRun.metrics.moodEnergyIncluded).toBe(false);
      expect(defaultRun.metrics.moodCheckinsCount).toBe(0);
      expect(defaultRun.metrics.averageEnergy).toBeNull();
      expect(defaultRun.metrics.checkinNotes.length).toBe(0);

      // Explicit opt-in
      const optedIn = p1.getWeeklyReviewData({ date: '2026-11-20', includeMoodEnergy: true });
      expect(optedIn.metrics.moodEnergyIncluded).toBe(true);
      expect(optedIn.metrics.moodCheckinsCount).toBe(2);
      expect(optedIn.metrics.moodDistribution.calm).toBe(1);
      expect(optedIn.metrics.moodDistribution.focused).toBe(1);
      expect(optedIn.metrics.averageEnergy).toBe(4.5);
      expect(optedIn.metrics.averageMotivation).toBe(4);
      expect(optedIn.metrics.checkinNotes.length).toBe(2);
    });
  });

  describe('Previous Week Comparison & Adequate-Data Warning', () => {
    it('compares with prior 7 days when data exists and produces deltas without judgment', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      // Previous week: 2026-11-07 to 2026-11-13
      db.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fs_prev', 'Prev Focus', 25, 1200, 'completed', '2026-11-10T10:00:00Z', '2026-11-10T10:20:00Z')
      `).run();

      // Current week: 2026-11-14 to 2026-11-20
      db.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fs_curr', 'Curr Focus', 25, 1800, 'completed', '2026-11-16T10:00:00Z', '2026-11-16T10:30:00Z')
      `).run();

      const { metrics } = p1.getWeeklyReviewData({ date: '2026-11-20', timezone: 'UTC' });

      expect(metrics.hasAdequatePreviousData).toBe(true);
      expect(metrics.previousWeekWarning).toBeNull();
      expect(metrics.comparison).toBeDefined();
      expect(metrics.comparison?.prevFocusSeconds).toBe(1200);
      expect(metrics.comparison?.focusSecondsDelta).toBe(600); // +600s
      expect(metrics.comparison?.completedSessionsDelta).toBe(0); // 1 vs 1
    });
  });

  describe('Unfinished Commitments Suggestions & Explicit Carry-Forward', () => {
    it('suggests unfinished tasks without automatically moving or rescheduling them', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      db.prepare("INSERT INTO tasks (id, title, status, due_at, created_at) VALUES ('t_open', 'Open Task', 'todo', '2026-11-18', '2026-11-10T00:00:00Z')").run();
      db.prepare("INSERT INTO tasks (id, title, status, due_at, created_at) VALUES ('t_done', 'Done Task', 'completed', '2026-11-18', '2026-11-10T00:00:00Z')").run();

      const { suggestedUnfinishedTasks } = p1.getWeeklyReviewData({ date: '2026-11-20', timezone: 'UTC' });

      expect(suggestedUnfinishedTasks.length).toBe(1);
      expect(suggestedUnfinishedTasks[0]?.id).toBe('t_open');

      // Crucial: Task has NOT been modified in DB
      const task = db.prepare('SELECT status, due_at FROM tasks WHERE id = ?').get('t_open') as { status: string; due_at: string };
      expect(task.status).toBe('todo');
      expect(task.due_at).toBe('2026-11-18');
    });

    it('explicitly carries forward selected tasks with new due dates and daily plan entries', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      db.prepare("INSERT INTO tasks (id, title, status, due_at, created_at) VALUES ('t_carry', 'Important Report', 'todo', '2026-11-16', '2026-11-10T00:00:00Z')").run();
      db.prepare("INSERT INTO tasks (id, title, status, due_at, created_at) VALUES ('t_leave', 'Minor Cleanup', 'todo', '2026-11-16', '2026-11-10T00:00:00Z')").run();

      // Save weekly review explicitly carrying forward t_carry with new date 2026-11-25 and adding to daily plan
      const saved = p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        reflectionNotes: 'Honest look at pacing. Keeping next week sustainable.',
        priorities: ['Draft report outline', 'Protect afternoon break'],
        carriedTasks: [
          {
            taskId: 't_carry',
            newDueDate: '2026-11-25',
            addToDailyPlanDate: '2026-11-21'
          }
        ]
      });

      expect(saved).toBeDefined();
      expect(saved.priorities).toEqual(['Draft report outline', 'Protect afternoon break']);
      expect(saved.carriedTasks.length).toBe(1);
      expect(saved.carriedTasks[0]?.taskId).toBe('t_carry');
      expect(saved.carriedTasks[0]?.newDueDate).toBe('2026-11-25');

      // Verify task in DB updated
      const carriedTaskInDb = db.prepare('SELECT due_at FROM tasks WHERE id = ?').get('t_carry') as { due_at: string };
      expect(carriedTaskInDb.due_at).toBe('2026-11-25');

      // Verify task_history entry recorded
      const historyRow = db.prepare("SELECT * FROM task_history WHERE task_id = ? AND change_type = 'due_date'").get('t_carry');
      expect(historyRow).toBeDefined();

      // Verify daily_plan_items entry added
      const planRow = db.prepare('SELECT * FROM daily_plan_items WHERE task_id = ? AND date = ?').get('t_carry', '2026-11-21');
      expect(planRow).toBeDefined();

      // Verify t_leave was NOT touched
      const leaveTaskInDb = db.prepare('SELECT due_at FROM tasks WHERE id = ?').get('t_leave') as { due_at: string };
      expect(leaveTaskInDb.due_at).toBe('2026-11-16');
    });
  });

  describe('CRUD Lifecycle, Milestones, Basecamp Unlocks & Data Controls', () => {
    it('supports full review lifecycle: save, get, list, update, and delete', () => {
      const { p1 } = createHarness();

      const created = p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        reflectionNotes: 'First review notes.',
        priorities: ['Deep focus on API']
      });

      expect(created.id).toBeDefined();

      // Get by id
      const retrieved = p1.getWeeklyReviewRecord(created.id);
      expect(retrieved?.reflectionNotes).toBe('First review notes.');
      expect(retrieved?.priorities).toEqual(['Deep focus on API']);

      // List
      const list = p1.listWeeklyReviews();
      expect(list.length).toBe(1);
      expect(list[0]?.id).toBe(created.id);

      // Update
      const updated = p1.updateWeeklyReview({
        id: created.id,
        reflectionNotes: 'Updated review notes with extra clarity.',
        priorities: ['Deep focus on API', 'Write comprehensive tests']
      });
      expect(updated.reflectionNotes).toBe('Updated review notes with extra clarity.');
      expect(updated.priorities.length).toBe(2);

      // Delete
      p1.deleteWeeklyReview(created.id);
      expect(p1.getWeeklyReviewRecord(created.id)).toBeNull();
      expect(p1.listWeeklyReviews().length).toBe(0);
    });

    it('unlocks Basecamp Fireside Library, Weekly Horizon, and Scout milestone upon saving a review', () => {
      const { p1 } = createHarness();

      // Before review: items locked
      const beforeState = p1.getBasecampState();
      const observatoryBefore = beforeState.items.find(i => i.code === 'starlit-observatory');
      const tokenBefore = beforeState.items.find(i => i.code === 'weekly-horizon');
      expect(observatoryBefore?.isUnlocked).toBe(false);
      expect(tokenBefore?.isUnlocked).toBe(false);

      // Save review
      p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        reflectionNotes: 'Weekly milestone reflection.'
      });

      // After review: unlocked!
      const afterState = p1.getBasecampState();
      const observatoryAfter = afterState.items.find(i => i.code === 'starlit-observatory');
      const tokenAfter = afterState.items.find(i => i.code === 'weekly-horizon');
      expect(observatoryAfter?.isUnlocked).toBe(true);
      expect(tokenAfter?.isUnlocked).toBe(true);

      // Milestone earned
      const milestones = p1.getMilestones();
      const weeklyMilestone = milestones.find(m => m.code === 'first_weekly_review');
      expect(weeklyMilestone).toBeDefined();
    });

    it('exports weekly_reviews in ReportsService and allows history deletion', () => {
      const { p1, reports } = createHarness();

      p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        reflectionNotes: 'Export test review.'
      });

      // 1. Data export contains weekly_reviews
      const exported = reports.generateExport();
      expect(exported.includedTables).toContain('weekly_reviews');
      const exportedReviews = exported.data.weekly_reviews as Array<{ id: string }>;
      expect(exportedReviews.length).toBe(1);

      // 2. Data deletion removes weekly_reviews under mood_and_reflections or weekly_reviews category
      const deletion = reports.deleteHistory({ categories: ['weekly_reviews'] });
      expect(deletion.deletedCategories).toContain('weekly_reviews');
      expect(p1.listWeeklyReviews().length).toBe(0);
    });
  });

  describe('P1.6 Calendar Week Start Preference (Sunday vs Monday)', () => {
    it('computes Monday-to-Sunday calendar week boundaries accurately for any weekday', () => {
      // 2026-11-18 is a Wednesday
      const rangeWed = getCalendarWeekRange('2026-11-18', 'UTC', 'monday');
      expect(rangeWed.fromDate).toBe('2026-11-16'); // Monday
      expect(rangeWed.toDate).toBe('2026-11-22');   // Sunday
      expect(rangeWed.prevFromDate).toBe('2026-11-09'); // Previous Monday
      expect(rangeWed.prevToDate).toBe('2026-11-15');   // Previous Sunday

      // 2026-11-22 is a Sunday (end of week)
      const rangeSun = getCalendarWeekRange('2026-11-22', 'UTC', 'monday');
      expect(rangeSun.fromDate).toBe('2026-11-16');
      expect(rangeSun.toDate).toBe('2026-11-22');

      // 2026-11-16 is a Monday (start of week)
      const rangeMon = getCalendarWeekRange('2026-11-16', 'UTC', 'monday');
      expect(rangeMon.fromDate).toBe('2026-11-16');
      expect(rangeMon.toDate).toBe('2026-11-22');
    });

    it('computes Sunday-to-Saturday calendar week boundaries accurately for any weekday', () => {
      // 2026-11-18 is a Wednesday
      const rangeWed = getCalendarWeekRange('2026-11-18', 'UTC', 'sunday');
      expect(rangeWed.fromDate).toBe('2026-11-15'); // Sunday
      expect(rangeWed.toDate).toBe('2026-11-21');   // Saturday
      expect(rangeWed.prevFromDate).toBe('2026-11-08'); // Previous Sunday
      expect(rangeWed.prevToDate).toBe('2026-11-14');   // Previous Saturday

      // 2026-11-15 is a Sunday (start of week)
      const rangeSun = getCalendarWeekRange('2026-11-15', 'UTC', 'sunday');
      expect(rangeSun.fromDate).toBe('2026-11-15');
      expect(rangeSun.toDate).toBe('2026-11-21');

      // 2026-11-21 is a Saturday (end of week)
      const rangeSat = getCalendarWeekRange('2026-11-21', 'UTC', 'sunday');
      expect(rangeSat.fromDate).toBe('2026-11-15');
      expect(rangeSat.toDate).toBe('2026-11-21');
    });

    it('handles leap year boundaries correctly across calendar weeks', () => {
      // 2024-02-28 is a Wednesday in a leap year
      const rangeLeapMon = getCalendarWeekRange('2024-02-28', 'UTC', 'monday');
      expect(rangeLeapMon.fromDate).toBe('2024-02-26');
      expect(rangeLeapMon.toDate).toBe('2024-03-03'); // Spans Feb 29 leap day!
    });

    it('respects stored week_start preference in scout_preferences when computing review metrics', () => {
      const { p1 } = createHarness();

      // Default with no preference set -> trailing 7 days
      const defaultData = p1.getWeeklyReviewData({ date: '2026-11-20' });
      expect(defaultData.metrics.fromDate).toBe('2026-11-14');
      expect(defaultData.metrics.toDate).toBe('2026-11-20');

      // Save preference for Monday start
      p1.savePreference('week_start', 'monday');

      const mondayData = p1.getWeeklyReviewData({ date: '2026-11-20' }); // Friday
      expect(mondayData.metrics.fromDate).toBe('2026-11-16'); // Monday
      expect(mondayData.metrics.toDate).toBe('2026-11-22');   // Sunday

      // Explicit override takes precedence
      const sundayOverride = p1.getWeeklyReviewData({ date: '2026-11-20', weekStart: 'sunday' });
      expect(sundayOverride.metrics.fromDate).toBe('2026-11-15'); // Sunday
      expect(sundayOverride.metrics.toDate).toBe('2026-11-21');   // Saturday
    });
  });

  describe('P1.6 One-Click Markdown Export', () => {
    it('formats a complete weekly review record into clean, readable GitHub Flavored Markdown', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      // Seed data
      db.prepare("INSERT INTO tasks (id, title, status, created_at, completed_at) VALUES ('t1', 'Refactor Audio Pipeline', 'completed', '2026-11-10T00:00:00Z', '2026-11-16T10:00:00Z')").run();
      db.prepare("INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at) VALUES ('fs1', 'Audio Focus', 25, 1500, 'completed', '2026-11-16T09:00:00Z', '2026-11-16T09:25:00Z')").run();

      const saved = p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        reflectionNotes: 'Honest pacing was the key to staying calm this week.',
        priorities: ['Protect morning routines', 'Deploy staging update'],
        includeHighlights: true,
        includeMoodEnergy: true
      });

      const markdown = p1.exportWeeklyReviewMarkdown(saved.id);

      expect(typeof markdown).toBe('string');
      expect(markdown).toContain('# Scout Weekly Review & Horizon');
      expect(markdown).toContain('## 1. Summary Overview');
      expect(markdown).toContain('## 2. Daily Mission Breakdown');
      expect(markdown).toContain('## 3. Tasks & Projects Completed');
      expect(markdown).toContain('**Refactor Audio Pipeline**');
      expect(markdown).toContain('## 4. Next-Week Priorities & Intentions');
      expect(markdown).toContain('1. **Protect morning routines**');
      expect(markdown).toContain('2. **Deploy staging update**');
      expect(markdown).toContain('## 5. Reflections & Takeaways');
      expect(markdown).toContain('Honest pacing was the key to staying calm this week.');
      expect(markdown).toContain('## 7. Voluntary Mood & Energy Trends');
      expect(markdown).toContain('Scout is by your side.');
    });

    it('throws when exporting a non-existent review ID', () => {
      const { p1 } = createHarness();
      expect(() => p1.exportWeeklyReviewMarkdown('non-existent-id')).toThrow('Weekly review not found');
    });
  });

  describe('P1.6 Direct Mission Pre-Allocation into daily_plan_items', () => {
    it('creates tasks and pre-allocates missions to daily plan dates upon saving review', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      const saved = p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        reflectionNotes: 'Planning next week with kindness.',
        priorityMissions: [
          {
            title: 'Design Landing Page Wireframes',
            targetDate: '2026-11-23',
            priority: 'high'
          },
          {
            title: 'Audit Contrast in High Contrast Mode',
            targetDate: '2026-11-24',
            priority: 'medium'
          }
        ]
      });

      // Priorities list contains the mission titles
      expect(saved.priorities).toContain('Design Landing Page Wireframes');
      expect(saved.priorities).toContain('Audit Contrast in High Contrast Mode');

      // Verify tasks created in SQLite tasks table
      const task1 = db.prepare("SELECT * FROM tasks WHERE title = 'Design Landing Page Wireframes'").get() as {
        id: string;
        title: string;
        priority: string;
        due_at: string;
        status: string;
      };
      expect(task1).toBeDefined();
      expect(task1.priority).toBe('high');
      expect(task1.due_at).toBe('2026-11-23');
      expect(task1.status).toBe('todo');

      const task2 = db.prepare("SELECT * FROM tasks WHERE title = 'Audit Contrast in High Contrast Mode'").get() as {
        id: string;
        title: string;
        priority: string;
        due_at: string;
      };
      expect(task2).toBeDefined();
      expect(task2.priority).toBe('medium');
      expect(task2.due_at).toBe('2026-11-24');

      // Verify daily_plan_items entries pre-allocated
      const planItem1 = db.prepare('SELECT * FROM daily_plan_items WHERE task_id = ? AND date = ?').get(task1.id, '2026-11-23');
      expect(planItem1).toBeDefined();

      const planItem2 = db.prepare('SELECT * FROM daily_plan_items WHERE task_id = ? AND date = ?').get(task2.id, '2026-11-24');
      expect(planItem2).toBeDefined();

      // Verify task_history audit trail
      const historyRow = db.prepare("SELECT * FROM task_history WHERE task_id = ? AND change_type = 'created'").get(task1.id);
      expect(historyRow).toBeDefined();
    });

    it('prevents duplicate daily plan items when re-allocating or re-saving identical missions', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      // First save
      p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        priorityMissions: [
          {
            title: 'Refactor Cache Layer',
            targetDate: '2026-11-23'
          }
        ]
      });

      // Second save with exact same mission and target date
      p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        priorityMissions: [
          {
            title: 'Refactor Cache Layer',
            targetDate: '2026-11-23'
          }
        ]
      });

      const task = db.prepare("SELECT id FROM tasks WHERE title = 'Refactor Cache Layer'").get() as { id: string };
      expect(task).toBeDefined();

      const planRows = db.prepare('SELECT * FROM daily_plan_items WHERE task_id = ? AND date = ?').all(task.id, '2026-11-23');
      expect(planRows.length).toBe(1); // Idempotent! Zero duplicates.
    });
  });

  describe('P1.6 Acceptance: Deterministic Summary Fixtures & Skippable Step Flow', () => {
    it('matches exact deterministic fixtures across missions, focus, breaks, rituals, and mood check-ins', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      // Fixture: 2 completed tasks, 1 in-progress task
      db.prepare("INSERT INTO tasks (id, title, status, created_at, completed_at) VALUES ('fix_t1', 'Fix CSS Overflow', 'completed', '2026-11-15T08:00:00Z', '2026-11-16T10:00:00Z')").run();
      db.prepare("INSERT INTO tasks (id, title, status, created_at, completed_at) VALUES ('fix_t2', 'Write Unit Tests', 'completed', '2026-11-15T08:00:00Z', '2026-11-17T15:00:00Z')").run();
      db.prepare("INSERT INTO tasks (id, title, status, created_at, completed_at) VALUES ('fix_t3', 'Review PR Draft', 'todo', '2026-11-15T08:00:00Z', null)").run();

      // Schedule all 3 on daily plan
      db.prepare("INSERT INTO daily_plan_items (task_id, date, kind, sort_order, created_at) VALUES ('fix_t1', '2026-11-16', 'task', 0, '2026-11-16T00:00:00Z')").run();
      db.prepare("INSERT INTO daily_plan_items (task_id, date, kind, sort_order, created_at) VALUES ('fix_t2', '2026-11-17', 'task', 0, '2026-11-17T00:00:00Z')").run();
      db.prepare("INSERT INTO daily_plan_items (task_id, date, kind, sort_order, created_at) VALUES ('fix_t3', '2026-11-18', 'task', 0, '2026-11-18T00:00:00Z')").run();

      // Fixture: 1 completed session (25m / 1500s) + 1 early ended session (15m planned, 600s accumulated)
      db.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fix_fs1', 'Deep Work 1', 25, 1500, 'completed', '2026-11-16T09:00:00Z', '2026-11-16T09:25:00Z')
      `).run();
      db.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fix_fs2', 'Deep Work 2', 15, 600, 'ended_early', '2026-11-17T11:00:00Z', '2026-11-17T11:10:00Z')
      `).run();

      // Fixture: 1 completed break (300s)
      db.prepare(`
        INSERT INTO break_sessions (id, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fix_b1', 5, 300, 'completed', '2026-11-16T09:25:00Z', '2026-11-16T09:30:00Z')
      `).run();

      // Fixture: 1 completed ritual
      db.prepare(`
        INSERT INTO scout_rituals (id, name, ritual_type, time_of_day, enabled, sort_order, days_of_week_json, created_at)
        VALUES ('fix_r1', 'Morning Intention', 'morning', '08:30', 1, 0, '[1,2,3,4,5]', '2026-11-10T00:00:00Z')
      `).run();
      db.prepare(`
        INSERT INTO scout_ritual_completions (id, ritual_id, completed_at, occurrence_date, note)
        VALUES ('fix_rc1', 'fix_r1', '2026-11-16T08:35:00Z', '2026-11-16', 'Centered and ready')
      `).run();

      // Compute review data
      const data = p1.getWeeklyReviewData({
        date: '2026-11-20',
        timezone: 'UTC',
        includeHighlights: true
      });

      const m = data.metrics;
      expect(m.plannedMissions).toBe(3);
      expect(m.completedMissions).toBe(2);
      expect(m.tasksCompleted).toBe(2);
      expect(m.completedSessions).toBe(1);
      expect(m.endedEarlySessions).toBe(1);
      expect(m.accumulatedFocusSeconds).toBe(2100); // 1500 + 600
      expect(m.completedBreaks).toBe(1);
      expect(m.accumulatedBreakSeconds).toBe(300);
      expect(m.ritualsCompleted).toBe(1);
    });

    it('supports completely skippable steps: saves partial reviews gracefully', () => {
      const { p1 } = createHarness();

      // Case A: User fills only wins, skips all other steps
      const winsOnly = p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        wins: ['Maintained consistent sleep', 'Kept desk tidy']
      });
      expect(winsOnly.wins).toEqual(['Maintained consistent sleep', 'Kept desk tidy']);
      expect(winsOnly.obstacles).toEqual([]);
      expect(winsOnly.oneChange).toBeUndefined();
      expect(winsOnly.priorities).toEqual([]);

      // Case B: User fills only obstacles and one change
      const obsOnly = p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        obstacles: ['Midday context switching'],
        oneChange: 'Put phone in another room during morning sprint'
      });
      expect(obsOnly.obstacles).toEqual(['Midday context switching']);
      expect(obsOnly.oneChange).toBe('Put phone in another room during morning sprint');
      expect(obsOnly.wins).toEqual([]);

      // Case C: User skips everything and saves empty review
      const emptyReview = p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC'
      });
      expect(emptyReview.id).toBeDefined();
      expect(emptyReview.reflectionNotes).toBe('');
    });

    it('integrates with P1.2 memory proposal flow on user opt-in', () => {
      const { storage, p1 } = createHarness();
      const db = storage.raw;

      p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        wins: ['Discovered afternoon walks reset cognitive fatigue'],
        proposeMemory: {
          title: 'Afternoon walks are high-yield resets',
          body: 'Noticed clarity returns reliably after 15m walk.',
          memoryType: 'preference'
        }
      });

      // Memory proposal must exist in scout_journal
      const proposal = db.prepare("SELECT * FROM scout_journal WHERE kind = 'memory' AND title = 'Afternoon walks are high-yield resets'").get() as {
        id: string;
        kind: string;
        proposal_status: string;
        is_approved_memory: number;
        scout_may_mention: number;
      };

      expect(proposal).toBeDefined();
      expect(proposal.proposal_status).toBe('proposed');
      expect(proposal.is_approved_memory).toBe(0); // Requires user approval in Journal tab
      expect(proposal.scout_may_mention).toBe(0);  // Scout is never allowed to mention unapproved memories
    });

    it('exports wins, obstacles, and one change properly in Markdown', () => {
      const { p1 } = createHarness();

      const saved = p1.saveWeeklyReview({
        toDate: '2026-11-20',
        timeZone: 'UTC',
        wins: ['Launched v2 backend', 'Zero build regressions'],
        obstacles: ['Energy slump on Thursday afternoon'],
        oneChange: 'Block 2-3pm as quiet reading window',
        reflectionNotes: 'A balanced and grounding week overall.'
      });

      const md = p1.exportWeeklyReviewMarkdown(saved.id);

      expect(md).toContain('### Key Wins & Celebrations');
      expect(md).toContain('- 🏆 Launched v2 backend');
      expect(md).toContain('- 🏆 Zero build regressions');
      expect(md).toContain('### What Got In The Way');
      expect(md).toContain('- 🚧 Energy slump on Thursday afternoon');
      expect(md).toContain('### One Focused Change For Next Week');
      expect(md).toContain('> "Block 2-3pm as quiet reading window"');
      expect(md).toContain('### General Reflections');
      expect(md).toContain('> "A balanced and grounding week overall."');
    });
  });
});
