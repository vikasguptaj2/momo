import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { ReportsService } from './reports.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { SettingsService } from './settings.js';
import { ProductivityService } from './productivity.js';
import { P1Service } from './p1.js';
import type { HistoryDeletionCategory } from '../../shared/types.js';

describe('P0.10 Reports and Privacy Service', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const settings = new SettingsService(storage);
    const focus = new FocusService(storage, () => {});
    const breaks = new BreakService(storage, focus, () => {});
    const productivity = new ProductivityService(storage);
    const reports = new ReportsService(storage, focus, breaks, settings, () => productivity.getProfile());
    return { storage, settings, focus, breaks, productivity, reports };
  }

  describe('Report calculations from persisted data', () => {
    it('calculates foreground active time, excluded idle time, and category breakdowns', () => {
      const { storage, reports } = createHarness();
      const targetDate = '2026-06-15';
      const tz = 'UTC';

      // Insert activity segments: productive, distracting, unclassified
      storage.raw.prepare(`
        INSERT INTO activity_segments (id, app_name, window_title, category, started_at, ended_at, duration_seconds)
        VALUES
          ('act-1', 'code.exe', 'index.ts', 'productive', '2026-06-15T10:00:00.000Z', '2026-06-15T10:30:00.000Z', 1800),
          ('act-2', 'twitter.exe', 'Feed', 'distracting', '2026-06-15T11:00:00.000Z', '2026-06-15T11:10:00.000Z', 600),
          ('act-3', 'unknown.exe', 'Window', 'unclassified', '2026-06-15T12:00:00.000Z', '2026-06-15T12:05:00.000Z', 300)
      `).run();

      // Insert idle segment (should be excluded from totalActiveSeconds)
      storage.raw.prepare(`
        INSERT INTO idle_segments (id, started_at, ended_at, duration_seconds)
        VALUES ('idle-1', '2026-06-15T13:00:00.000Z', '2026-06-15T13:15:00.000Z', 900)
      `).run();

      const report = reports.generateDailyReport(targetDate, tz);

      expect(report.productiveSeconds).toBe(1800);
      expect(report.distractingSeconds).toBe(600);
      expect(report.unclassifiedSeconds).toBe(300);
      expect(report.totalActiveSeconds).toBe(2700); // 1800 + 600 + 300
      expect(report.idleSeconds).toBe(900); // Excluded from totalActiveSeconds

      expect(report.topApps.length).toBe(3);
      expect(report.topApps[0]?.appName).toBe('code.exe');
      expect(report.topApps[0]?.durationSeconds).toBe(1800);
    });

    it('distinguishes focus planned vs accumulated time, and completed vs early ended sessions', () => {
      const { storage, reports } = createHarness();
      const targetDate = '2026-06-15';
      const tz = 'UTC';

      storage.raw.prepare(`
        INSERT INTO focus_sessions (id, task_id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES
          ('f-1', 't-1', 'Build API', '2026-06-15T09:00:00.000Z', 50, 3000, 'completed'),
          ('f-2', 't-2', 'Fix Bug', '2026-06-15T14:00:00.000Z', 25, 600, 'cancelled')
      `).run();

      const report = reports.generateDailyReport(targetDate, tz);

      expect(report.sessionCount).toBe(2);
      expect(report.focusPlannedSeconds).toBe((50 + 25) * 60);
      expect(report.focusSeconds).toBe(3600); // 3000 + 600
      expect(report.completedSessions).toBe(1);
      expect(report.sessionsEndedEarly).toBe(1);
    });

    it('accurately tracks daily missions planned, completed, and carried forward', () => {
      const { storage, reports } = createHarness();
      const tz = 'UTC';

      // Prior day plan
      storage.raw.prepare(`
        INSERT INTO daily_plan_items (date, task_id, kind, created_at)
        VALUES ('2026-06-14', 't-carried', 'mission', '2026-06-14T08:00:00.000Z')
      `).run();

      // Today's tasks
      storage.raw.prepare(`
        INSERT INTO tasks (id, title, status, completed_at, created_at, updated_at)
        VALUES
          ('t-carried', 'Old Task', 'completed', '2026-06-15T10:00:00.000Z', '2026-06-14T08:00:00.000Z', ''),
          ('t-new', 'New Task', 'todo', NULL, '2026-06-15T08:00:00.000Z', '')
      `).run();

      // Today's plan
      storage.raw.prepare(`
        INSERT INTO daily_plan_items (date, task_id, kind, created_at)
        VALUES
          ('2026-06-15', 't-carried', 'mission', '2026-06-15T08:00:00.000Z'),
          ('2026-06-15', 't-new', 'mission', '2026-06-15T08:00:00.000Z')
      `).run();

      const report = reports.generateDailyReport('2026-06-15', tz);

      expect(report.plannedMissions).toBe(2);
      expect(report.completedMissions).toBe(1);
      expect(report.carriedForwardMissions).toBe(1);
    });

    it('tracks breaks planned, actual, and completed', () => {
      const { storage, reports } = createHarness();
      const targetDate = '2026-06-15';
      const tz = 'UTC';

      storage.raw.prepare(`
        INSERT INTO break_sessions (id, focus_session_id, kind, planned_minutes, started_at, accumulated_seconds, status)
        VALUES
          ('b-1', 'f-1', 'short', 5, '2026-06-15T11:00:00.000Z', 300, 'completed'),
          ('b-2', 'f-1', 'long', 15, '2026-06-15T15:00:00.000Z', 600, 'cancelled')
      `).run();

      const report = reports.generateDailyReport(targetDate, tz);

      expect(report.breakPlannedSeconds).toBe((5 + 15) * 60);
      expect(report.breakSeconds).toBe(900);
      expect(report.completedBreaks).toBe(1);
    });

    it('tracks distraction reminders and categorizes recovery actions', () => {
      const { storage, reports } = createHarness();
      const targetDate = '2026-06-15';
      const tz = 'UTC';

      storage.raw.prepare(`
        INSERT INTO distraction_events (id, app_name, created_at, message)
        VALUES
          ('d-1', 'youtube.exe', '2026-06-15T10:15:00.000Z', 'Distraction alert'),
          ('d-2', 'reddit.exe', '2026-06-15T11:30:00.000Z', 'Distraction alert')
      `).run();

      storage.raw.prepare(`
        INSERT INTO recovery_events (id, focus_session_id, app_name, action, outcome, created_at)
        VALUES
          ('r-1', 'f-1', 'youtube.exe', 'restart', 'resumed', '2026-06-15T10:16:00.000Z'),
          ('r-2', 'f-1', 'reddit.exe', 'break', 'started_break', '2026-06-15T11:31:00.000Z')
      `).run();

      const report = reports.generateDailyReport(targetDate, tz);

      expect(report.distractionCount).toBe(2);
      expect(report.recoveryPrompts).toBe(2);
      expect(report.successfulRecoveries).toBe(1); // restart
      expect(report.recoveryActions.restart).toBe(1);
      expect(report.recoveryActions.break).toBe(1);
      expect(report.recoveryActions.intentional).toBe(0);
      expect(report.recoveryActions.dismiss).toBe(0);
      expect(report.recoveryActions.snooze).toBe(0);
      expect(report.recoveryActions.replan).toBe(0);
    });

    it('includes self-reported checkins and reflections without algorithmic scoring', () => {
      const { storage, reports } = createHarness();
      const targetDate = '2026-06-15';
      const tz = 'UTC';

      storage.raw.prepare(`
        INSERT INTO mood_checkins (id, mood, energy, motivation, support_style, note, created_at)
        VALUES ('chk-1', 'calm', 4, 4, 'encouragement', 'Ready for deep work', '2026-06-15T09:00:00.000Z')
      `).run();

      storage.raw.prepare(`
        INSERT INTO session_reflections (id, session_id, outcome, note, next_action, created_at)
        VALUES ('ref-1', 'f-1', 'completed', 'Finished landing layout', 'Add responsiveness', '2026-06-15T09:50:00.000Z')
      `).run();

      const report = reports.generateDailyReport(targetDate, tz);

      expect(report.checkins?.length).toBe(1);
      expect(report.checkins?.[0]?.mood).toBe('calm');
      expect(report.checkins?.[0]?.energy).toBe(4);

      expect(report.reflections?.length).toBe(1);
      expect(report.reflections?.[0]?.outcome).toBe('completed');
      expect(report.reflections?.[0]?.nextAction).toBe('Add responsiveness');
      expect(report.taskOutcomes.completed).toBe(1);
    });
  });

  describe('Timezone and day-boundary handling', () => {
    it('correctly attributes events to local calendar date across UTC day boundaries', () => {
      const { storage, reports } = createHarness();
      // In New York (EDT, UTC-4), 2026-06-15 23:30 local is 2026-06-16T03:30:00.000Z
      const nyTz = 'America/New_York';

      storage.raw.prepare(`
        INSERT INTO activity_segments (id, app_name, window_title, category, started_at, ended_at, duration_seconds)
        VALUES
          ('act-ny-night', 'code.exe', 'late.ts', 'productive', '2026-06-16T03:30:00.000Z', '2026-06-16T03:45:00.000Z', 900),
          ('act-ny-next-day', 'code.exe', 'next.ts', 'productive', '2026-06-16T15:00:00.000Z', '2026-06-16T15:30:00.000Z', 1800)
      `).run();

      // June 15 report in America/New_York should include the 03:30 UTC event (which is 23:30 local June 15)
      const reportJune15 = reports.generateDailyReport('2026-06-15', nyTz);
      expect(reportJune15.productiveSeconds).toBe(900);

      // June 16 report in America/New_York should include the 15:00 UTC event (which is 11:00 local June 16)
      const reportJune16 = reports.generateDailyReport('2026-06-16', nyTz);
      expect(reportJune16.productiveSeconds).toBe(1800);
    });
  });

  describe('Empty day handling', () => {
    it('returns zeroed metrics and empty arrays without errors when no activity is recorded', () => {
      const { reports } = createHarness();
      const report = reports.generateDailyReport('2026-01-01', 'UTC');

      expect(report.date).toBe('2026-01-01');
      expect(report.totalActiveSeconds).toBe(0);
      expect(report.idleSeconds).toBe(0);
      expect(report.productiveSeconds).toBe(0);
      expect(report.distractingSeconds).toBe(0);
      expect(report.unclassifiedSeconds).toBe(0);
      expect(report.topApps).toEqual([]);
      expect(report.sessionCount).toBe(0);
      expect(report.completedSessions).toBe(0);
      expect(report.sessionsEndedEarly).toBe(0);
      expect(report.plannedMissions).toBe(0);
      expect(report.completedMissions).toBe(0);
      expect(report.carriedForwardMissions).toBe(0);
      expect(report.breakSeconds).toBe(0);
      expect(report.completedBreaks).toBe(0);
      expect(report.distractionCount).toBe(0);
      expect(report.recoveryPrompts).toBe(0);
      expect(report.successfulRecoveries).toBe(0);
      expect(report.checkins).toEqual([]);
      expect(report.reflections).toEqual([]);
    });
  });

  describe('Data export and credential exclusion', () => {
    it('generates versioned export payload with metadata and zero credential leak', () => {
      const { storage, reports } = createHarness();

      // Insert some sensitive-sounding settings or mock data
      storage.raw.prepare(`
        INSERT INTO user_settings (key, value)
        VALUES
          ('oauth_access_token', 'secret-access-token-123'),
          ('browser_bridge_pairing_token', 'bridge-token-xyz'),
          ('theme', 'midnight')
      `).run();

      const exportPayload = reports.generateExport();

      expect(exportPayload.product).toBe('CaughtYouSlacking');
      expect(exportPayload.schemaVersion).toBe(4);
      expect(exportPayload.formatVersion).toBe('1.0.0');
      expect(exportPayload.includedTables).toBeInstanceOf(Array);
      expect(exportPayload.excludedCategories).toBeInstanceOf(Array);
      expect(exportPayload.privacyNotice).toContain('application foreground');

      // Sensitive categories must be listed in excludedCategories
      expect(exportPayload.excludedCategories).toContain('oauth_access_tokens');
      expect(exportPayload.excludedCategories).toContain('browser_pairing_tokens');

      // Verify that no keys with token, secret, password leak into export payload
      const exportedJson = JSON.stringify(exportPayload.data);
      expect(exportedJson).not.toContain('secret-access-token-123');
      expect(exportedJson).not.toContain('bridge-token-xyz');
      expect(exportedJson).toContain('midnight');
    });

    it('excludes journal and memories by default unless explicitly opted in', () => {
      const { storage, reports } = createHarness();
      new P1Service(storage.raw);
      storage.raw.prepare(`
        INSERT INTO scout_journal (id, kind, title, body, created_at)
        VALUES ('j-1', 'note', 'Secret Diary Entry', 'Deep personal thoughts and confidential notes', '2026-11-20T10:00:00.000Z')
      `).run();

      const defaultExport = reports.generateExport();
      expect(defaultExport.data.scout_journal).toEqual([]);
      expect(defaultExport.excludedCategories).toContain('journal_and_memories_unselected');
      expect(JSON.stringify(defaultExport.data)).not.toContain('Deep personal thoughts');

      const selectedExport = reports.generateExport({ includeJournalAndMemories: true });
      expect(selectedExport.data.scout_journal).toHaveLength(1);
      expect(JSON.stringify(selectedExport.data)).toContain('Deep personal thoughts');
    });
  });

  describe('History deletion scopes and active session guards', () => {
    it('blocks deletion when a focus session is active', () => {
      const { focus, reports } = createHarness();
      focus.start({ taskTitle: 'Running Focus', plannedMinutes: 25 });

      expect(() => reports.deleteHistory()).toThrow('Cannot delete history while a focus session is active');
    });

    it('blocks deletion when a timed break is active', () => {
      const { breaks, reports } = createHarness();
      breaks.start(5, 'short');

      expect(() => reports.deleteHistory()).toThrow('Cannot delete history while a break is active');
    });

    it('preserves user profile, tasks, projects, workspace presets, app rules, and user settings on standard delete', () => {
      const { storage, reports } = createHarness();

      // Seed persistent entities
      storage.raw.prepare(`
        INSERT INTO projects (id, name, color, created_at, updated_at)
        VALUES ('p-1', 'Core Project', '#d6a84b', '2026-06-15T08:00:00.000Z', '')
      `).run();

      storage.raw.prepare(`
        INSERT INTO tasks (id, title, project_id, created_at, updated_at)
        VALUES ('t-1', 'Important Task', 'p-1', '2026-06-15T08:00:00.000Z', '')
      `).run();

      storage.raw.prepare(`
        INSERT INTO workspace_presets (id, name, config_json, updated_at)
        VALUES ('wp-1', 'Dev Preset', '{}', '2026-06-15T08:00:00.000Z')
      `).run();

      storage.raw.prepare(`
        INSERT OR REPLACE INTO app_rules (app_name, category, updated_at)
        VALUES ('slack.exe', 'productive', '2026-06-15T08:00:00.000Z')
      `).run();

      const countBeforeDelete = storage.raw.prepare('SELECT COUNT(*) as count FROM app_rules').get() as { count: number };

      // Seed ephemeral entities
      storage.raw.prepare(`
        INSERT INTO activity_segments (id, app_name, category, started_at, ended_at, duration_seconds)
        VALUES ('act-del', 'slack.exe', 'productive', '2026-06-15T09:00:00.000Z', '2026-06-15T09:10:00.000Z', 600)
      `).run();

      // Run standard deletion
      reports.deleteHistory();

      // Verify ephemeral records are deleted
      const remainingActs = storage.raw.prepare('SELECT COUNT(*) as count FROM activity_segments').get() as { count: number };
      expect(remainingActs.count).toBe(0);

      // Verify persistent entities remain intact
      const remainingProjects = storage.raw.prepare('SELECT COUNT(*) as count FROM projects').get() as { count: number };
      const remainingTasks = storage.raw.prepare('SELECT COUNT(*) as count FROM tasks').get() as { count: number };
      const remainingPresets = storage.raw.prepare('SELECT COUNT(*) as count FROM workspace_presets').get() as { count: number };
      const remainingRules = storage.raw.prepare('SELECT COUNT(*) as count FROM app_rules').get() as { count: number };

      expect(remainingProjects.count).toBe(1);
      expect(remainingTasks.count).toBe(1);
      expect(remainingPresets.count).toBe(1);
      expect(remainingRules.count).toBe(countBeforeDelete.count);
    });

    it('allows selective deletion of specific categories', () => {
      const { storage, reports } = createHarness();

      storage.raw.prepare(`
        INSERT INTO activity_segments (id, app_name, category, started_at, ended_at, duration_seconds)
        VALUES ('act-del-cat', 'code.exe', 'productive', '2026-06-15T09:00:00.000Z', '2026-06-15T09:10:00.000Z', 600)
      `).run();

      storage.raw.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES ('f-del-cat', 'Focus Task', '2026-06-15T09:00:00.000Z', 25, 1500, 'completed')
      `).run();

      // Only delete activity
      reports.deleteHistory({ categories: ['activity'] as HistoryDeletionCategory[] });

      const acts = storage.raw.prepare('SELECT COUNT(*) as count FROM activity_segments').get() as { count: number };
      const focusSessions = storage.raw.prepare('SELECT COUNT(*) as count FROM focus_sessions').get() as { count: number };

      expect(acts.count).toBe(0);
      expect(focusSessions.count).toBe(1); // Preserved!
    });
  });
});
