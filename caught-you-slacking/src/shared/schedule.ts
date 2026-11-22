export function parseClockToMinutes(clock: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock.trim());
  if (!match || !match[1] || !match[2]) return 0;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

export function isValidIanaTimezone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getZonedDateString(date: Date = new Date(), timeZone?: string): string {
  const safeTz = timeZone && isValidIanaTimezone(timeZone) ? timeZone : (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = dtf.formatToParts(date);
  let year = '1970';
  let month = '01';
  let day = '01';
  for (const p of parts) {
    if (p.type === 'year') year = p.value;
    else if (p.type === 'month') month = p.value;
    else if (p.type === 'day') day = p.value;
  }
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export interface ZonedTimeParts {
  weekday: number; // 0=Sunday, 1=Monday, ..., 6=Saturday
  hour: number;
  minute: number;
  minuteOfDay: number;
  formattedIso: string;
}

export function getZonedTimeParts(date: Date, timeZone: string): ZonedTimeParts {
  const safeTz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23'
  });

  const parts = dtf.formatToParts(date);
  let weekdayStr = 'Sun';
  let year = '1970';
  let month = '01';
  let day = '01';
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const p of parts) {
    if (p.type === 'weekday') weekdayStr = p.value;
    else if (p.type === 'year') year = p.value;
    else if (p.type === 'month') month = p.value;
    else if (p.type === 'day') day = p.value;
    else if (p.type === 'hour') hour = parseInt(p.value, 10);
    else if (p.type === 'minute') minute = parseInt(p.value, 10);
    else if (p.type === 'second') second = parseInt(p.value, 10);
  }

  const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = dayMap[weekdayStr] ?? date.getUTCDay();
  const minuteOfDay = hour * 60 + minute;
  const formattedIso = `${year}-${month}-${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;

  return { weekday, hour, minute, minuteOfDay, formattedIso };
}

/**
 * Checks whether an instant falls within quiet hours in the user's timezone.
 * Handles same-day and overnight quiet windows (e.g. 22:00 -> 08:00).
 */
export function isWithinQuietHours(date: Date, quietStartTime: string, quietEndTime: string, timeZone: string): boolean {
  const start = parseClockToMinutes(quietStartTime);
  const end = parseClockToMinutes(quietEndTime);
  if (start === end) return false;

  const { minuteOfDay } = getZonedTimeParts(date, timeZone);
  if (start < end) {
    return minuteOfDay >= start && minuteOfDay < end;
  }
  // Overnight: e.g. 22:00 (1320) to 08:00 (480)
  return minuteOfDay >= start || minuteOfDay < end;
}

/**
 * Checks whether an instant falls on a designated working day in the user's timezone.
 */
export function isWorkday(date: Date, workingDays: number[], timeZone: string): boolean {
  const { weekday } = getZonedTimeParts(date, timeZone);
  return workingDays.includes(weekday);
}

/**
 * Checks whether an instant falls within working hours on a designated working day.
 */
export function isWithinWorkHours(date: Date, workingDays: number[], workStartTime: string, workEndTime: string, timeZone: string): boolean {
  if (!isWorkday(date, workingDays, timeZone)) return false;

  const start = parseClockToMinutes(workStartTime);
  const end = parseClockToMinutes(workEndTime);
  if (start === end) return false;

  const { minuteOfDay } = getZonedTimeParts(date, timeZone);
  if (start < end) {
    return minuteOfDay >= start && minuteOfDay < end;
  }
  return minuteOfDay >= start || minuteOfDay < end;
}

/**
 * Checks whether an instant falls within the preferred break window.
 */
export function isWithinBreakWindow(date: Date, breakStartTime: string, breakEndTime: string, timeZone: string): boolean {
  const start = parseClockToMinutes(breakStartTime);
  const end = parseClockToMinutes(breakEndTime);
  if (start === end) return false;

  const { minuteOfDay } = getZonedTimeParts(date, timeZone);
  if (start < end) {
    return minuteOfDay >= start && minuteOfDay < end;
  }
  return minuteOfDay >= start || minuteOfDay < end;
}

/**
 * Returns the exact UTC offset in milliseconds for a given timezone at an instant.
 */
export function getTimezoneOffsetMs(date: Date, timeZone: string): number {
  const safeTz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23'
  });
  const parts = dtf.formatToParts(date);
  let y = 0;
  let m = 0;
  let d = 0;
  let h = 0;
  let min = 0;
  let s = 0;
  for (const p of parts) {
    if (p.type === 'year') y = parseInt(p.value, 10);
    else if (p.type === 'month') m = parseInt(p.value, 10);
    else if (p.type === 'day') d = parseInt(p.value, 10);
    else if (p.type === 'hour') h = parseInt(p.value, 10);
    else if (p.type === 'minute') min = parseInt(p.value, 10);
    else if (p.type === 'second') s = parseInt(p.value, 10);
  }
  return Date.UTC(y, m - 1, d, h, min, s) - date.getTime();
}

/**
 * Calculates the exact UTC start and end timestamps ([startIso, endIso)) for a local calendar day
 * in a specified IANA timezone, accounting for DST and day boundaries accurately.
 */
export function getZonedDayRange(dateStr: string, timeZone?: string): { startIso: string; endIso: string } {
  const safeTz = timeZone && isValidIanaTimezone(timeZone) ? timeZone : (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match || !match[1] || !match[2] || !match[3]) throw new Error('Invalid date string. Expected YYYY-MM-DD.');
  const y = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const d = parseInt(match[3], 10);

  const localMidnightUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
  const offset1 = getTimezoneOffsetMs(new Date(localMidnightUtc), safeTz);
  const startMs = localMidnightUtc - offset1;
  const refinedOffset1 = getTimezoneOffsetMs(new Date(startMs), safeTz);
  const exactStartMs = localMidnightUtc - refinedOffset1;

  const nextLocalMidnightUtc = Date.UTC(y, m - 1, d + 1, 0, 0, 0);
  const offset2 = getTimezoneOffsetMs(new Date(nextLocalMidnightUtc), safeTz);
  const endMs = nextLocalMidnightUtc - offset2;
  const refinedOffset2 = getTimezoneOffsetMs(new Date(endMs), safeTz);
  const exactEndMs = nextLocalMidnightUtc - refinedOffset2;

  return {
    startIso: new Date(exactStartMs).toISOString(),
    endIso: new Date(exactEndMs).toISOString()
  };
}

/**
 * Alias for getZonedDayRange: returns the UTC start and end bounds for a local day.
 */
export const localDayBoundary = getZonedDayRange;

export interface ScheduleValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateSchedule(input: {
  workingDays: number[];
  workStartTime: string;
  workEndTime: string;
  breakStartTime: string;
  breakEndTime: string;
  quietStartTime: string;
  quietEndTime: string;
  timezone: string;
}): ScheduleValidationResult {
  const errors: string[] = [];

  if (!Array.isArray(input.workingDays) || input.workingDays.length === 0) {
    errors.push('At least one working day must be selected.');
  }

  if (!isValidIanaTimezone(input.timezone)) {
    errors.push(`Invalid IANA timezone: "${input.timezone}". Please select a valid timezone like America/New_York or Asia/Kolkata.`);
  }

  const workStart = parseClockToMinutes(input.workStartTime);
  const workEnd = parseClockToMinutes(input.workEndTime);
  if (workStart === workEnd) {
    errors.push('Work start time and work end time cannot be identical.');
  }

  const quietStart = parseClockToMinutes(input.quietStartTime);
  const quietEnd = parseClockToMinutes(input.quietEndTime);
  if (quietStart === quietEnd) {
    errors.push('Quiet hours start time and end time cannot be identical.');
  }

  const breakStart = parseClockToMinutes(input.breakStartTime);
  const breakEnd = parseClockToMinutes(input.breakEndTime);
  if (breakStart === breakEnd) {
    errors.push('Break window start time and end time cannot be identical.');
  }

  // Contradictory schedule check:
  // If daytime work hours (e.g. 09:00 - 17:00) are entirely enveloped inside daytime quiet hours (e.g. 08:00 - 18:00)
  if (quietStart < quietEnd && workStart < workEnd) {
    if (quietStart <= workStart && quietEnd >= workEnd) {
      errors.push('Work hours are completely enclosed within quiet hours. This contradicts active accountability.');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
