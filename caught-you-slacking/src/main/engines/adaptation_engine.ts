import type Database from 'better-sqlite3';
import { getZonedTimeParts } from '../../shared/schedule.js';
import type {
  AdaptationCentreData,
  AdaptationHistoryEntry,
  AdaptationSuggestion,
  CommunicationStyle,
  DerivedInsight,
  EnteredData,
  InsightType,
  InteractionFrequency,
  MeasuredData,
  UserProfile,
  WorkRhythm
} from '../../shared/types.js';

export const MIN_SAMPLES_TIMING = 10;
export const MIN_SAMPLES_DURATION = 8;
export const MIN_SAMPLES_BREAKS = 8;
export const MIN_SAMPLES_WORKSPACE = 5;

/**
 * Computes what the user explicitly entered into the system.
 */
export function computeEnteredData(db: Database.Database): EnteredData {
  let profileRow = db.prepare('SELECT * FROM user_profile LIMIT 1').get() as Record<string, unknown> | undefined;

  let workingDays: number[] = [1, 2, 3, 4, 5];
  try {
    if (profileRow?.working_days_json) {
      workingDays = JSON.parse(String(profileRow.working_days_json));
    }
  } catch {
    workingDays = [1, 2, 3, 4, 5];
  }

  const approvedMemoriesRow = db.prepare('SELECT COUNT(*) as c FROM scout_journal WHERE is_approved_memory = 1').get() as { c: number } | undefined;
  const configuredRitualsRow = db.prepare('SELECT COUNT(*) as c FROM scout_rituals WHERE enabled = 1').get() as { c: number } | undefined;

  return {
    preferredName: String(profileRow?.preferred_name || 'Friend'),
    userType: (profileRow?.user_type as any) || 'custom',
    currentGoal: String(profileRow?.current_goal || ''),
    shortTermObjective: String(profileRow?.short_term_objective || ''),
    workSchedule: {
      start: String(profileRow?.work_start_time || '09:00'),
      end: String(profileRow?.work_end_time || '18:00'),
      timezone: String(profileRow?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),
      workingDays
    },
    quietHours: {
      start: String(profileRow?.quiet_start_time || '22:00'),
      end: String(profileRow?.quiet_end_time || '08:00')
    },
    communicationStyle: (profileRow?.communication_style as CommunicationStyle) || 'gentle',
    interactionFrequency: (profileRow?.interaction_frequency as InteractionFrequency) || 'normal',
    defaultFocusMinutes: Number(profileRow?.default_focus_minutes) || 25,
    defaultBreakMinutes: Number(profileRow?.default_break_minutes) || 5,
    preferredRhythm: (profileRow?.preferred_rhythm as WorkRhythm) || 'pomodoro',
    approvedMemoriesCount: approvedMemoriesRow?.c || 0,
    configuredRitualsCount: configuredRitualsRow?.c || 0
  };
}

/**
 * Computes observed counts and duration totals from local SQLite records.
 */
export function computeMeasuredMetrics(db: Database.Database, timezone = 'UTC'): MeasuredData {
  const totalSessionsRow = db.prepare('SELECT COUNT(*) as c FROM focus_sessions').get() as { c: number } | undefined;
  const totalSessions = totalSessionsRow?.c || 0;

  const completedSessionsRows = db.prepare(
    "SELECT started_at, accumulated_seconds FROM focus_sessions WHERE status = 'completed'"
  ).all() as Array<{ started_at: string; accumulated_seconds: number }>;

  const completedSessions = completedSessionsRows.length;

  let morningCompletedSessions = 0;
  let afternoonCompletedSessions = 0;
  const durationsMinutes: number[] = [];

  for (const s of completedSessionsRows) {
    const mins = Math.max(1, Math.round((s.accumulated_seconds || 0) / 60));
    durationsMinutes.push(mins);

    try {
      const parts = getZonedTimeParts(new Date(s.started_at), timezone);
      if (parts.hour < 12) {
        morningCompletedSessions++;
      } else {
        afternoonCompletedSessions++;
      }
    } catch {
      // Fallback to UTC parse if timezone calculation fails
      const date = new Date(s.started_at);
      if (date.getUTCHours() < 12) morningCompletedSessions++;
      else afternoonCompletedSessions++;
    }
  }

  const averageFocusMinutes = durationsMinutes.length > 0
    ? Math.round(durationsMinutes.reduce((a, b) => a + b, 0) / durationsMinutes.length)
    : 0;

  durationsMinutes.sort((a, b) => a - b);
  const medianFocusMinutes = durationsMinutes.length > 0
    ? durationsMinutes[Math.floor(durationsMinutes.length / 2)]!
    : 0;

  // Breaks
  const totalBreaksRow = db.prepare('SELECT COUNT(*) as c FROM break_sessions').get() as { c: number } | undefined;
  const totalBreaks = totalBreaksRow?.c || 0;

  const completedBreaksRows = db.prepare(
    "SELECT accumulated_seconds FROM break_sessions WHERE status = 'completed'"
  ).all() as Array<{ accumulated_seconds: number }>;
  const completedBreaks = completedBreaksRows.length;
  const breakCompletionRate = totalBreaks > 0 ? Math.round((completedBreaks / totalBreaks) * 100) : 0;

  const totalBreakSeconds = completedBreaksRows.reduce((acc, row) => acc + (row.accumulated_seconds || 0), 0);
  const averageBreakMinutes = completedBreaks > 0 ? Math.round((totalBreakSeconds / completedBreaks) / 60) : 0;

  // Top Workspace
  let topWorkspace: { name: string; runs: number } | null = null;
  try {
    const topWsRow = db.prepare(
      'SELECT preset_name, COUNT(*) as runs FROM workspace_runs GROUP BY preset_name ORDER BY runs DESC LIMIT 1'
    ).get() as { preset_name: string; runs: number } | undefined;
    if (topWsRow && topWsRow.runs > 0) {
      topWorkspace = { name: topWsRow.preset_name, runs: topWsRow.runs };
    }
  } catch {
    topWorkspace = null;
  }

  // Top Productive App
  let topProductiveApp: { appName: string; durationMinutes: number } | null = null;
  try {
    const topAppRow = db.prepare(
      "SELECT app_name, SUM(duration_seconds) as total FROM activity_segments WHERE category = 'productive' GROUP BY app_name ORDER BY total DESC LIMIT 1"
    ).get() as { app_name: string; total: number } | undefined;
    if (topAppRow && topAppRow.total > 0) {
      topProductiveApp = {
        appName: topAppRow.app_name.replace(/\.exe$/i, ''),
        durationMinutes: Math.round(topAppRow.total / 60)
      };
    }
  } catch {
    topProductiveApp = null;
  }

  // Missions
  let missionsPlanned = 0;
  let missionsCompleted = 0;
  try {
    const plannedRow = db.prepare('SELECT COUNT(*) as c FROM daily_plan_items').get() as { c: number } | undefined;
    missionsPlanned = plannedRow?.c || 0;

    const completedRow = db.prepare(
      "SELECT COUNT(*) as c FROM daily_plan_items dpi JOIN tasks t ON dpi.task_id = t.id WHERE t.status = 'completed'"
    ).get() as { c: number } | undefined;
    missionsCompleted = completedRow?.c || 0;
  } catch {
    missionsPlanned = 0;
    missionsCompleted = 0;
  }

  return {
    totalSessions,
    completedSessions,
    averageFocusMinutes,
    medianFocusMinutes,
    morningCompletedSessions,
    afternoonCompletedSessions,
    totalBreaks,
    completedBreaks,
    breakCompletionRate,
    averageBreakMinutes,
    topWorkspace,
    topProductiveApp,
    missionsPlanned,
    missionsCompleted
  };
}

/**
 * Computes deterministic derived insights and actionable suggestions from measured data.
 * Adheres strictly to minimum sample sizes and transparent mathematical formulas.
 */
export function computeDerivedInsights(
  measured: MeasuredData,
  entered: EnteredData,
  preferences: {
    hiddenInsights: string[];
    disabledTypes: string[];
    adaptationEnabled: boolean;
  }
): { insights: DerivedInsight[]; suggestions: AdaptationSuggestion[] } {
  const insights: DerivedInsight[] = [];
  const suggestions: AdaptationSuggestion[] = [];

  const isTypeAllowed = (t: InsightType) => !preferences.disabledTypes.includes(t);
  const isInsightAllowed = (id: string) => !preferences.hiddenInsights.includes(id);

  // RULE 1: TIMING PEAK (Morning vs Afternoon completion)
  if (isTypeAllowed('timing') && isInsightAllowed('timing-peak')) {
    if (measured.completedSessions >= MIN_SAMPLES_TIMING) {
      const morningRatio = measured.morningCompletedSessions / measured.completedSessions;
      const afternoonRatio = measured.afternoonCompletedSessions / measured.completedSessions;

      if (morningRatio >= 0.65) {
        insights.push({
          id: 'timing-peak',
          type: 'timing',
          title: 'Morning Momentum',
          summary: `You complete ${Math.round(morningRatio * 100)}% of your focus blocks before noon.`,
          rule: 'Triggered when at least 65% of completed focus sessions start before 12:00 local time (minimum sample size: 10 completed sessions).',
          evidence: {
            metric: 'Morning completion rate',
            value: `${measured.morningCompletedSessions} of ${measured.completedSessions} (${Math.round(morningRatio * 100)}%)`,
            sampleSize: measured.completedSessions,
            threshold: '≥65% before 12:00 PM'
          },
          whyAmISeeingThis: `Scout analyzed your ${measured.completedSessions} completed focus sessions in timezone ${entered.workSchedule.timezone}. Exactly ${measured.morningCompletedSessions} started before 12:00 PM, meeting the 65% morning peak threshold.`
        });
      } else if (afternoonRatio >= 0.65) {
        insights.push({
          id: 'timing-peak',
          type: 'timing',
          title: 'Afternoon Deep Flow',
          summary: `You complete ${Math.round(afternoonRatio * 100)}% of your focus blocks in the afternoon.`,
          rule: 'Triggered when at least 65% of completed focus sessions start at or after 12:00 local time (minimum sample size: 10 completed sessions).',
          evidence: {
            metric: 'Afternoon completion rate',
            value: `${measured.afternoonCompletedSessions} of ${measured.completedSessions} (${Math.round(afternoonRatio * 100)}%)`,
            sampleSize: measured.completedSessions,
            threshold: '≥65% after 12:00 PM'
          },
          whyAmISeeingThis: `Scout analyzed your ${measured.completedSessions} completed focus sessions in timezone ${entered.workSchedule.timezone}. Exactly ${measured.afternoonCompletedSessions} started at or after 12:00 PM, meeting the 65% afternoon flow threshold.`
        });
      }
    }
  }

  // RULE 2: DURATION SWEETSPOT
  if (isTypeAllowed('duration') && isInsightAllowed('focus-duration-sweetspot')) {
    if (measured.completedSessions >= MIN_SAMPLES_DURATION) {
      const diff = Math.abs(measured.averageFocusMinutes - entered.defaultFocusMinutes);
      if (diff >= 10) {
        // Target suggestion rounded to nearest 5 minutes, bounded between 15 and 90
        const suggestedMinutes = Math.max(15, Math.min(90, Math.round(measured.averageFocusMinutes / 5) * 5));

        const suggestion: AdaptationSuggestion = {
          id: `suggest-focus-duration-${suggestedMinutes}`,
          insightId: 'focus-duration-sweetspot',
          title: `Adjust default focus block to ${suggestedMinutes} minutes`,
          description: `Your average completed focus block is ${measured.averageFocusMinutes} minutes, while your configured default is ${entered.defaultFocusMinutes} minutes.`,
          targetSetting: 'defaultFocusMinutes',
          currentValue: entered.defaultFocusMinutes,
          suggestedValue: suggestedMinutes,
          evidenceDescription: `Calculated from ${measured.completedSessions} completed sessions with an average of ${measured.averageFocusMinutes}m and median of ${measured.medianFocusMinutes}m.`
        };

        const hasSuggestion = Boolean(preferences.adaptationEnabled);
        if (hasSuggestion) {
          suggestions.push(suggestion);
        }

        insights.push({
          id: 'focus-duration-sweetspot',
          type: 'duration',
          title: 'Focus Duration Sweetspot',
          summary: `Your completed focus sessions average ${measured.averageFocusMinutes} minutes, differing by ${diff}m from your default (${entered.defaultFocusMinutes}m).`,
          rule: 'Triggered when your average completed session duration differs by ≥10 minutes from your configured default (minimum sample size: 8 completed sessions).',
          evidence: {
            metric: 'Average completed duration',
            value: `${measured.averageFocusMinutes} min (current default: ${entered.defaultFocusMinutes} min)`,
            sampleSize: measured.completedSessions,
            threshold: '|Avg - Default| ≥ 10m'
          },
          whyAmISeeingThis: `Scout computed the arithmetic mean of your ${measured.completedSessions} completed sessions (${measured.averageFocusMinutes} minutes) and compared it with your profile setting (${entered.defaultFocusMinutes} minutes).`,
          hasSuggestion,
          suggestion: hasSuggestion ? suggestion : undefined
        });
      }
    }
  }

  // RULE 3: BREAKS COMPLETION RHYTHM
  if (isTypeAllowed('breaks') && isInsightAllowed('break-completion-rhythm')) {
    if (measured.totalBreaks >= MIN_SAMPLES_BREAKS) {
      if (measured.breakCompletionRate >= 80) {
        insights.push({
          id: 'break-completion-rhythm',
          type: 'breaks',
          title: 'Steady Rest Boundaries',
          summary: `You complete ${measured.breakCompletionRate}% of your planned rest breaks (${measured.completedBreaks} of ${measured.totalBreaks}).`,
          rule: 'Triggered when break completion rate is ≥80% (minimum sample size: 8 break sessions).',
          evidence: {
            metric: 'Break completion rate',
            value: `${measured.completedBreaks} of ${measured.totalBreaks} (${measured.breakCompletionRate}%)`,
            sampleSize: measured.totalBreaks,
            threshold: '≥80% completion'
          },
          whyAmISeeingThis: `Scout verified your break session history across ${measured.totalBreaks} started breaks. You completed ${measured.completedBreaks} to their scheduled time.`
        });
      } else if (measured.breakCompletionRate < 50 && entered.defaultBreakMinutes > 5) {
        const suggestion: AdaptationSuggestion = {
          id: 'suggest-break-duration-5',
          insightId: 'break-completion-rhythm',
          title: 'Adjust default break to a gentle 5-minute pause',
          description: `Your break completion rate is ${measured.breakCompletionRate}%. A shorter 5-minute pause is easier to sustain without feeling like you lost momentum.`,
          targetSetting: 'defaultBreakMinutes',
          currentValue: entered.defaultBreakMinutes,
          suggestedValue: 5,
          evidenceDescription: `Completed ${measured.completedBreaks} out of ${measured.totalBreaks} started breaks with current ${entered.defaultBreakMinutes}m setting.`
        };

        const hasSuggestion = Boolean(preferences.adaptationEnabled);
        if (hasSuggestion) {
          suggestions.push(suggestion);
        }

        insights.push({
          id: 'break-completion-rhythm',
          type: 'breaks',
          title: 'Gentle Break Pace Opportunity',
          summary: `You complete ${measured.breakCompletionRate}% of planned breaks. A shorter 5m reset may feel easier to sustain.`,
          rule: 'Triggered when break completion rate is <50% on default breaks >5m (minimum sample size: 8 break sessions).',
          evidence: {
            metric: 'Break completion rate',
            value: `${measured.completedBreaks}/${measured.totalBreaks} (${measured.breakCompletionRate}%)`,
            sampleSize: measured.totalBreaks,
            threshold: '<50% on >5m default'
          },
          whyAmISeeingThis: `Out of ${measured.totalBreaks} break sessions started with your configured ${entered.defaultBreakMinutes}m duration, ${measured.completedBreaks} were completed without early cancellation.`,
          hasSuggestion,
          suggestion: hasSuggestion ? suggestion : undefined
        });
      }
    }
  }

  // RULE 4: WORKSPACE AFFINITY
  if (isTypeAllowed('workspace') && isInsightAllowed('workspace-affinity') && measured.topWorkspace) {
    if (measured.topWorkspace.runs >= MIN_SAMPLES_WORKSPACE) {
      insights.push({
        id: 'workspace-affinity',
        type: 'workspace',
        title: `Primary Anchor: ${measured.topWorkspace.name}`,
        summary: `"${measured.topWorkspace.name}" is your most launched workspace (${measured.topWorkspace.runs} sessions).`,
        rule: 'Triggered when your top workspace has at least 5 completed launches (minimum sample size: 5 runs).',
        evidence: {
          metric: 'Top workspace launches',
          value: `${measured.topWorkspace.runs} runs`,
          sampleSize: measured.topWorkspace.runs,
          threshold: '≥5 launches'
        },
        whyAmISeeingThis: `Scout recorded ${measured.topWorkspace.runs} launches of your "${measured.topWorkspace.name}" workspace preset.`
      });
    }
  }

  return { insights, suggestions };
}
