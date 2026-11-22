import { randomUUID } from 'node:crypto';
import type { BreakKind, BreakSession } from '../../shared/types.js';
import type { Storage } from '../database/storage.js';
import type { FocusService } from './focus.js';

export class BreakService {
  private deadlineNotifiedBreakId: string | null = null;
  private lastTickMonotonicMs: number | null = null;
  private hasReflectionColumns = false;

  constructor(
    private storage: Storage,
    private focus: FocusService,
    private onEvent: (kind: 'break' | 'welcome', message: string) => void
  ) {
    try {
      const cols = this.storage.raw.pragma('table_info(break_sessions)') as Array<{ name: string }>;
      this.hasReflectionColumns = cols.some(c => c.name === 'reflection_note');
    } catch {
      this.hasReflectionColumns = false;
    }
    this.recoverInterruptedBreak();
  }

  current(): BreakSession | null {
    const row = this.storage.raw.prepare("SELECT * FROM break_sessions WHERE status IN ('running','paused') ORDER BY started_at DESC LIMIT 1").get() as BreakRow | undefined;
    return row ? mapBreak(row) : null;
  }

  start(plannedMinutes: number, kind: BreakKind = 'short'): BreakSession {
    if (!Number.isInteger(plannedMinutes) || plannedMinutes < 1 || plannedMinutes > 60) {
      throw new Error('Break duration must be between 1 and 60 minutes.');
    }
    if (!['short', 'long', 'custom'].includes(kind)) {
      throw new Error('Invalid break type.');
    }
    if (this.current()) {
      throw new Error('Finish or cancel the current break before starting another.');
    }

    const activeFocus = this.focus.current();
    if (activeFocus?.status === 'running') {
      this.focus.pause();
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    this.deadlineNotifiedBreakId = null;
    this.lastTickMonotonicMs = performance.now();

    if (this.hasReflectionColumns) {
      this.storage.raw.prepare(`INSERT INTO break_sessions
        (id, focus_session_id, kind, planned_minutes, started_at, resumed_at, ended_at, accumulated_seconds, status, reflection_note, outcome)
        VALUES (?, ?, ?, ?, ?, ?, NULL, 0, 'running', '', 'rested')`)
        .run(id, activeFocus?.id ?? null, kind, plannedMinutes, now, now);
    } else {
      this.storage.raw.prepare(`INSERT INTO break_sessions
        (id, focus_session_id, kind, planned_minutes, started_at, resumed_at, ended_at, accumulated_seconds, status)
        VALUES (?, ?, ?, ?, ?, ?, NULL, 0, 'running')`)
        .run(id, activeFocus?.id ?? null, kind, plannedMinutes, now, now);
    }

    this.onEvent('break', `Take ${plannedMinutes} minutes for a proper break. Your focus session is safely paused.`);
    return this.current()!;
  }

  checkpoint(): void {
    const current = this.current();
    if (!current || current.status !== 'running' || !current.resumedAt) return;
    const delta = this.computeElapsedDeltaSeconds(current.resumedAt);
    if (delta > 0) {
      const now = new Date().toISOString();
      this.storage.raw.prepare('UPDATE break_sessions SET accumulated_seconds = accumulated_seconds + ?, resumed_at = ? WHERE id = ?')
        .run(delta, now, current.id);
    }
  }

  checkDeadline(): void {
    const current = this.current();
    if (!current || current.status !== 'running' || !current.resumedAt) {
      if (!current) this.deadlineNotifiedBreakId = null;
      return;
    }
    const elapsed = this.getRunningElapsedSeconds(current);
    if (elapsed >= current.plannedMinutes * 60) {
      if (this.deadlineNotifiedBreakId !== current.id) {
        this.deadlineNotifiedBreakId = current.id;
        this.onEvent('welcome', `Your planned ${current.plannedMinutes}-minute break is complete. Return to focus whenever you are ready.`);
      }
    }
  }

  pause(): BreakSession {
    const current = this.current();
    if (!current || current.status !== 'running' || !current.resumedAt) {
      throw new Error('There is no running break to pause.');
    }
    const delta = this.computeElapsedDeltaSeconds(current.resumedAt);
    const accumulated = current.accumulatedSeconds + delta;
    this.lastTickMonotonicMs = null;

    this.storage.raw.prepare("UPDATE break_sessions SET accumulated_seconds=?, resumed_at=NULL, status='paused' WHERE id=?")
      .run(accumulated, current.id);

    return this.current()!;
  }

  resume(): BreakSession {
    const current = this.current();
    if (!current || current.status !== 'paused') {
      throw new Error('There is no paused break to resume.');
    }
    const now = new Date().toISOString();
    this.lastTickMonotonicMs = performance.now();

    this.storage.raw.prepare("UPDATE break_sessions SET resumed_at=?, status='running' WHERE id=?")
      .run(now, current.id);

    return this.current()!;
  }

  end(completed: boolean, reflection?: { note?: string; outcome?: string }): BreakSession {
    const current = this.current();
    if (!current || (current.status !== 'running' && current.status !== 'paused')) {
      throw new Error('There is no active break to end.');
    }

    let delta = 0;
    if (current.status === 'running' && current.resumedAt) {
      delta = this.computeElapsedDeltaSeconds(current.resumedAt);
    }
    const finalAccumulated = current.accumulatedSeconds + delta;
    const now = new Date().toISOString();
    const status = completed ? 'completed' : 'cancelled';
    const note = reflection?.note?.trim() ?? '';
    const outcome = reflection?.outcome?.trim() || 'rested';

    this.deadlineNotifiedBreakId = null;
    this.lastTickMonotonicMs = null;

    if (this.hasReflectionColumns) {
      this.storage.raw.prepare('UPDATE break_sessions SET accumulated_seconds=?, resumed_at=NULL, ended_at=?, status=?, reflection_note=?, outcome=? WHERE id=?')
        .run(finalAccumulated, now, status, note, outcome, current.id);
    } else {
      this.storage.raw.prepare('UPDATE break_sessions SET accumulated_seconds=?, resumed_at=NULL, ended_at=?, status=? WHERE id=?')
        .run(finalAccumulated, now, status, current.id);
    }

    if (completed) {
      this.onEvent('welcome', 'Break complete. Take your next step at your own pace.');
    }

    return mapBreak(this.storage.raw.prepare('SELECT * FROM break_sessions WHERE id=?').get(current.id) as BreakRow);
  }

  saveReflection(breakId: string, input: { note?: string; outcome?: string }): BreakSession {
    const note = input.note?.trim() ?? '';
    const outcome = input.outcome?.trim() || 'rested';
    if (this.hasReflectionColumns) {
      this.storage.raw.prepare('UPDATE break_sessions SET reflection_note=?, outcome=? WHERE id=?')
        .run(note, outcome, breakId);
    }
    const row = this.storage.raw.prepare('SELECT * FROM break_sessions WHERE id=?').get(breakId) as BreakRow | undefined;
    if (!row) throw new Error('Break session not found.');
    return mapBreak(row);
  }

  handleSleep(): void {
    const current = this.current();
    if (current?.status === 'running') {
      this.pause();
    }
    this.lastTickMonotonicMs = null;
  }

  handleResume(): void {
    this.lastTickMonotonicMs = performance.now();
  }

  getRunningElapsedSeconds(current: BreakSession): number {
    if (current.status !== 'running' || !current.resumedAt) {
      return current.accumulatedSeconds;
    }
    const wallDelta = Math.max(0, Math.floor((Date.now() - new Date(current.resumedAt).getTime()) / 1000));
    let activeDelta = wallDelta;
    if (this.lastTickMonotonicMs !== null) {
      const monoMs = performance.now() - this.lastTickMonotonicMs;
      if (monoMs < 30_000) {
        activeDelta = Math.max(0, Math.floor(monoMs / 1000));
      }
    }
    return current.accumulatedSeconds + activeDelta;
  }

  private computeElapsedDeltaSeconds(resumedAtStr: string | null): number {
    const nowMonotonic = performance.now();
    let deltaSeconds = 0;

    if (this.lastTickMonotonicMs !== null) {
      const deltaMs = nowMonotonic - this.lastTickMonotonicMs;
      if (deltaMs > 30_000) {
        deltaSeconds = Math.max(0, Math.min(15, Math.floor(deltaMs / 1000)));
      } else {
        deltaSeconds = Math.max(0, Math.floor(deltaMs / 1000));
      }
    } else if (resumedAtStr) {
      const wallDelta = Math.max(0, Math.floor((Date.now() - new Date(resumedAtStr).getTime()) / 1000));
      deltaSeconds = Math.min(15, wallDelta);
    }

    this.lastTickMonotonicMs = nowMonotonic;
    return deltaSeconds;
  }

  private recoverInterruptedBreak(): void {
    const now = Date.now();
    const rows = this.storage.raw.prepare("SELECT id, resumed_at, accumulated_seconds FROM break_sessions WHERE status='running'").all() as Array<{ id: string; resumed_at: string | null; accumulated_seconds: number }>;
    const update = this.storage.raw.prepare("UPDATE break_sessions SET accumulated_seconds=?, resumed_at=NULL, status='paused' WHERE id=?");
    for (const row of rows) {
      const elapsed = row.resumed_at ? Math.max(0, Math.min(15, Math.floor((now - new Date(row.resumed_at).getTime()) / 1000))) : 0;
      update.run(row.accumulated_seconds + elapsed, row.id);
    }
    this.lastTickMonotonicMs = null;
    this.deadlineNotifiedBreakId = null;
  }
}

type BreakRow = {
  id: string;
  focus_session_id: string | null;
  kind: BreakKind;
  planned_minutes: number;
  started_at: string;
  resumed_at: string | null;
  ended_at: string | null;
  accumulated_seconds: number;
  status: BreakSession['status'];
  reflection_note?: string | null;
  outcome?: string | null;
};

function mapBreak(row: BreakRow): BreakSession {
  return {
    id: row.id,
    focusSessionId: row.focus_session_id,
    kind: row.kind,
    plannedMinutes: row.planned_minutes,
    startedAt: row.started_at,
    resumedAt: row.resumed_at,
    endedAt: row.ended_at,
    accumulatedSeconds: row.accumulated_seconds,
    status: row.status,
    reflectionNote: row.reflection_note ?? undefined,
    outcome: row.outcome ?? undefined
  };
}
