import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { CloudBlockedRecord, CloudCommand, CloudConflict } from '../../shared/cloud.js';
import { MAX_EXTENDED_FOCUS_MINUTES } from '../../shared/focus_limits.js';
import { key, kinds, readLocal, remoteRow, writeLocal, type Change, type Key } from './records.js';

interface State { enabled: number; cursor: number; last_sync: string | null }
interface Pending extends Key { mutation: string; sent: string | null; revision: number }
export interface Transport {
  pull(cursor: number, limit: number): Promise<unknown>;
  push(change: Change): Promise<unknown>;
}

function installCapture(db: Database.Database) {
  // These triggers participate in the same transaction as the actual edit. Only
  // references are queued. A deletion is read back as a null payload (tombstone).
  for (const kind of kinds) {
    const column = kind === 'daily_plan_items' ? 'date' : 'id';
    const filter = kind === 'focus_sessions' ? "status IN ('completed','cancelled')" : '';
    for (const operation of ['INSERT', 'UPDATE', 'DELETE']) {
      const alias = operation === 'DELETE' ? 'OLD' : 'NEW';
      db.exec(`CREATE TRIGGER IF NOT EXISTS cloud_${kind}_${operation}
        AFTER ${operation} ON ${kind}
        WHEN ${filter ? alias + '.' + filter + ' AND ' : ''}(SELECT applying FROM cloud_identity)=0
        BEGIN
          INSERT INTO cloud_outbox(kind,id,mutation) VALUES ('${kind}',${alias}.${column},lower(hex(randomblob(16))))
          ON CONFLICT(kind,id) DO UPDATE SET mutation=excluded.mutation;
        END`);
    }
    db.exec(`INSERT INTO cloud_outbox(kind,id,mutation)
      SELECT '${kind}',${column},lower(hex(randomblob(16))) FROM ${kind} ${filter ? 'WHERE ' + filter : ''} GROUP BY ${column}`);
  }
}

export class Replica {
  constructor(private db: Database.Database, readonly owner: string, private onChange: () => void) {
    z.string().uuid().parse(owner);
    db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS cloud_identity (
          singleton INTEGER PRIMARY KEY CHECK(singleton=1), owner TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
          initialized INTEGER NOT NULL DEFAULT 0, applying INTEGER NOT NULL DEFAULT 0,
          cursor INTEGER NOT NULL DEFAULT 0, last_sync TEXT
        );
        CREATE TABLE IF NOT EXISTS cloud_outbox (
          kind TEXT NOT NULL, id TEXT NOT NULL, mutation TEXT NOT NULL, sent TEXT, invalid TEXT, PRIMARY KEY(kind,id)
        );
        CREATE TABLE IF NOT EXISTS cloud_versions (
          kind TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, conflict TEXT, PRIMARY KEY(kind,id)
        );
        CREATE INDEX IF NOT EXISTS cloud_conflicts ON cloud_versions(kind,id) WHERE conflict IS NOT NULL;
      `);
      db.prepare('INSERT OR IGNORE INTO cloud_identity(singleton, owner) VALUES (1,?)').run(owner);
      if (!db.prepare('SELECT 1 FROM cloud_identity WHERE singleton=1 AND owner=?').get(owner)) {
        throw new Error('The local replica belongs to another account.');
      }
      // Existing capture triggers update the mutation in place. Keep their
      // pending and in-flight edits intact across this upgrade.
      if (!db.prepare("SELECT 1 FROM pragma_table_info('cloud_outbox') WHERE name='invalid'").get()) {
        db.exec('ALTER TABLE cloud_outbox ADD COLUMN invalid TEXT');
      }
      db.exec(`CREATE TRIGGER IF NOT EXISTS cloud_retry_edited AFTER UPDATE OF mutation ON cloud_outbox
        WHEN OLD.invalid IS NOT NULL
        BEGIN
          UPDATE cloud_outbox SET invalid=NULL WHERE kind=NEW.kind AND id=NEW.id;
        END`);
    })();
  }

  state() {
    return this.db.prepare('SELECT enabled,cursor,last_sync FROM cloud_identity').get() as State;
  }

  enable(enabled: boolean) {
    this.db.transaction(() => {
      if (enabled && this.db.prepare('SELECT 1 FROM cloud_identity WHERE initialized=0').get()) {
        installCapture(this.db);
        this.db.exec('UPDATE cloud_identity SET initialized=1');
      }
      this.db.prepare('UPDATE cloud_identity SET enabled=?').run(Number(enabled));
    })();
  }

  pending() {
    return (this.db.prepare('SELECT count(*) AS n FROM cloud_outbox').get() as { n: number }).n;
  }

  blocked(): CloudBlockedRecord[] {
    const rows = this.db.prepare(`SELECT o.kind,o.id,o.invalid AS reason FROM cloud_outbox o
      LEFT JOIN cloud_versions v USING(kind,id)
      WHERE o.invalid IS NOT NULL AND v.conflict IS NULL ORDER BY o.rowid LIMIT 20`).all() as CloudBlockedRecord[];
    return rows.map(({kind,id,reason}) => ({kind, id: key.safeParse({kind,id}).success ? id : 'Invalid identifier', reason}));
  }

  retryBlocked() {
    this.db.prepare('UPDATE cloud_outbox SET invalid=NULL WHERE invalid IS NOT NULL').run();
  }

  // Keep validation failures local to one edit. Database faults and remote
  // validation errors must still stop the cycle, without moving the cursor.
  private inspect({ kind, id }: Key) {
    const parsed = key.safeParse({ kind, id });
    if (!parsed.success) return { issue: 'This record needs a valid identifier.' };
    try {
      return { payload: readLocal(this.db, parsed.data) };
    } catch (error) {
      if (!(error instanceof z.ZodError)) throw error;
      const field = error.issues[0]?.path[0];
      // Never store or display the validator's message, which can contain work data.
      const issue = field === 'planned_minutes' ? `Duration must be between 1 and ${MAX_EXTENDED_FOCUS_MINUTES} minutes.` :
        typeof field === 'string' ? `Check the ${field.replaceAll('_',' ')} field.` : 'Check this record for unsupported values.';
      return { issue };
    }
  }

  conflicts(): CloudConflict[] {
    const rows = this.db.prepare(`SELECT v.kind,v.id,v.revision,v.conflict,o.mutation
      FROM cloud_versions v JOIN cloud_outbox o USING(kind,id) WHERE conflict IS NOT NULL LIMIT 20`).all() as (Pending & { conflict: string })[];
    return rows.map(({ kind, id, revision, conflict, mutation }) => {
      const local = this.inspect({kind,id});
      return { kind, id, revision, mutation, local: JSON.stringify(local.payload ?? null), localIssue: local.issue, remote: conflict };
    });
  }

  resolve(command: Extract<CloudCommand, {type: 'resolve'}>) {
    const { kind, id, revision, mutation, use } = command;
    this.db.transaction(() => {
      const current = this.conflicts().find(item => item.kind === kind && item.id === id &&
        item.revision === revision && item.mutation === mutation);
      if (!current) throw new Error('The record changed. Review both versions again.');
      if (use === 'local' && current.localIssue) throw new Error('Correct the local record before sharing it.');
      if (use === 'remote') {
        const record = remoteRow.parse({ owner: this.owner, kind, id, revision, mutation, payload: JSON.parse(current.remote) });
        this.apply(record);
        this.db.prepare('DELETE FROM cloud_outbox WHERE kind=? AND id=?').run(kind, id);
      }
      this.db.prepare('UPDATE cloud_versions SET conflict=NULL WHERE kind=? AND id=?').run(kind, id);
    })();
    this.onChange();
  }

  private apply(record: Change) {
    this.db.exec('UPDATE cloud_identity SET applying=1');
    writeLocal(this.db, record);
    this.db.exec('UPDATE cloud_identity SET applying=0');
  }

  private receive(record: Change) {
    const { kind, id, revision, mutation, payload } = record;
    const version = this.db.prepare('SELECT revision FROM cloud_versions WHERE kind=? AND id=?').get(kind,id) as {revision:number} | undefined;
    if (version && version.revision >= revision) return false;
    const pending = this.db.prepare('SELECT mutation,sent FROM cloud_outbox WHERE kind=? AND id=?').get(kind,id) as Pending | undefined;
    let conflict: string | null = null;
    if (!pending) {
      this.apply(record);
    } else if (pending.mutation === mutation || JSON.stringify(this.inspect(record).payload) === JSON.stringify(payload)) {
      this.db.prepare('DELETE FROM cloud_outbox WHERE kind=? AND id=?').run(kind,id);
    } else if (pending.sent === mutation) {
      // The cloud accepted a previous edit while another edit was being made.
      this.db.prepare('UPDATE cloud_outbox SET sent=NULL WHERE kind=? AND id=?').run(kind,id);
    } else {
      conflict = JSON.stringify(payload);
    }
    this.db.prepare(`INSERT INTO cloud_versions(kind,id,revision,conflict) VALUES (?,?,?,?)
      ON CONFLICT(kind,id) DO UPDATE SET revision=excluded.revision,conflict=excluded.conflict`).run(kind,id,revision,conflict);
    return !pending;
  }

  private validate(raw: unknown) {
    const record = remoteRow.parse(raw);
    if (record.owner !== this.owner) throw new Error('Unexpected account.');
    return record;
  }

  async cycle(transport: Transport, signal: AbortSignal) {
    const check = () => {
      signal.throwIfAborted();
      if (!this.state().enabled) throw new Error('Sync paused.');
    };
    check();
    const limit = 100;
    let cursor = this.state().cursor;
    const page = await transport.pull(cursor, limit);
    check();
    if (!Array.isArray(page) || page.length > limit) throw new Error('Invalid change feed.');
    const changed = this.db.transaction(() => {
      let applied = false;
      for (const value of page) {
        const record = this.validate(value);
        if (record.revision <= cursor) throw new Error('Out-of-order changes.');
        if (this.receive(record)) applied = true;
        cursor = record.revision;
      }
      if (page.length) this.db.prepare('UPDATE cloud_identity SET cursor=?').run(cursor);
      return applied;
    })();
    if (changed) this.onChange();
    if (page.length === limit) return true;

    // Acknowledge only the exact mutation sent. A network failure leaves it
    // queued and the next pull recognizes a committed but unacknowledged write.
    let more = false;
    for (let n = 0; n < 25; n++) {
      check();
      const job = this.db.prepare(`SELECT o.kind,o.id,o.mutation,coalesce(v.revision,0) AS revision
        FROM cloud_outbox o LEFT JOIN cloud_versions v USING(kind,id) WHERE v.conflict IS NULL AND o.invalid IS NULL
        ORDER BY o.rowid LIMIT 1`).get() as Pending | undefined;
      if (!job) break;
      const { kind, id, mutation, revision } = job;
      more = n === 24;
      const local = this.inspect(job);
      if (local.payload === undefined) {
        this.db.prepare('UPDATE cloud_outbox SET invalid=? WHERE kind=? AND id=? AND mutation=?')
          .run(local.issue, kind, id, mutation);
        continue;
      }
      const payload = local.payload;
      this.db.prepare('UPDATE cloud_outbox SET sent=? WHERE kind=? AND id=?').run(mutation,kind,id);
      const result = await transport.push({kind, id, mutation, revision, payload});
      check();
      if (!Array.isArray(result) || result.length > 1) throw new Error('Invalid acknowledgement.');
      // A failed compare-and-swap is reconciled on the next pull.
      if (!result.length) return true;
      const ack = this.validate(result[0]);
      if (ack.kind !== kind || ack.id !== id || ack.mutation !== mutation || ack.revision <= revision ||
        JSON.stringify(payload) !== JSON.stringify(ack.payload)) throw new Error('Unexpected acknowledgement.');
      this.db.transaction(() => this.receive(ack))();
    }
    if (!more) this.db.prepare('UPDATE cloud_identity SET last_sync=?').run(new Date().toISOString());
    return more;
  }
}
