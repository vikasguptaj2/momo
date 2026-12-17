import { z } from 'zod';
import { MAX_EXTENDED_FOCUS_MINUTES } from '../../shared/focus_limits.js';
import type Database from 'better-sqlite3';

// Projection is explicit in both directions. Never infer which columns to upload from
// the local database. A future migration may add sensitive or machine-specific data.
const uuid = z.string().uuid();
const date = z.string().max(64).refine(value => Number.isFinite(Date.parse(value)));
const title = z.string().min(1).max(160);
const description = z.string().max(2000);
const sort_order = z.int();
const created_at = date;
const updated_at = z.union([date, z.literal('')]);
const planItem = z.strictObject({
  task_id: uuid, kind: z.enum(['primary', 'mission']), sort_order, created_at
});
const plan = z.strictObject({
  items: z.array(planItem).min(1).max(30)
    .refine(items => items.filter(item => item.kind === 'primary').length <= 1 &&
      new Set(items.map(item => item.task_id)).size === items.length)
});

const models = {
  projects: z.strictObject({
    name: title, description, status: z.enum(['active', 'on_hold', 'completed', 'archived']),
    color: z.string().regex(/^#[0-9a-f]{6}$/i), created_at, updated_at
  }),
  tasks: z.strictObject({
    title, description, project_id: uuid.nullable(),
    status: z.enum(['todo', 'in_progress', 'blocked', 'completed', 'deferred', 'cancelled']),
    priority: z.enum(['low', 'medium', 'high', 'urgent']),
    estimated_minutes: z.int().min(1).max(10080).nullable(),
    due_at: updated_at.nullable(), parent_task_id: uuid.nullable(), sort_order,
    is_archived: z.union([z.literal(0), z.literal(1)]), created_at, updated_at, completed_at: date.nullable()
  }),
  focus_sessions: z.strictObject({
    task_id: uuid.nullable(), task_title: title, started_at: date, ended_at: date,
    planned_minutes: z.int().positive().max(MAX_EXTENDED_FOCUS_MINUTES), accumulated_seconds: z.int().nonnegative(),
    status: z.enum(['completed', 'cancelled'])
  }),
  breadcrumbs: z.strictObject({
    task_id: uuid.nullable(), session_id: uuid.nullable(), text: z.string().min(1).max(4000), created_at
  }),
  daily_plan_items: plan
};

export const kinds = Object.keys(models) as (keyof typeof models)[];
export const key = z.strictObject({ kind: z.enum(kinds), id: z.string().max(36) })
  .refine(({ kind, id }) => (kind === 'daily_plan_items' ? z.iso.date() : uuid).safeParse(id).success);

export type Key = z.infer<typeof key>;
export type Payload = Record<string, unknown> | null;
export type Change = Key & { payload: Payload; revision: number; mutation: string };

export const remoteRow = z.strictObject({
  owner: uuid,
  kind: z.enum(kinds), id: z.string(), payload: z.record(z.string(), z.unknown()).nullable(),
  revision: z.int().positive(), mutation: z.string().regex(/^[0-9a-f]{32}$/)
}).transform(({ owner, kind, id, payload, revision, mutation }) => ({
  ...key.parse({ kind, id }), owner, revision, mutation,
  payload: payload === null ? null : models[kind].parse(payload)
}));

export function readLocal(db: Database.Database, { kind, id }: Key): Payload {
  if (kind === 'daily_plan_items') {
    const items = db.prepare('SELECT task_id, kind, sort_order, created_at FROM daily_plan_items WHERE date=? ORDER BY sort_order, task_id').all(id);
    return items.length ? plan.parse({ items }) : null;
  }
  const columns = Object.keys(models[kind].shape);
  const row = db.prepare(`SELECT ${columns.join(',')} FROM ${kind} WHERE id=?`).get(id);
  return row ? models[kind].parse(row) : null;
}

export function writeLocal(db: Database.Database, { kind, id, payload }: Change) {
  if (kind === 'daily_plan_items') {
    db.prepare('DELETE FROM daily_plan_items WHERE date=?').run(id);
    const insert = db.prepare('INSERT INTO daily_plan_items(date, task_id, kind, sort_order, created_at) VALUES (?,?,?,?,?)');
    if (payload) for (const item of plan.parse(payload).items) {
      insert.run(id, item.task_id, item.kind, item.sort_order, item.created_at);
    }
    return;
  }
  if (kind === 'focus_sessions' && db.prepare("SELECT 1 FROM focus_sessions WHERE id=? AND status IN ('running','paused')").get(id)) {
    throw new Error('Finish active work before updating focus history.');
  }
  if (!payload) {
    db.prepare(`DELETE FROM ${kind} WHERE id=?`).run(id);
    return;
  }
  const columns = Object.keys(models[kind].shape);
  const placeholders = columns.map(() => '?').join(',');
  const updates = columns.map(field => `${field}=excluded.${field}`).join(',');
  db.prepare(`INSERT INTO ${kind} (id,${columns.join(',')}) VALUES (?,${placeholders})
    ON CONFLICT(id) DO UPDATE SET ${updates}`).run(id, ...columns.map(field => payload[field]));
}
