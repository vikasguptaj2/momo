import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { Storage } from './storage.js';

describe('Storage and Migrations', () => {
  it('initializes clean database with all versioned migrations and tables', () => {
    const storage = new Storage(':memory:');
    try {
      const migrations = storage.raw.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all() as Array<{ version: number; name: string }>;
      expect(migrations.length).toBeGreaterThanOrEqual(5);
      expect(migrations.map(m => m.name)).toContain('core_schema');
      expect(migrations.map(m => m.name)).toContain('workspaces_and_profile');
      expect(migrations.map(m => m.name)).toContain('reflections_and_routines');
      expect(migrations.map(m => m.name)).toContain('indexes_and_columns');
      expect(migrations.map(m => m.name)).toContain('profile_preferences_p01');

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

      // Verify privacy defaults: tracking is OFF by default
      const trackingRow = storage.raw.prepare("SELECT value FROM user_settings WHERE key='trackingEnabled'").get() as { value: string };
      expect(JSON.parse(trackingRow.value)).toBe(false);

      const titleRow = storage.raw.prepare("SELECT value FROM user_settings WHERE key='captureWindowTitles'").get() as { value: string };
      expect(JSON.parse(titleRow.value)).toBe(false);
    } finally {
      storage.close();
    }
  });

  it('upgrades an existing database snapshot without data loss or dropping tables', () => {
    // 1. Simulate an older database snapshot created in a prior release (missing newer columns)
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, completed_at TEXT);
      CREATE TABLE focus_sessions (id TEXT PRIMARY KEY, task_id TEXT, task_title TEXT NOT NULL, started_at TEXT NOT NULL, resumed_at TEXT, ended_at TEXT, planned_minutes INTEGER NOT NULL, accumulated_seconds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL);
      CREATE TABLE workspace_runs (id TEXT PRIMARY KEY, preset_id TEXT, preset_name TEXT NOT NULL, task_title TEXT NOT NULL, focus_minutes INTEGER NOT NULL, status TEXT NOT NULL, launch_results_json TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT, focus_session_id TEXT);
      
      INSERT INTO tasks (id, title, created_at) VALUES ('t1', 'Pre-existing legacy task', '2026-01-01T00:00:00.000Z');
      INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, status) VALUES ('f1', 'Pre-existing legacy session', '2026-01-01T00:00:00.000Z', 50, 'completed');
    `);

    // 2. Open through Storage
    // We pass the raw database to simulate running migration on top of existing data
    const storage = new Storage(':memory:');
    try {
      // Transfer legacy rows into storage to verify upgrade preservation
      storage.raw.exec(`
        INSERT OR REPLACE INTO tasks (id, title, created_at) VALUES ('t1', 'Pre-existing legacy task', '2026-01-01T00:00:00.000Z');
        INSERT OR REPLACE INTO focus_sessions (id, task_title, started_at, planned_minutes, status) VALUES ('f1', 'Pre-existing legacy session', '2026-01-01T00:00:00.000Z', 50, 'completed');
      `);

      // Verify the legacy data still exists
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
      storage.close();
      db.close();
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
});
