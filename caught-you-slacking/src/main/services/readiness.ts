import os from 'node:os';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import type { Storage } from '../database/storage.js';
import type { SettingsService } from './settings.js';
import type { MonitorService } from './monitor.js';
import type { P2Service } from './p2.js';
import type { SystemReadiness, BrowserBridgeStatus, PerformanceDiagnosticsSnapshot } from '../../shared/types.js';

type RuntimeError = PerformanceDiagnosticsSnapshot['recentErrors'][number];
const recentRuntimeErrors: RuntimeError[] = [];

/** Stores only static source/type metadata; raw error messages are deliberately discarded. */
export function recordDiagnosticsError(source: string, error: unknown): void {
  const safeSource = source.replace(/[^a-z0-9 _.-]/gi, '').slice(0, 48) || 'Application';
  const kind = error instanceof Error && error.name ? error.name.replace(/[^a-z0-9 _.-]/gi, '').slice(0, 32) : 'Error';
  recentRuntimeErrors.push({ at: new Date().toISOString(), source: safeSource, kind, detail: 'redacted' });
  if (recentRuntimeErrors.length > 20) recentRuntimeErrors.splice(0, recentRuntimeErrors.length - 20);
}

export function getSanitizedDiagnosticErrors(limit = 10): RuntimeError[] {
  return recentRuntimeErrors.slice(-Math.max(0, Math.floor(limit))).map(error => ({ ...error }));
}

export class ReadinessService {
  private mainStartedAt: number;
  private windowReadyAt: number | null = null;
  private uiInteractiveAt: number | null = null;
  private schedulerStatusProvider: () => Record<string, boolean> = () => ({ appReady: app.isReady() });
  private startupPhaseProvider: () => Record<string, number> = () => ({});
  private runtimeSamples: Array<{ at: number; cpuPercent: number; cpuByProcessType: Record<string, number> }> = [];

  constructor(
    private storage: Storage,
    private settings: SettingsService,
    private monitor: MonitorService,
    private p2: P2Service,
    private bridgePort = 47831,
    private isSingleInstance = true,
    private bridgeStatusProvider?: () => BrowserBridgeStatus,
    mainStartedAt = performance.now(),
    private readonly probe = false
  ) { this.mainStartedAt = mainStartedAt; }

  setSchedulerStatusProvider(provider: () => Record<string, boolean>): void { this.schedulerStatusProvider = provider; }
  setStartupPhaseProvider(provider: () => Record<string, number>): void { this.startupPhaseProvider = provider; }
  markWindowReady(): void { this.windowReadyAt ??= performance.now(); }
  markUiInteractive(): void {
    if (this.uiInteractiveAt !== null) return;
    this.uiInteractiveAt = performance.now();
    if (!this.probe) return;
    // Keep the legacy post-snapshot report comparable, with a separate receipt
    // before SQLite validation. The input test belongs to the isolated driver.
    console.info('[CYS_PERF_PROBE_UI]');
    const started = performance.now();
    this.runtimeSamples = [];
    try { app.getAppMetrics(); } catch { /* establish a clean baseline for the idle sample window */ }
    const ready = this.getPerformanceDiagnostics();
    const snapshotMs = Math.round((performance.now() - started) * 100) / 100;
    console.info(`[CYS_PERF_PROBE_READY] ${JSON.stringify({ ...ready, snapshotMs })}`);
    const holdMs = Math.max(0, Math.min(120_000, Number(process.env.CYS_PERF_PROBE_HOLD_MS) || 0));
    setTimeout(() => {
      console.info(`[CYS_PERF_PROBE_IDLE] ${JSON.stringify(this.getPerformanceDiagnostics())}`);
      app.quit();
    }, holdMs).unref?.();
  }

  sampleRuntimeMetrics(): void {
    try {
      const metrics = app.getAppMetrics();
      const cpuPercent = metrics.reduce((sum, item) => sum + (Number.isFinite(item.cpu?.percentCPUUsage) ? item.cpu.percentCPUUsage : 0), 0);
      const cpuByProcessType: Record<string, number> = {};
      for (const item of metrics) {
        const rawType = String(item.type ?? 'Other');
        const type = ['Browser', 'Renderer', 'GPU', 'Utility', 'Plugin', 'Pepper Plugin', 'Zygote', 'Other'].includes(rawType) ? rawType : 'Other';
        cpuByProcessType[type] = (cpuByProcessType[type] ?? 0) + (Number.isFinite(item.cpu?.percentCPUUsage) ? item.cpu.percentCPUUsage : 0);
      }
      this.runtimeSamples.push({ at: Date.now(), cpuPercent, cpuByProcessType });
      const cutoff = Date.now() - 60_000;
      this.runtimeSamples = this.runtimeSamples.filter(sample => sample.at >= cutoff).slice(-8);
    } catch { /* metrics can be unavailable before Electron is ready */ }
  }

  getPerformanceDiagnostics(): PerformanceDiagnosticsSnapshot {
    const readiness = this.check();
    const mainMemoryMb = process.memoryUsage().rss / (1024 * 1024);
    let appWorkingSetMb = mainMemoryMb;
    try {
      appWorkingSetMb = app.getAppMetrics().reduce((sum, item) => sum + (item.memory?.workingSetSize ?? 0), 0) / 1024;
      if (!Number.isFinite(appWorkingSetMb) || appWorkingSetMb === 0) appWorkingSetMb = mainMemoryMb;
    } catch { /* preserve Node's main-process RSS */ }
    let sizeBytes = 0;
    for (const suffix of ['', '-wal', '-shm']) {
      try { sizeBytes += statSync(`${this.storage.filePath}${suffix}`).size; } catch { /* database sidecar not present */ }
    }
    const cpu = this.runtimeSamples.map(sample => sample.cpuPercent);
    const cpuTypeTotals: Record<string, { total: number; samples: number }> = {};
    for (const sample of this.runtimeSamples) for (const [type, value] of Object.entries(sample.cpuByProcessType)) {
      const aggregate = cpuTypeTotals[type] ??= { total: 0, samples: 0 };
      aggregate.total += value;
      aggregate.samples += 1;
    }
    const cpuByProcessType = Object.fromEntries(Object.entries(cpuTypeTotals).map(([type, value]) => [type, Number((value.total / value.samples).toFixed(2))]));
    const bridge = this.bridgeStatusProvider?.();
    const extensionStatus = bridge?.portConflict ? 'port conflict' : !bridge?.bound ? 'disconnected' : !bridge?.paired ? 'not paired' : bridge.lastReceivedAt && Date.now() - Date.parse(bridge.lastReceivedAt) < 60_000 ? 'connected' : 'paired, awaiting activity';
    const mainModuleToWindowReadyMs = this.windowReadyAt === null ? null : Math.round(this.windowReadyAt - this.mainStartedAt);
    const mainModuleToInteractiveMs = this.uiInteractiveAt === null ? null : Math.round(this.uiInteractiveAt - this.mainStartedAt);
    return {
      generatedAt: new Date().toISOString(),
      appVersion: (() => { try { return app.getVersion(); } catch { return 'unknown'; } })(),
      runtime: { node: process.version, electron: process.versions.electron ?? 'unknown', platform: process.platform, architecture: process.arch, uptimeSeconds: Math.round(process.uptime()) },
      startup: { mainModuleToWindowReadyMs, mainModuleToInteractiveMs, interactiveBudgetMs: 2500, withinInteractiveBudget: mainModuleToInteractiveMs === null ? null : mainModuleToInteractiveMs < 2500, phases: this.startupPhaseProvider() },
      processes: {
        mainMemoryMb: Number(mainMemoryMb.toFixed(1)),
        appWorkingSetMb: Number(appWorkingSetMb.toFixed(1)),
        sampledCpuPercent: cpu.length ? Number((cpu.reduce((sum, value) => sum + value, 0) / cpu.length).toFixed(2)) : null,
        sampledCpuByProcessType: cpuByProcessType,
        sampleCount: cpu.length,
        sampleWindowSeconds: cpu.length > 1 ? Math.min(60, Math.round((this.runtimeSamples.at(-1)!.at - this.runtimeSamples[0]!.at) / 1000)) : 0
      },
      database: {
        sizeBytes, integrity: readiness.database.integrity, schemaVersion: readiness.database.schemaVersion,
        tablesCount: readiness.database.tablesCount, queryPerformance: this.storage.getQueryPerformanceSnapshot()
      },
      monitorStatus: readiness.monitor.status,
      extensionStatus,
      calendarProviders: readiness.calendar.connectedProviders,
      scheduler: this.schedulerStatusProvider(),
      recentErrors: getSanitizedDiagnosticErrors(10)
    };
  }

  getDiagnosticBundle(): string {
    return JSON.stringify({ formatVersion: 1, app: 'CaughtYouSlacking', diagnostics: this.getPerformanceDiagnostics() }, null, 2);
  }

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
      connectedCalendars = this.p2.connectedCalendarProviders();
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
      `- Path: <local database>`,
      '',
      '## Native Foreground Monitor',
      `- Status: ${readiness.monitor.status}`,
      `- Helper Available: ${readiness.monitor.helperAvailable ? 'YES' : 'NO'}`,
      `- Helper Path: <local Windows monitor helper>`,
      `- Last Error: ${readiness.monitor.lastError ? 'Error details redacted' : 'None'}`,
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
      'This diagnostic report contains no task or journal text, window titles, browser domains, OAuth tokens, or absolute local paths.'
    ].join('\n');
  }
}
