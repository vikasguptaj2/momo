import type { TaskRecord, UserProfile } from '../../shared/types.js';

export interface NormalizedCalendarEvent {
  id: string; // provider:provider_event_id
  provider: 'google' | 'microsoft';
  providerEventId: string;
  calendarId: string;
  title: string;
  startAt: string; // ISO string UTC
  endAt: string;   // ISO string UTC
  allDay: boolean;
  status: 'confirmed' | 'tentative' | 'cancelled';
  isFocusBlock: boolean;
  taskId?: string | null;
  prepMinutes: number;
  cleanupMinutes: number;
  updatedAt: string;
}

export interface BusyWindow {
  start: Date;
  end: Date;
  title: string;
  isAllDay: boolean;
  providerEventId: string;
}

export interface AvailableTimeSlot {
  start: Date;
  end: Date;
  durationMinutes: number;
}

export interface FocusSuggestion {
  id: string;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  suggestedTaskId?: string | null;
  suggestedTaskTitle: string;
  reason: string;
}

export interface MeetingOverlapCheckResult {
  hasOverlap: boolean;
  conflictingMeeting?: {
    id: string;
    title: string;
    startAt: string;
    endAt: string;
    minutesUntilMeeting: number;
    safeFocusMinutes: number;
  };
  bufferMinutes: number;
  message?: string;
}

export interface TaskCalendarDrift {
  taskId: string;
  taskTitle: string;
  calendarEventId: string;
  eventTitle: string;
  eventStartAt: string;
  eventEndAt: string;
  taskDueAt?: string | null;
  hasTimeDrift: boolean;
  driftMinutes: number;
}

/**
 * Parses Google Calendar v3 Event into normalized format
 */
export function parseGoogleEvent(item: Record<string, any>, calendarId = 'primary'): NormalizedCalendarEvent | null {
  if (!item || !item.id) return null;
  const isCancelled = item.status === 'cancelled';
  const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);

  let startIso = '';
  let endIso = '';

  if (isAllDay) {
    const sDate = String(item.start.date);
    const eDate = String(item.end?.date || sDate);
    startIso = new Date(`${sDate}T00:00:00.000Z`).toISOString();
    endIso = new Date(`${eDate}T23:59:59.999Z`).toISOString();
  } else {
    startIso = item.start?.dateTime ? new Date(item.start.dateTime).toISOString() : '';
    endIso = item.end?.dateTime ? new Date(item.end.dateTime).toISOString() : '';
  }

  if (!startIso || !endIso) return null;

  const rawSummary = String(item.summary || 'Untitled event');
  const isFocusBlock = rawSummary.includes('[CaughtYouSlacking Focus]') || rawSummary.toLowerCase().startsWith('focus block:');
  const cleanTitle = rawSummary.replace('[CaughtYouSlacking Focus]', '').replace(/^focus block:\s*/i, '').trim() || rawSummary;

  return {
    id: `google:${item.id}`,
    provider: 'google',
    providerEventId: String(item.id),
    calendarId,
    title: cleanTitle,
    startAt: startIso,
    endAt: endIso,
    allDay: isAllDay,
    status: isCancelled ? 'cancelled' : (item.status === 'tentative' ? 'tentative' : 'confirmed'),
    isFocusBlock,
    taskId: item.extendedProperties?.private?.cysTaskId || null,
    prepMinutes: 0,
    cleanupMinutes: 0,
    updatedAt: item.updated ? new Date(item.updated).toISOString() : new Date().toISOString()
  };
}

/**
 * Parses Microsoft Graph Calendar Event into normalized format
 */
export function parseMicrosoftEvent(item: Record<string, any>, calendarId = 'primary'): NormalizedCalendarEvent | null {
  if (!item || !item.id) return null;
  const isCancelled = item.isCancelled === true;
  const isAllDay = Boolean(item.isAllDay);

  let startIso = '';
  let endIso = '';

  if (isAllDay) {
    const sDate = String(item.start?.dateTime || '').slice(0, 10);
    const eDate = String(item.end?.dateTime || sDate).slice(0, 10);
    startIso = new Date(`${sDate}T00:00:00.000Z`).toISOString();
    endIso = new Date(`${eDate}T23:59:59.999Z`).toISOString();
  } else {
    startIso = item.start?.dateTime ? new Date(item.start.dateTime).toISOString() : '';
    endIso = item.end?.dateTime ? new Date(item.end.dateTime).toISOString() : '';
  }

  if (!startIso || !endIso) return null;

  const rawSubject = String(item.subject || 'Untitled event');
  const isFocusBlock = rawSubject.includes('[CaughtYouSlacking Focus]') || rawSubject.toLowerCase().startsWith('focus block:');
  const cleanTitle = rawSubject.replace('[CaughtYouSlacking Focus]', '').replace(/^focus block:\s*/i, '').trim() || rawSubject;

  return {
    id: `microsoft:${item.id}`,
    provider: 'microsoft',
    providerEventId: String(item.id),
    calendarId,
    title: cleanTitle,
    startAt: startIso,
    endAt: endIso,
    allDay: isAllDay,
    status: isCancelled ? 'cancelled' : (item.showAs === 'tentative' ? 'tentative' : 'confirmed'),
    isFocusBlock,
    taskId: null,
    prepMinutes: 0,
    cleanupMinutes: 0,
    updatedAt: new Date().toISOString()
  };
}

/**
 * Computes contiguous busy windows from events, expanding meetings with prep and cleanup buffers
 */
export function computeBusyWindows(
  events: Array<{ start_at: string; end_at: string; title: string; status: string; all_day: number; id: string }>,
  rangeStart: Date,
  rangeEnd: Date,
  bufferMinutes = 0
): BusyWindow[] {
  const activeEvents = events.filter(e => e.status !== 'cancelled');
  const rawWindows: BusyWindow[] = [];

  for (const evt of activeEvents) {
    const evtStart = new Date(evt.start_at);
    const evtEnd = new Date(evt.end_at);

    if (evtEnd <= rangeStart || evtStart >= rangeEnd) continue;

    const isAllDay = Boolean(evt.all_day);
    // Expand with prep buffer before and cleanup buffer after (non-all-day events only)
    const prepMs = isAllDay ? 0 : bufferMinutes * 60 * 1000;
    const cleanupMs = isAllDay ? 0 : bufferMinutes * 60 * 1000;

    const bufferedStart = new Date(Math.max(rangeStart.getTime(), evtStart.getTime() - prepMs));
    const bufferedEnd = new Date(Math.min(rangeEnd.getTime(), evtEnd.getTime() + cleanupMs));

    if (bufferedStart < bufferedEnd) {
      rawWindows.push({
        start: bufferedStart,
        end: bufferedEnd,
        title: evt.title,
        isAllDay,
        providerEventId: evt.id
      });
    }
  }

  if (rawWindows.length === 0) return [];

  // Sort by start time
  rawWindows.sort((a, b) => a.start.getTime() - b.start.getTime());

  // Merge overlapping or adjacent intervals
  const merged: BusyWindow[] = [rawWindows[0]!];

  for (let i = 1; i < rawWindows.length; i++) {
    const current = rawWindows[i]!;
    const last = merged[merged.length - 1]!;

    if (current.start.getTime() <= last.end.getTime()) {
      // Overlapping or touching: extend the end of the previous window
      if (current.end.getTime() > last.end.getTime()) {
        last.end = current.end;
      }
      if (!last.title.includes(current.title)) {
        last.title = `${last.title} / ${current.title}`;
      }
    } else {
      merged.push({ ...current });
    }
  }

  return merged;
}

/**
 * Inverts busy windows into available open time slots
 */
export function computeAvailableSlots(
  busyWindows: BusyWindow[],
  rangeStart: Date,
  rangeEnd: Date,
  minDurationMinutes = 15
): AvailableTimeSlot[] {
  const slots: AvailableTimeSlot[] = [];
  let pointer = new Date(rangeStart.getTime());

  for (const busy of busyWindows) {
    if (busy.start.getTime() > pointer.getTime()) {
      const durationMs = busy.start.getTime() - pointer.getTime();
      const durationMins = Math.floor(durationMs / 60000);

      if (durationMins >= minDurationMinutes) {
        slots.push({
          start: new Date(pointer.getTime()),
          end: new Date(busy.start.getTime()),
          durationMinutes: durationMins
        });
      }
    }

    if (busy.end.getTime() > pointer.getTime()) {
      pointer = new Date(busy.end.getTime());
    }
  }

  if (pointer.getTime() < rangeEnd.getTime()) {
    const durationMins = Math.floor((rangeEnd.getTime() - pointer.getTime()) / 60000);
    if (durationMins >= minDurationMinutes) {
      slots.push({
        start: new Date(pointer.getTime()),
        end: new Date(rangeEnd.getTime()),
        durationMinutes: durationMins
      });
    }
  }

  return slots;
}

/**
 * Checks if a planned focus session would collide with an upcoming meeting
 */
export function checkMeetingOverlap(
  events: Array<{ start_at: string; end_at: string; title: string; status: string; all_day: number; id: string }>,
  focusStart: Date,
  focusDurationMinutes: number,
  bufferMinutes = 0
): MeetingOverlapCheckResult {
  const focusEnd = new Date(focusStart.getTime() + focusDurationMinutes * 60000);
  const activeEvents = events.filter(e => e.status !== 'cancelled' && !e.all_day);

  // Find confirmed meetings that intersect [focusStart, focusEnd] considering prep buffer
  let earliestConflict: { evt: typeof activeEvents[0]; meetingStart: Date; prepStart: Date } | null = null;

  for (const evt of activeEvents) {
    const meetingStart = new Date(evt.start_at);
    const meetingEnd = new Date(evt.end_at);
    const prepStart = new Date(meetingStart.getTime() - bufferMinutes * 60000);

    // If meeting starts after focusEnd or ended before focusStart, no overlap
    if (prepStart >= focusEnd || meetingEnd <= focusStart) continue;

    if (!earliestConflict || meetingStart < earliestConflict.meetingStart) {
      earliestConflict = { evt, meetingStart, prepStart };
    }
  }

  if (!earliestConflict) {
    return { hasOverlap: false, bufferMinutes };
  }

  const { evt, meetingStart, prepStart } = earliestConflict;
  const minutesUntilMeeting = Math.max(0, Math.floor((meetingStart.getTime() - focusStart.getTime()) / 60000));
  const safeFocusMinutes = Math.max(0, Math.floor((prepStart.getTime() - focusStart.getTime()) / 60000));

  return {
    hasOverlap: true,
    conflictingMeeting: {
      id: evt.id,
      title: evt.title,
      startAt: evt.start_at,
      endAt: evt.end_at,
      minutesUntilMeeting,
      safeFocusMinutes
    },
    bufferMinutes,
    message: safeFocusMinutes > 0
      ? `Meeting "${evt.title}" starts in ${minutesUntilMeeting}m (${bufferMinutes}m buffer). Safe focus time: ${safeFocusMinutes}m.`
      : `Meeting "${evt.title}" is starting now or overlaps this focus block.`
  };
}

/**
 * Generates smart focus block recommendations tailored to available slots and pending tasks
 */
export function generateFocusSuggestions(params: {
  events: Array<{ start_at: string; end_at: string; title: string; status: string; all_day: number; id: string }>;
  tasks: TaskRecord[];
  workingDays: number[];
  workStartTime: string; // '09:00'
  workEndTime: string;   // '17:00'
  defaultFocusMinutes?: number;
  bufferMinutes?: number;
  daysAhead?: number;
  fromDate?: Date;
}): FocusSuggestion[] {
  const {
    events,
    tasks,
    workingDays,
    workStartTime,
    workEndTime,
    defaultFocusMinutes = 50,
    bufferMinutes = 5,
    daysAhead = 3,
    fromDate = new Date()
  } = params;

  const suggestions: FocusSuggestion[] = [];
  const pendingTasks = tasks.filter(t => t.status !== 'completed' && t.status !== 'cancelled' && !t.isArchived);

  // Sort tasks by priority: urgent > high > medium > low
  const priorityScore: Record<string, number> = { urgent: 4, high: 3, medium: 2, low: 1 };
  pendingTasks.sort((a, b) => (priorityScore[b.priority || 'medium'] ?? 2) - (priorityScore[a.priority || 'medium'] ?? 2));

  let taskIndex = 0;

  for (let dayOffset = 0; dayOffset < daysAhead; dayOffset++) {
    const currentDay = new Date(fromDate.getTime() + dayOffset * 86400000);
    const dayOfWeek = currentDay.getDay();

    if (!workingDays.includes(dayOfWeek)) continue;

    const [startH, startM] = workStartTime.split(':').map(Number);
    const [endH, endM] = workEndTime.split(':').map(Number);

    const dayStart = new Date(currentDay);
    dayStart.setHours(startH ?? 9, startM ?? 0, 0, 0);

    const dayEnd = new Date(currentDay);
    dayEnd.setHours(endH ?? 17, endM ?? 0, 0, 0);

    // If dayStart is in the past, clamp to nearest 15-minute mark from now
    const effectiveStart = dayStart.getTime() < fromDate.getTime()
      ? new Date(Math.ceil(fromDate.getTime() / (15 * 60000)) * (15 * 60000))
      : dayStart;

    if (effectiveStart >= dayEnd) continue;

    const busy = computeBusyWindows(events, effectiveStart, dayEnd, bufferMinutes);
    const slots = computeAvailableSlots(busy, effectiveStart, dayEnd, 25);

    for (const slot of slots) {
      const slotDuration = slot.durationMinutes;
      // Propose block size (either 50m, 90m, or 25m)
      const targetDuration = slotDuration >= 90 && defaultFocusMinutes >= 60 ? 90 : (slotDuration >= 50 ? 50 : 25);

      if (slotDuration >= targetDuration) {
        const slotEnd = new Date(slot.start.getTime() + targetDuration * 60000);
        const assignedTask = pendingTasks[taskIndex % Math.max(1, pendingTasks.length)];
        taskIndex++;

        suggestions.push({
          id: `sug_${slot.start.getTime()}_${targetDuration}`,
          startAt: slot.start.toISOString(),
          endAt: slotEnd.toISOString(),
          durationMinutes: targetDuration,
          suggestedTaskId: assignedTask?.id ?? null,
          suggestedTaskTitle: assignedTask ? assignedTask.title : 'Deep work block',
          reason: assignedTask
            ? `Available ${slotDuration}m window without meeting conflicts. Recommended for priority task "${assignedTask.title}".`
            : `Open ${slotDuration}m focus slot between calendar appointments.`
        });
      }
    }
  }

  return suggestions.slice(0, 8); // Top 8 suggestions
}

/**
 * Detects time differences between a CaughtYouSlacking task and its linked calendar focus block
 */
export function detectTaskCalendarDrift(
  task: TaskRecord,
  event: NormalizedCalendarEvent | { start_at: string; end_at: string; title: string }
): TaskCalendarDrift {
  const eventStart = new Date('startAt' in event ? event.startAt : event.start_at);
  const eventEnd = new Date('endAt' in event ? event.endAt : event.end_at);
  const eventDuration = Math.round((eventEnd.getTime() - eventStart.getTime()) / 60000);

  let hasTimeDrift = false;
  let driftMinutes = 0;

  if (task.dueAt) {
    const taskDue = new Date(task.dueAt);
    driftMinutes = Math.round(Math.abs(taskDue.getTime() - eventStart.getTime()) / 60000);
    if (driftMinutes > 5) {
      hasTimeDrift = true;
    }
  }

  return {
    taskId: task.id,
    taskTitle: task.title,
    calendarEventId: 'id' in event ? event.id : '',
    eventTitle: event.title,
    eventStartAt: eventStart.toISOString(),
    eventEndAt: eventEnd.toISOString(),
    taskDueAt: task.dueAt ?? null,
    hasTimeDrift,
    driftMinutes
  };
}
