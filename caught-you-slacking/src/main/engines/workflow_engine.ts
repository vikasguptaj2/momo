import { randomUUID } from 'node:crypto';
import { parseClockToMinutes, isValidIanaTimezone, getZonedTimeParts, getZonedDateString } from '../../shared/schedule.js';
import type {
  P2Frequency,
  P2TriggerType,
  P2MissedRunPolicy,
  P2WorkflowAction,
  P2Condition,
  P2WorkflowStep,
  P2StepTimelineItem
} from '../../shared/types.js';

export interface P2ConditionContext {
  currentTime: Date;
  timezone: string;
  focusState: 'none' | 'running' | 'paused';
  activeWorkspacePresetId: string | null;
  isWorkspaceRunning: boolean;
  taskState: {
    hasDueTasksToday: boolean;
    hasUnfinishedMissions: boolean;
    primaryTaskCompleted: boolean;
  };
  energyLevel?: number | null;
  activeProjectId?: string | null;
  calendarBusy?: boolean;
  trackingEnabled?: boolean;
}

export const AUTOMATION_RUNTIME_DISCLAIMER = 'Automations run while CaughtYouSlacking is open.';

export function calculateConditionDepth(condition: P2Condition | undefined | null, currentDepth = 1): number {
  if (!condition) return 0;
  if ('operator' in condition && Array.isArray(condition.conditions)) {
    let max = currentDepth;
    for (const child of condition.conditions) {
      max = Math.max(max, calculateConditionDepth(child, currentDepth + 1));
    }
    return max;
  }
  if ('not' in condition && condition.not) {
    return calculateConditionDepth(condition.not, currentDepth + 1);
  }
  return currentDepth;
}

export function validateConditionDepth(condition: P2Condition | undefined | null, maxDepth = 2): boolean {
  if (!condition) return true;
  return calculateConditionDepth(condition, 1) <= maxDepth;
}

export function isHighRiskAction(action: P2WorkflowAction): boolean {
  return action.type === 'workspace' || action.type === 'workspace_apps' || action.type === 'focus';
}

/**
 * Pure, safe boolean condition evaluator.
 * Does NOT execute arbitrary code or shell commands (zero eval, zero exec).
 * Evaluates constrained leaf conditions (time_window, focus_state, active_workspace, task_state)
 * and logical operators (and, or, not).
 */
export function evaluateCondition(
  condition: P2Condition | undefined | null,
  context: P2ConditionContext,
  depth = 0
): boolean {
  if (!condition) return true;
  if (depth > 8) {
    // Prevent recursion attacks
    return false;
  }

  // Handle logical operators
  if ('operator' in condition) {
    if (condition.operator === 'and') {
      if (!Array.isArray(condition.conditions) || condition.conditions.length === 0) return true;
      return condition.conditions.every(c => evaluateCondition(c, context, depth + 1));
    }
    if (condition.operator === 'or') {
      if (!Array.isArray(condition.conditions) || condition.conditions.length === 0) return false;
      return condition.conditions.some(c => evaluateCondition(c, context, depth + 1));
    }
  }

  if ('not' in condition) {
    return !evaluateCondition(condition.not, context, depth + 1);
  }

  // Handle leaf conditions
  if ('type' in condition) {
    switch (condition.type) {
      case 'time_window': {
        const { afterTime, beforeTime, daysOfWeek } = condition;
        const zoned = getZonedTimeParts(context.currentTime, context.timezone);
        if (Array.isArray(daysOfWeek) && daysOfWeek.length > 0) {
          if (!daysOfWeek.includes(zoned.weekday)) return false;
        }
        if (afterTime && beforeTime) {
          const afterM = parseClockToMinutes(afterTime);
          const beforeM = parseClockToMinutes(beforeTime);
          if (afterM <= beforeM) {
            // Normal same-day window e.g. 09:00 to 17:00
            return zoned.minuteOfDay >= afterM && zoned.minuteOfDay <= beforeM;
          } else {
            // Overnight window e.g. 22:00 to 06:00
            return zoned.minuteOfDay >= afterM || zoned.minuteOfDay <= beforeM;
          }
        } else if (afterTime) {
          const afterM = parseClockToMinutes(afterTime);
          return zoned.minuteOfDay >= afterM;
        } else if (beforeTime) {
          const beforeM = parseClockToMinutes(beforeTime);
          return zoned.minuteOfDay <= beforeM;
        }
        return true;
      }

      case 'weekday': {
        const zoned = getZonedTimeParts(context.currentTime, context.timezone);
        return Array.isArray(condition.days) && condition.days.includes(zoned.weekday);
      }

      case 'energy_level': {
        if (context.energyLevel === undefined || context.energyLevel === null) return false;
        const { minEnergy, maxEnergy } = condition;
        if (typeof minEnergy === 'number' && context.energyLevel < minEnergy) return false;
        if (typeof maxEnergy === 'number' && context.energyLevel > maxEnergy) return false;
        return true;
      }

      case 'active_project': {
        return context.activeProjectId === condition.projectId;
      }

      case 'calendar_busy': {
        return Boolean(context.calendarBusy) === Boolean(condition.isBusy);
      }

      case 'tracking_state': {
        return Boolean(context.trackingEnabled) === Boolean(condition.enabled);
      }

      case 'focus_state': {
        if (condition.state === 'any') {
          return context.focusState !== 'none';
        }
        return context.focusState === condition.state;
      }

      case 'active_workspace': {
        if (condition.presetId && context.activeWorkspacePresetId !== condition.presetId) {
          return false;
        }
        if (condition.isRunning !== undefined && context.isWorkspaceRunning !== condition.isRunning) {
          return false;
        }
        return true;
      }

      case 'task_state': {
        switch (condition.check) {
          case 'hasDueTasksToday':
            return Boolean(context.taskState.hasDueTasksToday);
          case 'hasUnfinishedMissions':
            return Boolean(context.taskState.hasUnfinishedMissions);
          case 'primaryTaskCompleted':
            return Boolean(context.taskState.primaryTaskCompleted);
          default:
            return false;
        }
      }

      default:
        return false;
    }
  }

  return true;
}

/**
 * Calculates the next run time in UTC ISO format, honoring IANA timezones and DST transitions.
 * Supports: once, daily, weekdays, selected weekdays (weekly), interval, and monthly recurrence.
 */
export function calculateNextRunTime(params: {
  frequency: P2Frequency;
  timeOfDay?: string;
  weekdays?: number[];
  intervalMinutes?: number;
  dayOfMonth?: number | null;
  scheduledAt?: string | null;
  timezone?: string;
  fromDate?: Date;
}): string | null {
  const from = params.fromDate ?? new Date();
  const tz = params.timezone && isValidIanaTimezone(params.timezone) ? params.timezone : 'UTC';

  if (params.frequency === 'interval') {
    const mins = Math.max(15, Math.min(10080, Math.floor(params.intervalMinutes ?? 60)));
    return new Date(from.getTime() + mins * 60_000).toISOString();
  }

  if (params.frequency === 'once') {
    if (!params.scheduledAt) return null;
    const date = new Date(params.scheduledAt);
    if (!Number.isFinite(date.getTime()) || date <= from) return null;
    return date.toISOString();
  }

  const time = params.timeOfDay ?? '09:00';
  const [targetH, targetM] = time.split(':').map(Number);
  const hour = Number.isInteger(targetH) ? targetH! : 9;
  const minute = Number.isInteger(targetM) ? targetM! : 0;

  // Monthly recurrence
  if (params.frequency === 'monthly') {
    const targetDay = Math.max(1, Math.min(31, Math.floor(params.dayOfMonth ?? 1)));
    return calculateNextMonthlyRun(targetDay, hour, minute, tz, from);
  }

  // Weekday list determination
  let validWeekdays: number[] = [1, 2, 3, 4, 5];
  if (params.frequency === 'daily') {
    validWeekdays = [0, 1, 2, 3, 4, 5, 6];
  } else if (params.frequency === 'weekdays') {
    validWeekdays = [1, 2, 3, 4, 5];
  } else if (params.frequency === 'weekly') {
    const customDays = Array.isArray(params.weekdays) && params.weekdays.length > 0
      ? params.weekdays.filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
      : [1, 2, 3, 4, 5];
    validWeekdays = customDays.length > 0 ? customDays : [1, 2, 3, 4, 5];
  }

  // Search forward up to 14 days for the next matching occurrence
  for (let offsetDays = 0; offsetDays <= 14; offsetDays++) {
    const checkDate = new Date(from.getTime() + offsetDays * 86_400_000);
    const dateStr = getZonedDateString(checkDate, tz);
    const [y, m, d] = dateStr.split('-').map(Number);
    const candidateUtc = createUtcForZonedTime(y!, m!, d!, hour, minute, tz);
    if (candidateUtc > from) {
      const parts = getZonedTimeParts(candidateUtc, tz);
      if (validWeekdays.includes(parts.weekday)) {
        return candidateUtc.toISOString();
      }
    }
  }

  // Fallback: 7 days forward
  return new Date(from.getTime() + 7 * 86_400_000).toISOString();
}

/**
 * Calculates next monthly run honoring target day (clamped to end of month for short months)
 */
function calculateNextMonthlyRun(
  targetDay: number,
  hour: number,
  minute: number,
  tz: string,
  from: Date
): string {
  const currentDateStr = getZonedDateString(from, tz);
  const [curY, curM] = currentDateStr.split('-').map(Number);
  let y = curY!;
  let m = curM!;

  for (let monthOffset = 0; monthOffset < 24; monthOffset++) {
    const maxDaysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const actualDay = Math.min(targetDay, maxDaysInMonth);
    const candidateUtc = createUtcForZonedTime(y, m, actualDay, hour, minute, tz);

    if (candidateUtc > from) {
      return candidateUtc.toISOString();
    }

    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }

  return new Date(from.getTime() + 30 * 86_400_000).toISOString();
}

/**
 * Helper: creates a Date representing the given year/month/day and hour/minute in the specified timezone
 */
function createUtcForZonedTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  tz: string
): Date {
  // Approximate as UTC first
  let date = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  // Refine using getZonedTimeParts
  for (let i = 0; i < 3; i++) {
    const parts = getZonedTimeParts(date, tz);
    const diffMinutes = (hour * 60 + minute) - parts.minuteOfDay;
    if (diffMinutes === 0) break;
    date = new Date(date.getTime() + diffMinutes * 60_000);
  }
  return date;
}

/**
 * Evaluates whether an automation run missed its scheduled execution window while the app was asleep or off,
 * and determines the action based on the configured Missed-Run Policy.
 */
export function calculateMissedRunDecision(
  scheduledAtIso: string,
  policy: P2MissedRunPolicy,
  now: Date
): { shouldRun: boolean; isMissed: boolean; requiresUserPrompt?: boolean } {
  const scheduledTime = new Date(scheduledAtIso).getTime();
  const currentTime = now.getTime();
  // If scheduled time is more than 3 minutes in the past, it was missed while app was inactive
  const isMissed = currentTime - scheduledTime > 3 * 60_000;

  if (!isMissed) {
    return { shouldRun: true, isMissed: false, requiresUserPrompt: false };
  }

  switch (policy) {
    case 'skip':
      return { shouldRun: false, isMissed: true, requiresUserPrompt: false };
    case 'ask':
      return { shouldRun: false, isMissed: true, requiresUserPrompt: true };
    case 'run_once':
    case 'catch_up':
      // Bounded execution: runs once on launch/wake to catch up
      return { shouldRun: true, isMissed: true, requiresUserPrompt: false };
    default:
      return { shouldRun: false, isMissed: true, requiresUserPrompt: false };
  }
}

/**
 * Creates a deterministic execution key for idempotency and transaction locking
 */
export function generateExecutionKey(
  automationId: string,
  triggerType: P2TriggerType,
  timestampOrEventId: string
): string {
  return `${automationId}:${triggerType}:${timestampOrEventId}`;
}

/**
 * Strips raw internal file paths or stack traces from errors to keep execution timelines clean and safe
 */
export function sanitizeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const msg = error.message.replace(/([A-Z]:\\[^"'\n]+|\/[a-zA-Z0-9_\-\.\/]+)/g, '[path]');
    return msg.slice(0, 300);
  }
  return String(error || 'Automation step failed.').slice(0, 300);
}
