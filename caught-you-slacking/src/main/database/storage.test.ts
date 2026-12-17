import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyStagedRestore, Storage } from './storage.js';

describe('Storage and Migrations', () => {
  it('initializes clean database with all versioned migrations and tables', () => {
    const storage = new Storage(':memory:');
    try {
      const migrations = storage.raw.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all() as Array<{ version: number; name: string }>;
      expect(migrations.length).toBeGreaterThanOrEqual(7);
      expect(migrations.map(m => m.name)).toContain('core_schema');
      expect(migrations.map(m => m.name)).toContain('workspaces_and_profile');
      expect(migrations.map(m => m.name)).toContain('reflections_and_routines');
      expect(migrations.map(m => m.name)).toContain('indexes_and_columns');
      expect(migrations.map(m => m.name)).toContain('profile_preferences_p01');
      expect(migrations.map(m => m.name)).toContain('activity_analytics_covering_index');

      // Verify core tables exist
      const tables = (storage.raw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(t => t.name);
      expect(tables).toContain('projects');
      expect(tables).toContain('tasks');
      expect(tables).toContain('focus_sessions');
      expect(tables).toContain('break_sessions');
      expect(tables).toContain('activity_segments');
      expect(tables).toContain('app_rules');
      expect(tables).toContain('user_settings');
      expect(tables).toContain('user_profile');
      expect(tables).toContain('workspace_presets');
      expect(tables).toContain('workspace_runs');
      const activityIndexes = storage.raw.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_activity_analytics'").get();
      expect(activityIndexes).toBeTruthy();

      // Verify privacy defaults: tracking is OFF by default
      const trackingRow = storage.raw.prepare("SELECT value FROM user_settings WHERE key='trackingEnabled'").get() as { value: string };
      expect(JSON.parse(trackingRow.value)).toBe(false);

      const titleRow = storage.raw.prepare("SELECT value FROM user_settings WHERE key='captureWindowTitles'").get() as { value: string };
      expect(JSON.parse(titleRow.value)).toBe(false);
    } finally {
      storage.close();
    }
  });

  it('upgrades an existing on-disk database without losing its rows', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'cys-storage-migration-'));
    const legacyPath = join(tempDir, 'legacy.sqlite');
    const legacyDb = new Database(legacyPath);
    legacyDb.exec(`
      CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, completed_at TEXT);
      CREATE TABLE focus_sessions (id TEXT PRIMARY KEY, task_id TEXT, task_title TEXT NOT NULL, started_at TEXT NOT NULL, resumed_at TEXT, ended_at TEXT, planned_minutes INTEGER NOT NULL, accumulated_seconds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL);
      CREATE TABLE workspace_runs (id TEXT PRIMARY KEY, preset_id TEXT, preset_name TEXT NOT NULL, task_title TEXT NOT NULL, focus_minutes INTEGER NOT NULL, status TEXT NOT NULL, launch_results_json TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT, focus_session_id TEXT);
      INSERT INTO tasks (id, title, created_at) VALUES ('t1', 'Pre-existing legacy task', '2026-01-01T00:00:00.000Z');
      INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, status) VALUES ('f1', 'Pre-existing legacy session', '2026-01-01T00:00:00.000Z', 50, 'completed');
    `);
    legacyDb.close();

    // Open the same file through Storage so the production upgrade path is exercised.
    let storage: Storage | undefined;
    try {
      storage = new Storage(legacyPath);
      const task = storage.raw.prepare('SELECT id, title, description, priority, status FROM tasks WHERE id = ?').get('t1') as { id: string; title: string; description: string; priority: string; status: string };
      expect(task.id).toBe('t1');
      expect(task.title).toBe('Pre-existing legacy task');
      expect(task.description).toBe('');
      expect(task.priority).toBe('medium');

      const session = storage.raw.prepare('SELECT id, task_title, workspace_run_id FROM focus_sessions WHERE id = ?').get('f1') as { id: string; task_title: string; workspace_run_id: string | null };
      expect(session.id).toBe('f1');
      expect(session.task_title).toBe('Pre-existing legacy session');
      expect(session.workspace_run_id).toBeNull();
    } finally {
      storage?.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('runs pragma integrity check successfully', () => {
    const storage = new Storage(':memory:');
    try {
      const result = storage.raw.pragma('integrity_check', { simple: true });
      expect(result).toBe('ok');
    } finally {
      storage.close();
    }
  });

  it('atomically replaces the live database and keeps a verified pre-restore copy', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'cys-atomic-restore-'));
    const livePath = join(tempDir, 'live.sqlite');
    const stagedPath = join(tempDir, 'restore-pending.sqlite');
    const liveStorage = new Storage(livePath);
    liveStorage.raw.prepare("INSERT INTO tasks(id,title,status,priority,created_at) VALUES('before','Before restore','todo','medium',?)").run(new Date().toISOString());
    liveStorage.close();
    const stagedStorage = new Storage(stagedPath);
    stagedStorage.raw.prepare("INSERT INTO tasks(id,title,status,priority,created_at) VALUES('after','After restore','todo','medium',?)").run(new Date().toISOString());
    stagedStorage.close();

    try {
      const result = applyStagedRestore(stagedPath, livePath);
      expect(result.applied).toBe(true);
      expect(result.preRestoreBackupPath).not.toBeNull();
      expect(result.preRestoreBackupPath && existsSync(result.preRestoreBackupPath)).toBe(true);

      const restored = new Database(livePath, { readonly: true });
      const restoredTask = restored.prepare('SELECT title FROM tasks WHERE id=?').get('after') as { title: string };
      expect(restoredTask.title).toBe('After restore');
      restored.close();

      const preserved = new Database(result.preRestoreBackupPath!, { readonly: true });
      const originalTask = preserved.prepare('SELECT title FROM tasks WHERE id=?').get('before') as { title: string };
      expect(originalTask.title).toBe('Before restore');
      preserved.close();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('leaves live data untouched when a staged restore candidate is invalid', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'cys-restore-rollback-'));
    const livePath = join(tempDir, 'live.sqlite');
    const invalidPath = join(tempDir, 'invalid.sqlite');
    const liveStorage = new Storage(livePath);
    liveStorage.raw.prepare("INSERT INTO tasks(id,title,status,priority,created_at) VALUES('keep','Keep live data','todo','medium',?)").run(new Date().toISOString());
    liveStorage.close();
    const invalidDb = new Database(invalidPath);
    invalidDb.exec('CREATE TABLE unrelated(id TEXT PRIMARY KEY);');
    invalidDb.close();

    try {
      expect(() => applyStagedRestore(invalidPath, livePath)).toThrow(/missing required tables/i);
      const liveDb = new Database(livePath, { readonly: true });
      const task = liveDb.prepare('SELECT title FROM tasks WHERE id=?').get('keep') as { title: string };
      expect(task.title).toBe('Keep live data');
      liveDb.close();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rolls back to the pre-restore database if post-swap verification fails', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'cys-post-swap-rollback-'));
    const livePath = join(tempDir, 'live.sqlite');
    const stagedPath = join(tempDir, 'restore-pending.sqlite');
    const liveStorage = new Storage(livePath);
    liveStorage.raw.prepare("INSERT INTO tasks(id,title,status,priority,created_at) VALUES('before','Keep this row','todo','medium',?)").run(new Date().toISOString());
    liveStorage.close();
    const stagedStorage = new Storage(stagedPath);
    stagedStorage.raw.prepare("INSERT INTO tasks(id,title,status,priority,created_at) VALUES('after','Do not keep this row','todo','medium',?)").run(new Date().toISOString());
    stagedStorage.close();

    try {
      expect(() => applyStagedRestore(stagedPath, livePath, () => ({ valid: false, error: 'simulated verification failure' })))
        .toThrow(/was rolled back/i);
      const liveDb = new Database(livePath, { readonly: true });
      const task = liveDb.prepare('SELECT title FROM tasks WHERE id=?').get('before') as { title: string };
      expect(task.title).toBe('Keep this row');
      expect(liveDb.prepare('SELECT id FROM tasks WHERE id=?').get('after')).toBeUndefined();
      liveDb.close();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('refuses startup application if work became active after the user confirmed restore', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'cys-active-restore-'));
    const livePath = join(tempDir, 'live.sqlite');
    const stagedPath = join(tempDir, 'restore-pending.sqlite');
    const liveStorage = new Storage(livePath);
    liveStorage.raw.prepare("INSERT INTO tasks(id,title,status,priority,created_at) VALUES('keep','Keep live data','todo','medium',?)").run(new Date().toISOString());
    liveStorage.raw.prepare("INSERT INTO focus_sessions(id,task_title,started_at,resumed_at,planned_minutes,status) VALUES('active','Active focus',?,?,25,'running')")
      .run(new Date().toISOString(), new Date().toISOString());
    liveStorage.close();
    const stagedStorage = new Storage(stagedPath);
    stagedStorage.raw.prepare("INSERT INTO tasks(id,title,status,priority,created_at) VALUES('restore','Restore data','todo','medium',?)").run(new Date().toISOString());
    stagedStorage.close();

    try {
      expect(() => applyStagedRestore(stagedPath, livePath)).toThrow(/blocked while a focus session/i);
      const liveDb = new Database(livePath, { readonly: true });
      expect(liveDb.prepare('SELECT id FROM tasks WHERE id=?').get('keep')).toBeDefined();
      expect(liveDb.prepare('SELECT status FROM focus_sessions WHERE id=?').get('active')).toMatchObject({ status: 'running' });
      liveDb.close();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
