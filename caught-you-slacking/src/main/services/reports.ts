import type { Storage } from '../database/storage.js';
import type { FocusService } from './focus.js';
import type { BreakService } from './breaks.js';
import type { SettingsService } from './settings.js';
import type {
  DailyReport,
  DataExportOptions,
  DataExportPayload,
  DeleteHistoryOptions,
  HistoryDeletionCategory,
  MoodCheckin,
  SessionReflection,
  UserProfile,
  AppCategory
} from '../../shared/types.js';
import { getZonedDayRange, getZonedDateString, isValidIanaTimezone } from '../../shared/schedule.js';

import { redactWorkspace } from './portable.js';

export class ReportsService {
  constructor(
    private storage: Storage,
    private focus: FocusService,
    private breaks: BreakService,
    private settings?: SettingsService,
    private getProfile?: () => UserProfile
  ) {}

  private resolveTimezone(requestedTz?: string): string {
    if (requestedTz && isValidIanaTimezone(requestedTz)) return requestedTz;
    if (this.getProfile) {
      try {
        const prof = this.getProfile();
        if (prof?.timezone && isValidIanaTimezone(prof.timezone)) return prof.timezone;
      } catch { /* fallback */ }
    }
    try {
      const row = this.storage.raw.prepare('SELECT timezone FROM user_profile LIMIT 1').get() as { timezone: string } | undefined;
      if (row?.timezone && isValidIanaTimezone(row.timezone)) return row.timezone;
    } catch { /* fallback */ }
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  }

  generateDailyReport(date?: string, timezone?: string): DailyReport {
    const tz = this.resolveTimezone(timezone);
    const targetDate = (date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()))
      ? date.trim()
      : getZonedDateString(new Date(), tz);

    const { startIso, endIso } = getZonedDayRange(targetDate, tz);

    // 1. Observed Application Foreground Time (NOT attention, effort, or productivity proof)
    const categoryRows = this.storage.raw.prepare(
      'SELECT category, SUM(duration_seconds) as seconds FROM activity_segments WHERE started_at >= ? AND started_at < ? GROUP BY category'
    ).all(startIso, endIso) as Array<{ category: AppCategory; seconds: number | null }>;

    const productiveSeconds = Number(categoryRows.find(x => x.category === 'productive')?.seconds ?? 0);
    const distractingSeconds = Number(categoryRows.find(x => x.category === 'distracting')?.seconds ?? 0);
    const unclassifiedSeconds = Number(categoryRows.find(x => x.category === 'unclassified')?.seconds ?? 0);
    const totalActiveSeconds = productiveSeconds + distractingSeconds + unclassifiedSeconds;

    // 2. Idle time excluded from totals
    const idleRow = this.storage.raw.prepare(
      'SELECT COALESCE(SUM(duration_seconds), 0) AS seconds FROM idle_segments WHERE started_at >= ? AND started_at < ?'
    ).get(startIso, endIso) as { seconds: number };
    const idleSeconds = Number(idleRow.seconds ?? 0);

    // Top applications
    const topApps = this.storage.raw.prepare(
      'SELECT app_name as appName, category, SUM(duration_seconds) as durationSeconds FROM activity_segments WHERE started_at >= ? AND started_at < ? GROUP BY app_name, category ORDER BY durationSeconds DESC LIMIT 5'
    ).all(startIso, endIso) as DailyReport['topApps'];

    // 3. Focus Sessions (planned vs accumulated, started, completed, ended early)
    const focusRows = this.storage.raw.prepare(`
      SELECT
        id,
        planned_minutes,
        accumulated_seconds,
        status,
        resumed_at
      FROM focus_sessions
      WHERE started_at >= ? AND started_at < ?
    `).all(startIso, endIso) as Array<{ id: string; planned_minutes: number; accumulated_seconds: number; status: string; resumed_at: string | null }>;

    let focusSeconds = 0;
    let focusPlannedSeconds = 0;
    let completedSessions = 0;
    let sessionsEndedEarly = 0;

    for (const s of focusRows) {
      focusPlannedSeconds += s.planned_minutes * 60;
      let active = s.accumulated_seconds;
      if (s.status === 'running' && s.resumed_at) {
        const extra = Math.max(0, Math.floor((Date.now() - new Date(s.resumed_at).getTime()) / 1000));
        active += extra;
      }
      focusSeconds += active;

      if (s.status === 'completed') {
        completedSessions++;
      } else if (s.status === 'cancelled' || (s.status !== 'running' && active < s.planned_minutes * 60 - 30)) {
        sessionsEndedEarly++;
      }
    }
    const sessionCount = focusRows.length;

    // 4. Daily Missions (selected, completed, carried forward)
    const planRows = this.storage.raw.prepare(`
      SELECT dpi.task_id, dpi.kind, t.status, t.completed_at
      FROM daily_plan_items dpi
      LEFT JOIN tasks t ON t.id = dpi.task_id
      WHERE dpi.date = ?
    `).all(targetDate) as Array<{ task_id: string; kind: string; status: string | null; completed_at: string | null }>;

    const plannedMissions = planRows.length;
    const completedMissions = planRows.filter(p => p.status === 'completed' || p.completed_at !== null).length;

    // Carry-forward calculation: tasks on this plan that were present on a plan before targetDate
    let carriedForwardMissions = 0;
    if (plannedMissions > 0) {
      const taskIds = planRows.map(p => p.task_id);
      const priorRows = this.storage.raw.prepare(`
        SELECT DISTINCT task_id FROM daily_plan_items WHERE date < ? AND task_id IN (${taskIds.map(() => '?').join(',')})
      `).all(targetDate, ...taskIds) as Array<{ task_id: string }>;
      carriedForwardMissions = priorRows.length;
    }

    // 5. Breaks (planned, actual, completed)
    const breakRows = this.storage.raw.prepare(`
      SELECT
        planned_minutes,
        accumulated_seconds,
        status,
        resumed_at
      FROM break_sessions
      WHERE started_at >= ? AND started_at < ?
    `).all(startIso, endIso) as Array<{ planned_minutes: number; accumulated_seconds: number; status: string; resumed_at: string | null }>;

    let breakSeconds = 0;
    let breakPlannedSeconds = 0;
    let completedBreaks = 0;

    for (const b of breakRows) {
      breakPlannedSeconds += b.planned_minutes * 60;
      let active = b.accumulated_seconds;
      if (b.status === 'running' && b.resumed_at) {
        const extra = Math.max(0, Math.floor((Date.now() - new Date(b.resumed_at).getTime()) / 1000));
        active += extra;
      }
      breakSeconds += active;
      if (b.status === 'completed') completedBreaks++;
    }

    // 6. Distractions & Recoveries
    const distractionCountRow = this.storage.raw.prepare(
      'SELECT COUNT(*) as count FROM distraction_events WHERE created_at >= ? AND created_at < ?'
    ).get(startIso, endIso) as { count: number };
    const distractionCount = Number(distractionCountRow.count ?? 0);

    const recoveryRows = this.storage.raw.prepare(
      'SELECT action FROM recovery_events WHERE created_at >= ? AND created_at < ?'
    ).all(startIso, endIso) as Array<{ action: string }>;

    const recoveryActions = {
      restart: 0,
      break: 0,
      intentional: 0,
      dismiss: 0,
      snooze: 0,
      replan: 0
    };

    for (const r of recoveryRows) {
      if (r.action in recoveryActions) {
        recoveryActions[r.action as keyof typeof recoveryActions]++;
      }
    }
    const recoveryPrompts = distractionCount;
    const successfulRecoveries = recoveryActions.restart;

    // 7. Self-reported Reflections & Check-ins
    const reflectionRows = this.storage.raw.prepare(
      'SELECT id, session_id AS sessionId, outcome, note, next_action AS nextAction, created_at AS createdAt, updated_at AS updatedAt FROM session_reflections WHERE created_at >= ? AND created_at < ?'
    ).all(startIso, endIso) as Array<SessionReflection>;

    const taskOutcomes = {
      completed: 0,
      partial: 0,
      blocked: 0,
      noProgress: 0,
      changedPlan: 0,
      interrupted: 0,
      other: 0
    };

    for (const ref of reflectionRows) {
      if (ref.outcome === 'completed') taskOutcomes.completed++;
      else if (ref.outcome === 'partial') taskOutcomes.partial++;
      else if (ref.outcome === 'changed_plan') taskOutcomes.changedPlan++;
      else if (ref.outcome === 'interrupted') taskOutcomes.interrupted++;
      else if (ref.outcome === 'other') taskOutcomes.other++;
      else if (ref.outcome === 'blocked') taskOutcomes.blocked++;
      else if (ref.outcome === 'no_progress') taskOutcomes.noProgress++;
    }

    const checkinRows = this.storage.raw.prepare(`
      SELECT id, mood, energy, motivation, support_style AS supportStyle, note, created_at AS createdAt, session_id AS sessionId, daily_plan_date AS dailyPlanDate, updated_at AS updatedAt
      FROM mood_checkins
      WHERE (created_at >= ? AND created_at < ?) OR daily_plan_date = ?
      ORDER BY created_at ASC
    `).all(startIso, endIso, targetDate) as Array<MoodCheckin>;

    return {
      date: targetDate,
      totalActiveSeconds,
      idleSeconds,
      productiveSeconds,
      distractingSeconds,
      unclassifiedSeconds,
      topApps,
      focusSeconds,
      focusPlannedSeconds,
      sessionCount,
      completedSessions,
      sessionsEndedEarly,
      plannedMissions,
      completedMissions,
      carriedForwardMissions,
      breakSeconds,
      breakPlannedSeconds,
      completedBreaks,
      distractionCount,
      recoveryPrompts,
      successfulRecoveries,
      recoveryActions,
      taskOutcomes,
      checkins: checkinRows,
      reflections: reflectionRows
    };
  }

  generateExport(options?: DataExportOptions): DataExportPayload {
    const tz = this.resolveTimezone();
    const includeJournal = options?.includeJournalAndMemories === true;
    const tables = [
      'user_profile',
      'user_settings',
      'projects',
      'tasks',
      'task_history',
      'daily_plan_items',
      'breadcrumbs',
      'focus_sessions',
      'break_sessions',
      'activity_segments',
      'idle_segments',
      'app_rules',
      'workspace_presets',
      'workspace_app_rules',
      'workspace_runs',
      'distraction_events',
      'recovery_events',
      'session_reflections',
      'mood_checkins',
      'weekly_reviews',
      ...(includeJournal ? ['scout_journal'] : []),
      'scout_rituals',
      'scout_ritual_completions',
      'scout_unlocks',
      'routines',
      'routine_runs',
      'milestones',
      'companion_events'
    ];

    const data: Record<string, unknown> = {};

    for (const table of tables) {
      try {
        const rows = this.storage.raw.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;

        // Credential & Secret Protection:
        // Filter out secrets, passwords, OAuth tokens, browser pairing tokens
        if (table === 'user_settings') {
          data[table] = rows.filter(r => {
            const key = String(r.key || '').toLowerCase();
            return !key.includes('token') && !key.includes('secret') && !key.includes('password') && !key.includes('auth');
          });
        } else {
          data[table] = redactWorkspace(table, rows);
        }
      } catch {
        data[table] = [];
      }
    }

    if (!includeJournal) {
      data.scout_journal = [];
    }

    const taskCount = Array.isArray(data.tasks) ? data.tasks.length : 0;
    const projectCount = Array.isArray(data.projects) ? data.projects.length : 0;
    const sessionCount = Array.isArray(data.focus_sessions) ? data.focus_sessions.length : 0;
    const checkinCount = Array.isArray(data.mood_checkins) ? data.mood_checkins.length : 0;
    const activityCount = Array.isArray(data.activity_segments) ? data.activity_segments.length : 0;

    const excludedCategories = [
      'oauth_client_secrets',
      'oauth_access_tokens',
      'oauth_refresh_tokens',
      'browser_pairing_tokens',
      'encryption_keys',
      'passwords',
      'keystrokes',
      'full_urls'
    ];
    if (!includeJournal) {
      excludedCategories.push('journal_and_memories_unselected');
    }

    return {
      product: 'CaughtYouSlacking',
      appVersion: '0.3.0',
      formatVersion: '1.0.0',
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      timezone: tz,
      summary: {
        totalTasks: taskCount,
        totalProjects: projectCount,
        totalSessions: sessionCount,
        totalCheckins: checkinCount,
        totalActivitySegments: activityCount
      },
      includedTables: tables,
      excludedCategories,
      privacyNotice: 'This export contains local productivity records. OAuth credentials, tokens, browser pairing keys, and sensitive secrets are strictly excluded. All activity data represents local application foreground time and duration only.',
      data
    };
  }

  deleteHistory(options?: DeleteHistoryOptions): { deletedCategories: string[]; rowCounts: Record<string, number> } {
    // ACTIVE SESSION GUARD:
    // Block deletion while a focus session or break is active to prevent corrupting active timers or state.
    if (this.focus.current()) {
      throw new Error('Cannot delete history while a focus session is active. End or cancel your session first.');
    }
    if (this.breaks.current()) {
      throw new Error('Cannot delete history while a break is active. Finish or cancel your break first.');
    }

    const defaultCategories: HistoryDeletionCategory[] = [
      'activity',
      'focus_sessions',
      'break_sessions',
      'distractions',
      'mood_and_reflections',
      'weekly_reviews',
      'workspace_runs',
      'routine_runs',
      'milestones',
      'companion_events'
    ];

    const requestedCategories = options?.categories && options.categories.length > 0
      ? options.categories
      : defaultCategories;

    const rowCounts: Record<string, number> = {};
    const deletedCategories: string[] = [];

    const tz = this.resolveTimezone();
    let dateFilterClause = '';
    const dateParams: string[] = [];

    if (options?.dateRange?.from || options?.dateRange?.to) {
      const fromIso = options.dateRange.from
        ? getZonedDayRange(options.dateRange.from, tz).startIso
        : '1970-01-01T00:00:00.000Z';
      const toIso = options.dateRange.to
        ? getZonedDayRange(options.dateRange.to, tz).endIso
        : '2999-12-31T23:59:59.999Z';

      dateFilterClause = 'WHERE {col} >= ? AND {col} < ?';
      dateParams.push(fromIso, toIso);
    }

    const deleteTable = (table: string, col = 'created_at') => {
      let sql = `DELETE FROM ${table}`;
      let params: string[] = [];
      if (dateFilterClause) {
        sql += ` ${dateFilterClause.replace('{col}', col)}`;
        params = dateParams;
      }
      try {
        const res = this.storage.raw.prepare(sql).run(...params);
        rowCounts[table] = res.changes;
      } catch {
        rowCounts[table] = 0;
      }
    };

    const runDeletion = this.storage.raw.transaction(() => {
      for (const cat of requestedCategories) {
        if (cat === 'activity') {
          deleteTable('activity_segments', 'started_at');
          deleteTable('idle_segments', 'started_at');
          deletedCategories.push('activity');
        } else if (cat === 'focus_sessions') {
          deleteTable('focus_sessions', 'started_at');
          deletedCategories.push('focus_sessions');
        } else if (cat === 'break_sessions') {
          deleteTable('break_sessions', 'started_at');
          deletedCategories.push('break_sessions');
        } else if (cat === 'distractions') {
          deleteTable('distraction_events', 'created_at');
          deleteTable('recovery_events', 'created_at');
          deletedCategories.push('distractions');
        } else if (cat === 'mood_and_reflections') {
          deleteTable('mood_checkins', 'created_at');
          deleteTable('session_reflections', 'created_at');
          deleteTable('weekly_reviews', 'created_at');
          deletedCategories.push('mood_and_reflections');
        } else if (cat === 'weekly_reviews') {
          deleteTable('weekly_reviews', 'created_at');
          deletedCategories.push('weekly_reviews');
        } else if (cat === 'workspace_runs') {
          deleteTable('workspace_runs', 'started_at');
          deletedCategories.push('workspace_runs');
        } else if (cat === 'routine_runs') {
          deleteTable('routine_runs', 'started_at');
          deletedCategories.push('routine_runs');
        } else if (cat === 'milestones') {
          deleteTable('milestones', 'achieved_at');
          deletedCategories.push('milestones');
        } else if (cat === 'companion_events') {
          deleteTable('companion_events', 'created_at');
          deletedCategories.push('companion_events');
        } else if (cat === 'daily_plans') {
          if (options?.dateRange?.from || options?.dateRange?.to) {
            const fromDate = options.dateRange.from ?? '1970-01-01';
            const toDate = options.dateRange.to ?? '2999-12-31';
            const res = this.storage.raw.prepare('DELETE FROM daily_plan_items WHERE date >= ? AND date <= ?').run(fromDate, toDate);
            rowCounts.daily_plan_items = res.changes;
          } else {
            const res = this.storage.raw.prepare('DELETE FROM daily_plan_items').run();
            rowCounts.daily_plan_items = res.changes;
          }
          deletedCategories.push('daily_plans');
        }

        // STRICT PRESERVATION GUARD:
        // Tasks, projects, app rules, workspace presets, and user profile are preserved
        // UNLESS the user explicitly sets includePreservedEntities === true!
        if (options?.includePreservedEntities === true) {
          if (cat === 'tasks') {
            deleteTable('task_history', 'created_at');
            deleteTable('tasks', 'created_at');
            deletedCategories.push('tasks');
          } else if (cat === 'projects') {
            deleteTable('projects', 'created_at');
            deletedCategories.push('projects');
          } else if (cat === 'app_rules') {
            const res1 = this.storage.raw.prepare('DELETE FROM app_rules').run();
            const res2 = this.storage.raw.prepare('DELETE FROM workspace_app_rules').run();
            rowCounts.app_rules = res1.changes;
            rowCounts.workspace_app_rules = res2.changes;
            deletedCategories.push('app_rules');
          } else if (cat === 'workspace_presets') {
            const res = this.storage.raw.prepare('DELETE FROM workspace_presets').run();
            rowCounts.workspace_presets = res.changes;
            deletedCategories.push('workspace_presets');
          } else if (cat === 'profile') {
            const res = this.storage.raw.prepare("DELETE FROM user_profile WHERE id != 'local'").run();
            rowCounts.user_profile = res.changes;
            deletedCategories.push('profile');
          }
        }
      }
    });

    runDeletion();

    return {
      deletedCategories,
      rowCounts
    };
  }
}
