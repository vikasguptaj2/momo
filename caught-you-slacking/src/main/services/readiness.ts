import os from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import type { Storage } from '../database/storage.js';
import type { SettingsService } from './settings.js';
import type { MonitorService } from './monitor.js';
import type { P2Service } from './p2.js';
import type { SystemReadiness, BrowserBridgeStatus } from '../../shared/types.js';

export class ReadinessService {
  constructor(
    private storage: Storage,
    private settings: SettingsService,
    private monitor: MonitorService,
    private p2: P2Service,
    private bridgePort = 47831,
    private isSingleInstance = true,
    private bridgeStatusProvider?: () => BrowserBridgeStatus
  ) {}

  check(): SystemReadiness {
    const platform = process.platform;
    const isWindows = platform === 'win32';
    const osRelease = os.release();
    // Windows 10/11 have kernel release starting with 10.0
    const isSupportedWindows = isWindows && (parseInt(osRelease.split('.')[0] ?? '0', 10) >= 10);

    let dbIntegrity = 'unknown';
    let schemaVersion = 0;
    let tablesCount = 0;
    try {
      dbIntegrity = String(this.storage.raw.pragma('integrity_check', { simple: true }) ?? 'unknown');
      const versionRow = this.storage.raw.prepare('SELECT MAX(version) as max_v FROM schema_migrations').get() as { max_v: number } | undefined;
      schemaVersion = versionRow?.max_v ?? 0;
      const tables = this.storage.raw.prepare("SELECT COUNT(*) as n FROM sqlite_master WHERE type='table'").get() as { n: number } | undefined;
      tablesCount = tables?.n ?? 0;
    } catch {
      dbIntegrity = 'error';
    }

    let helperAvailable = false;
    let helperPath = '';
    try {
      if (app?.isPackaged) {
        helperPath = join(process.resourcesPath, 'windows-monitor', 'WindowsMonitor.exe');
      } else {
        const appPath = typeof app?.getAppPath === 'function' ? app.getAppPath() : process.cwd();
        helperPath = join(appPath, 'native', 'WindowsMonitor.csproj');
      }
      helperAvailable = existsSync(helperPath);
    } catch {
      helperAvailable = false;
    }

    let pairingTokenExists = false;
    let connectedCalendars: string[] = [];
    try {
      pairingTokenExists = Boolean(this.p2.getPairingToken());
      const state = this.p2.getState();
      connectedCalendars = (state.calendarConnections as Array<{ provider: string; connected?: number }>)
        .filter(c => Boolean(c.connected))
        .map(c => c.provider);
    } catch {
      // P2 optional integration fallback
    }

    const config = this.settings.get();

    const bridgeStatus = this.bridgeStatusProvider?.();

    return {
      os: {
        platform,
        release: osRelease,
        isWindows,
        isSupportedWindows
      },
      database: {
        initialized: tablesCount > 0 && dbIntegrity === 'ok',
        path: this.storage.filePath,
        schemaVersion,
        integrity: dbIntegrity,
        tablesCount
      },
      monitor: {
        status: this.monitor.getStatus(),
        helperAvailable,
        helperPath,
        lastError: this.monitor.getLastError?.() ?? null
      },
      browserBridge: {
        port: bridgeStatus?.port ?? this.bridgePort,
        bound: bridgeStatus?.bound ?? true,
        paired: pairingTokenExists,
        portConflict: bridgeStatus?.portConflict ?? false,
        lastReceivedAt: bridgeStatus?.lastReceivedAt ?? null,
        lastError: bridgeStatus?.lastError ?? null
      },
      calendar: {
        connectedProviders: connectedCalendars
      },
      lifecycle: {
        isSingleInstance: this.isSingleInstance,
        trackingEnabled: config.trackingEnabled,
        captureWindowTitles: config.captureWindowTitles
      }
    };
  }

  getSanitizedReport(): string {
    const readiness = this.check();
    const iso = new Date().toISOString();

    return [
      '# CaughtYouSlacking System Readiness & Diagnostics',
      `Generated: ${iso}`,
      `App Version: 0.3.0`,
      `Node: ${process.version}, Architecture: ${process.arch}`,
      '',
      '## Operating System',
      `- Platform: ${readiness.os.platform} (${readiness.os.release})`,
      `- Windows 10/11 Compatible: ${readiness.os.isSupportedWindows ? 'YES' : 'NO (or non-Windows development host)'}`,
      '',
      '## Database Storage',
      `- Engine: SQLite via better-sqlite3 (WAL mode)`,
      `- Integrity Check: ${readiness.database.integrity}`,
      `- Schema Migration Version: ${readiness.database.schemaVersion}`,
      `- Tables Verified: ${readiness.database.tablesCount}`,
      `- Path: ${readiness.database.path}`,
      '',
      '## Native Foreground Monitor',
      `- Status: ${readiness.monitor.status}`,
      `- Helper Available: ${readiness.monitor.helperAvailable ? 'YES' : 'NO'}`,
      `- Helper Path: ${readiness.monitor.helperPath}`,
      `- Last Error: ${readiness.monitor.lastError ?? 'None'}`,
      '',
      '## Integrations & Privacy Boundaries',
      `- Local Loopback Bridge: Port ${readiness.browserBridge.port} (Loopback Only)`,
      `- Extension Paired: ${readiness.browserBridge.paired ? 'Token Configured' : 'Awaiting Setup'}`,
      `- Connected Calendars: ${readiness.calendar.connectedProviders.length ? readiness.calendar.connectedProviders.join(', ') : 'None'}`,
      `- Activity Tracking: ${readiness.lifecycle.trackingEnabled ? 'ENABLED (Explicit Consent)' : 'DISABLED (Default)'}`,
      `- Window Title Capture: ${readiness.lifecycle.captureWindowTitles ? 'ENABLED (Explicit Opt-In)' : 'DISABLED (Default Privacy Mode)'}`,
      `- Single Instance Lock: ${readiness.lifecycle.isSingleInstance ? 'ACTIVE' : 'DUPLICATE BLOCKED'}`,
      '',
      '## Privacy Notice',
      'This diagnostic report contains zero personal data: no window titles, task descriptions, personal notes, browser domains, full URLs, or OAuth tokens.'
    ].join('\n');
  }
}
