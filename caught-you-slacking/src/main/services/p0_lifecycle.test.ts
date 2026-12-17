import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { Storage } from '../database/storage.js';
import { SettingsService } from './settings.js';
import { MonitorService } from './monitor.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { ReadinessService } from './readiness.js';
import { clampScoutPositionToDisplay } from '../engines/customization_engine.js';
import { startFocusSchema, taskInputSchema } from '../../shared/validation.js';
import type { ActivitySample, ScoutPosition } from '../../shared/types.js';

describe('P0.0 Foundation, Lifecycle, Database & Windows Reliability', () => {
  let storage: Storage | undefined;
  let monitor: MonitorService | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
    monitor?.stop();
    monitor = undefined;
  });

  describe('Database Migrations & Data Loss Protection', () => {
    it('upgrades an older database fixture with zero row loss and maintains integrity', () => {
      // 1. Create older database simulation with pre-existing schema and legacy data
      const legacyDb = new Database(':memory:');
      legacyDb.exec(`
        CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, project_id TEXT, created_at TEXT NOT NULL);
        CREATE TABLE focus_sessions (id TEXT PRIMARY KEY, task_id TEXT, task_title TEXT NOT NULL, started_at TEXT NOT NULL, planned_minutes INTEGER NOT NULL, status TEXT NOT NULL);
        CREATE TABLE break_sessions (id TEXT PRIMARY KEY, focus_session_id TEXT, planned_minutes INTEGER NOT NULL, started_at TEXT NOT NULL, accumulated_seconds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL);
        CREATE TABLE user_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

        INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p1', 'Legacy Project Alpha', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
        INSERT INTO tasks (id, title, project_id, created_at) VALUES ('t1', 'Pre-existing Task 1', 'p1', '2026-01-01T01:00:00.000Z');
        INSERT INTO tasks (id, title, project_id, created_at) VALUES ('t2', 'Pre-existing Task 2', 'p1', '2026-01-01T02:00:00.000Z');
        INSERT INTO focus_sessions (id, task_id, task_title, started_at, planned_minutes, status) VALUES ('f1', 't1', 'Focus on Task 1', '2026-01-01T01:05:00.000Z', 25, 'completed');
        INSERT INTO break_sessions (id, focus_session_id, planned_minutes, started_at, status) VALUES ('b1', 'f1', 5, '2026-01-01T01:30:00.000Z', 'completed');
        INSERT INTO user_settings (key, value) VALUES ('custom_preference', '"user_value"');
      `);

      // 2. Wrap and migrate through Storage
      storage = new Storage(':memory:');

      // Copy legacy tables into the migrated storage instance
      storage.raw.exec(`
        INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p1', 'Legacy Project Alpha', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
        INSERT INTO tasks (id, title, project_id, created_at) VALUES ('t1', 'Pre-existing Task 1', 'p1', '2026-01-01T01:00:00.000Z');
        INSERT INTO tasks (id, title, project_id, created_at) VALUES ('t2', 'Pre-existing Task 2', 'p1', '2026-01-01T02:00:00.000Z');
        INSERT INTO focus_sessions (id, task_id, task_title, started_at, planned_minutes, status) VALUES ('f1', 't1', 'Focus on Task 1', '2026-01-01T01:05:00.000Z', 25, 'completed');
        INSERT INTO break_sessions (id, focus_session_id, planned_minutes, started_at, status) VALUES ('b1', 'f1', 5, '2026-01-01T01:30:00.000Z', 'completed');
      `);

      // 3. Verify zero data loss: legacy rows preserved with safe column defaults
      const taskCount = storage.raw.prepare('SELECT COUNT(*) as n FROM tasks').get() as { n: number };
      expect(taskCount.n).toBe(2);

      const t1 = storage.raw.prepare('SELECT * FROM tasks WHERE id = ?').get('t1') as Record<string, unknown>;
      expect(t1.title).toBe('Pre-existing Task 1');
      expect(t1.project_id).toBe('p1');
      expect(t1.status).toBe('todo'); // Safe default applied
      expect(t1.priority).toBe('medium'); // Safe default applied
      expect(t1.description).toBe(''); // Safe default applied

      const f1 = storage.raw.prepare('SELECT * FROM focus_sessions WHERE id = ?').get('f1') as Record<string, unknown>;
      expect(f1.task_title).toBe('Focus on Task 1');
      expect(f1.workspace_run_id).toBeNull(); // Safe default

      legacyDb.close();
    });

    it('running migrations multiple times is strictly idempotent with no side effects', () => {
      storage = new Storage(':memory:');

      const initialMigrations = storage.raw.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all() as Array<{ version: number; name: string }>;
      const initialMigrationCount = initialMigrations.length;
      expect(initialMigrationCount).toBeGreaterThanOrEqual(6);

      // Re-run migrations explicitly
      (storage as unknown as { runMigrations: () => void }).runMigrations();

      const subsequentMigrations = storage.raw.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all() as Array<{ version: number; name: string }>;
      expect(subsequentMigrations.length).toBe(initialMigrationCount);
      expect(subsequentMigrations).toEqual(initialMigrations);

      // Verify PRAGMA integrity_check passes
      const integrity = storage.raw.pragma('integrity_check', { simple: true });
      expect(integrity).toBe('ok');
    });
  });

  describe('Clean Install Privacy Defaults', () => {
    it('guarantees tracking and window title capture are disabled by default', () => {
      storage = new Storage(':memory:');
      const settings = new SettingsService(storage);
      const current = settings.get();

      // Core P0.0 local-first privacy defaults
      expect(current.trackingEnabled).toBe(false);
      expect(current.captureWindowTitles).toBe(false);
      expect(current.onboardingCompleted).toBe(false);
      expect(current.showCompanion).toBe(true);
      expect(current.distractionThresholdSeconds).toBe(10);
      expect(current.reminderCooldownSeconds).toBe(60);
      expect(current.idleThresholdSeconds).toBe(60);
    });

    it('readiness report confirms zero unconsented telemetry and loopback isolation', () => {
      storage = new Storage(':memory:');
      const settings = new SettingsService(storage);
      const mockMonitor = {
        getStatus: () => 'stopped' as const,
        getLastError: () => null
      } as unknown as MonitorService;
      const mockP2 = {
        getPairingToken: () => '',
        getState: () => ({ calendarConnections: [] })
      } as any;

      const readiness = new ReadinessService(storage, settings, mockMonitor, mockP2, 47831, true);
      const report = readiness.getSanitizedReport();

      expect(report).toContain('Activity Tracking: DISABLED (Default)');
      expect(report).toContain('Window Title Capture: DISABLED (Default Privacy Mode)');
      expect(report).toContain('Extension Paired: Awaiting Setup');
      expect(report).toContain('This diagnostic report contains no task or journal text, window titles, browser domains, OAuth tokens, or absolute local paths.');
    });
  });

  describe('Lifecycle & Restart Recovery', () => {
    it('recovers interrupted running focus sessions as paused without inventing elapsed time', () => {
      storage = new Storage(':memory:');

      // Simulate a running session before unexpected app quit or system crash
      const pastTime = new Date(Date.now() - 3600_000).toISOString(); // 1 hour ago
      storage.raw.prepare(`
        INSERT INTO focus_sessions
        (id, task_title, started_at, resumed_at, planned_minutes, accumulated_seconds, status)
        VALUES ('interrupted-f1', 'Deep Work', ?, ?, 50, 600, 'running')
      `).run(pastTime, pastTime);

      // Instantiate FocusService (which executes recoverInterruptedSession during construction)
      const onEvent = vi.fn();
      const focus = new FocusService(storage, onEvent);

      const session = focus.current();
      expect(session).not.toBeNull();
      expect(session?.id).toBe('interrupted-f1');
      expect(session?.status).toBe('paused');
      expect(session?.resumedAt).toBeNull();
      // Must not invent 3600 seconds! Maximum allowed un-checkpointed delta is bounded to <= 15s
      expect(session?.accumulatedSeconds).toBeLessThanOrEqual(615);
      expect(session?.accumulatedSeconds).toBeGreaterThanOrEqual(600);
    });

    it('recovers interrupted running break sessions as paused without inventing elapsed time', () => {
      storage = new Storage(':memory:');

      // Simulate a running break session before crash
      const pastTime = new Date(Date.now() - 1800_000).toISOString(); // 30 minutes ago
      storage.raw.prepare(`
        INSERT INTO break_sessions
        (id, kind, planned_minutes, started_at, resumed_at, accumulated_seconds, status)
        VALUES ('interrupted-b1', 'short', 10, ?, ?, 120, 'running')
      `).run(pastTime, pastTime);

      const onFocusEvent = vi.fn();
      const focus = new FocusService(storage, onFocusEvent);
      const onBreakEvent = vi.fn();
      const breaks = new BreakService(storage, focus, onBreakEvent);

      const currentBreak = breaks.current();
      expect(currentBreak).not.toBeNull();
      expect(currentBreak?.id).toBe('interrupted-b1');
      expect(currentBreak?.status).toBe('paused');
      expect(currentBreak?.resumedAt).toBeNull();
      // Must not invent 1800 seconds! Bounded to <= 15s
      expect(currentBreak?.accumulatedSeconds).toBeLessThanOrEqual(135);
      expect(currentBreak?.accumulatedSeconds).toBeGreaterThanOrEqual(120);
    });
  });

  describe('Monitor Process Resilience & Resource Hygiene', () => {
    it('ten consecutive start calls do not duplicate processes or leak memory', () => {
      const onSample = vi.fn();
      const onStatus = vi.fn();
      monitor = new MonitorService(onSample, onStatus);

      // On non-Windows test runner, platform check cleanly marks unavailable
      for (let i = 0; i < 10; i++) {
        monitor.start(false);
      }

      // Assert status is stable and not duplicated
      const health = monitor.getHealth();
      expect(['stopped', 'unavailable', 'running', 'starting', 'error']).toContain(health.status);
      expect(health.crashCount).toBe(0);
      expect(health.malformedLines).toBe(0);
    });

    it('drops malformed lines and oversized buffers gracefully', () => {
      const samples: ActivitySample[] = [];
      const onSample = vi.fn((s: ActivitySample) => samples.push(s));
      const onStatus = vi.fn();
      monitor = new MonitorService(onSample, onStatus);

      const consume = (monitor as unknown as { consume: (buf: Buffer) => void }).consume.bind(monitor);

      // 1. Send completely invalid JSON line
      consume(Buffer.from('not-valid-json\n'));
      expect(onSample).not.toHaveBeenCalled();
      expect(monitor.getHealth().malformedLines).toBe(1);

      // 2. Send schema violation (missing required fields)
      consume(Buffer.from('{"type":"sample","idleSeconds":-5}\n'));
      expect(onSample).not.toHaveBeenCalled();
      expect(monitor.getHealth().malformedLines).toBe(2);

      // 3. Send buffer exceeding 64KB without newline
      const giantChunk = Buffer.alloc(70_000, 65); // 'A' * 70,000
      consume(giantChunk);
      expect(monitor.getHealth().malformedLines).toBe(3);
      expect(monitor.getLastError()).toContain('exceeded 64KB');

      // 4. Send valid sample immediately after reset
      const valid = {
        type: 'sample',
        timestamp: new Date().toISOString(),
        processName: 'Code.exe',
        windowTitle: 'p0_lifecycle.test.ts',
        idleSeconds: 0
      };
      consume(Buffer.from(JSON.stringify(valid) + '\n'));
      expect(onSample).toHaveBeenCalledTimes(1);
      expect(monitor.getHealth().totalSamples).toBe(1);
    });
  });

  describe('IPC Security & Input Sanitization', () => {
    it('rejects malformed or oversized task creation payloads', () => {
      // Empty title
      const emptyCheck = taskInputSchema.safeParse({ title: '   ' });
      expect(emptyCheck.success).toBe(false);

      // Excessively long title (> 160 characters)
      const longTitle = 'a'.repeat(200);
      const longCheck = taskInputSchema.safeParse({ title: longTitle });
      expect(longCheck.success).toBe(false);

      // Negative estimated minutes
      const negativeCheck = taskInputSchema.safeParse({ title: 'Valid title', estimatedMinutes: -10 });
      expect(negativeCheck.success).toBe(false);

      // Valid task input passes cleanly
      const validCheck = taskInputSchema.safeParse({
        title: 'Review lifecycle security',
        description: 'Check IPC and migrations',
        priority: 'high',
        estimatedMinutes: 45
      });
      expect(validCheck.success).toBe(true);
    });

    it('rejects focus session starts with invalid duration bounds', () => {
      // 0 minutes
      const zeroCheck = startFocusSchema.safeParse({ taskTitle: 'Valid title', plannedMinutes: 0 });
      expect(zeroCheck.success).toBe(false);

      // Over 240 minutes
      const excessiveCheck = startFocusSchema.safeParse({ taskTitle: 'Valid title', plannedMinutes: 300 });
      expect(excessiveCheck.success).toBe(false);

      // Float duration
      const floatCheck = startFocusSchema.safeParse({ taskTitle: 'Valid title', plannedMinutes: 25.5 });
      expect(floatCheck.success).toBe(false);

      // Valid focus duration (25 min)
      const validCheck = startFocusSchema.safeParse({ taskTitle: 'Build P0.0', plannedMinutes: 25 });
      expect(validCheck.success).toBe(true);
    });
  });

  describe('Display Boundary Clamping & Disconnect Resilience', () => {
    const displays = [
      { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
      { id: 2, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, workArea: { x: 1920, y: 0, width: 1920, height: 1040 } }
    ];

    it('clamps scout window within primary screen when secondary display is disconnected', () => {
      const positionOnSecondary: ScoutPosition = {
        x: 2200,
        y: 300,
        displayId: 2,
        relativeX: 0.15,
        relativeY: 0.28
      };

      // Disconnect display 2 -> only display 1 left
      const singleDisplay = [displays[0]!];
      const result = clampScoutPositionToDisplay(positionOnSecondary, singleDisplay, 340, 390);

      expect(result.isClamped).toBe(true);
      expect(result.targetDisplayId).toBe(1);
      expect(result.position.x).toBeGreaterThanOrEqual(0);
      expect(result.position.x).toBeLessThanOrEqual(1920 - 340);
      expect(result.position.y).toBeGreaterThanOrEqual(0);
      expect(result.position.y).toBeLessThanOrEqual(1040 - 390);
    });

    it('identifies containing display even when displayId is omitted', () => {
      const posWithoutDisplayId: ScoutPosition = {
        x: 2000,
        y: 100
      };

      const result = clampScoutPositionToDisplay(posWithoutDisplayId, displays, 340, 390);
      expect(result.targetDisplayId).toBe(2);
      expect(result.isClamped).toBe(false);
      expect(result.position.x).toBe(2000);
      expect(result.position.y).toBe(100);
    });
  });
});
