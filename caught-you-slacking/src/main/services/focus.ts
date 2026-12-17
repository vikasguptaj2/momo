import { randomUUID } from 'node:crypto';
import { MAX_INITIAL_FOCUS_MINUTES, MAX_EXTENDED_FOCUS_MINUTES } from '../../shared/focus_limits.js';
import type { BreakSession, FocusSession, StartFocusInput } from '../../shared/types.js';
import type { Storage } from '../database/storage.js';

export class FocusService {
  private deadlineNotifiedSessionId: string | null = null;
  private lastTickMonotonicMs: number | null = null;
  private getActiveBreak?: () => BreakSession | null;
  private preparingRun: string | null = null;

  /** Reserve the timer while external resources are opening. Always release in finally. */
  reserveForWorkspace(runId: string): () => void {
    if (this.preparingRun) throw new Error('A workspace is already opening.');
    this.preparingRun = runId;
    return () => { if (this.preparingRun === runId) this.preparingRun = null; };
  }

  constructor(
    private storage: Storage,
    private onEvent: (kind: 'focus' | 'complete' | 'timer', message: string) => void
  ) {
    this.recoverInterruptedSession();
  }

  setBreakService(breaks: { current(): BreakSession | null }): void {
    this.getActiveBreak = () => breaks.current();
  }

  checkDeadline(): void {
    const current = this.current();
    if (!current || current.status !== 'running' || !current.resumedAt) {
      if (!current) this.deadlineNotifiedSessionId = null;
      return;
    }
    const elapsed = this.getRunningElapsedSeconds(current);
    if (elapsed >= current.plannedMinutes * 60) {
      if (this.deadlineNotifiedSessionId !== current.id) {
        this.deadlineNotifiedSessionId = current.id;
        this.onEvent('timer', `Your planned ${current.plannedMinutes}-minute focus block is up. Continue for a little longer or finish and reflect on what you accomplished.`);
      }
    }
  }

  extend(minutes: number): FocusSession {
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 60) {
      throw new Error('Choose an extension between 5 and 60 minutes.');
    }
    const current = this.current();
    if (!current || (current.status !== 'running' && current.status !== 'paused')) {
      throw new Error('There is no active focus session to extend.');
    }
    const newPlanned = current.plannedMinutes + minutes;
    if (newPlanned > MAX_EXTENDED_FOCUS_MINUTES) {
      throw new Error(`Total planned focus duration cannot exceed ${MAX_EXTENDED_FOCUS_MINUTES} minutes.`);
    }
    this.storage.raw.prepare('UPDATE focus_sessions SET planned_minutes = ? WHERE id = ?')
      .run(newPlanned, current.id);
    this.deadlineNotifiedSessionId = null;
    return this.current()!;
  }

  checkpoint(): void {
    const current = this.current();
    if (!current || current.status !== 'running' || !current.resumedAt) return;
    const delta = this.computeElapsedDeltaSeconds(current.resumedAt);
    if (delta > 0) {
      const now = new Date().toISOString();
      this.storage.raw.prepare('UPDATE focus_sessions SET accumulated_seconds = accumulated_seconds + ?, resumed_at = ? WHERE id = ?')
        .run(delta, now, current.id);
    }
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

  private recoverInterruptedSession(): void {
    const now = Date.now();
    const rows = this.storage.raw.prepare("SELECT id, resumed_at, accumulated_seconds FROM focus_sessions WHERE status='running'").all() as Array<{ id: string; resumed_at: string | null; accumulated_seconds: number }>;
    const update = this.storage.raw.prepare("UPDATE focus_sessions SET accumulated_seconds=?, resumed_at=NULL, status='paused' WHERE id=?");
    for (const row of rows) {
      const elapsed = row.resumed_at ? Math.max(0, Math.min(15, Math.floor((now - new Date(row.resumed_at).getTime()) / 1000))) : 0;
      update.run(row.accumulated_seconds + elapsed, row.id);
    }
    this.lastTickMonotonicMs = null;
    this.deadlineNotifiedSessionId = null;
  }

  current(): FocusSession | null {
    const row = this.storage.raw.prepare("SELECT * FROM focus_sessions WHERE status IN ('running','paused') ORDER BY started_at DESC LIMIT 1").get() as DbSession | undefined;
    return row ? mapSession(row) : null;
  }

  start(input: StartFocusInput): FocusSession {
    if (this.preparingRun && this.preparingRun !== input.workspaceRunId) {
      throw new Error('Wait for your workspace to open before starting another timer.');
    }
    if (this.current()) {
      throw new Error('Finish or cancel your current focus session before starting another.');
    }
    if (this.getActiveBreak?.()) {
      throw new Error('Finish or cancel your break before starting a focus session.');
    }
    const taskTitle = input.taskTitle.trim();
    if (!taskTitle) {
      throw new Error('Task title is required.');
    }
    if (taskTitle.length > 160) {
      throw new Error('Task title cannot exceed 160 characters.');
    }
    if (!Number.isInteger(input.plannedMinutes) || input.plannedMinutes < 1 || input.plannedMinutes > MAX_INITIAL_FOCUS_MINUTES) {
      throw new Error(`Planned focus duration must be between 1 and ${MAX_INITIAL_FOCUS_MINUTES} minutes.`);
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    this.deadlineNotifiedSessionId = null;
    this.lastTickMonotonicMs = performance.now();

    this.storage.raw.prepare(`INSERT INTO focus_sessions
      (id, task_id, task_title, started_at, resumed_at, ended_at, planned_minutes, accumulated_seconds, status, workspace_run_id)
      VALUES (?, ?, ?, ?, ?, NULL, ?, 0, 'running', ?)`)
      .run(id, input.taskId ?? null, taskTitle, now, now, input.plannedMinutes, input.workspaceRunId ?? null);

    this.onEvent('focus', `You are set. Let's make progress on ${taskTitle}.`);
    return this.current()!;
  }

  pause(): FocusSession {
    const current = this.requireRunning();
    const delta = this.computeElapsedDeltaSeconds(current.resumedAt);
    const accumulated = current.accumulatedSeconds + delta;
    this.lastTickMonotonicMs = null;

    this.storage.raw.prepare("UPDATE focus_sessions SET accumulated_seconds = ?, resumed_at = NULL, status = 'paused' WHERE id = ?")
      .run(accumulated, current.id);

    return this.current()!;
  }

  resume(preparedRunId?: string): FocusSession {
    if (this.preparingRun && this.preparingRun !== preparedRunId) throw new Error('Wait for your workspace to open before resuming.');
    const current = this.current();
    if (!current || current.status !== 'paused') {
      throw new Error('There is no paused focus session to resume.');
    }
    if (this.getActiveBreak?.()) {
      throw new Error('Finish or cancel your active break before resuming your focus session.');
    }

    const now = new Date().toISOString();
    this.lastTickMonotonicMs = performance.now();

    this.storage.raw.prepare("UPDATE focus_sessions SET resumed_at = ?, status = 'running' WHERE id = ?")
      .run(now, current.id);

    return this.current()!;
  }

  end(completed: boolean): FocusSession {
    const current = this.current();
    if (!current || (current.status !== 'running' && current.status !== 'paused')) {
      throw new Error('There is no active focus session.');
    }
    if (this.getActiveBreak?.()) {
      throw new Error('Finish or cancel your active break before ending the focus session.');
    }

    let delta = 0;
    if (current.status === 'running' && current.resumedAt) {
      delta = this.computeElapsedDeltaSeconds(current.resumedAt);
    }
    const finalAccumulated = current.accumulatedSeconds + delta;
    const now = new Date().toISOString();
    const status = completed ? 'completed' : 'cancelled';

    this.deadlineNotifiedSessionId = null;
    this.lastTickMonotonicMs = null;

    this.storage.raw.transaction(() => {
      this.storage.raw.prepare('UPDATE focus_sessions SET accumulated_seconds = ?, resumed_at = NULL, ended_at = ?, status = ? WHERE id = ?')
        .run(finalAccumulated, now, status, current.id);
      if (current.workspaceRunId) {
        this.storage.raw.prepare('UPDATE workspace_runs SET status = ?, completed_at = ? WHERE id = ?')
          .run(status, now, current.workspaceRunId);
      }
    })();

    if (completed) {
      this.onEvent('complete', `Goal complete. You showed up for ${current.taskTitle}.`);
    }

    return mapSession(this.storage.raw.prepare('SELECT * FROM focus_sessions WHERE id = ?').get(current.id) as DbSession);
  }

  getRunningElapsedSeconds(current: FocusSession): number {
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
      // Cap at 15s if suspension or large time jump (>30s) detected
      if (deltaMs > 30_000) {
        deltaSeconds = Math.max(0, Math.min(15, Math.floor(deltaMs / 1000)));
      } else {
        deltaSeconds = Math.max(0, Math.floor(deltaMs / 1000));
      }
    } else if (resumedAtStr) {
      const wallDelta = Math.max(0, Math.floor((Date.now() - new Date(resumedAtStr).getTime()) / 1000));
      deltaSeconds = Math.min(15, wallDelta);
    }

    // Keep fractional time between periodic checkpoints instead of dropping up to a second each tick.
    this.lastTickMonotonicMs = this.lastTickMonotonicMs !== null && nowMonotonic - this.lastTickMonotonicMs <= 30_000
      ? this.lastTickMonotonicMs + deltaSeconds * 1000
      : nowMonotonic;
    return deltaSeconds;
  }

  private requireRunning(): FocusSession {
    const current = this.current();
    if (!current || current.status !== 'running') {
      throw new Error('There is no running focus session.');
    }
    return current;
  }
}

type DbSession = {
  id: string;
  task_id: string | null;
  task_title: string;
  started_at: string;
  resumed_at: string | null;
  ended_at: string | null;
  planned_minutes: number;
  accumulated_seconds: number;
  status: FocusSession['status'];
  workspace_run_id?: string | null;
};

function mapSession(row: DbSession): FocusSession {
  return {
    id: row.id,
    taskId: row.task_id,
    taskTitle: row.task_title,
    startedAt: row.started_at,
    resumedAt: row.resumed_at,
    endedAt: row.ended_at,
    plannedMinutes: row.planned_minutes,
    accumulatedSeconds: row.accumulated_seconds,
    status: row.status,
    workspaceRunId: row.workspace_run_id ?? null
  };
}
