import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { FocusService } from '../services/focus.js';
import { startFocusSchema } from '../../shared/validation.js';
import { ProductivityService } from '../services/productivity.js';
import { Replica, type Transport } from './replica.js';
import { SupabaseTransport } from './transport.js';
import type { Change } from './records.js';

const owner = randomUUID();
const signal = new AbortController().signal;
const open: Storage[] = [];
function device() {
  const storage = new Storage(':memory:');
  open.push(storage);
  const replica = new Replica(storage.raw, owner, vi.fn());
  return { storage, service: new ProductivityService(storage), replica };
}

class Server implements Transport {
  records = new Map<string, Change & { owner: string }>();
  revision = 0;
  async pull(cursor: number, limit: number) {
    return [...this.records.values()].filter(row => row.revision > cursor)
      .sort((a,b) => a.revision - b.revision).slice(0, limit);
  }
  async push(change: Change) {
    const key = change.kind + change.id;
    if ((this.records.get(key)?.revision ?? 0) !== change.revision) return [];
    const row = { ...change, owner, revision: ++this.revision };
    this.records.set(key, row);
    return [row];
  }
}

afterEach(() => {
  open.splice(0).forEach(db => db.close());
  vi.unstubAllGlobals();
});

describe('Work replica', () => {
  it.each([240, 250, 360])('delivers %i-minute history and the following task to a second device', async minutes => {
    const a = device(), b = device(), server = new Server();
    a.replica.enable(true);
    b.replica.enable(true);
    const focus = new FocusService(a.storage, vi.fn());
    const input = { taskTitle: 'Reading', plannedMinutes: minutes };
    expect(startFocusSchema.safeParse(input).success).toBe(minutes === 240);
    if (minutes > 240) expect(() => focus.start(input)).toThrow('240');
    const session = focus.start({ ...input, plannedMinutes: 240 });
    for (let left = minutes - 240; left > 0; left -= 60) focus.extend(Math.min(60, left));
    if (minutes === 360) expect(() => focus.extend(5)).toThrow('360');
    expect(a.replica.pending()).toBe(0);
    focus.end(minutes !== 250);
    const task = a.service.createTask({ title: 'Read the next chapter' });
    expect(a.replica.pending()).toBe(2);
    await a.replica.cycle(server, signal);
    await b.replica.cycle(server, signal);
    expect(b.storage.raw.prepare('SELECT planned_minutes,status FROM focus_sessions WHERE id=?').get(session.id))
      .toEqual({ planned_minutes: minutes, status: minutes === 250 ? 'cancelled' : 'completed' });
    expect(b.service.getTask(task.id)?.title).toBe(task.title);
    expect(a.replica.pending()).toBe(0);
    expect(b.replica.pending()).toBe(0);
  });

  it('retains 361-minute history locally for review while sending subsequent tasks and retries a repaired row', async () => {
    const a = device(), b = device(), server = new Server();
    a.replica.enable(true);
    b.replica.enable(true);
    const focus = new FocusService(a.storage, vi.fn());
    focus.start({ taskTitle: 'Private title', plannedMinutes: 240 });
    focus.extend(60);
    focus.extend(56);
    expect(() => focus.extend(5)).toThrow('360');
    const { id } = focus.end(true);
    a.storage.raw.prepare('UPDATE focus_sessions SET planned_minutes=361 WHERE id=?').run(id);
    const task = a.service.createTask({ title: 'Another task' });
    await a.replica.cycle(server, signal);
    await b.replica.cycle(server, signal);
    expect([...server.records.keys()]).toEqual(['tasks' + task.id]);
    expect(b.service.getTask(task.id)?.title).toBe(task.title);
    expect(a.replica.pending()).toBe(1);
    const reopened = new Replica(a.storage.raw, owner, vi.fn());
    expect(reopened.blocked()).toEqual([{ kind: 'focus_sessions', id, reason: expect.stringContaining('360') }]);
    expect(a.storage.raw.prepare('SELECT planned_minutes FROM focus_sessions WHERE id=?').pluck().get(id)).toBe(361);
    reopened.retryBlocked();
    expect(reopened.blocked()).toHaveLength(0);
    await reopened.cycle(server, signal);
    expect(reopened.blocked()).toHaveLength(1);
    a.storage.raw.prepare('UPDATE focus_sessions SET planned_minutes=360 WHERE id=?').run(id);
    expect(reopened.blocked()).toHaveLength(0);
    await reopened.cycle(server, signal);
    await b.replica.cycle(server, signal);
    expect(b.storage.raw.prepare('SELECT planned_minutes FROM focus_sessions WHERE id=?').pluck().get(id)).toBe(360);
    expect(reopened.pending()).toBe(0);
  });

  it('keeps the cursor and local database unchanged on invalid remote history', async () => {
    const a = device(), b = device(), server = new Server();
    a.replica.enable(true);
    b.replica.enable(true);
    const focus = new FocusService(a.storage, vi.fn());
    focus.start({ taskTitle: 'Book', plannedMinutes: 25 });
    const { id } = focus.end(true);
    await a.replica.cycle(server, signal);
    server.records.get('focus_sessions' + id)!.payload!.planned_minutes = 361;
    await expect(b.replica.cycle(server, signal)).rejects.toThrow();
    expect(b.replica.state().cursor).toBe(0);
    expect(b.storage.raw.prepare('SELECT id FROM focus_sessions').get()).toBeUndefined();
  });

  it('upgrades an existing outbox without losing pending or unacknowledged edits', async () => {
    const storage = new Storage(':memory:');
    open.push(storage);
    const { id } = new ProductivityService(storage).createTask({ title: 'Before upgrade' });
    storage.raw.exec(`CREATE TABLE cloud_outbox (
      kind TEXT NOT NULL, id TEXT NOT NULL, mutation TEXT NOT NULL, sent TEXT, PRIMARY KEY(kind,id)
    )`);
    const mutation = 'a'.repeat(32), sent = 'b'.repeat(32);
    storage.raw.prepare("INSERT INTO cloud_outbox VALUES ('tasks',?,?,?)").run(id, mutation, sent);
    const replica = new Replica(storage.raw, owner, vi.fn());
    expect(storage.raw.prepare('SELECT * FROM cloud_outbox').get()).toEqual({ kind:'tasks', id, mutation, sent, invalid:null });
    // This represents a device where capture had already been enabled.
    storage.raw.exec('UPDATE cloud_identity SET initialized=1, enabled=1');
    const server = new Server();
    await replica.cycle(server, signal);
    expect(server.records.get('tasks' + id)?.mutation).toBe(mutation);
    expect(replica.pending()).toBe(0);
  });

  it('continues through a full batch of invalid keys without sending or displaying their contents', async () => {
    const { storage, service, replica } = device(), server = new Server();
    replica.enable(true);
    const add = storage.raw.prepare('INSERT INTO tasks(id,title,created_at) VALUES (?,?,?)');
    for (let n = 0; n < 25; n++) add.run('invalid-private-id-' + n, 'Private', new Date().toISOString());
    const { id } = service.createTask({ title: 'Keep this' });
    expect(await replica.cycle(server, signal)).toBe(true);
    expect(await replica.cycle(server, signal)).toBe(false);
    expect(replica.pending()).toBe(25);
    expect(JSON.stringify(replica.blocked())).not.toContain('invalid-private-id');
    expect([...server.records.keys()]).toEqual(['tasks' + id]);
  });

  it('does not lose an invalid local edit or stall the next pull when its remote version also changes', async () => {
    const a = device(), b = device(), server = new Server();
    a.replica.enable(true);
    b.replica.enable(true);
    const { id } = a.service.createTask({ title: 'Initial task' });
    await a.replica.cycle(server, signal);
    await b.replica.cycle(server, signal);
    a.storage.raw.prepare("UPDATE tasks SET title='' WHERE id=?").run(id);
    await a.replica.cycle(server, signal);
    expect(a.replica.blocked()).toHaveLength(1);
    b.service.updateTask({ id, title: 'Other edit' });
    const next = b.service.createTask({ title: 'Unrelated' });
    await b.replica.cycle(server, signal);
    await a.replica.cycle(server, signal);
    expect(a.service.getTask(next.id)?.title).toBe('Unrelated');
    const conflict = a.replica.conflicts()[0]!;
    expect(conflict.localIssue).toContain('title');
    expect(() => a.replica.resolve({ ...conflict, type:'resolve', use:'local' })).toThrow('Correct');
    expect(a.service.getTask(id)?.title).toBe('');
    a.replica.resolve({ ...conflict, type:'resolve', use:'remote' });
    expect(a.service.getTask(id)?.title).toBe('Other edit');
    expect(a.replica.pending()).toBe(0);
  });

  it('retains unsent changes across a real database close and restart while paused', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'scout-outbox-'));
    const path = join(directory, 'test.sqlite');
    let storage = new Storage(path);
    try {
      const before = new Replica(storage.raw, owner, vi.fn());
      before.enable(true);
      before.enable(false);
      new ProductivityService(storage).createTask({ title: 'Offline' });
      storage.close();
      storage = new Storage(path);
      const after = new Replica(storage.raw, owner, vi.fn());
      expect(after.pending()).toBe(1);
      expect(after.state().enabled).toBe(0);
      const server = new Server();
      await expect(after.cycle(server,signal)).rejects.toThrow('paused');
      expect(server.records.size).toBe(0);
      after.enable(true);
      await after.cycle(server,signal);
      expect([...server.records.values()][0]?.payload?.title).toBe('Offline');
      expect(after.pending()).toBe(0);
    } finally {
      storage.close();
      unlinkSync(path);
      rmdirSync(directory);
    }
  });

  it('seeds only after consent, rolls back outbox with edits, and binds the database to its verified owner', () => {
    const { storage, service, replica } = device();
    service.createTask({title: 'Keep the original'});
    expect(replica.pending()).toBe(0);
    replica.enable(true);
    expect(replica.pending()).toBe(1);
    expect(() => storage.raw.transaction(() => {
      service.createProject({name: 'Rollback'});
      throw new Error('cancel');
    })()).toThrow('cancel');
    expect(replica.pending()).toBe(1);
    expect(() => new Replica(storage.raw, randomUUID(), vi.fn())).toThrow(/another account/);
    const reopened = new Replica(storage.raw, owner, vi.fn());
    expect(reopened.pending()).toBe(1);
    expect(reopened.state().enabled).toBe(1);
    replica.enable(false);
    expect(() => replica.enable(true)).not.toThrow();
  });

  it('replicates existing project links, plans, finished history, resume notes and deletes without looping', async () => {
    const server = new Server();
    const a = device(), b = device();
    const project = a.service.createProject({ name: 'Reading' });
    const task = a.service.createTask({ title: 'Chapter one', projectId: project.id });
    const date = '2026-12-17';
    a.service.saveDailyPlan({ date, taskIds: [task.id], primaryTaskId: task.id });
    a.storage.raw.prepare('INSERT INTO breadcrumbs(id,task_id,text,created_at) VALUES (?,?,?,?)')
      .run(randomUUID(), task.id, 'Read page 4', new Date().toISOString());
    a.replica.enable(true);
    b.replica.enable(true);
    const id = randomUUID();
    a.storage.raw.prepare("INSERT INTO focus_sessions(id,task_id,task_title,started_at,planned_minutes,status) VALUES (?,?,?,?,25,'running')")
      .run(id,task.id,task.title,new Date().toISOString());
    await a.replica.cycle(server,signal);
    expect(server.records.size).toBe(4);
    a.storage.raw.prepare("UPDATE focus_sessions SET ended_at=?,status='completed' WHERE id=?").run(new Date().toISOString(),id);
    await a.replica.cycle(server,signal);
    await b.replica.cycle(server,signal);
    expect(b.service.getDailyPlan(date).primaryTaskId).toEqual(task.id);
    expect(b.service.listProjects()[0]).toMatchObject({ id: project.id, taskCount: 1 });
    expect(b.storage.raw.prepare('SELECT text FROM breadcrumbs').get()).toEqual({ text: 'Read page 4' });
    expect(b.storage.raw.prepare('SELECT status FROM focus_sessions').get()).toEqual({ status: 'completed' });
    expect(b.replica.pending()).toBe(0);
    a.storage.raw.prepare('DELETE FROM tasks WHERE id=?').run(task.id);
    await a.replica.cycle(server,signal);
    await b.replica.cycle(server,signal);
    expect(b.storage.raw.prepare('SELECT * FROM tasks WHERE id=?').get(task.id)).toBeUndefined();
    expect(b.storage.raw.prepare('SELECT * FROM tasks_fts WHERE task_id=?').get(task.id)).toBeUndefined();
  });

  it('reconciles a competing write committed between the pull and push', async () => {
    const a = device(), b = device(), server = new Server();
    a.replica.enable(true);
    b.replica.enable(true);
    const { id } = a.service.createTask({ title: 'Plan' });
    await a.replica.cycle(server,signal);
    await b.replica.cycle(server,signal);
    a.service.updateTask({ id, title: 'Local draft' });
    b.service.updateTask({ id, title: 'Another device' });
    const more = await a.replica.cycle({
      pull: server.pull.bind(server),
      async push(change) {
        await b.replica.cycle(server, signal);
        return server.push(change);
      }
    }, signal);
    expect(more).toBe(true);
    expect(a.replica.pending()).toBe(1);
    await a.replica.cycle(server,signal);
    expect(a.replica.conflicts()[0]?.remote).toContain('Another device');
    expect(a.replica.conflicts()[0]?.local).toContain('Local draft');
  });

  it('handles lost acknowledgements and leaves a newer local edit queued', async () => {
    const server = new Server();
    const { replica, service } = device();
    replica.enable(true);
    const { id } = service.createProject({ name: 'First draft' });
    await expect(replica.cycle({
      pull: server.pull.bind(server),
      async push(change) {
        await server.push(change);
        service.updateProject({id, name: 'Second draft'});
        throw new Error('offline');
      }
    }, signal)).rejects.toThrow('offline');
    expect(replica.pending()).toBe(1);
    await replica.cycle(server, signal);
    expect(replica.pending()).toBe(0);
    expect(replica.conflicts()).toHaveLength(0);
    expect(server.records.get('projects' + id)?.payload?.name).toBe('Second draft');
  });

  it.each(['local','remote'] as const)('preserves both edits until the user selects %s', async use => {
    const a = device(), b = device(), server = new Server();
    a.replica.enable(true);
    b.replica.enable(true);
    const { id } = a.service.createTask({title: 'Original'});
    await a.replica.cycle(server,signal);
    await b.replica.cycle(server,signal);
    a.service.updateTask({id,title:'First edit'});
    b.service.updateTask({id,title:'Other edit'});
    await a.replica.cycle(server,signal);
    await b.replica.cycle(server,signal);
    const [first] = b.replica.conflicts();
    expect(first?.local).toContain('Other edit');
    expect(first?.remote).toContain('First edit');
    b.service.updateTask({id,title:'Final edit'});
    expect(() => b.replica.resolve({ ...first!, type: 'resolve', use })).toThrow(/changed/);
    b.replica.resolve({ ...b.replica.conflicts()[0]!, type: 'resolve', use });
    await b.replica.cycle(server,signal);
    await a.replica.cycle(server,signal);
    expect(server.records.get('tasks' + id)?.payload?.title).toBe(use === 'local' ? 'Final edit' : 'First edit');
    expect(b.replica.conflicts()).toHaveLength(0);
  });

  it('rolls back an entire invalid page and never applies data after sign-out', async () => {
    const a = device(), b = device(), server = new Server();
    a.replica.enable(true);
    b.replica.enable(true);
    a.service.createTask({ title: 'Never copy this' });
    a.service.createTask({ title: 'Wrong owner' });
    await a.replica.cycle(server,signal);
    const page = await server.pull(0,100);
    page[1]!.owner = randomUUID();
    await expect(b.replica.cycle(server,signal)).rejects.toThrow(/account/);
    expect(b.replica.state().cursor).toBe(0);
    expect(b.storage.raw.prepare('SELECT * FROM tasks').get()).toBeUndefined();
    const controller = new AbortController();
    const inFlight = b.replica.cycle(server, controller.signal);
    controller.abort();
    await expect(inFlight).rejects.toThrow();
  });

  it('uses an owner and revision condition on REST writes and refuses plaintext endpoints', async () => {
    const account = { userId: owner, url: 'https://project.example', key: 'publishable', accessToken: async () => 'token' };
    const request = vi.fn().mockResolvedValue(Response.json([]));
    vi.stubGlobal('fetch',request);
    await new SupabaseTransport(account, signal).push({kind: 'tasks', id: randomUUID(), payload: null, mutation:'a'.repeat(32), revision:4});
    const [url, init] = request.mock.calls[0]!;
    expect(url.searchParams.get('owner')).toBe('eq.' + owner);
    expect(url.searchParams.get('revision')).toBe('eq.4');
    expect(init).toMatchObject({ method:'PATCH', redirect:'error', headers:{Authorization:'Bearer token'} });
    await expect(new SupabaseTransport({...account,url:'http://project.example'},signal).pull(0,10)).rejects.toThrow();
    expect(request).toHaveBeenCalledOnce();
  });
});
