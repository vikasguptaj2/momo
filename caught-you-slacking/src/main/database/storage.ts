import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { app } from 'electron';
import { basename, dirname, join, resolve } from 'node:path';
import { copyFileSync, existsSync, unlinkSync, mkdirSync, readdirSync, statSync, openSync, readSync, closeSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { schema, appRules } from './schema.js';
import { eq } from 'drizzle-orm';
import { discardScratch, hasBackupHeader, protectBackup, protectRestoreCopy, scratchPath, withUnlockedBackup, type StorageAccount } from './protected_backup.js';

const DDL = `
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', color TEXT NOT NULL DEFAULT '#D6A84B', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', project_id TEXT, status TEXT NOT NULL DEFAULT 'todo', priority TEXT NOT NULL DEFAULT 'medium', estimated_minutes INTEGER, due_at TEXT, parent_task_id TEXT, sort_order INTEGER NOT NULL DEFAULT 0, is_archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '', completed_at TEXT);
CREATE TABLE IF NOT EXISTS task_history (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, change_type TEXT NOT NULL, old_value TEXT, new_value TEXT, description TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS focus_sessions (id TEXT PRIMARY KEY, task_id TEXT, task_title TEXT NOT NULL, started_at TEXT NOT NULL, resumed_at TEXT, ended_at TEXT, planned_minutes INTEGER NOT NULL, accumulated_seconds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, workspace_run_id TEXT);
CREATE TABLE IF NOT EXISTS break_sessions (id TEXT PRIMARY KEY, focus_session_id TEXT, kind TEXT NOT NULL DEFAULT 'short', planned_minutes INTEGER NOT NULL, started_at TEXT NOT NULL, resumed_at TEXT, ended_at TEXT, accumulated_seconds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, reflection_note TEXT NOT NULL DEFAULT '', outcome TEXT NOT NULL DEFAULT 'rested');
CREATE TABLE IF NOT EXISTS activity_segments (id TEXT PRIMARY KEY, app_name TEXT NOT NULL, window_title TEXT, category TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT NOT NULL, duration_seconds INTEGER NOT NULL, focus_session_id TEXT);
CREATE TABLE IF NOT EXISTS idle_segments (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, ended_at TEXT NOT NULL, duration_seconds INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS app_rules (app_name TEXT PRIMARY KEY, category TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS distraction_events (id TEXT PRIMARY KEY, app_name TEXT NOT NULL, created_at TEXT NOT NULL, focus_session_id TEXT, message TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS companion_events (id TEXT PRIMARY KEY, kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS milestones (code TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, achieved_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS scout_preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workspace_presets (id TEXT PRIMARY KEY, name TEXT NOT NULL, config_json TEXT NOT NULL, updated_at TEXT NOT NULL, is_archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS workspace_runs (id TEXT PRIMARY KEY, preset_id TEXT, preset_name TEXT NOT NULL, task_title TEXT NOT NULL, focus_minutes INTEGER NOT NULL, status TEXT NOT NULL, launch_results_json TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT, focus_session_id TEXT, config_snapshot_json TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS workspace_app_rules (preset_id TEXT NOT NULL, app_name TEXT NOT NULL, category TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(preset_id, app_name));
CREATE TABLE IF NOT EXISTS p2_workspace_apps (
  id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, label TEXT NOT NULL, executable_path TEXT NOT NULL,
  arguments_json TEXT NOT NULL DEFAULT '[]', working_directory TEXT NOT NULL DEFAULT '', launch_order INTEGER NOT NULL DEFAULT 0,
  delay_seconds INTEGER NOT NULL DEFAULT 0, required INTEGER NOT NULL DEFAULT 0, health_check TEXT NOT NULL DEFAULT 'process_spawn',
  health_check_target TEXT NOT NULL DEFAULT '', target_display_index INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_profile (id TEXT PRIMARY KEY, preferred_name TEXT NOT NULL, user_type TEXT NOT NULL, current_goal TEXT NOT NULL, short_term_objective TEXT NOT NULL DEFAULT '', working_days_json TEXT NOT NULL, work_start_time TEXT NOT NULL, work_end_time TEXT NOT NULL, break_start_time TEXT NOT NULL, break_end_time TEXT NOT NULL, quiet_start_time TEXT NOT NULL, quiet_end_time TEXT NOT NULL, timezone TEXT NOT NULL, communication_style TEXT NOT NULL, interaction_frequency TEXT NOT NULL, default_focus_minutes INTEGER NOT NULL DEFAULT 25, default_break_minutes INTEGER NOT NULL DEFAULT 5, preferred_rhythm TEXT NOT NULL DEFAULT 'pomodoro', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mood_checkins (id TEXT PRIMARY KEY, mood TEXT NOT NULL, energy INTEGER NOT NULL, motivation INTEGER NOT NULL, support_style TEXT NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL, session_id TEXT, daily_plan_date TEXT, updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS daily_plan_items (date TEXT NOT NULL, task_id TEXT NOT NULL, kind TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, PRIMARY KEY(date, task_id));
CREATE TABLE IF NOT EXISTS session_reflections (id TEXT PRIMARY KEY, session_id TEXT NOT NULL UNIQUE, outcome TEXT NOT NULL, note TEXT NOT NULL, next_action TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS recovery_events (id TEXT PRIMARY KEY, focus_session_id TEXT, app_name TEXT NOT NULL, action TEXT NOT NULL, outcome TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS routines (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', steps_json TEXT NOT NULL, is_built_in INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS routine_runs (id TEXT PRIMARY KEY, routine_id TEXT NOT NULL, routine_name TEXT NOT NULL, steps_json TEXT NOT NULL, current_step_index INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT);
CREATE TABLE IF NOT EXISTS breadcrumbs (id TEXT PRIMARY KEY, task_id TEXT, session_id TEXT, text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notification_history (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'system', dedupe_key TEXT, created_at TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0);
CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(task_id UNINDEXED, title, description);
`;

const INDEX_DDL = `
CREATE INDEX IF NOT EXISTS idx_p2_workspace_apps ON p2_workspace_apps(preset_id,launch_order);
CREATE INDEX IF NOT EXISTS idx_routine_runs_status ON routine_runs(status, started_at);
CREATE INDEX IF NOT EXISTS idx_activity_started ON activity_segments(started_at);
CREATE INDEX IF NOT EXISTS idx_activity_analytics ON activity_segments(started_at, app_name, category, duration_seconds);
CREATE INDEX IF NOT EXISTS idx_activity_totals ON activity_segments(app_name, category, started_at, duration_seconds);
CREATE INDEX IF NOT EXISTS idx_idle_started ON idle_segments(started_at);
CREATE INDEX IF NOT EXISTS idx_focus_started ON focus_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_break_started ON break_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_distraction_created ON distraction_events(created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_task_id);
CREATE INDEX IF NOT EXISTS idx_tasks_archived ON tasks(is_archived);
CREATE INDEX IF NOT EXISTS idx_task_history_task ON task_history(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_mood_created ON mood_checkins(created_at);
CREATE INDEX IF NOT EXISTS idx_recovery_created ON recovery_events(created_at);
CREATE INDEX IF NOT EXISTS idx_plan_date ON daily_plan_items(date, sort_order);
CREATE INDEX IF NOT EXISTS idx_breadcrumbs_task ON breadcrumbs(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_breadcrumbs_session ON breadcrumbs(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notification_history_created ON notification_history(created_at);
`;

const FTS_TRIGGER_DDL = `
CREATE TRIGGER IF NOT EXISTS trg_tasks_fts_insert AFTER INSERT ON tasks BEGIN
  INSERT INTO tasks_fts(task_id, title, description) VALUES (new.id, new.title, new.description);
END;
CREATE TRIGGER IF NOT EXISTS trg_tasks_fts_update AFTER UPDATE ON tasks BEGIN
  DELETE FROM tasks_fts WHERE task_id = old.id;
  INSERT INTO tasks_fts(task_id, title, description) VALUES (new.id, new.title, new.description);
END;
CREATE TRIGGER IF NOT EXISTS trg_tasks_fts_delete AFTER DELETE ON tasks BEGIN
  DELETE FROM tasks_fts WHERE task_id = old.id;
END;
`;

const CURRENT_SCHEMA_MIGRATION_VERSION = 7;
const REQUIRED_RESTORE_TABLES = ['user_profile', 'tasks', 'projects', 'focus_sessions'];

function databaseOwner(db: Database.Database) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_binding'").get()) return null;
  const row = db.prepare('SELECT replica FROM account_binding WHERE id=1').get() as { replica: string } | undefined;
  if (!row?.replica) throw new Error('Missing account binding.');
  return row.replica;
}

/** Only recognize the original, unbound app database as a pre-account installation. */
export function hasDeviceProfile(root: string): boolean {
  const path = join(root, 'caught-you-slacking.sqlite');
  if (!existsSync(path)) return false;
  let db: Database.Database | undefined;
  try {
    db = new Database(path, { readonly: true, fileMustExist: true });
    const check = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
    return !databaseOwner(db) && ['user_settings', 'tasks', 'focus_sessions'].every(name => check.get(name));
  } catch { return false; }
  finally { db?.close(); }
}

function sha256FileSync(filePath: string): string {
  const fd = openSync(filePath, 'r');
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead = 0;
    do {
      bytesRead = readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead > 0) hash.update(buffer.subarray(0, bytesRead));
    } while (bytesRead > 0);
    return hash.digest('hex');
  } finally {
    closeSync(fd);
  }
}

function inspectRestoreCandidate(filePath: string, owner?: string | null): { valid: boolean; error?: string } {
  let candidate: Database.Database | null = null;
  try {
    candidate = new Database(filePath, { readonly: true, fileMustExist: true });
    const integrity = candidate.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') return { valid: false, error: 'Staged database failed SQLite integrity_check.' };
    const tables = (candidate.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(row => row.name);
    const missing = REQUIRED_RESTORE_TABLES.filter(name => !tables.includes(name));
    if (missing.length) return { valid: false, error: `Staged database is missing required tables: ${missing.join(', ')}.` };
    if (owner !== undefined && databaseOwner(candidate) !== owner) return { valid: false, error: 'Staged database belongs to a different profile.' };
    if (tables.includes('schema_migrations') && Number(candidate.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get()) > CURRENT_SCHEMA_MIGRATION_VERSION) {
      return { valid: false, error: 'Restore requires a newer version of this app.' };
    }
    return { valid: true };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : 'Could not inspect staged database.' };
  } finally {
    candidate?.close();
  }
}

function hasActiveWork(db: Database.Database): boolean {
  const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(row => row.name));
  for (const table of ['focus_sessions', 'break_sessions', 'routine_runs']) {
    if (!tables.has(table)) continue;
    const row = db.prepare(`SELECT 1 AS active FROM "${table}" WHERE status IN ('running','paused') LIMIT 1`).get();
    if (row) return true;
  }
  return false;
}

function writeManifest(file: string, approval?: StorageAccount, destination = file) {
  const digest = sha256FileSync(file);
  const proof = approval ? approval.vault.encryptString('CYS restore v1/' + approval.replica + '/' + digest).toString('base64') : '';
  writeFileSync(destination + '.sha256', digest + '  ' + basename(destination) + '\n' + proof, { flush: true });
  return digest;
}

function queueRestore(source: string, pending: string, account?: StorageAccount) {
  if (existsSync(pending)) throw new Error('A restore is already scheduled.');
  // Publish the approval before renaming. A crash cannot promote an unconfirmed review.
  const digest = writeManifest(source, account, pending);
  renameSync(source, pending);
  if (existsSync(source + '.sha256')) unlinkSync(source + '.sha256');
  return digest;
}

function verifyManifest(path: string, approval?: StorageAccount) {
  if (!existsSync(path + '.sha256') && !approval) return;
  const [first, proof] = readFileSync(path + '.sha256', 'utf8').split(/\r?\n/);
  const digest = sha256FileSync(path);
  if (first?.trim().split(/\s+/)[0]?.toLowerCase() !== digest) throw new Error('Staged restore checksum does not match its manifest.');
  if (approval && (!proof || approval.vault.decryptString(Buffer.from(proof, 'base64')) !== 'CYS restore v1/' + approval.replica + '/' + digest)) {
    throw new Error('Restore confirmation does not match this profile and backup.');
  }
}

function discardRestoreFile(path: string) {
  discardScratch(path);
  if (existsSync(path + '.sha256')) unlinkSync(path + '.sha256');
}

function keepRecoveryCopy(account: StorageAccount, source: string, name: string) {
  const dir = join(account.directory, 'backups');
  mkdirSync(dir, { recursive: true });
  const destination = join(dir, name);
  if (existsSync(destination)) throw new Error('Recovery copy already exists.');
  protectRestoreCopy(account, source, destination);
  writeManifest(destination);
  return destination;
}

// Only remove scratch created by the restore pipeline. Preserve the old application's
// retained rollback files by sealing and verifying them before removing the original.
function recoverRestoreFiles(root: string, account?: StorageAccount) {
  const files = readdirSync(root, { withFileTypes: true });
  for (const entry of files) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const path = join(root, name);
    if (/^(?:restore-review\.(?:sqlite|bak)(?:\.tmp)?|restore-pending\.(?:sqlite|bak)\.tmp|restore-candidate-[0-9a-f-]{36}\.sqlite|caught-you-slacking\.sqlite\.(?:restore|rollback)-[0-9a-f-]{36}\.tmp|recovery-[0-9a-f-]{36}\.tmp)(?:-wal|-shm|-journal|\.sha256)?$/.test(name)) {
      try { unlinkSync(path); }
      catch { console.warn('[storage] Interrupted recovery scratch cleanup will be retried on startup.'); }
    }
  }
  // An unavailable Windows vault or a full disk must not prevent scratch cleanup.
  if (!account) return;
  for (const entry of files) {
    const name = entry.name;
    if (!entry.isFile() || !/^caught-you-slacking\.sqlite\.(?:pre-restore-[\dTZ.-]+-[a-f0-9]{8}|corrupt-\d+)\.bak$/.test(name)) continue;
    const path = join(root, name);
    keepRecoveryCopy(account, path, 'recovered-' + randomUUID() + '-' + name);
    discardRestoreFile(path);
  }
}

function automaticBackup(name: string, account?: StorageAccount) {
  // Restrict retention to generated archive names. Explicit exports and all
  // rollback, recovery and retry copies are excluded.
  return name.endsWith(account ? '.bak' : '.sqlite') &&
    /^caught-you-slacking-backup-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d(?:\.\d{3}Z-[a-f0-9]{8})?\.(?:bak|sqlite)$/.test(name);
}

export function applyStagedRestore(
  stagedPath: string,
  livePath: string,
  postSwapValidator: (filePath: string) => { valid: boolean; error?: string } = inspectRestoreCandidate,
  account?: StorageAccount
): { applied: true; preRestoreBackupPath: string | null } {
  verifyManifest(stagedPath, account);
  const transactionId = randomUUID();
  const apply = (candidate: string) => {
    const check = inspectRestoreCandidate(candidate, account?.replica ?? null);
    if (!check.valid) throw new Error(check.error || 'Staged database failed validation.');

    let preRestoreBackupPath: string | null = null;
    if (existsSync(livePath)) {
      const live = new Database(livePath, { fileMustExist: true });
      try {
        if (databaseOwner(live) !== (account?.replica ?? null)) throw new Error('Local database belongs to a different profile.');
        if (hasActiveWork(live)) throw new Error('Restore application is blocked while a focus session, break, or routine is active.');
        const busy = live.pragma('wal_checkpoint(TRUNCATE)', { simple: true });
        if (busy !== 0) throw new Error('Cannot save a complete recovery copy while the database is busy.');
      } finally { live.close(); }
      const prefix = '.pre-restore-' + new Date().toISOString().replaceAll(':', '-') + '-' + transactionId.slice(0, 8) + '.bak';
      if (account) {
        preRestoreBackupPath = keepRecoveryCopy(account, livePath, basename(livePath) + prefix);
      } else {
        preRestoreBackupPath = livePath + prefix;
        copyFileSync(livePath, preRestoreBackupPath);
        writeManifest(preRestoreBackupPath);
      }
    }

    for (const suffix of ['-wal', '-shm']) if (existsSync(livePath + suffix)) unlinkSync(livePath + suffix);
    renameSync(candidate, livePath);
    try {
      const appliedCheck = postSwapValidator(livePath);
      if (!appliedCheck.valid) throw new Error(appliedCheck.error || 'Integrity check failed.');
    } catch (error) {
      if (!preRestoreBackupPath) throw error;
      const rollback = (path: string) => {
        for (const suffix of ['-wal', '-shm']) if (existsSync(livePath + suffix)) unlinkSync(livePath + suffix);
        renameSync(path, livePath);
      };
      if (account) {
        withUnlockedBackup(account, preRestoreBackupPath, rollback);
      } else {
        const temp = livePath + '.rollback-' + transactionId + '.tmp';
        try { copyFileSync(preRestoreBackupPath, temp); rollback(temp); }
        finally { discardScratch(temp); }
      }
      throw new Error('Restored database failed post-swap validation and was rolled back.', { cause: error });
    }
    discardRestoreFile(stagedPath);
    return { applied: true as const, preRestoreBackupPath };
  };

  // The authenticated scratch can be renamed directly. The retained copy stays encrypted.
  if (account) return withUnlockedBackup(account, stagedPath, apply);
  const replacement = livePath + '.restore-' + transactionId + '.tmp';
  try {
    copyFileSync(stagedPath, replacement);
    return apply(replacement);
  } finally {
    discardScratch(replacement);
  }
}

export const DEFAULT_PROFILE = {
  id: 'local', preferred_name: 'Friend', user_type: 'custom', current_goal: '', short_term_objective: '', working_days_json: '[1,2,3,4,5]',
  work_start_time: '09:00', work_end_time: '18:00', break_start_time: '13:00', break_end_time: '14:00',
  quiet_start_time: '22:00', quiet_end_time: '08:00', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  communication_style: 'gentle', interaction_frequency: 'normal',
  default_focus_minutes: 25, default_break_minutes: 5, preferred_rhythm: 'pomodoro'
};

export class Storage {
  readonly filePath: string;
  readonly raw: Database.Database;
  readonly db: BetterSQLite3Database<typeof schema>;
  private queryDurations: number[] = [];
  private totalQueries = 0;
  private slowQueries = 0;
  private maximumQueryMs = 0;
  private slowestQueryLabel: string | null = null;

  constructor(customPath?: string, private readonly account?: StorageAccount) {
    if (account) mkdirSync(account.directory, { recursive: true });
    const usesDefaultPath = !customPath;
    let path = customPath;
    if (!path && account) path = join(account.directory, 'caught-you-slacking.sqlite');
    if (!path) {
      try {
        path = join(app.getPath('userData'), 'caught-you-slacking.sqlite');
      } catch {
        path = ':memory:';
      }
    }
    this.filePath = path;

    // A confirmed restore is applied before opening the live database. Incomplete
    // review files never imply consent and are discarded on startup.
    if (path !== ':memory:' && usesDefaultPath) {
      const root = account?.directory ?? app.getPath('userData');
      const pending = join(root, account ? 'restore-pending.bak' : 'restore-pending.sqlite');
      try {
        recoverRestoreFiles(root, account);
        const old = join(root, 'restore-pending.sqlite');
        if (account && existsSync(old)) {
          // A legacy checksum proves neither the user's approval nor its origin.
          // Preserve the file for an explicit review, including after a failed migration.
          keepRecoveryCopy(account, old, 'recovered-pending-' + randomUUID() + '.bak');
          discardRestoreFile(old);
        }
        if (existsSync(pending)) {
          applyStagedRestore(pending, path, inspectRestoreCandidate, account);
        } else if (existsSync(pending + '.sha256')) {
          unlinkSync(pending + '.sha256');
        }
      } catch {
        // Leave failed candidates available for manual review, never silently
        // overwrite newer work on a later restart after a failed restore.
        if (account && existsSync(pending)) {
          const name = 'restore-retry-' + randomUUID() + '.bak';
          if (hasBackupHeader(pending)) {
            const retry = join(this.getBackupsDir(), name);
            renameSync(pending, retry);
            if (existsSync(pending + '.sha256')) renameSync(pending + '.sha256', retry + '.sha256');
          } else {
            // Protect plain data even when the filename claims it is sealed.
            try {
              keepRecoveryCopy(account, pending, name);
              discardRestoreFile(pending);
            } catch {
              // Keep the only source for the next startup if protection is unavailable.
              console.warn('[storage] Recovery copy protection deferred. The original file was preserved.');
            }
          }
        }
        console.warn('[storage] Could not apply a staged restore. Check the current profile and review the backup again.');
        if (!existsSync(path)) throw new Error('Cannot restore this database. The original recovery files have been preserved.');
      }
    }

    const newFile = path === ':memory:' || !existsSync(path);
    const nativeDatabase = new Database(path);
    try {
      if (newFile && account) {
        nativeDatabase.transaction(() => {
          nativeDatabase.exec('CREATE TABLE account_binding(id INTEGER PRIMARY KEY CHECK(id=1), replica TEXT NOT NULL)');
          nativeDatabase.prepare('INSERT INTO account_binding VALUES(1, ?)').run(account.replica);
        })();
      }
      if (databaseOwner(nativeDatabase) !== (account?.replica ?? null)) throw new Error('Local data belongs to a different profile.');
    } catch (error) {
      nativeDatabase.close();
      throw error;
    }
    const queryLabel = (sql: unknown): string => {
      if (typeof sql !== 'string') return 'SQL statement';
      const verb = /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|PRAGMA|REPLACE)/i.exec(sql)?.[1]?.toUpperCase() ?? 'SQL';
      const table = /\b(?:FROM|INTO|UPDATE|TABLE)\s+["`[]?([a-zA-Z_][a-zA-Z0-9_]*)/i.exec(sql)?.[1];
      return table ? `${verb} ${table}`.slice(0, 64) : verb;
    };
    const recordQuery = (startedAt: number, sql?: unknown) => {
      const elapsed = Math.max(0, performance.now() - startedAt);
      this.totalQueries += 1;
      if (elapsed > 50) this.slowQueries += 1;
      if (elapsed > this.maximumQueryMs) {
        this.maximumQueryMs = elapsed;
        this.slowestQueryLabel = queryLabel(sql);
      }
      this.queryDurations.push(elapsed);
      if (this.queryDurations.length > 2048) this.queryDurations.shift();
    };
    const wrapStatement = (statement: Database.Statement, sql: string): Database.Statement => {
      let proxy: Database.Statement;
      proxy = new Proxy(statement, {
        get: (target, property) => {
          const member = Reflect.get(target, property, target);
          if (typeof member !== 'function') return member;
          if (property === 'get' || property === 'all' || property === 'run') {
            return (...args: unknown[]) => {
              const startedAt = performance.now();
              try { return Reflect.apply(member, target, args); }
              finally { recordQuery(startedAt, sql); }
            };
          }
          if (property === 'iterate') {
            return (...args: unknown[]) => {
              const startedAt = performance.now();
              const iterator = Reflect.apply(member, target, args) as IterableIterator<unknown>;
              return (function* () {
                try { yield* iterator; }
                finally { recordQuery(startedAt, sql); }
              })();
            };
          }
          return (...args: unknown[]) => {
            const result = Reflect.apply(member, target, args);
            return result === target ? proxy : result;
          };
        }
      }) as Database.Statement;
      return proxy;
    };
    this.raw = new Proxy(nativeDatabase, {
      get: (target, property) => {
        if (property === 'prepare') return (sql: string) => wrapStatement(target.prepare(sql), sql);
        if (property === 'exec' || property === 'pragma') {
          const method = Reflect.get(target, property, target) as (...args: unknown[]) => unknown;
          return (...args: unknown[]) => {
            const startedAt = performance.now();
            try { return Reflect.apply(method, target, args); }
            finally { recordQuery(startedAt, args[0]); }
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
      set: (target, property, value) => Reflect.set(target, property, value, target)
    }) as Database.Database;
    try {
      if (path !== ':memory:') {
        this.raw.pragma('journal_mode = WAL');
        try {
          const quickCheck = this.raw.pragma('quick_check', { simple: true });
          if (quickCheck !== 'ok') {
            console.error('[storage] SQLite quick_check integrity issue detected:', quickCheck);
            const corruptBackup = `${path}.corrupt-${Date.now()}.bak`;
            if (account && usesDefaultPath) keepRecoveryCopy(account, path, basename(corruptBackup));
            else if (!account) copyFileSync(path, corruptBackup);
          }
        } catch (err) {
          console.warn('[storage] quick_check could not be completed:', err);
        }
      }
      this.raw.pragma('busy_timeout = 5000');
      this.raw.pragma('foreign_keys = ON');

      // Run versioned migrations idempotently
      this.runMigrations();

      this.raw.exec("UPDATE tasks SET updated_at = created_at WHERE updated_at = '' OR updated_at IS NULL");
      this.raw.exec("UPDATE tasks SET status = 'completed' WHERE completed_at IS NOT NULL AND status = 'todo'");
      try {
        this.raw.exec(`
          INSERT INTO tasks_fts(task_id, title, description)
          SELECT id, title, description FROM tasks
          WHERE id NOT IN (SELECT task_id FROM tasks_fts);
        `);
      } catch {
        /* ignore if fts already populated */
      }

      this.db = drizzle(this.raw, { schema });
      this.seedRules();
      this.seedSettings();
      this.seedProfile();
    } catch (error) {
      nativeDatabase.close();
      throw error;
    }
  }

  getQueryPerformanceSnapshot(): { sampleCount: number; totalQueries: number; over50Ms: number; maxMs: number; maxQueryLabel: string | null; p95Ms: number } {
    const ordered = [...this.queryDurations].sort((a, b) => a - b);
    const p95Index = ordered.length ? Math.min(ordered.length - 1, Math.ceil(ordered.length * 0.95) - 1) : 0;
    return {
      sampleCount: ordered.length,
      totalQueries: this.totalQueries,
      over50Ms: this.slowQueries,
      maxMs: Number(this.maximumQueryMs.toFixed(2)),
      maxQueryLabel: this.slowestQueryLabel,
      p95Ms: Number((ordered[p95Index] ?? 0).toFixed(2))
    };
  }

  resetQueryPerformanceSnapshot(): void {
    this.queryDurations = [];
    this.totalQueries = 0;
    this.slowQueries = 0;
    this.maximumQueryMs = 0;
    this.slowestQueryLabel = null;
  }

  private runMigrations() {
    this.raw.transaction(() => {
      this.raw.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );
      `);
      this.raw.exec(DDL);

      // Add columns before creating indexes and triggers that depend on newer fields.
      this.ensureColumn('focus_sessions', 'workspace_run_id', 'TEXT');
      this.ensureColumn('workspace_runs', 'config_snapshot_json', "TEXT NOT NULL DEFAULT '{}'");
      this.ensureColumn('workspace_presets', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');
      this.ensureColumn('break_sessions', 'reflection_note', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('break_sessions', 'outcome', "TEXT NOT NULL DEFAULT 'rested'");
      this.ensureColumn('tasks', 'description', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('tasks', 'project_id', 'TEXT');
      this.ensureColumn('tasks', 'status', "TEXT NOT NULL DEFAULT 'todo'");
      this.ensureColumn('tasks', 'priority', "TEXT NOT NULL DEFAULT 'medium'");
      this.ensureColumn('tasks', 'estimated_minutes', 'INTEGER');
      this.ensureColumn('tasks', 'due_at', 'TEXT');
      this.ensureColumn('tasks', 'parent_task_id', 'TEXT');
      this.ensureColumn('tasks', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
      this.ensureColumn('tasks', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');
      this.ensureColumn('tasks', 'updated_at', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('mood_checkins', 'session_id', 'TEXT');
      this.ensureColumn('mood_checkins', 'daily_plan_date', 'TEXT');
      this.ensureColumn('mood_checkins', 'updated_at', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('session_reflections', 'next_action', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('session_reflections', 'updated_at', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('user_profile', 'short_term_objective', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('user_profile', 'default_focus_minutes', 'INTEGER NOT NULL DEFAULT 25');
      this.ensureColumn('user_profile', 'default_break_minutes', 'INTEGER NOT NULL DEFAULT 5');
      this.ensureColumn('user_profile', 'preferred_rhythm', "TEXT NOT NULL DEFAULT 'pomodoro'");
      this.ensureColumn('p2_workspace_apps', 'launch_order', 'INTEGER NOT NULL DEFAULT 0');

      this.raw.exec(INDEX_DDL);
      this.raw.exec(FTS_TRIGGER_DDL);

      const appliedRows = this.raw.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
      const applied = new Set(appliedRows.map(row => row.version));
      const migrations = [
        { version: 1, name: 'core_schema' },
        { version: 2, name: 'workspaces_and_profile' },
        { version: 3, name: 'reflections_and_routines' },
        { version: 4, name: 'indexes_and_columns' },
        { version: 5, name: 'profile_preferences_p01' },
        { version: 6, name: 'tasks_p02_enhancements' },
        { version: 7, name: 'activity_analytics_covering_index' }
      ];
      const insertMigration = this.raw.prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)');
      for (const migration of migrations) {
        if (!applied.has(migration.version)) insertMigration.run(migration.version, migration.name, new Date().toISOString());
      }
    })();
  }

  private ensureColumn(table: string, column: string, definition: string) {
    const columns = this.raw.pragma(`table_info(${table})`) as Array<{ name: string }>;
    if (!columns.some(item => item.name === column)) this.raw.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  private seedRules() {
    const defaults = [
      ['Code.exe', 'productive'], ['devenv.exe', 'productive'], ['notepad.exe', 'productive'], ['WindowsTerminal.exe', 'productive'], ['powershell.exe', 'productive'], ['pwsh.exe', 'productive'],
      ['Instagram.exe', 'distracting'], ['TikTok.exe', 'distracting']
    ] as const;
    for (const [appName, category] of defaults) {
      const existing = this.db.select().from(appRules).where(eq(appRules.appName, appName)).get();
      if (!existing) this.db.insert(appRules).values({ appName, category, updatedAt: new Date().toISOString() }).run();
    }
  }

  private seedSettings() {
    const defaults: Record<string, unknown> = { onboardingCompleted: false, trackingEnabled: false, captureWindowTitles: false, showCompanion: true, distractionThresholdSeconds: 10, reminderCooldownSeconds: 60, idleThresholdSeconds: 60 };
    const insert = this.raw.prepare('INSERT OR IGNORE INTO user_settings (key, value) VALUES (?, ?)');
    for (const [key, value] of Object.entries(defaults)) insert.run(key, JSON.stringify(value));
  }

  private seedProfile() {
    const columns = Object.keys(DEFAULT_PROFILE);
    const placeholders = columns.map(() => '?').join(', ');
    this.raw.prepare(`INSERT OR IGNORE INTO user_profile (${columns.join(', ')}, created_at, updated_at) VALUES (${placeholders}, ?, ?)`)
      .run(...Object.values(DEFAULT_PROFILE), new Date().toISOString(), new Date().toISOString());
  }

  getBackupsDir(): string {
    let dir = '';
    try {
      dir = join(this.account?.directory ?? app.getPath('userData'), 'backups');
    } catch {
      dir = join(process.cwd(), '.backups');
    }
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  async createBackup(destinationPath?: string, retentionCount = 10) {
    const backupsDir = this.getBackupsDir();
    const nowIso = new Date().toISOString().replaceAll(':', '-') + '-' + randomUUID().slice(0, 8);
    const protectedAccount = destinationPath ? undefined : this.account;
    const extension = protectedAccount ? '.bak' : '.sqlite';
    const target = destinationPath || join(backupsDir, `caught-you-slacking-backup-${nowIso}${extension}`);

    if (!this.raw.open) {
      return {
        id: nowIso,
        fileName: target.replace(/^.*[/\\]/, ''),
        filePath: target,
        sizeBytes: 0,
        formattedSize: '0 KB',
        createdAt: new Date().toISOString(),
        schemaVersion: 1,
        isVerified: false
      };
    }

    // Checkpoint WAL first
    try {
      this.raw.pragma('wal_checkpoint(PASSIVE)');
    } catch {}

    const pending = protectedAccount ? scratchPath(protectedAccount) : target;
    let checksum: string;
    try {
      await this.raw.backup(pending);
      checksum = protectedAccount
        ? await protectBackup(protectedAccount, pending, target)
        : sha256FileSync(target);
    } catch (err) {
      if (!this.raw.open) {
        return {
          id: nowIso,
          fileName: target.replace(/^.*[/\\]/, ''),
          filePath: target,
          sizeBytes: 0,
          formattedSize: '0 KB',
          createdAt: new Date().toISOString(),
          schemaVersion: 1,
          isVerified: false
        };
      }
      throw err;
    } finally {
      if (protectedAccount) discardScratch(pending);
    }

    writeFileSync(`${target}.sha256`, `${checksum}  ${basename(target)}\n`, 'utf8');

    // Enforce retention policy on auto-backups in the default backups directory
    if (!destinationPath && existsSync(backupsDir)) {
      try {
        const files = readdirSync(backupsDir)
          .filter(f => f !== basename(target) && automaticBackup(f, this.account))
          .map(f => {
            const p = join(backupsDir, f);
            return { path: p, mtime: statSync(p).mtimeMs };
          })
          .sort((a, b) => b.mtime - a.mtime);

        // The newly verified backup always survives clock changes or equal mtimes.
        const keepPrior = Number.isSafeInteger(retentionCount) ? Math.max(1, retentionCount) - 1 : 9;
        if (files.length > keepPrior) {
          for (const oldFile of files.slice(keepPrior)) {
            try { unlinkSync(oldFile.path); } catch {}
            try { unlinkSync(`${oldFile.path}.sha256`); } catch {}
          }
        }
      } catch {}
    }

    const st = existsSync(target) ? statSync(target) : { size: 0, birthtime: new Date() };
    const schemaVersion = (this.raw.pragma('schema_version', { simple: true }) as number) ?? 1;

    return {
      id: nowIso,
      fileName: target.replace(/^.*[/\\]/, ''),
      filePath: target,
      sizeBytes: st.size,
      formattedSize: `${(st.size / 1024).toFixed(1)} KB`,
      createdAt: new Date(st.birthtime || Date.now()).toISOString(),
      schemaVersion,
      isVerified: true
    };
  }

  async createScheduledBackupIfDue(nowMs = Date.now(), intervalMs = 24 * 60 * 60 * 1000) {
    const backupsDir = this.getBackupsDir();
    let latestAutomaticBackupMs = 0;
    try {
      for (const fileName of readdirSync(backupsDir)) {
        if (!automaticBackup(fileName, this.account)) continue;
        const modifiedAt = statSync(join(backupsDir, fileName)).mtimeMs;
        latestAutomaticBackupMs = Math.max(latestAutomaticBackupMs, modifiedAt);
      }
    } catch {}
    if (latestAutomaticBackupMs && nowMs - latestAutomaticBackupMs < intervalMs) return null;
    return this.createBackup(undefined, 10);
  }

  listBackups() {
    const dir = this.getBackupsDir();
    if (!existsSync(dir)) return [];

    const files = readdirSync(dir).filter(f => f.endsWith('.sqlite') || f.endsWith('.db') || f.endsWith('.bak'));
    const items: Array<{
      id: string;
      fileName: string;
      filePath: string;
      sizeBytes: number;
      formattedSize: string;
      createdAt: string;
      schemaVersion: number;
      isVerified?: boolean;
      hasChecksumManifest?: boolean;
    }> = [];

    for (const f of files) {
      const p = join(dir, f);
      try {
        const st = statSync(p);
        if (this.account && f.endsWith('.bak')) {
          // Only decrypt on an explicit verify or restore action, never on each settings render.
          items.push({ id: f, fileName: f, filePath: p, sizeBytes: st.size,
            formattedSize: `${(st.size / 1024).toFixed(1)} KB`, createdAt: new Date(st.mtimeMs).toISOString(),
            schemaVersion: 0, isVerified: false, hasChecksumManifest: existsSync(p + '.sha256') });
          continue;
        }
        let schemaVer = 0;
        let isVerified = false;
        let hasChecksumManifest = false;
        let candidate: Database.Database | null = null;
        try {
          candidate = new Database(p, { readonly: true, fileMustExist: true });
          const integrity = candidate.pragma('integrity_check', { simple: true });
          isVerified = integrity === 'ok';
          schemaVer = (candidate.pragma('schema_version', { simple: true }) as number) || 0;
          hasChecksumManifest = existsSync(`${p}.sha256`);
        } catch {
          isVerified = false;
        } finally {
          candidate?.close();
        }

        items.push({
          id: f,
          fileName: f,
          filePath: p,
          sizeBytes: st.size,
          formattedSize: `${(st.size / 1024).toFixed(1)} KB`,
          createdAt: new Date(st.mtimeMs).toISOString(),
          schemaVersion: schemaVer,
          isVerified,
          hasChecksumManifest
        });
      } catch {}
    }

    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  verifyBackup(filePath: string): import('../../shared/types.js').BackupVerificationResult {
    if (!existsSync(filePath)) {
      return {
        valid: false,
        integrity: 'missing_file',
        tablesCount: 0,
        schemaVersion: 0,
        sizeBytes: 0,
        error: 'Backup file does not exist on disk.'
      };
    }

    let candidate: Database.Database | null = null;
    try {
      const st = statSync(filePath);
      let checksumVerified = false;
      const checksumPath = `${filePath}.sha256`;
      if (existsSync(checksumPath)) {
        const manifest = readFileSync(checksumPath, 'utf8').trim();
        const expected = /^([a-f0-9]{64})(?:\s|$)/i.exec(manifest)?.[1]?.toLowerCase();
        const actual = sha256FileSync(filePath);
        if (!expected || expected !== actual) {
          return {
            valid: false,
            integrity: 'checksum_mismatch',
            tablesCount: 0,
            schemaVersion: 0,
            sizeBytes: st.size,
            checksumVerified: false,
            error: 'Backup checksum does not match its manifest.'
          };
        }
        checksumVerified = true;
      }
      if (this.account && filePath.endsWith('.bak')) {
        try {
          const result = withUnlockedBackup(this.account, filePath, path => this.verifyBackup(path));
          return { ...result, sizeBytes: st.size, checksumVerified };
        } catch {
          return { valid: false, integrity: 'protected_backup', tablesCount: 0, schemaVersion: 0, sizeBytes: st.size,
            error: 'Cannot unlock this backup. Use the original account and Windows profile, or choose another backup.' };
        }
      }
      candidate = new Database(filePath, { readonly: true, fileMustExist: true });
      if (databaseOwner(candidate) !== (this.account?.replica ?? null)) {
        return { valid: false, integrity: 'wrong_profile', tablesCount: 0, schemaVersion: 0, sizeBytes: st.size,
          error: 'This backup belongs to another profile. Open the profile that created it to restore your data.' };
      }
      const integrity = candidate.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') {
        return {
          valid: false,
          integrity: String(integrity),
          tablesCount: 0,
          schemaVersion: 0,
          sizeBytes: st.size,
          checksumVerified,
          error: 'Integrity check failed: database file is corrupted.'
        };
      }

      const tables = (candidate.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(t => t.name);
      const required = ['user_profile', 'tasks', 'projects', 'focus_sessions'];
      const missing = required.filter(t => !tables.includes(t));
      if (missing.length > 0) {
        return {
          valid: false,
          integrity: 'missing_required_tables',
          tablesCount: tables.length,
          schemaVersion: (candidate.pragma('schema_version', { simple: true }) as number) || 0,
          sizeBytes: st.size,
          checksumVerified,
          error: `Not a valid CaughtYouSlacking database. Missing tables: ${missing.join(', ')}.`
        };
      }

      let migrationVersion = 0;
      if (tables.includes('schema_migrations')) {
        migrationVersion = Number((candidate.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations').get() as { version: number }).version) || 0;
      }
      if (migrationVersion > CURRENT_SCHEMA_MIGRATION_VERSION) {
        return {
          valid: false,
          integrity: 'unsupported_schema_version',
          tablesCount: tables.length,
          schemaVersion: (candidate.pragma('schema_version', { simple: true }) as number) || 0,
          migrationVersion,
          sizeBytes: st.size,
          checksumVerified,
          error: `Backup uses database migration ${migrationVersion}, newer than this app supports (${CURRENT_SCHEMA_MIGRATION_VERSION}).`
        };
      }

      const schemaVersion = (candidate.pragma('schema_version', { simple: true }) as number) || 0;
      return {
        valid: true,
        integrity: 'ok',
        tablesCount: tables.length,
        schemaVersion,
        migrationVersion,
        sizeBytes: st.size,
        checksumVerified
      };
    } catch (err) {
      return {
        valid: false,
        integrity: 'read_error',
        tablesCount: 0,
        schemaVersion: 0,
        sizeBytes: 0,
        checksumVerified: false,
        error: err instanceof Error ? err.message : 'Could not read backup file.'
      };
    } finally {
      candidate?.close();
    }
  }

  private reviewChecksum?: string;

  private restorePath(phase: 'pending' | 'review') {
    let root: string;
    try { root = this.account?.directory ?? app.getPath('userData'); }
    catch { root = process.cwd(); }
    return join(root, 'restore-' + phase + (this.account ? '.bak' : '.sqlite'));
  }

  stageRestore(sourceFilePath: string) {
    this.reviewChecksum = undefined;
    if (existsSync(this.restorePath('pending'))) throw new Error('Cancel the confirmed restore before reviewing another backup.');
    if (this.account && sourceFilePath.endsWith('.bak')) {
      verifyManifest(sourceFilePath);
      let unlocked = false;
      try {
        return withUnlockedBackup(this.account, sourceFilePath, path => {
          unlocked = true;
          return this.stageSqlite(path, sourceFilePath);
        });
      } catch (error) {
        if (unlocked) throw error;
        throw new Error('Cannot unlock this backup. Use the original account and Windows profile, or choose another backup.');
      }
    }
    return this.stageSqlite(sourceFilePath, sourceFilePath);
  }

  private stageSqlite(candidateSource: string, sourceFilePath: string) {
    const check = this.verifyBackup(candidateSource);
    if (!check.valid) throw new Error(check.error || 'Cannot stage invalid or corrupted backup.');
    const stagedPath = this.restorePath('review');
    const temp = stagedPath + '.tmp';
    // An unlocked backup is already a private disposable file. Never migrate
    // a user-chosen SQLite export in place.
    const candidatePath = candidateSource !== sourceFilePath ? candidateSource
      : this.account ? scratchPath(this.account) : join(dirname(stagedPath), 'restore-candidate-' + randomUUID() + '.sqlite');
    try {
      if (candidatePath !== candidateSource) copyFileSync(candidateSource, candidatePath);
      const migrated = new Storage(candidatePath, this.account);
      migrated.close();
      const migratedCheck = this.verifyBackup(candidatePath);
      if (!migratedCheck.valid) throw new Error(migratedCheck.error || 'Migrated restore candidate failed validation.');
      const candidateDb = new Database(candidatePath, { readonly: true, fileMustExist: true });
      let recordCounts: Record<string, number>;
      try {
        const tableNames = (candidateDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>).map(row => row.name);
        recordCounts = Object.fromEntries(tableNames.map(name => {
          const escapedName = name.replaceAll('"', '""');
          const row = candidateDb.prepare(`SELECT COUNT(*) AS count FROM "${escapedName}"`).get() as { count: number };
          return [name, Number(row.count) || 0];
        }));
      } finally { candidateDb.close(); }

      if (this.account) protectRestoreCopy(this.account, candidatePath, temp);
      else copyFileSync(candidatePath, temp);
      renameSync(temp, stagedPath);
      this.reviewChecksum = writeManifest(stagedPath);
      return {
        staged: true,
        sourcePath: sourceFilePath,
        stagedPath,
        message: 'Backup validated, migrated in a staging database, and summarized. Review the table counts and confirm before it is applied on next launch.',
        requiresRestart: false,
        confirmed: false,
        requiresConfirmation: true,
        recordCounts,
        migrationVersion: migratedCheck.migrationVersion ?? CURRENT_SCHEMA_MIGRATION_VERSION,
        checksum: this.reviewChecksum
      };
    } finally {
      discardScratch(candidatePath);
      discardRestoreFile(temp);
    }
  }

  confirmRestore(reviewPath: string) {
    const expected = this.restorePath('review');
    if (resolve(reviewPath) !== resolve(expected) || !this.reviewChecksum || !existsSync(expected) ||
        this.reviewChecksum !== sha256FileSync(expected)) {
      throw new Error('The restore review candidate is no longer available. Review the backup again.');
    }
    const check = this.verifyBackup(expected);
    if (!check.valid) throw new Error(check.error || 'The reviewed restore candidate is no longer valid.');
    const pending = this.restorePath('pending');
    const checksum = queueRestore(expected, pending, this.account);
    this.reviewChecksum = undefined;
    return {
      staged: true,
      sourcePath: expected,
      stagedPath: pending,
      message: 'Restore confirmed. Quit and restart CaughtYouSlacking to apply it atomically. A pre-restore copy will be kept.',
      requiresRestart: true,
      confirmed: true,
      requiresConfirmation: false,
      migrationVersion: check.migrationVersion ?? CURRENT_SCHEMA_MIGRATION_VERSION,
      checksum
    };
  }

  cancelStagedRestore(): boolean {
    this.reviewChecksum = undefined;
    const files = [this.restorePath('pending'), this.restorePath('review')];
    const removed = files.some(path => existsSync(path));
    try {
      for (const file of files) {
        discardRestoreFile(file);
        discardRestoreFile(file + '.tmp');
      }
      return removed;
    } catch {
      return false;
    }
  }

  close() {
    if (this.raw.open) {
      try {
        if (this.filePath !== ':memory:') {
          this.raw.pragma('wal_checkpoint(PASSIVE)');
        }
      } catch {}
      this.raw.close();
    }
  }
}
