/**
 * Pure analytics and calculation engine for P2.24 Advanced Analytics and Data Portability.
 * Timezone-aware, deterministic, zero side-effects.
 * Enforces zero-denominator protection, non-punitive contextual metrics,
 * and explicit methodology caveats.
 */

import { getZonedDateString, getZonedTimeParts } from '../../shared/schedule.js';

export const FOREGROUND_OBSERVATION_CAVEAT =
  'Foreground time reflects active application and tab duration sampled locally on your device. It does not measure cognitive attention, deep focus quality, or intellectual output.';

export interface RawTask {
  id: string;
  title: string;
  project_id?: string | null;
  project_name?: string | null;
  priority?: string;
  status?: string;
  estimated_minutes?: number | null;
  due_at?: string | null;
  created_at: string;
  completed_at?: string | null;
}

export interface RawFocusSession {
  id: string;
  task_id?: string | null;
  task_title: string;
  started_at: string;
  ended_at?: string | null;
  planned_minutes: number;
  accumulated_seconds: number;
  status: string;
  workspace_run_id?: string | null;
}

export interface RawBreakSession {
  id: string;
  kind?: string;
  planned_minutes: number;
  accumulated_seconds: number;
  started_at: string;
  status: string;
  outcome?: string;
}

export interface RawActivitySegment {
  app_name: string;
  category: string;
  started_at?: string;
  duration_seconds: number;
}

export interface RawBrowserEvent {
  domain: string;
  category: string;
  started_at?: string;
  duration_seconds: number;
  browser?: string;
}

export interface RawWorkspaceRun {
  id: string;
  preset_id?: string | null;
  preset_name: string;
  task_title: string;
  focus_minutes: number;
  status: string;
  started_at: string;
}

export interface RawAutomationRun {
  id: string;
  automation_id: string;
  automation_name?: string;
  status: string;
  triggered_at: string;
}

export interface RawDistractionEvent {
  id: string;
  app_name: string;
  created_at: string;
  focus_session_id?: string | null;
}

export interface RawRecoveryEvent {
  id: string;
  app_name: string;
  action: string;
  outcome: string;
  created_at: string;
}

export interface RawProject {
  id: string;
  name: string;
  status: string;
  color: string;
  created_at: string;
}

export type {
  AccuracyClassification,
  TaskEstimateItem,
  EstimateAccuracySummary,
  CategoryBreakdown,
  DailyTrendPoint,
  PeriodComparisonItem,
  PeriodComparison,
  RestRhythmAnalysis,
  DistractionAnalysis,
  WorkspacePerformanceItem,
  ProjectTrendItem
} from '../../shared/types.js';

import type {
  AccuracyClassification,
  TaskEstimateItem,
  EstimateAccuracySummary,
  CategoryBreakdown,
  DailyTrendPoint,
  PeriodComparison,
  PeriodComparisonItem,
  RestRhythmAnalysis,
  DistractionAnalysis,
  WorkspacePerformanceItem,
  ProjectTrendItem
} from '../../shared/types.js';

/**
 * Calculates task-level actual vs estimated time and classification accuracy.
 * Handles tasks without estimates or actual time gracefully without division by zero.
 */
export function calculateEstimateAccuracy(
  tasks: RawTask[],
  focusSessions: RawFocusSession[]
): EstimateAccuracySummary {
  // Aggregate actual focus seconds per task
  const secondsByTask = new Map<string, number>();
  for (const session of focusSessions) {
    if (session.task_id) {
      const current = secondsByTask.get(session.task_id) ?? 0;
      secondsByTask.set(session.task_id, current + Math.max(0, session.accumulated_seconds || 0));
    }
  }

  const items: TaskEstimateItem[] = [];
  let accurateCount = 0;
  let overestimatedCount = 0;
  let underestimatedCount = 0;
  let unestimatedCount = 0;
  let totalVariance = 0;

  for (const task of tasks) {
    const actualSeconds = secondsByTask.get(task.id) ?? 0;
    const actualMinutes = Math.round(actualSeconds / 60);
    const estimatedMinutes = typeof task.estimated_minutes === 'number' && task.estimated_minutes > 0
      ? task.estimated_minutes
      : null;

    let accuracyClass: AccuracyClassification = 'unestimated';
    let varianceMinutes: number | null = null;
    let accuracyRatio: number | null = null;

    if (estimatedMinutes !== null) {
      varianceMinutes = actualMinutes - estimatedMinutes;
      accuracyRatio = Number((actualMinutes / estimatedMinutes).toFixed(2));
      totalVariance += Math.abs(varianceMinutes);

      // Within ±15% of estimated time is classified as accurate
      if (accuracyRatio >= 0.85 && accuracyRatio <= 1.15) {
        accuracyClass = 'accurate';
        accurateCount++;
      } else if (accuracyRatio < 0.85) {
        accuracyClass = 'overestimated'; // Estimated more time than actually needed
        overestimatedCount++;
      } else {
        accuracyClass = 'underestimated'; // Needed more time than estimated
        underestimatedCount++;
      }
    } else {
      unestimatedCount++;
    }

    items.push({
      taskId: task.id,
      title: task.title,
      projectName: task.project_name ?? null,
      status: task.status ?? 'todo',
      priority: task.priority ?? 'medium',
      estimatedMinutes,
      actualMinutes,
      actualSeconds,
      varianceMinutes,
      accuracyRatio,
      accuracyClass
    });
  }

  const estimatedTasksCount = accurateCount + overestimatedCount + underestimatedCount;
  const accuracyPercentage = estimatedTasksCount > 0
    ? Math.round((accurateCount / estimatedTasksCount) * 100)
    : 0;
  const averageVarianceMinutes = estimatedTasksCount > 0
    ? Math.round(totalVariance / estimatedTasksCount)
    : 0;

  return {
    totalTasks: tasks.length,
    estimatedTasksCount,
    accurateCount,
    overestimatedCount,
    underestimatedCount,
    unestimatedCount,
    accuracyPercentage,
    averageVarianceMinutes,
    items
  };
}

/**
 * Calculates categorized application and website observed time with explicit non-cognitive caveat.
 * Avoids misleading percentages when total observed time is zero.
 */
export function calculateCategoryBreakdown(
  activitySegments: RawActivitySegment[],
  browserEvents: RawBrowserEvent[]
): CategoryBreakdown {
  let productiveSeconds = 0;
  let distractingSeconds = 0;
  let neutralSeconds = 0;
  let unclassifiedSeconds = 0;

  for (const seg of activitySegments) {
    const sec = Math.max(0, seg.duration_seconds || 0);
    if (seg.category === 'productive') productiveSeconds += sec;
    else if (seg.category === 'distracting') distractingSeconds += sec;
    else if (seg.category === 'neutral') neutralSeconds += sec;
    else unclassifiedSeconds += sec;
  }

  for (const b of browserEvents) {
    const sec = Math.max(0, b.duration_seconds || 0);
    if (b.category === 'productive') productiveSeconds += sec;
    else if (b.category === 'distracting') distractingSeconds += sec;
    else if (b.category === 'neutral') neutralSeconds += sec;
    else unclassifiedSeconds += sec;
  }

  const totalObservedSeconds = productiveSeconds + distractingSeconds + neutralSeconds + unclassifiedSeconds;

  const safePercent = (sec: number) =>
    totalObservedSeconds > 0 ? Math.round((sec / totalObservedSeconds) * 100) : 0;

  return {
    productiveSeconds,
    distractingSeconds,
    neutralSeconds,
    unclassifiedSeconds,
    totalObservedSeconds,
    productivePercentage: safePercent(productiveSeconds),
    distractingPercentage: safePercent(distractingSeconds),
    neutralPercentage: safePercent(neutralSeconds),
    unclassifiedPercentage: safePercent(unclassifiedSeconds),
    caveat: FOREGROUND_OBSERVATION_CAVEAT
  };
}

/**
 * Aggregates daily trend buckets in user's timezone.
 */
export function calculateDailyTrend(
  paramsOrStart: {
    startDate: Date | string;
    endDate: Date | string;
    timezone?: string;
    focusSessions: RawFocusSession[];
    breakSessions: RawBreakSession[];
    tasks: RawTask[];
    distractionEvents: RawDistractionEvent[];
  } | Date | string,
  endDateArg?: Date | string,
  focusSessionsArg?: RawFocusSession[],
  breakSessionsArg?: RawBreakSession[],
  tasksArg?: RawTask[],
  distractionEventsArg?: RawDistractionEvent[],
  timezoneArg?: string
): DailyTrendPoint[] {
  let startDate: Date;
  let endDate: Date;
  let timezone = 'UTC';
  let focusSessions: RawFocusSession[] = [];
  let breakSessions: RawBreakSession[] = [];
  let tasks: RawTask[] = [];
  let distractionEvents: RawDistractionEvent[] = [];

  if (paramsOrStart && typeof paramsOrStart === 'object' && 'focusSessions' in paramsOrStart) {
    startDate = new Date(paramsOrStart.startDate);
    endDate = new Date(paramsOrStart.endDate);
    timezone = paramsOrStart.timezone || 'UTC';
    focusSessions = paramsOrStart.focusSessions || [];
    breakSessions = paramsOrStart.breakSessions || [];
    tasks = paramsOrStart.tasks || [];
    distractionEvents = paramsOrStart.distractionEvents || [];
  } else {
    startDate = new Date(paramsOrStart as string | Date);
    endDate = new Date(endDateArg as string | Date);
    focusSessions = focusSessionsArg || [];
    breakSessions = breakSessionsArg || [];
    tasks = tasksArg || [];
    distractionEvents = distractionEventsArg || [];
    timezone = timezoneArg || 'UTC';
  }

  // Build sequential daily buckets
  const daysMap = new Map<string, DailyTrendPoint>();
  const curr = new Date(startDate);
  curr.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(23, 59, 59, 999);

  while (curr <= end) {
    const dateKey = getZonedDateString(curr, timezone);
    if (!daysMap.has(dateKey)) {
      daysMap.set(dateKey, {
        date: dateKey,
        focusSeconds: 0,
        breakSeconds: 0,
        tasksCompleted: 0,
        sessionsCount: 0,
        distractionsCount: 0
      });
    }
    curr.setDate(curr.getDate() + 1);
  }

  // Populate focus sessions
  for (const s of focusSessions) {
    if (!s.started_at) continue;
    const dateKey = getZonedDateString(new Date(s.started_at), timezone);
    const bucket = daysMap.get(dateKey);
    if (bucket) {
      bucket.focusSeconds += Math.max(0, s.accumulated_seconds || 0);
      bucket.sessionsCount++;
    }
  }

  // Populate breaks
  for (const b of breakSessions) {
    if (!b.started_at) continue;
    const dateKey = getZonedDateString(new Date(b.started_at), timezone);
    const bucket = daysMap.get(dateKey);
    if (bucket) {
      bucket.breakSeconds += Math.max(0, b.accumulated_seconds || 0);
    }
  }

  // Populate completed tasks
  for (const t of tasks) {
    if (t.status === 'completed' && t.completed_at) {
      const dateKey = getZonedDateString(new Date(t.completed_at), timezone);
      const bucket = daysMap.get(dateKey);
      if (bucket) {
        bucket.tasksCompleted++;
      }
    }
  }

  // Populate distractions
  for (const d of distractionEvents) {
    if (!d.created_at) continue;
    const dateKey = getZonedDateString(new Date(d.created_at), timezone);
    const bucket = daysMap.get(dateKey);
    if (bucket) {
      bucket.distractionsCount++;
    }
  }

  return Array.from(daysMap.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Compares two period metrics and outputs non-punitive percentage delta and trend.
 */
export function calculateComparison(
  current: { focusSeconds: number; sessionsCount: number; tasksCompleted: number; breakSeconds: number; distractionsCount: number },
  previous: { focusSeconds: number; sessionsCount: number; tasksCompleted: number; breakSeconds: number; distractionsCount: number }
): PeriodComparison {
  const compare = (curr: number, prev: number): PeriodComparisonItem => {
    let deltaPercentage: number | null = null;
    let trendDirection: 'up' | 'down' | 'neutral' = 'neutral';

    if (prev > 0) {
      deltaPercentage = Math.round(((curr - prev) / prev) * 100);
      if (deltaPercentage > 0) trendDirection = 'up';
      else if (deltaPercentage < 0) trendDirection = 'down';
    } else if (curr > 0) {
      deltaPercentage = 100;
      trendDirection = 'up';
    } else if (curr === 0 && prev === 0) {
      deltaPercentage = 0;
      trendDirection = 'neutral';
    }

    return {
      currentValue: curr,
      previousValue: prev,
      deltaPercentage,
      trendDirection
    };
  };

  const hasPreviousData =
    previous.focusSeconds > 0 ||
    previous.sessionsCount > 0 ||
    previous.tasksCompleted > 0 ||
    previous.breakSeconds > 0;

  return {
    focusSeconds: compare(current.focusSeconds, previous.focusSeconds),
    sessionsCount: compare(current.sessionsCount, previous.sessionsCount),
    tasksCompleted: compare(current.tasksCompleted, previous.tasksCompleted),
    breakSeconds: compare(current.breakSeconds, previous.breakSeconds),
    distractionsCount: compare(current.distractionsCount, previous.distractionsCount),
    hasPreviousData
  };
}

/**
 * Evaluates rest rhythm and ratio of focus time to break time.
 */
export function calculateRestRhythm(
  arg1: number | RawBreakSession[] | RawFocusSession[],
  arg2: number | RawBreakSession[] | RawFocusSession[]
): RestRhythmAnalysis {
  let focusSeconds = 0;
  let breakSessions: RawBreakSession[] = [];

  if (Array.isArray(arg1) && Array.isArray(arg2)) {
    if (arg1.length > 0 && ('task_title' in arg1[0]! || 'task_id' in arg1[0]!)) {
      focusSeconds = (arg1 as RawFocusSession[]).reduce((sum, s) => sum + Math.max(0, s.accumulated_seconds || 0), 0);
      breakSessions = arg2 as RawBreakSession[];
    } else {
      breakSessions = arg1 as RawBreakSession[];
      focusSeconds = (arg2 as RawFocusSession[]).reduce((sum, s) => sum + Math.max(0, s.accumulated_seconds || 0), 0);
    }
  } else if (Array.isArray(arg1) && typeof arg2 === 'number') {
    breakSessions = arg1 as RawBreakSession[];
    focusSeconds = arg2;
  } else if (typeof arg1 === 'number' && Array.isArray(arg2)) {
    focusSeconds = arg1;
    breakSessions = arg2 as RawBreakSession[];
  }

  let shortBreaks = 0;
  let longBreaks = 0;
  let totalBreakSeconds = 0;

  for (const b of breakSessions) {
    const sec = Math.max(0, b.accumulated_seconds || 0);
    totalBreakSeconds += sec;
    if (b.kind === 'long' || (b.accumulated_seconds && b.accumulated_seconds >= 900) || (b.planned_minutes && b.planned_minutes >= 15)) {
      longBreaks++;
    } else {
      shortBreaks++;
    }
  }

  const totalBreaks = breakSessions.length;
  const totalBreakMinutes = Math.round(totalBreakSeconds / 60);
  const averageBreakMinutes = totalBreaks > 0 ? Math.round(totalBreakMinutes / totalBreaks) : 0;

  let workRestRatio = 'No break sessions recorded';
  if (totalBreakSeconds > 0) {
    const ratio = (focusSeconds / totalBreakSeconds).toFixed(1);
    workRestRatio = `${ratio} : 1`;
  }

  let contextNote = 'Consistent short breaks help maintain steady energy without fatigue.';
  if (totalBreaks === 0 && focusSeconds > 7200) {
    contextNote = 'Consider scheduling gentle breaks between sessions to sustain natural rhythm.';
  } else if (totalBreaks > 0) {
    contextNote = `Logged ${totalBreaks} rest period${totalBreaks === 1 ? '' : 's'} (${shortBreaks} short, ${longBreaks} extended).`;
  }

  return {
    totalBreaks,
    shortBreaks,
    longBreaks,
    totalBreakSeconds,
    totalBreakMinutes,
    averageBreakMinutes,
    workRestRatio,
    contextNote
  };
}

/**
 * Distraction frequency and recovery responses analysis.
 */
export function calculateDistractionAnalysis(
  distractions: RawDistractionEvent[],
  recoveries: RawRecoveryEvent[],
  focusInput: number | RawFocusSession[]
): DistractionAnalysis {
  const focusSeconds = Array.isArray(focusInput)
    ? focusInput.reduce((sum, s) => sum + Math.max(0, s.accumulated_seconds || 0), 0)
    : Number(focusInput || 0);
  const focusHours = focusSeconds / 3600;
  const totalDistractions = distractions.length;
  const distractionsPerHour = focusHours > 0
    ? Number((totalDistractions / focusHours).toFixed(1))
    : 0;

  const appCounts = new Map<string, number>();
  for (const d of distractions) {
    if (d.app_name) {
      const clean = d.app_name.trim();
      appCounts.set(clean, (appCounts.get(clean) ?? 0) + 1);
    }
  }

  const topDistractingApps = Array.from(appCounts.entries())
    .map(([appName, count]) => ({ appName, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const recoveryActions: Record<string, number> = {
    restart: 0,
    break: 0,
    intentional: 0,
    dismiss: 0,
    snooze: 0,
    replan: 0
  };

  for (const r of recoveries) {
    if (r.action) {
      recoveryActions[r.action] = (recoveryActions[r.action] ?? 0) + 1;
    }
  }

  return {
    totalDistractions,
    distractionsPerHour,
    topDistractingApps,
    recoveryActions
  };
}

/**
 * Calculates workspace performance, launch count, and completion rate.
 */
export function calculateWorkspacePerformance(
  workspaceRuns: RawWorkspaceRun[]
): WorkspacePerformanceItem[] {
  const byPreset = new Map<string, {
    presetId: string | null;
    presetName: string;
    totalRuns: number;
    completedRuns: number;
    failedRuns: number;
    cancelledRuns: number;
    totalFocusMinutes: number;
  }>();

  for (const r of workspaceRuns) {
    const key = r.preset_name || 'Unnamed preset';
    let entry = byPreset.get(key);
    if (!entry) {
      entry = {
        presetId: r.preset_id ?? null,
        presetName: key,
        totalRuns: 0,
        completedRuns: 0,
        failedRuns: 0,
        cancelledRuns: 0,
        totalFocusMinutes: 0
      };
      byPreset.set(key, entry);
    }

    entry.totalRuns++;
    entry.totalFocusMinutes += Math.max(0, r.focus_minutes || 0);

    if (r.status === 'completed') entry.completedRuns++;
    else if (r.status === 'failed') entry.failedRuns++;
    else if (r.status === 'cancelled') entry.cancelledRuns++;
  }

  return Array.from(byPreset.values()).map(e => ({
    presetId: e.presetId,
    presetName: e.presetName,
    totalRuns: e.totalRuns,
    completedRuns: e.completedRuns,
    failedRuns: e.failedRuns,
    cancelledRuns: e.cancelledRuns,
    successRate: e.totalRuns > 0 ? Math.round((e.completedRuns / e.totalRuns) * 100) : 0,
    totalFocusMinutes: e.totalFocusMinutes,
    averageFocusMinutes: e.totalRuns > 0 ? Math.round(e.totalFocusMinutes / e.totalRuns) : 0
  }));
}

/**
 * Calculates project-level task outcome trends and focus investment.
 */
export function calculateProjectTrends(
  projects: RawProject[],
  tasks: RawTask[],
  focusSessions: RawFocusSession[]
): ProjectTrendItem[] {
  const projectTasks = new Map<string, { total: number; completed: number }>();
  for (const t of tasks) {
    if (t.project_id) {
      const entry = projectTasks.get(t.project_id) ?? { total: 0, completed: 0 };
      entry.total++;
      if (t.status === 'completed') entry.completed++;
      projectTasks.set(t.project_id, entry);
    }
  }

  // Map task to project for focus time aggregation
  const taskToProject = new Map<string, string>();
  for (const t of tasks) {
    if (t.project_id) taskToProject.set(t.id, t.project_id);
  }

  const projectFocusSeconds = new Map<string, number>();
  for (const s of focusSessions) {
    if (s.task_id) {
      const projId = taskToProject.get(s.task_id);
      if (projId) {
        const current = projectFocusSeconds.get(projId) ?? 0;
        projectFocusSeconds.set(projId, current + Math.max(0, s.accumulated_seconds || 0));
      }
    }
  }

  return projects.map(p => {
    const counts = projectTasks.get(p.id) ?? { total: 0, completed: 0 };
    const focusSeconds = projectFocusSeconds.get(p.id) ?? 0;
    const completionRate = counts.total > 0
      ? Math.round((counts.completed / counts.total) * 100)
      : 0;

    return {
      id: p.id,
      name: p.name,
      status: p.status,
      color: p.color || '#D6A84B',
      totalTasks: counts.total,
      completedTasks: counts.completed,
      activeTasks: counts.total - counts.completed,
      completionRate,
      focusSeconds,
      focusMinutes: Math.round(focusSeconds / 60)
    };
  });
}
