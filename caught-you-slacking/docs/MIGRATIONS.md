# SQLite Storage & Migration Architecture

CaughtYouSlacking uses `better-sqlite3` with Write-Ahead Logging (`WAL` mode) for fast, robust, and local-first data storage under Electron's `userData` directory.

## 1. Migration System & Version Tracking

All database migrations are versioned, idempotent, and executed transactionally via the `schema_migrations` table:

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
```

### Applied Migrations

| Version | Name | Contents |
|---|---|---|
| **1** | `core_schema` | Core tables: `projects`, `tasks`, `focus_sessions`, `break_sessions`, `activity_segments`, `app_rules`, `user_settings`. Privacy defaults are seeded (`trackingEnabled: false`, `captureWindowTitles: false`). |
| **2** | `workspaces_and_profile` | Productivity enhancements: `workspace_presets`, `workspace_runs`, `user_profile`, `mood_checkins`, `session_reflections`, `recovery_events`. |
| **3** | `reflections_and_routines` | Routines and companion flows: `routines`, `routine_runs`, `companion_messages`. |
| **4** | `indexes_and_columns` | Performance indexes on foreign keys and timestamps; safe incremental column additions (`description`, `priority`, `workspace_run_id`) using `ALTER TABLE ... ADD COLUMN` guarded against duplicate column errors. |
| **5** | `profile_preferences_p01` | Incremental columns for `user_profile`: `short_term_objective` (text), `default_focus_minutes` (integer, default 25), `default_break_minutes` (integer, default 5), and `preferred_rhythm` (text, default 'pomodoro'). |
| **6** | `tasks_p02_enhancements` | P0.2 Projects and Tasks hardening: added `is_archived` and `updated_at` to `tasks`, created `task_history` table for immutable change audit logs, and performance indexes for parent tasks and archived status. |

## 2. Upgrade Guarantees & Zero Data Loss

- **Never Drops User Tables**: Migrations only create new tables or safely add nullable/defaulted columns to existing tables.
- **Transactional Execution**: Each migration is executed inside a SQLite transaction (`BEGIN TRANSACTION ... COMMIT`). If a migration fails, all changes roll back immediately.
- **Snapshot Upgrade Compatibility**: An existing database from earlier builds (P0/P1) running migration v4 updates seamlessly without affecting user tasks, historical focus sessions, or workspace presets.
- **Integrity Validation**: The database executes `PRAGMA integrity_check` on initialization and within the system readiness check.

## 3. Staged Backup and Restore

- **Live Backups**: Created safely using SQLite's online backup API (`storage.raw.backup(destination)`).
- **Staged Restores**:
  1. The user selects a backup file via native file dialog.
  2. The candidate database is verified in read-only mode for SQLite integrity (`PRAGMA integrity_check === 'ok'`).
  3. Required table schemas (`user_profile`, `tasks`, `projects`, `focus_sessions`) are verified.
  4. The candidate database is copied to `userData/restore-pending.sqlite`.
  5. Upon app relaunch, `Storage` detects `restore-pending.sqlite`, creates a timestamped safety backup of the existing database (`data-pre-restore-TIMESTAMP.sqlite`), moves the new database into place, and applies any pending migrations.
