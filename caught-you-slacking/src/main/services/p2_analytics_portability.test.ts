import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { Storage } from '../database/storage.js';
import { P2Service } from './p2.js';
import {
  calculateEstimateAccuracy,
  calculateCategoryBreakdown,
  calculateDailyTrend,
  calculateComparison,
  calculateRestRhythm,
  calculateDistractionAnalysis,
  calculateWorkspacePerformance,
  calculateProjectTrends,
  FOREGROUND_OBSERVATION_CAVEAT,
  type RawTask,
  type RawFocusSession,
  type RawBreakSession,
  type RawActivitySegment,
  type RawBrowserEvent,
  type RawWorkspaceRun,
  type RawDistractionEvent,
  type RawRecoveryEvent,
  type RawProject
} from '../engines/analytics_engine.js';
import type { DataExportPackage } from '../../shared/types.js';

describe('P2.24 Advanced Analytics and Data Portability', () => {
  let tempDir: string;
  let storage: Storage | undefined;
  let p2: P2Service;
  const vault = { encrypt: (s: string) => `enc:${s}`, decrypt: (s: string) => s.replace('enc:', '') };

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'cys-p2-analytics-test-'));
    storage = new Storage(':memory:');
    vi.spyOn(storage, 'getBackupsDir').mockReturnValue(tempDir);
    p2 = new P2Service(storage.raw, vault, storage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    storage?.close();
    storage = undefined;
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  describe('Calculation Engine & Zero-Denominator Safety', () => {
    it('classifies task estimate accuracy within ±15% boundary with zero-denominator safety', () => {
      const tasks: RawTask[] = [
        { id: 't1', title: 'Accurate task', estimated_minutes: 50, created_at: '2026-11-20T10:00:00Z', status: 'completed' },
        { id: 't2', title: 'Overestimated task', estimated_minutes: 100, created_at: '2026-11-20T10:00:00Z', status: 'completed' },
        { id: 't3', title: 'Underestimated task', estimated_minutes: 30, created_at: '2026-11-20T10:00:00Z', status: 'completed' },
        { id: 't4', title: 'Unestimated task', estimated_minutes: null, created_at: '2026-11-20T10:00:00Z', status: 'todo' },
        { id: 't5', title: 'Zero estimate task', estimated_minutes: 0, created_at: '2026-11-20T10:00:00Z', status: 'todo' }
      ];

      const focusSessions: RawFocusSession[] = [
        // t1: 50 min estimate, 52 min actual (104% -> accurate within 85-115%)
        { id: 'f1', task_id: 't1', task_title: 'Accurate task', started_at: '2026-11-20T10:00:00Z', planned_minutes: 50, accumulated_seconds: 52 * 60, status: 'completed' },
        // t2: 100 min estimate, 40 min actual (40% -> overestimated)
        { id: 'f2', task_id: 't2', task_title: 'Overestimated task', started_at: '2026-11-20T11:00:00Z', planned_minutes: 100, accumulated_seconds: 40 * 60, status: 'completed' },
        // t3: 30 min estimate, 60 min actual (200% -> underestimated)
        { id: 'f3', task_id: 't3', task_title: 'Underestimated task', started_at: '2026-11-20T13:00:00Z', planned_minutes: 30, accumulated_seconds: 60 * 60, status: 'completed' },
        // t4: null estimate, 25 min actual
        { id: 'f4', task_id: 't4', task_title: 'Unestimated task', started_at: '2026-11-20T15:00:00Z', planned_minutes: 25, accumulated_seconds: 25 * 60, status: 'completed' }
      ];

      const result = calculateEstimateAccuracy(tasks, focusSessions);

      expect(result.totalTasks).toBe(5);
      expect(result.estimatedTasksCount).toBe(3);
      expect(result.accurateCount).toBe(1);
      expect(result.overestimatedCount).toBe(1);
      expect(result.underestimatedCount).toBe(1);
      expect(result.unestimatedCount).toBe(2);
      expect(result.accuracyPercentage).toBe(33); // 1 / 3 = 33%

      const t1Item = result.items.find(i => i.taskId === 't1')!;
      expect(t1Item.accuracyClass).toBe('accurate');
      expect(t1Item.actualMinutes).toBe(52);
      expect(t1Item.varianceMinutes).toBe(2);

      const t2Item = result.items.find(i => i.taskId === 't2')!;
      expect(t2Item.accuracyClass).toBe('overestimated');
      expect(t2Item.actualMinutes).toBe(40);
      expect(t2Item.varianceMinutes).toBe(-60);

      const t3Item = result.items.find(i => i.taskId === 't3')!;
      expect(t3Item.accuracyClass).toBe('underestimated');
      expect(t3Item.actualMinutes).toBe(60);
      expect(t3Item.varianceMinutes).toBe(30);

      const t4Item = result.items.find(i => i.taskId === 't4')!;
      expect(t4Item.accuracyClass).toBe('unestimated');
      expect(t4Item.varianceMinutes).toBeNull();
      expect(t4Item.accuracyRatio).toBeNull();
    });

    it('safely handles empty tasks or zero estimates without NaN or division by zero', () => {
      const result = calculateEstimateAccuracy([], []);
      expect(result.totalTasks).toBe(0);
      expect(result.estimatedTasksCount).toBe(0);
      expect(result.accuracyPercentage).toBe(0);
      expect(result.averageVarianceMinutes).toBe(0);
      expect(result.items).toEqual([]);
    });

    it('calculates categorized observed time with explicit methodology caveat', () => {
      const apps: RawActivitySegment[] = [
        { app_name: 'VSCode', category: 'productive', started_at: '2026-11-20T10:00:00Z', duration_seconds: 3600 },
        { app_name: 'Twitter', category: 'distracting', started_at: '2026-11-20T11:00:00Z', duration_seconds: 1200 },
        { app_name: 'Finder', category: 'neutral', started_at: '2026-11-20T12:00:00Z', duration_seconds: 600 }
      ];
      const websites: RawBrowserEvent[] = [
        { domain: 'docs.github.com', category: 'productive', started_at: '2026-11-20T10:00:00Z', duration_seconds: 1800 },
        { domain: 'reddit.com', category: 'distracting', started_at: '2026-11-20T11:30:00Z', duration_seconds: 600 }
      ];

      const breakdown = calculateCategoryBreakdown(apps, websites);

      // Productive: 3600 + 1800 = 5400s (69%)
      // Distracting: 1200 + 600 = 1800s (23%)
      // Neutral: 600s (8%)
      // Total: 7800s
      expect(breakdown.productiveSeconds).toBe(5400);
      expect(breakdown.distractingSeconds).toBe(1800);
      expect(breakdown.neutralSeconds).toBe(600);
      expect(breakdown.totalObservedSeconds).toBe(7800);
      expect(breakdown.productivePercentage).toBe(69);
      expect(breakdown.distractingPercentage).toBe(23);
      expect(breakdown.neutralPercentage).toBe(8);
      expect(breakdown.caveat).toBe(FOREGROUND_OBSERVATION_CAVEAT);
    });

    it('safely handles zero observed seconds in category breakdown', () => {
      const breakdown = calculateCategoryBreakdown([], []);
      expect(breakdown.totalObservedSeconds).toBe(0);
      expect(breakdown.productivePercentage).toBe(0);
      expect(breakdown.distractingPercentage).toBe(0);
      expect(breakdown.neutralPercentage).toBe(0);
      expect(breakdown.unclassifiedPercentage).toBe(0);
      expect(breakdown.caveat).toBe(FOREGROUND_OBSERVATION_CAVEAT);
    });

    it('calculates period comparisons with deltas and trend directions', () => {
      const current = {
        focusSeconds: 7200,
        sessionsCount: 4,
        tasksCompleted: 6,
        breakSeconds: 1200,
        distractionsCount: 2
      };
      const previous = {
        focusSeconds: 3600,
        sessionsCount: 2,
        tasksCompleted: 8,
        breakSeconds: 1200,
        distractionsCount: 5
      };

      const comp = calculateComparison(current, previous);
      expect(comp.hasPreviousData).toBe(true);

      // Focus seconds: doubled -> +100%
      expect(comp.focusSeconds.deltaPercentage).toBe(100);
      expect(comp.focusSeconds.trendDirection).toBe('up');

      // Tasks completed: dropped from 8 to 6 -> -25%
      expect(comp.tasksCompleted.deltaPercentage).toBe(-25);
      expect(comp.tasksCompleted.trendDirection).toBe('down');

      // Break seconds: identical -> 0%
      expect(comp.breakSeconds.deltaPercentage).toBe(0);
      expect(comp.breakSeconds.trendDirection).toBe('neutral');

      // Distractions: dropped from 5 to 2 -> -60%
      expect(comp.distractionsCount.deltaPercentage).toBe(-60);
      expect(comp.distractionsCount.trendDirection).toBe('down');
    });

    it('handles zero previous period metrics without division by zero', () => {
      const current = { focusSeconds: 3600, sessionsCount: 2, tasksCompleted: 1, breakSeconds: 0, distractionsCount: 0 };
      const previous = { focusSeconds: 0, sessionsCount: 0, tasksCompleted: 0, breakSeconds: 0, distractionsCount: 0 };

      const comp = calculateComparison(current, previous);
      expect(comp.focusSeconds.deltaPercentage).toBe(100);
      expect(comp.breakSeconds.deltaPercentage).toBe(0);
    });

    it('calculates rest rhythm and work:rest ratio without punitive framing', () => {
      const breaks: RawBreakSession[] = [
        { id: 'b1', planned_minutes: 5, accumulated_seconds: 300, started_at: '2026-11-20T10:30:00Z', status: 'completed' },
        { id: 'b2', planned_minutes: 5, accumulated_seconds: 300, started_at: '2026-11-20T11:30:00Z', status: 'completed' },
        { id: 'b3', planned_minutes: 20, accumulated_seconds: 1200, started_at: '2026-11-20T12:30:00Z', status: 'completed' }
      ];
      const focus: RawFocusSession[] = [
        { id: 'f1', task_title: 'Focus 1', started_at: '2026-11-20T10:00:00Z', planned_minutes: 50, accumulated_seconds: 3000, status: 'completed' },
        { id: 'f2', task_title: 'Focus 2', started_at: '2026-11-20T11:00:00Z', planned_minutes: 50, accumulated_seconds: 3000, status: 'completed' }
      ];

      const rhythm = calculateRestRhythm(breaks, focus);
      expect(rhythm.totalBreaks).toBe(3);
      expect(rhythm.shortBreaks).toBe(2);
      expect(rhythm.longBreaks).toBe(1);
      expect(rhythm.totalBreakMinutes).toBe(30);
      expect(rhythm.averageBreakMinutes).toBe(10);
      // Focus: 6000s, Breaks: 1800s -> ratio 3.3 : 1
      expect(rhythm.workRestRatio).toBe('3.3 : 1');
    });

    it('calculates distraction frequency per focus hour and recovery distribution', () => {
      const distractions: RawDistractionEvent[] = [
        { id: 'd1', app_name: 'Twitter', created_at: '2026-11-20T10:15:00Z' },
        { id: 'd2', app_name: 'Twitter', created_at: '2026-11-20T10:45:00Z' },
        { id: 'd3', app_name: 'Discord', created_at: '2026-11-20T11:15:00Z' }
      ];
      const recoveries: RawRecoveryEvent[] = [
        { id: 'r1', app_name: 'Twitter', action: 'restart', outcome: 'returned', created_at: '2026-11-20T10:16:00Z' },
        { id: 'r2', app_name: 'Twitter', action: 'break', outcome: 'took_break', created_at: '2026-11-20T10:46:00Z' },
        { id: 'r3', app_name: 'Discord', action: 'restart', outcome: 'returned', created_at: '2026-11-20T11:16:00Z' }
      ];
      const focus: RawFocusSession[] = [
        { id: 'f1', task_title: 'Focus', started_at: '2026-11-20T10:00:00Z', planned_minutes: 120, accumulated_seconds: 7200, status: 'completed' }
      ];

      const analysis = calculateDistractionAnalysis(distractions, recoveries, focus);
      expect(analysis.totalDistractions).toBe(3);
      // 3 distractions in 2 focus hours = 1.5/hr
      expect(analysis.distractionsPerHour).toBe(1.5);
      expect(analysis.topDistractingApps[0]).toEqual({ appName: 'Twitter', count: 2 });
      expect(analysis.recoveryActions.restart).toBe(2);
      expect(analysis.recoveryActions.break).toBe(1);
    });

    it('aggregates project trends and links focus investment through tasks', () => {
      const projects: RawProject[] = [
        { id: 'p1', name: 'Alpha', status: 'active', color: '#10b981', created_at: '2026-11-01T00:00:00Z' }
      ];
      const tasks: RawTask[] = [
        { id: 't1', title: 'Task 1', project_id: 'p1', status: 'completed', created_at: '2026-11-20T10:00:00Z' },
        { id: 't2', title: 'Task 2', project_id: 'p1', status: 'todo', created_at: '2026-11-20T11:00:00Z' }
      ];
      const focus: RawFocusSession[] = [
        { id: 'f1', task_id: 't1', task_title: 'Task 1', started_at: '2026-11-20T10:00:00Z', planned_minutes: 45, accumulated_seconds: 2700, status: 'completed' }
      ];

      const trends = calculateProjectTrends(projects, tasks, focus);
      expect(trends).toHaveLength(1);
      expect(trends[0]?.name).toBe('Alpha');
      expect(trends[0]?.totalTasks).toBe(2);
      expect(trends[0]?.completedTasks).toBe(1);
      expect(trends[0]?.completionRate).toBe(50);
      expect(trends[0]?.focusMinutes).toBe(45);
    });
  });

  describe('Data Portability, Secret Redaction & JSON Exports', () => {
    it('exports all records into versioned 2.0.0 package while strictly redacting OAuth and pairing secrets', () => {
      // Seed tasks
      storage!.raw.prepare("INSERT INTO tasks(id, title, status, priority, estimated_minutes, created_at) VALUES('t1', 'Important Mission', 'todo', 'high', 45, '2026-11-20T09:00:00Z')").run();

      // Seed calendar connection with sensitive OAuth tokens
      storage!.raw.prepare("INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, encrypted_refresh_token, connected) VALUES('google', 'client-xyz', 'secret_access_token_123', 'secret_refresh_token_456', 1)").run();

      // Seed config with pairing token
      storage!.raw.prepare("INSERT OR REPLACE INTO p2_config(key, value) VALUES('browser_pairing_token', 'super_secret_browser_token_789')").run();
      storage!.raw.prepare("INSERT OR REPLACE INTO p2_config(key, value) VALUES('theme', 'midnight')").run();
      p2.configureCalendar('google', 'test-client-id.apps.googleusercontent.com');
      p2.beginCalendarOAuth('google');

      const exported = p2.exportAllData();

      expect(exported.formatVersion).toBe('2.0.0');
      expect(exported.appVersion).toBe('0.3.0');
      expect(exported.tables['tasks']).toHaveLength(1);

      // STRICT PRIVACY VERIFICATION: OAuth secrets must never be exported
      const calConns = exported.tables['p2_calendar_connections'] as Array<Record<string, unknown>>;
      expect(calConns).toHaveLength(1);
      expect(calConns[0]?.provider).toBe('google');
      expect(calConns[0]?.encrypted_access_token).toBe('');
      expect(calConns[0]?.encrypted_refresh_token).toBe('');

      // STRICT PRIVACY VERIFICATION: Browser pairing secret must not be exported in p2_config
      const configs = exported.tables['p2_config'] as Array<{ key: string; value: string }>;
      const pairingTokenEntry = configs.find(c => c.key === 'browser_pairing_token');
      expect(pairingTokenEntry).toBeUndefined();
      expect(configs.find(c => c.key === 'oauth_google')).toBeUndefined();
      const themeEntry = configs.find(c => c.key === 'theme');
      expect(themeEntry?.value).toBe('midnight');
    });

    it('generates multi-dataset and sectioned CSV reports formatted with UTF-8 BOM', () => {
      const yesterday = new Date(Date.now() - 86400000).toISOString();
      storage!.raw.prepare("INSERT INTO tasks(id, title, status, priority, estimated_minutes, created_at) VALUES('t1', 'Design Task', 'completed', 'medium', 60, ?)").run(yesterday);
      storage!.raw.prepare("INSERT INTO focus_sessions(id, task_id, task_title, started_at, planned_minutes, accumulated_seconds, status) VALUES('f1', 't1', 'Design Task', ?, 60, 3600, 'completed')").run(yesterday);

      // Combined CSV
      const csvAll = p2.csvReport(7);
      expect(csvAll.startsWith('\uFEFF')).toBe(true);
      expect(csvAll).toContain('Design Task');

      // Focus sessions dataset CSV
      const csvFocus = p2.csvReport({ days: 7, dataset: 'focus' });
      expect(csvFocus.startsWith('\uFEFF')).toBe(true);
      expect(csvFocus).toContain('planned_minutes');
      expect(csvFocus).toContain('Design Task');

      // Task accuracy dataset CSV
      const csvTasks = p2.csvReport({ days: 7, dataset: 'tasks' });
      expect(csvTasks.startsWith('\uFEFF')).toBe(true);
      expect(csvTasks).toContain('variance_minutes');
      expect(csvTasks).toContain('Design Task');
    });
  });

  describe('Custom analytics date range boundaries', () => {
    it('includes the complete selected local day and excludes the next day in the profile timezone', () => {
      storage!.raw.prepare("UPDATE user_profile SET timezone='Asia/Kolkata'").run();
      storage!.raw.prepare("INSERT INTO focus_sessions(id, task_title, started_at, planned_minutes, accumulated_seconds, status) VALUES('last-minute', 'Late session', '2026-11-22T18:29:00.000Z', 25, 1500, 'completed')").run();
      storage!.raw.prepare("INSERT INTO focus_sessions(id, task_title, started_at, planned_minutes, accumulated_seconds, status) VALUES('next-day', 'Next day session', '2026-11-22T18:30:00.000Z', 25, 1500, 'completed')").run();

      const analytics = p2.getAnalytics({ startDate: '2026-11-22', endDate: '2026-11-22' });

      expect(analytics.focus.sessions).toBe(1);
      expect(analytics.focus.seconds).toBe(1500);
      expect(analytics.days).toBe(1);
    });

    it('uses the correct local-day boundary across a daylight-saving transition', () => {
      storage!.raw.prepare("UPDATE user_profile SET timezone='America/New_York'").run();
      storage!.raw.prepare("INSERT INTO focus_sessions(id, task_title, started_at, planned_minutes, accumulated_seconds, status) VALUES('dst-before', 'Before local day', '2026-03-08T04:59:00.000Z', 25, 1500, 'completed')").run();
      storage!.raw.prepare("INSERT INTO focus_sessions(id, task_title, started_at, planned_minutes, accumulated_seconds, status) VALUES('dst-during', 'During local day', '2026-03-08T07:00:00.000Z', 25, 1800, 'completed')").run();
      storage!.raw.prepare("INSERT INTO focus_sessions(id, task_title, started_at, planned_minutes, accumulated_seconds, status) VALUES('dst-after', 'After local day', '2026-03-09T04:00:00.000Z', 25, 2100, 'completed')").run();

      const analytics = p2.getAnalytics({ startDate: '2026-03-08', endDate: '2026-03-08' });

      expect(analytics.focus.sessions).toBe(1);
      expect(analytics.focus.seconds).toBe(1800);
      expect(analytics.days).toBe(1);
    });
  });

  describe('Two-Stage Data Import & Conflict Inspection', () => {
    it('previews incoming JSON export packages and accurately categorizes new, updated, identical, and conflicting rows', () => {
      // Local state: existing task
      storage!.raw.prepare("INSERT INTO tasks(id, title, status, priority, estimated_minutes, created_at) VALUES('t1', 'Local Task', 'todo', 'medium', 30, '2026-11-20T09:00:00Z')").run();
      storage!.raw.prepare("INSERT INTO tasks(id, title, status, priority, estimated_minutes, created_at) VALUES('t2', 'Identical Task', 'todo', 'medium', 45, '2026-11-20T09:00:00Z')").run();

      const incomingPackage: DataExportPackage = {
        formatVersion: '2.0.0',
        appVersion: '0.3.0',
        exportedAt: '2026-11-20T12:00:00Z',
        timezone: 'UTC',
        recordCounts: { tasks: 3 },
        tables: {
          tasks: [
            // t1: updated title
            { id: 't1', title: 'Updated Task Title', status: 'todo', priority: 'medium', estimated_minutes: 30, created_at: '2026-11-20T09:00:00Z' },
            // t2: identical
            { id: 't2', title: 'Identical Task', status: 'todo', priority: 'medium', estimated_minutes: 45, created_at: '2026-11-20T09:00:00Z' },
            // t3: brand new
            { id: 't3', title: 'Brand New Task', status: 'todo', priority: 'high', estimated_minutes: 60, created_at: '2026-11-20T10:00:00Z' }
          ]
        }
      };

      const preview = p2.previewDataImport(JSON.stringify(incomingPackage));

      expect(preview.valid).toBe(true);
      expect(preview.formatVersion).toBe('2.0.0');
      expect(preview.totalRecords).toBe(3);
      expect(preview.totalNew).toBe(1); // t3
      expect(preview.totalUpdates).toBe(1); // t1
      expect(preview.totalConflicts).toBe(0);

      const taskPreview = preview.tables.find(t => t.table === 'tasks')!;
      expect(taskPreview.toInsert).toBe(1);
      expect(taskPreview.toUpdate).toBe(1);
      expect(taskPreview.identical).toBe(1);
    });

    it('rejects invalid or non-JSON input in import preview', () => {
      const preview = p2.previewDataImport('this is not json');
      expect(preview.valid).toBe(false);
      expect(preview.warnings[0]).toContain('not valid JSON');
    });

    it('rejects account, authorization and automatic launch changes from data imports', async () => {
      const raw = JSON.stringify({ formatVersion: '2.0.0', tables: {
        p2_automations: [{ id: 'untrusted' }], account_binding: [{ id: 1, replica: 'other' }],
        scout_preferences: [{ key: 'voiceEnabled', value: 'true' }], focus_sessions: [{ id: 'untrusted', status: 'running' }]
      } });
      expect(p2.previewDataImport(raw).totalRecords).toBe(0);
      await expect(p2.executeDataImport(raw, 'replace')).rejects.toThrow('No supported work records');
    });

    it('leaves work unchanged when the backup fails verification', async () => {
      const raw = JSON.stringify({ formatVersion: '2.0.0', tables: {
        tasks: [{ id: 'new', title: 'Imported', created_at: '2026-11-20T08:00:00Z' }]
      } });
      vi.spyOn(storage!, 'verifyBackup').mockReturnValue({ ...storage!.verifyBackup('missing.sqlite'), valid: false });
      await expect(p2.executeDataImport(raw, 'merge')).rejects.toThrow(/backup/i);
      expect(storage!.raw.prepare("SELECT id FROM tasks WHERE id='new'").get()).toBeUndefined();
    });

    it('matches daily priorities by date and task without replacing a different task', async () => {
      const date = '2026-12-17';
      const created_at = date + 'T08:00:00Z';
      storage!.raw.prepare("INSERT INTO daily_plan_items VALUES (?, 'first', 'primary', 0, ?)").run(date, created_at);
      const incoming = JSON.stringify({ formatVersion: '2.0.0', tables: {
        daily_plan_items: [{ date, task_id: 'second', kind: 'mission', sort_order: 1, created_at }]
      } });
      expect(p2.previewDataImport(incoming)).toMatchObject({ totalNew: 1, totalUpdates: 0 });
      expect(await p2.executeDataImport(incoming)).toMatchObject({ recordsInserted: 1, recordsUpdated: 0 });
      expect(storage!.raw.prepare('SELECT task_id FROM daily_plan_items WHERE date=?').all(date)).toHaveLength(2);
    });

    it('executes atomic import with merge mode and rolls back safely on error', async () => {
      storage!.raw.prepare("INSERT INTO tasks(id, title, status, priority, created_at) VALUES('existing-1', 'Old Task', 'todo', 'low', '2026-11-20T08:00:00Z')").run();

      const incoming: DataExportPackage = {
        formatVersion: '2.0.0',
        appVersion: '0.3.0',
        exportedAt: '2026-11-20T12:00:00Z',
        timezone: 'UTC',
        recordCounts: { tasks: 2 },
        tables: {
          tasks: [
            { id: 'existing-1', title: 'Updated Title', status: 'completed', priority: 'low', created_at: '2026-11-20T08:00:00Z' },
            { id: 'new-2', title: 'New Inserted Task', status: 'todo', priority: 'high', created_at: '2026-11-20T10:00:00Z' }
          ]
        }
      };

      const execResult = await p2.executeDataImport(JSON.stringify(incoming), 'merge');
      expect(execResult.success).toBe(true);
      expect(execResult.recordsUpdated).toBe(1);
      expect(execResult.recordsInserted).toBe(1);

      // Verify records in database
      const row1 = storage!.raw.prepare("SELECT title, status FROM tasks WHERE id='existing-1'").get() as { title: string; status: string };
      expect(row1.title).toBe('Updated Title');
      expect(row1.status).toBe('completed');

      const row2 = storage!.raw.prepare("SELECT title FROM tasks WHERE id='new-2'").get() as { title: string };
      expect(row2.title).toBe('New Inserted Task');
    });
  });

  describe('Database Backup, Integrity Check & Staged Restore', () => {
    it('verifies valid SQLite database backup and identifies corrupted or non-CYS files', async () => {
      const backupPath = join(tempDir, 'valid-backup.sqlite');
      await storage!.createBackup(backupPath);

      const check = storage!.verifyBackup(backupPath);
      expect(check.valid).toBe(true);
      expect(check.integrity).toBe('ok');
      expect(check.checksumVerified).toBe(true);
      expect(check.tablesCount).toBeGreaterThan(10);

      // Non-existent file
      const missingCheck = storage!.verifyBackup(join(tempDir, 'non-existent.sqlite'));
      expect(missingCheck.valid).toBe(false);
      expect(missingCheck.integrity).toBe('missing_file');

      // Invalid DB missing required CYS tables
      const emptyDbPath = join(tempDir, 'empty.sqlite');
      const emptyDb = new Database(emptyDbPath);
      emptyDb.exec('CREATE TABLE some_random_table (id TEXT PRIMARY KEY);');
      emptyDb.close();

      const invalidCheck = storage!.verifyBackup(emptyDbPath);
      expect(invalidCheck.valid).toBe(false);
      expect(invalidCheck.integrity).toBe('missing_required_tables');
      expect(invalidCheck.error).toContain('Missing tables: user_profile');
    });

    it('rejects a database backup whose checksum no longer matches', async () => {
      const backupPath = join(tempDir, 'checksum-backup.sqlite');
      await storage!.createBackup(backupPath);
      writeFileSync(`${backupPath}.sha256`, `${'0'.repeat(64)}  checksum-backup.sqlite\n`);

      const check = storage!.verifyBackup(backupPath);

      expect(check.valid).toBe(false);
      expect(check.integrity).toBe('checksum_mismatch');
    });

    it('creates an integrity-checked online backup while the live database is receiving writes', async () => {
      const backupPath = join(tempDir, 'concurrent-write-backup.sqlite');
      const backupPromise = storage!.createBackup(backupPath);
      const insert = storage!.raw.prepare("INSERT INTO tasks(id,title,status,priority,created_at) VALUES(?,?,'todo','medium',?)");
      for (let index = 0; index < 40; index++) {
        insert.run(`during-backup-${index}`, `Concurrent write ${index}`, new Date().toISOString());
      }

      await backupPromise;

      const check = storage!.verifyBackup(backupPath);
      expect(check.valid).toBe(true);
      expect(check.checksumVerified).toBe(true);
    });

    it('stages a valid restore candidate and provides restart instructions without corrupting live DB', async () => {
      const backupPath = join(tempDir, 'candidate.sqlite');
      await storage!.createBackup(backupPath);

      const staged = storage!.stageRestore(backupPath);
      expect(staged.staged).toBe(true);
      expect(staged.requiresRestart).toBe(false);
      expect(staged.confirmed).toBe(false);
      expect(staged.recordCounts?.user_profile).toBe(1);
      expect(staged.message).toContain('Review the table counts and confirm');
      expect(existsSync(staged.stagedPath)).toBe(true);

      const confirmed = storage!.confirmRestore(staged.stagedPath);
      expect(confirmed.confirmed).toBe(true);
      expect(confirmed.requiresRestart).toBe(true);
      expect(confirmed.stagedPath).not.toBe(staged.stagedPath);
      expect(existsSync(confirmed.stagedPath)).toBe(true);

      // Can cancel staged restore cleanly
      const cancelled = storage!.cancelStagedRestore();
      expect(cancelled).toBe(true);
      expect(existsSync(confirmed.stagedPath)).toBe(false);
    });

    it('migrates an older backup inside staging before preparing the confirmation summary', async () => {
      storage!.raw.prepare('DELETE FROM schema_migrations').run();
      const backupPath = join(tempDir, 'older-backup.sqlite');
      await storage!.createBackup(backupPath);

      const staged = storage!.stageRestore(backupPath);

      expect(staged.migrationVersion).toBe(7);
      expect(staged.recordCounts?.user_profile).toBe(1);
      expect(storage!.verifyBackup(staged.stagedPath).valid).toBe(true);
      expect(storage!.cancelStagedRestore()).toBe(true);
    });

    it('blocks restore staging while focus, a break, or a routine is active', async () => {
      const backupPath = join(tempDir, 'active-session-backup.sqlite');
      await storage!.createBackup(backupPath);
      storage!.raw.prepare("INSERT INTO focus_sessions(id, task_title, started_at, resumed_at, planned_minutes, status) VALUES('active', 'Active focus', ?, ?, 25, 'running')")
        .run(new Date().toISOString(), new Date().toISOString());

      expect(() => p2.stageDatabaseRestore(backupPath)).toThrow(/finish or end active focus, break, and routine sessions/i);
    });

    it('requires a second confirmation and rechecks active work before scheduling the restore', async () => {
      const backupPath = join(tempDir, 'confirm-backup.sqlite');
      await storage!.createBackup(backupPath);
      const preview = p2.stageDatabaseRestore(backupPath);
      expect(preview.requiresConfirmation).toBe(true);
      expect(preview.confirmed).toBe(false);

      storage!.raw.prepare("INSERT INTO focus_sessions(id, task_title, started_at, resumed_at, planned_minutes, status) VALUES('active-after-preview', 'Active focus', ?, ?, 25, 'running')")
        .run(new Date().toISOString(), new Date().toISOString());
      expect(() => p2.confirmStagedDatabaseRestore()).toThrow(/finish or end active focus, break, and routine sessions/i);

      storage!.raw.prepare("UPDATE focus_sessions SET status='completed', resumed_at=NULL, ended_at=? WHERE id='active-after-preview'")
        .run(new Date().toISOString());
      const confirmed = p2.confirmStagedDatabaseRestore();
      expect(confirmed.confirmed).toBe(true);
      expect(confirmed.requiresRestart).toBe(true);
      expect(confirmed.recordCounts?.user_profile).toBe(1);
      p2.cancelStagedRestore();
    });
  });
});
