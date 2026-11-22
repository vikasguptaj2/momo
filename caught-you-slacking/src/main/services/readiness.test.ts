import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { SettingsService } from './settings.js';
import { ReadinessService } from './readiness.js';
import type { MonitorService } from './monitor.js';
import type { P2Service } from './p2.js';

describe('ReadinessService', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  const createReadiness = () => {
    storage = new Storage(':memory:');
    const settings = new SettingsService(storage);

    const mockMonitor = {
      getStatus: () => 'stopped' as const,
      getLastError: () => null
    } as unknown as MonitorService;

    const mockP2 = {
      getPairingToken: () => 'sample-test-token',
      getState: () => ({
        calendarConnections: [{ provider: 'google', connected: 1 }]
      })
    } as unknown as P2Service;

    const readiness = new ReadinessService(
      storage,
      settings,
      mockMonitor,
      mockP2,
      47831,
      true
    );

    return { readiness, storage, settings };
  };

  it('evaluates system readiness cleanly in a non-blocking fashion', () => {
    const { readiness } = createReadiness();
    const result = readiness.check();

    expect(result.os).toHaveProperty('platform');
    expect(result.os).toHaveProperty('release');
    expect(typeof result.os.isWindows).toBe('boolean');

    expect(result.database.initialized).toBe(true);
    expect(result.database.integrity).toBe('ok');
    expect(result.database.schemaVersion).toBeGreaterThanOrEqual(4);
    expect(result.database.tablesCount).toBeGreaterThan(0);

    expect(result.monitor.status).toBe('stopped');
    expect(result.browserBridge.port).toBe(47831);
    expect(result.browserBridge.paired).toBe(true);
    expect(result.calendar.connectedProviders).toContain('google');

    // Default privacy settings
    expect(result.lifecycle.trackingEnabled).toBe(false);
    expect(result.lifecycle.captureWindowTitles).toBe(false);
    expect(result.lifecycle.isSingleInstance).toBe(true);
  });

  it('produces a sanitized diagnostic report with zero sensitive information', () => {
    const { readiness, storage: db } = createReadiness();

    // Populate some sensitive user task and activity data
    db!.raw.prepare("INSERT INTO tasks (id, title, description, created_at) VALUES ('secret-1', 'Super Private Project Plan', 'Personal confidential notes with passwords', '2026-01-01T00:00:00.000Z')").run();
    db!.raw.prepare("INSERT INTO activity_segments (id, app_name, window_title, category, started_at, ended_at, duration_seconds) VALUES ('act-1', 'chrome.exe', 'Private Medical Portal - Patient #12345', 'distracting', '2026-01-01T00:00:00.000Z', '2026-01-01T00:01:00.000Z', 60)").run();

    const report = readiness.getSanitizedReport();

    // Assert headers and system metadata exist
    expect(report).toContain('# CaughtYouSlacking System Readiness & Diagnostics');
    expect(report).toContain('Database Storage');
    expect(report).toContain('Privacy Boundaries');

    // Assert that NONE of the sensitive strings leak into the report
    expect(report).not.toContain('Super Private Project Plan');
    expect(report).not.toContain('Personal confidential notes');
    expect(report).not.toContain('Private Medical Portal');
    expect(report).not.toContain('Patient #12345');
    expect(report).not.toContain('secret-1');
  });

  it('gracefully handles missing optional integrations without throwing', () => {
    storage = new Storage(':memory:');
    const settings = new SettingsService(storage);

    // Mock where p2 methods throw or return empty
    const brokenP2 = {
      getPairingToken: () => { throw new Error('Pairing table unavailable'); },
      getState: () => { throw new Error('State unavailable'); }
    } as unknown as P2Service;

    const mockMonitor = {
      getStatus: () => 'unavailable' as const,
      getLastError: () => 'WindowsMonitor.exe not found'
    } as unknown as MonitorService;

    const readiness = new ReadinessService(
      storage,
      settings,
      mockMonitor,
      brokenP2,
      47831,
      false
    );

    const result = readiness.check();
    expect(result.monitor.status).toBe('unavailable');
    expect(result.monitor.lastError).toBe('WindowsMonitor.exe not found');
    expect(result.browserBridge.paired).toBe(false);
    expect(result.calendar.connectedProviders).toEqual([]);
    expect(result.lifecycle.isSingleInstance).toBe(false);

    // Report generation must still succeed
    const report = readiness.getSanitizedReport();
    expect(report).toContain('WindowsMonitor.exe not found');
    expect(report).toContain('DUPLICATE BLOCKED');
  });
});
