import type Database from 'better-sqlite3';
import {
  getZonedDayRange,
  getZonedDateString,
  isValidIanaTimezone
} from '../../shared/schedule.js';
import type {
  DailyMissionSummary,
  ProjectProgressSummary,
  SaveWeeklyReviewInput,
  UnfinishedTaskSuggestion,
  WeeklyReviewMetrics,
  WeeklyReviewOptions,
  WeeklyReviewRecord
} from '../../shared/types.js';

export const WEEKLY_REFLECTION_PROMPTS = [
  'What helped you begin your focus sessions this week?',
  'Which task or project deserves a smaller, kinder first step next week?',
  'What times of day or desk setups supported your calmest focus?',
  'What was a restorative moment of pause, rest, or recovery this week?'
] as const;

/**
 * Shifts a YYYY-MM-DD date string by a given number of days in a timezone-safe manner.
 * Using noon UTC avoids daylight-saving boundary shifts.
 */
export function shiftDateString(dateStr: string, days: number): string {
  const parts = dateStr.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface TrailingWeekRange {
  fromDate: string;
  toDate: string;
  startIso: string;
  endIso: string;
  prevFromDate: string;
  prevToDate: string;
  prevStartIso: string;
  prevEndIso: string;
  timeZone: string;
}

/**
 * Calculates trailing 7 local calendar days and previous 7-day comparison window in the target timezone.
 */
export function getTrailingWeekRange(referenceDate?: string, timeZone?: string): TrailingWeekRange {
  const safeTz = timeZone && isValidIanaTimezone(timeZone)
    ? timeZone
    : (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

  const toDate = referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate.trim())
    ? referenceDate.trim()
    : getZonedDateString(new Date(), safeTz);

  // 7 local calendar days inclusive: e.g. Day -6 to Day 0
  const fromDate = shiftDateString(toDate, -6);
  const { startIso } = getZonedDayRange(fromDate, safeTz);
  const { endIso } = getZonedDayRange(toDate, safeTz);

  // Prior 7 local calendar days: e.g. Day -13 to Day -7
  const prevToDate = shiftDateString(fromDate, -1);
  const prevFromDate = shiftDateString(prevToDate, -6);
  const { startIso: prevStartIso } = getZonedDayRange(prevFromDate, safeTz);
  const { endIso: prevEndIso } = getZonedDayRange(prevToDate, safeTz);

  return {
    fromDate,
    toDate,
    startIso,
    endIso,
    prevFromDate,
    prevToDate,
    prevStartIso,
    prevEndIso,
    timeZone: safeTz
  };
}

/**
 * Calculates a 7-day calendar week window (Sunday-Saturday or Monday-Sunday) containing referenceDate.
 */
export function getCalendarWeekRange(
  referenceDate?: string,
  timeZone?: string,
  weekStart: 'sunday' | 'monday' = 'monday'
): TrailingWeekRange {
  const safeTz = timeZone && isValidIanaTimezone(timeZone)
    ? timeZone
    : (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

  const refDate = referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate.trim())
    ? referenceDate.trim()
    : getZonedDateString(new Date(), safeTz);

  const parts = refDate.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayOfWeek = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat

  let daysBackToStart = 0;
  if (weekStart === 'monday') {
    // Mon -> 0, Tue -> 1, ..., Sun -> 6
    daysBackToStart = (dayOfWeek + 6) % 7;
  } else {
    // Sun -> 0, Mon -> 1, ..., Sat -> 6
    daysBackToStart = dayOfWeek;
  }

  const fromDate = shiftDateString(refDate, -daysBackToStart);
  const toDate = shiftDateString(fromDate, 6);
  const { startIso } = getZonedDayRange(fromDate, safeTz);
  const { endIso } = getZonedDayRange(toDate, safeTz);

  const prevFromDate = shiftDateString(fromDate, -7);
  const prevToDate = shiftDateString(toDate, -7);
  const { startIso: prevStartIso } = getZonedDayRange(prevFromDate, safeTz);
  const { endIso: prevEndIso } = getZonedDayRange(prevToDate, safeTz);

  return {
    fromDate,
    toDate,
    startIso,
    endIso,
    prevFromDate,
    prevToDate,
    prevStartIso,
    prevEndIso,
    timeZone: safeTz
  };
}

/**
 * Computes weekly review metrics and suggested unfinished tasks strictly from local SQLite records.
 * Neutral tone: zero psychological inference, zero moral grading, zero punishment.
 */
export function computeWeeklyReviewMetrics(
  db: Database.Database,
  options: WeeklyReviewOptions = {}
): { metrics: WeeklyReviewMetrics; suggestedUnfinishedTasks: UnfinishedTaskSuggestion[] } {
  const range = (options.weekStart === 'sunday' || options.weekStart === 'monday')
    ? getCalendarWeekRange(options.date, options.timezone, options.weekStart)
    : getTrailingWeekRange(options.date, options.timezone);
  const includeHighlights = options.includeHighlights !== false;
  const includeMoodEnergy = options.includeMoodEnergy === true;

  // 1. Daily Missions (planned vs completed)
  const planRows = db.prepare(`
    SELECT
      dpi.date,
      dpi.task_id,
      dpi.kind,
      t.title,
      t.status,
      t.completed_at
    FROM daily_plan_items dpi
    LEFT JOIN tasks t ON t.id = dpi.task_id
    WHERE dpi.date >= ? AND dpi.date <= ?
    ORDER BY dpi.date ASC
  `).all(range.fromDate, range.toDate) as Array<{
    date: string;
    task_id: string;
    kind: string;
    title: string | null;
    status: string | null;
    completed_at: string | null;
  }>;

  const plannedMissions = planRows.length;
  const completedMissions = planRows.filter(p => p.status === 'completed' || p.completed_at !== null).length;

  // Group into daily mission summaries for all 7 days
  const dailyMissionsMap = new Map<string, { planned: number; completed: number }>();
  let cur = range.fromDate;
  for (let i = 0; i < 7; i++) {
    dailyMissionsMap.set(cur, { planned: 0, completed: 0 });
    cur = shiftDateString(cur, 1);
  }

  for (const row of planRows) {
    const entry = dailyMissionsMap.get(row.date);
    if (entry) {
      entry.planned++;
      if (row.status === 'completed' || row.completed_at !== null) {
        entry.completed++;
      }
    }
  }

  const dailyMissions: DailyMissionSummary[] = [];
  dailyMissionsMap.forEach((val, date) => {
    dailyMissions.push({ date, planned: val.planned, completed: val.completed });
  });

  // Carried forward missions calculation: missions on a date that also appeared on a plan before that date
  let carriedForwardMissions = 0;
  if (plannedMissions > 0) {
    const taskIds = Array.from(new Set(planRows.map(p => p.task_id)));
    if (taskIds.length > 0) {
      const placeholders = taskIds.map(() => '?').join(',');
      const priorRows = db.prepare(`
        SELECT DISTINCT task_id FROM daily_plan_items
        WHERE date < ? AND task_id IN (${placeholders})
      `).all(range.fromDate, ...taskIds) as Array<{ task_id: string }>;
      carriedForwardMissions = priorRows.length;
    }
  }

  // 2. Focus Sessions
  const focusRows = db.prepare(`
    SELECT
      id,
      planned_minutes,
      accumulated_seconds,
      status,
      started_at,
      resumed_at
    FROM focus_sessions
    WHERE started_at >= ? AND started_at < ?
  `).all(range.startIso, range.endIso) as Array<{
    id: string;
    planned_minutes: number;
    accumulated_seconds: number;
    status: string;
    started_at: string;
    resumed_at: string | null;
  }>;

  let accumulatedFocusSeconds = 0;
  let plannedFocusSeconds = 0;
  let completedSessions = 0;
  let pausedSessions = 0;
  let endedEarlySessions = 0;

  for (const s of focusRows) {
    plannedFocusSeconds += s.planned_minutes * 60;
    let active = s.accumulated_seconds;
    if (s.status === 'running' && s.resumed_at) {
      const extra = Math.max(0, Math.floor((Date.now() - new Date(s.resumed_at).getTime()) / 1000));
      active += extra;
    }
    accumulatedFocusSeconds += active;

    if (s.status === 'completed') {
      completedSessions++;
    } else if (s.status === 'paused') {
      pausedSessions++;
    } else if (s.status === 'cancelled' || (s.status !== 'running' && active < s.planned_minutes * 60 - 30)) {
      endedEarlySessions++;
    }
  }
  const totalSessions = focusRows.length;

  // 3. Task & Project Progress
  const completedTaskRows = db.prepare(`
    SELECT
      t.id,
      t.title,
      t.project_id,
      t.completed_at,
      p.name as project_name
    FROM tasks t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE (t.completed_at >= ? AND t.completed_at < ?)
       OR (t.status = 'completed' AND t.updated_at >= ? AND t.updated_at < ?)
    ORDER BY t.completed_at DESC
  `).all(range.startIso, range.endIso, range.startIso, range.endIso) as Array<{
    id: string;
    title: string;
    project_id: string | null;
    completed_at: string | null;
    project_name: string | null;
  }>;

  const tasksCompleted = completedTaskRows.length;
  const completedTaskList = completedTaskRows.map(r => ({
    id: r.id,
    title: r.title,
    projectName: r.project_name,
    completedAt: r.completed_at || range.endIso
  }));

  const createdTasksRow = db.prepare(`
    SELECT COUNT(*) as count FROM tasks WHERE created_at >= ? AND created_at < ?
  `).get(range.startIso, range.endIso) as { count: number };
  const tasksCreated = Number(createdTasksRow?.count ?? 0);

  // Project progress
  const projectRows = db.prepare(`
    SELECT
      p.id as project_id,
      p.name as project_name,
      COUNT(CASE WHEN (t.completed_at >= ? AND t.completed_at < ?) THEN 1 END) as tasks_completed,
      COUNT(CASE WHEN t.status IN ('todo','in_progress','blocked') AND (t.is_archived = 0 OR t.is_archived IS NULL) THEN 1 END) as active_tasks
    FROM projects p
    LEFT JOIN tasks t ON t.project_id = p.id
    GROUP BY p.id, p.name
    HAVING tasks_completed > 0 OR active_tasks > 0
  `).all(range.startIso, range.endIso) as Array<{
    project_id: string;
    project_name: string;
    tasks_completed: number;
    active_tasks: number;
  }>;

  const projectProgress: ProjectProgressSummary[] = projectRows.map(p => ({
    projectId: p.project_id,
    projectName: p.project_name,
    tasksCompleted: Number(p.tasks_completed ?? 0),
    activeTasks: Number(p.active_tasks ?? 0)
  }));

  // 4. Breaks & Recovery Returns
  const breakRows = db.prepare(`
    SELECT id, planned_minutes, accumulated_seconds, status
    FROM break_sessions
    WHERE started_at >= ? AND started_at < ?
  `).all(range.startIso, range.endIso) as Array<{
    id: string;
    planned_minutes: number;
    accumulated_seconds: number;
    status: string;
  }>;

  let accumulatedBreakSeconds = 0;
  let completedBreaks = 0;
  for (const b of breakRows) {
    accumulatedBreakSeconds += b.accumulated_seconds;
    if (b.status === 'completed') completedBreaks++;
  }
  const totalBreaks = breakRows.length;

  const distractionRow = db.prepare(`
    SELECT COUNT(*) as count FROM distraction_events WHERE created_at >= ? AND created_at < ?
  `).get(range.startIso, range.endIso) as { count: number };
  const distractionCount = Number(distractionRow?.count ?? 0);

  const recoveryRows = db.prepare(`
    SELECT action, outcome FROM recovery_events WHERE created_at >= ? AND created_at < ?
  `).all(range.startIso, range.endIso) as Array<{ action: string; outcome?: string | null }>;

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
  const successfulReturns = recoveryRows.filter(
    r => r.action === 'restart' || r.action === 'break' || r.outcome === 'restarted' || r.outcome === 'break' || r.outcome === 'returned'
  ).length;

  // 5. Rituals Completed / Skipped (Neutral presentation)
  const ritualRows = db.prepare(`
    SELECT
      c.id,
      c.ritual_id,
      c.completed_at,
      c.occurrence_date,
      c.note,
      r.name as ritual_name,
      r.ritual_type
    FROM scout_ritual_completions c
    LEFT JOIN scout_rituals r ON r.id = c.ritual_id
    WHERE c.completed_at >= ? AND c.completed_at < ?
    ORDER BY c.completed_at DESC
  `).all(range.startIso, range.endIso) as Array<{
    id: string;
    ritual_id: string;
    completed_at: string;
    occurrence_date: string;
    note: string | null;
    ritual_name: string | null;
    ritual_type: string | null;
  }>;

  const ritualsCompleted = ritualRows.length;
  const completedRitualItems = ritualRows.map(r => ({
    ritualName: r.ritual_name || 'Daily Ritual',
    ritualType: r.ritual_type || 'custom',
    completedAt: r.completed_at,
    note: r.note || undefined
  }));

  const skippedRow = db.prepare(`
    SELECT COUNT(*) as count FROM scout_rituals
    WHERE last_skipped_at >= ? AND last_skipped_at < ?
  `).get(range.startIso, range.endIso) as { count: number };
  const ritualsSkipped = Number(skippedRow?.count ?? 0);

  // 6. User-authored Highlights (Journal & Reflections)
  let journalHighlights: WeeklyReviewMetrics['journalHighlights'] = [];
  let reflections: WeeklyReviewMetrics['reflections'] = [];

  if (includeHighlights) {
    const journalRows = db.prepare(`
      SELECT id, kind, title, body, created_at, is_approved_memory
      FROM scout_journal
      WHERE created_at >= ? AND created_at < ? AND kind != 'achievement'
      ORDER BY pinned DESC, created_at DESC
      LIMIT 10
    `).all(range.startIso, range.endIso) as Array<{
      id: string;
      kind: string;
      title: string;
      body: string;
      created_at: string;
      is_approved_memory: number;
    }>;

    journalHighlights = journalRows.map(j => ({
      id: j.id,
      kind: j.kind,
      title: j.title,
      bodySnippet: j.body.length > 140 ? `${j.body.slice(0, 140)}…` : j.body,
      createdAt: j.created_at,
      isApprovedMemory: j.is_approved_memory === 1
    }));

    const reflectionRows = db.prepare(`
      SELECT id, outcome, note, created_at
      FROM session_reflections
      WHERE created_at >= ? AND created_at < ? AND note IS NOT NULL AND TRIM(note) != ''
      ORDER BY created_at DESC
      LIMIT 10
    `).all(range.startIso, range.endIso) as Array<{
      id: string;
      outcome: string;
      note: string;
      created_at: string;
    }>;

    reflections = reflectionRows.map(r => ({
      id: r.id,
      outcome: r.outcome,
      note: r.note,
      createdAt: r.created_at
    }));
  }

  // 7. Explicit Mood / Energy Trends (Only when requested)
  let moodCheckinsCount = 0;
  const moodDistribution: Record<string, number> = {};
  let averageEnergy: number | null = null;
  let averageMotivation: number | null = null;
  let checkinNotes: WeeklyReviewMetrics['checkinNotes'] = [];

  if (includeMoodEnergy) {
    const moodRows = db.prepare(`
      SELECT id, mood, energy, motivation, note, created_at
      FROM mood_checkins
      WHERE (created_at >= ? AND created_at < ?)
         OR (daily_plan_date >= ? AND daily_plan_date <= ?)
      ORDER BY created_at ASC
    `).all(range.startIso, range.endIso, range.fromDate, range.toDate) as Array<{
      id: string;
      mood: string;
      energy: number | null;
      motivation: number | null;
      note: string | null;
      created_at: string;
    }>;

    moodCheckinsCount = moodRows.length;
    let totalEnergy = 0;
    let energyCount = 0;
    let totalMotivation = 0;
    let motivationCount = 0;

    for (const m of moodRows) {
      if (m.mood) {
        moodDistribution[m.mood] = (moodDistribution[m.mood] ?? 0) + 1;
      }
      if (typeof m.energy === 'number') {
        totalEnergy += m.energy;
        energyCount++;
      }
      if (typeof m.motivation === 'number') {
        totalMotivation += m.motivation;
        motivationCount++;
      }
      if (m.note && m.note.trim()) {
        checkinNotes.push({
          createdAt: m.created_at,
          mood: m.mood,
          energy: m.energy,
          note: m.note.trim()
        });
      }
    }

    if (energyCount > 0) averageEnergy = Math.round((totalEnergy / energyCount) * 10) / 10;
    if (motivationCount > 0) averageMotivation = Math.round((totalMotivation / motivationCount) * 10) / 10;
  }

  // 8. Previous Week Comparison
  const prevFocusRow = db.prepare(`
    SELECT
      COUNT(*) as sessions,
      COALESCE(SUM(accumulated_seconds), 0) as seconds,
      SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) as completed
    FROM focus_sessions
    WHERE started_at >= ? AND started_at < ?
  `).get(range.prevStartIso, range.prevEndIso) as { sessions: number; seconds: number; completed: number | null };

  const prevMissionsRow = db.prepare(`
    SELECT
      COUNT(*) as completed
    FROM tasks
    WHERE (completed_at >= ? AND completed_at < ?)
       OR (status = 'completed' AND updated_at >= ? AND updated_at < ?)
  `).get(range.prevStartIso, range.prevEndIso, range.prevStartIso, range.prevEndIso) as { completed: number };

  const prevRitualsRow = db.prepare(`
    SELECT COUNT(*) as count FROM scout_ritual_completions
    WHERE completed_at >= ? AND completed_at < ?
  `).get(range.prevStartIso, range.prevEndIso) as { count: number };

  const prevSessions = Number(prevFocusRow?.sessions ?? 0);
  const prevFocusSec = Number(prevFocusRow?.seconds ?? 0);
  const prevCompSessions = Number(prevFocusRow?.completed ?? 0);
  const prevMissions = Number(prevMissionsRow?.completed ?? 0);
  const prevRituals = Number(prevRitualsRow?.count ?? 0);

  const hasAdequatePreviousData = prevSessions > 0 || prevMissions > 0;
  const previousWeekWarning = hasAdequatePreviousData
    ? null
    : 'Previous week has limited local history (0 sessions recorded). Comparison trend is provisional and will become more informative over time.';

  const comparison = {
    prevFromDate: range.prevFromDate,
    prevToDate: range.prevToDate,
    prevFocusSeconds: prevFocusSec,
    prevCompletedSessions: prevCompSessions,
    prevCompletedMissions: prevMissions,
    prevRitualsCompleted: prevRituals,
    focusSecondsDelta: accumulatedFocusSeconds - prevFocusSec,
    completedSessionsDelta: completedSessions - prevCompSessions,
    completedMissionsDelta: completedMissions - prevMissions,
    ritualsDelta: ritualsCompleted - prevRituals
  };

  const metrics: WeeklyReviewMetrics = {
    fromDate: range.fromDate,
    toDate: range.toDate,
    startIso: range.startIso,
    endIso: range.endIso,
    timeZone: range.timeZone,
    plannedMissions,
    completedMissions,
    carriedForwardMissions,
    dailyMissions,
    totalSessions,
    completedSessions,
    pausedSessions,
    endedEarlySessions,
    accumulatedFocusSeconds,
    plannedFocusSeconds,
    tasksCompleted,
    tasksCreated,
    projectProgress,
    completedTaskList,
    totalBreaks,
    completedBreaks,
    accumulatedBreakSeconds,
    distractionCount,
    recoveryPrompts,
    successfulReturns,
    recoveryActions,
    ritualsCompleted,
    ritualsSkipped,
    completedRitualItems,
    highlightsIncluded: includeHighlights,
    journalHighlights,
    reflections,
    moodEnergyIncluded: includeMoodEnergy,
    moodCheckinsCount,
    moodDistribution,
    averageEnergy,
    averageMotivation,
    checkinNotes,
    hasAdequatePreviousData,
    previousWeekWarning,
    comparison,
    reflectionPrompts: [...WEEKLY_REFLECTION_PROMPTS]
  };

  // 9. Suggested Unfinished Commitments (Never automatically carried over)
  const unfinishedRows = db.prepare(`
    SELECT
      t.id,
      t.title,
      t.priority,
      t.status,
      t.due_at,
      p.name as project_name,
      EXISTS(SELECT 1 FROM daily_plan_items WHERE task_id = t.id AND date >= ? AND date <= ?) as scheduled_on_plan
    FROM tasks t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.status IN ('todo', 'in_progress', 'blocked')
      AND (t.is_archived = 0 OR t.is_archived IS NULL)
      AND (
        t.id IN (SELECT task_id FROM daily_plan_items WHERE date >= ? AND date <= ?)
        OR (t.due_at IS NOT NULL AND t.due_at <= ?)
      )
    ORDER BY scheduled_on_plan DESC, t.priority DESC, t.due_at ASC, t.created_at DESC
    LIMIT 30
  `).all(range.fromDate, range.toDate, range.fromDate, range.toDate, range.toDate) as Array<{
    id: string;
    title: string;
    priority: string | null;
    status: string;
    due_at: string | null;
    project_name: string | null;
    scheduled_on_plan: number;
  }>;

  const suggestedUnfinishedTasks: UnfinishedTaskSuggestion[] = unfinishedRows.map(r => ({
    id: r.id,
    title: r.title,
    priority: r.priority || undefined,
    status: r.status,
    dueAt: r.due_at,
    projectName: r.project_name,
    scheduledOnDailyPlan: r.scheduled_on_plan === 1
  }));

  return {
    metrics,
    suggestedUnfinishedTasks
  };
}

/**
 * Validates user inputs when saving or updating a weekly review.
 */
export function validateWeeklyReviewInput(input: SaveWeeklyReviewInput): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (input.reflectionNotes && input.reflectionNotes.length > 5000) {
    errors.push('Reflection notes cannot exceed 5,000 characters.');
  }

  if (input.priorities) {
    if (!Array.isArray(input.priorities)) {
      errors.push('Priorities must be an array of strings.');
    } else if (input.priorities.length > 10) {
      errors.push('Cannot specify more than 10 next-week priorities.');
    } else {
      for (const p of input.priorities) {
        if (typeof p !== 'string' || p.trim().length === 0) {
          errors.push('Priority items cannot be empty.');
        } else if (p.length > 200) {
          errors.push('Priority description cannot exceed 200 characters.');
        }
      }
    }
  }

  if (input.carriedTasks) {
    if (!Array.isArray(input.carriedTasks)) {
      errors.push('Carried tasks must be an array.');
    } else {
      for (const item of input.carriedTasks) {
        if (!item.taskId || typeof item.taskId !== 'string') {
          errors.push('Each carried task must include a valid taskId.');
        }
        if (item.newDueDate && !/^\d{4}-\d{2}-\d{2}/.test(item.newDueDate)) {
          errors.push(`Invalid due date for task: ${item.newDueDate}`);
        }
      }
    }
  }

  if (input.priorityMissions) {
    if (!Array.isArray(input.priorityMissions)) {
      errors.push('Priority missions must be an array.');
    } else {
      for (const m of input.priorityMissions) {
        if (!m.title || typeof m.title !== 'string' || m.title.trim().length === 0) {
          errors.push('Each priority mission must have a non-empty title.');
        } else if (m.title.length > 200) {
          errors.push('Priority mission title cannot exceed 200 characters.');
        }
        if (m.targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(m.targetDate)) {
          errors.push(`Invalid target date for priority mission: ${m.targetDate}`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Formats a saved weekly review record into clean, readable GitHub Flavored Markdown for one-click export.
 */
export function exportWeeklyReviewMarkdown(review: WeeklyReviewRecord): string {
  const { summary: m, reflectionNotes, priorities, carriedTasks, fromDate, toDate, timeZone, createdAt } = review;
  const lines: string[] = [];

  lines.push(`# Scout Weekly Review & Horizon`);
  lines.push(`**Period:** ${fromDate} to ${toDate} (${timeZone})  `);
  lines.push(`**Exported:** ${createdAt ? new Date(createdAt).toLocaleString() : 'N/A'}  `);
  lines.push(`**Scout Guidance:** Progress without judgment. Showing up is what counts.\n`);

  lines.push(`## 1. Summary Overview`);
  lines.push(`- **Focus Time:** ${Math.round(m.accumulatedFocusSeconds / 60)} minutes (${(m.accumulatedFocusSeconds / 3600).toFixed(1)} hrs) accumulated`);
  lines.push(`- **Focus Sessions:** ${m.completedSessions} completed of ${m.totalSessions} started (${m.pausedSessions} paused, ${m.endedEarlySessions} ended early)`);
  lines.push(`- **Daily Missions:** ${m.completedMissions} completed / ${m.plannedMissions} planned (${m.carriedForwardMissions} carried forward)`);
  lines.push(`- **Rest & Breaks:** ${m.completedBreaks} completed (${Math.round(m.accumulatedBreakSeconds / 60)} min rest)`);
  lines.push(`- **Gentle Recovery:** ${m.successfulReturns} successful returns after distraction prompts`);
  lines.push(`- **Grounding Rituals:** ${m.ritualsCompleted} completed, ${m.ritualsSkipped} skipped\n`);

  lines.push(`## 2. Daily Mission Breakdown`);
  lines.push(`| Date | Planned | Completed | Rate |`);
  lines.push(`| :--- | :---: | :---: | :---: |`);
  for (const d of m.dailyMissions) {
    const rate = d.planned > 0 ? `${Math.round((d.completed / d.planned) * 100)}%` : '—';
    lines.push(`| ${d.date} | ${d.planned} | ${d.completed} | ${rate} |`);
  }
  lines.push('');

  lines.push(`## 3. Tasks & Projects Completed`);
  if (m.completedTaskList.length > 0) {
    for (const t of m.completedTaskList) {
      const proj = t.projectName ? ` *[${t.projectName}]*` : '';
      lines.push(`- [x] **${t.title}**${proj}`);
    }
  } else {
    lines.push(`*No tasks marked completed during this week.*`);
  }
  lines.push('');

  if (m.projectProgress.length > 0) {
    lines.push(`### Active Projects Progress`);
    for (const p of m.projectProgress) {
      lines.push(`- **${p.projectName}**: ${p.tasksCompleted} tasks finished, ${p.activeTasks} ongoing`);
    }
    lines.push('');
  }

  lines.push(`## 4. Next-Week Priorities & Intentions`);
  if (priorities && priorities.length > 0) {
    priorities.forEach((p, idx) => {
      lines.push(`${idx + 1}. **${p}**`);
    });
  } else {
    lines.push(`*No specific priorities set for next week.*`);
  }
  lines.push('');

  if (carriedTasks && carriedTasks.length > 0) {
    lines.push(`### Carried & Rescheduled Commitments`);
    for (const ct of carriedTasks) {
      const dueInfo = ct.newDueDate ? ` (Target: ${ct.newDueDate})` : '';
      const planInfo = ct.addToDailyPlanDate ? ` — Scheduled on daily plan for ${ct.addToDailyPlanDate}` : '';
      lines.push(`- **${ct.title || ct.taskId}**${dueInfo}${planInfo}`);
    }
    lines.push('');
  }

  lines.push(`## 5. Reflections & Takeaways`);
  if (review.wins && review.wins.length > 0) {
    lines.push(`### Key Wins & Celebrations`);
    for (const w of review.wins) {
      lines.push(`- 🏆 ${w}`);
    }
    lines.push('');
  }

  if (review.obstacles && review.obstacles.length > 0) {
    lines.push(`### What Got In The Way`);
    for (const obs of review.obstacles) {
      lines.push(`- 🚧 ${obs}`);
    }
    lines.push('');
  }

  if (review.oneChange && review.oneChange.trim()) {
    lines.push(`### One Focused Change For Next Week`);
    lines.push(`> "${review.oneChange.trim()}"`);
    lines.push('');
  }

  if (reflectionNotes && reflectionNotes.trim()) {
    lines.push(`### General Reflections`);
    lines.push(`> "${reflectionNotes.trim()}"`);
  } else if (!review.wins?.length && !review.obstacles?.length && !review.oneChange) {
    lines.push(`*No reflection notes recorded.*`);
  }
  lines.push('');

  if (m.highlightsIncluded) {
    lines.push(`## 6. Journal & Session Highlights`);
    if (m.journalHighlights.length > 0) {
      lines.push(`### Journal Entries`);
      for (const j of m.journalHighlights) {
        lines.push(`- **${j.title}** (${j.kind}): ${j.bodySnippet}`);
      }
    }
    if (m.reflections.length > 0) {
      lines.push(`### Session Reflections`);
      for (const r of m.reflections) {
        lines.push(`- *${r.outcome}*: "${r.note}"`);
      }
    }
    lines.push('');
  }

  if (m.moodEnergyIncluded) {
    lines.push(`## 7. Voluntary Mood & Energy Trends`);
    lines.push(`*Self-reported voluntary check-ins. No profiling or inference.*`);
    if (m.moodCheckinsCount > 0) {
      const dist = Object.entries(m.moodDistribution).map(([k, v]) => `${k}: ${v}`).join(', ');
      lines.push(`- **Moods:** ${dist}`);
      if (m.averageEnergy !== null) lines.push(`- **Average Energy:** ${m.averageEnergy} / 5`);
      if (m.averageMotivation !== null) lines.push(`- **Average Motivation:** ${m.averageMotivation} / 5`);
    } else {
      lines.push(`*No mood check-ins recorded this week.*`);
    }
    lines.push('');
  }

  lines.push(`---`);
  lines.push(`*“One small step at a time. Scout is by your side.”* 🐾`);

  return lines.join('\n');
}
