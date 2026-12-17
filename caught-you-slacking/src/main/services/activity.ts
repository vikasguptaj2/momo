import { randomUUID } from 'node:crypto';
import type { ActivitySample, AppCategory, AppEnforcementResult, DailyReport, UserProfile } from '../../shared/types.js';
import type { Storage } from '../database/storage.js';
import type { SettingsService } from './settings.js';
import type { FocusService } from './focus.js';
import { classifyApplication, normalizeProcessName } from '../engines/classification.js';
import { DistractionEngine } from '../engines/distraction.js';
import { isWithinQuietHours } from '../../shared/schedule.js';
import { ReportsService } from './reports.js';

interface Segment { appName: string; title: string | null; category: AppCategory; startedAt: string; lastAt: string; seconds: number; focusSessionId: string | null; }

export class ActivityService {
  private segment: Segment | null = null;
  private lastSampleMs: number | null = null;
  private lastFlushMs = 0;
  private distraction = new DistractionEngine();
  private lastApp = '';
  private lastDashboardBroadcastAt = 0;
  private wasIdle = false;
  private lastFocusSessionId: string | null = null;
  private lastWorkspaceRunId: string | null = null;
  private ignoredDistractionApp: string | null = null;
  private evaluateProtectionApp?: (appName: string, windowTitle: string) => AppEnforcementResult;
  private idleStartedAt: string | null = null;
  private lastIdleFlushMs = 0;

  constructor(
    private storage: Storage,
    private settings: SettingsService,
    private focus: FocusService,
    private onDistraction: (appName: string, message: string) => void,
    private onDashboard: () => void,
    private onCompanion: (kind: 'idle' | 'welcome' | 'productive', message: string) => void,
    private getProfile?: () => UserProfile
  ) {}

  setProtectionEvaluator(evaluator: (appName: string, windowTitle: string) => AppEnforcementResult) {
    this.evaluateProtectionApp = evaluator;
  }

  snoozeDistractions(minutes = 10) {
    const safeMinutes = Math.max(1, Math.min(60, Math.floor(minutes)));
    this.distraction.snoozeUntil(Date.now() + safeMinutes * 60_000);
  }

  isDistractionSnoozed(nowMs = Date.now()): boolean {
    return this.distraction.isSnoozed(nowMs);
  }

  getIgnoredDistractionApp(): string | null {
    return this.ignoredDistractionApp;
  }

  ignoreDistractionAppUntilSwitch(appName: string) {
    const normalized = normalizeProcessName(appName);
    if (normalized) this.ignoredDistractionApp = normalized;
  }

  sample(sample: ActivitySample) {
    if (!this.settings.get().trackingEnabled) return;
    const at = new Date(sample.timestamp);
    if (!Number.isFinite(at.getTime())) return;
    const nowMs = at.getTime();
    const settings = this.settings.get();
    const processName = normalizeProcessName(sample.processName || 'unknown');
    const currentFocus = this.focus.current();
    const rules = new Map<string, AppCategory>(
      (this.storage.raw.prepare('SELECT app_name, category FROM app_rules').all() as Array<{ app_name: string; category: AppCategory }>)
        .map(row => [normalizeProcessName(row.app_name), row.category] as const)
    );
    // Workspace-specific rules override global preferences only during that workspace run.
    if (currentFocus?.workspaceRunId) {
      const workspaceRules = this.storage.raw.prepare(`SELECT app_name, category FROM workspace_app_rules WHERE preset_id = (SELECT preset_id FROM workspace_runs WHERE id = ? AND status = 'running')`).all(currentFocus.workspaceRunId) as Array<{ app_name: string; category: AppCategory }>;
      for (const row of workspaceRules) rules.set(normalizeProcessName(row.app_name), row.category);
    }
    const category = classifyApplication(processName, rules);

    let inQuietHours = false;
    if (this.getProfile) {
      try {
        const profile = this.getProfile();
        if (profile.quietStartTime && profile.quietEndTime && profile.timezone) {
          inQuietHours = isWithinQuietHours(at, profile.quietStartTime, profile.quietEndTime, profile.timezone);
        }
      } catch {
        inQuietHours = false;
      }
    } else {
      try {
        const row = this.storage.raw.prepare('SELECT quiet_start_time, quiet_end_time, timezone FROM user_profile LIMIT 1').get() as { quiet_start_time: string; quiet_end_time: string; timezone: string } | undefined;
        if (row?.quiet_start_time && row?.quiet_end_time && row?.timezone) {
          inQuietHours = isWithinQuietHours(at, row.quiet_start_time, row.quiet_end_time, row.timezone);
        }
      } catch {
        inQuietHours = false;
      }
    }

    const previousMs = this.lastSampleMs;
    const previousApp = this.lastApp;
    const previousWasIdle = this.wasIdle;
    const elapsed = previousMs === null ? 0 : Math.min(3, Math.max(0, (nowMs - previousMs) / 1000));
    const idle = sample.idleSeconds >= settings.idleThresholdSeconds;
    const idleChanged = previousWasIdle !== idle;
    const appChanged = previousApp !== processName;
    if (this.ignoredDistractionApp && appChanged && processName !== this.ignoredDistractionApp) this.ignoredDistractionApp = null;
    const activeSessionId = currentFocus?.status === 'running' ? currentFocus.id : null;
    const activeWorkspaceRunId = currentFocus?.status === 'running' ? (currentFocus.workspaceRunId ?? null) : null;
    const sessionChanged = this.lastFocusSessionId !== activeSessionId;
    const workspaceChanged = this.lastWorkspaceRunId !== activeWorkspaceRunId;
    const contextChanged = appChanged || sessionChanged || workspaceChanged;
    let protectionResult: AppEnforcementResult | null = null;
    if (this.evaluateProtectionApp && currentFocus?.status === 'running' && appChanged && !idle && !inQuietHours && !this.distraction.isSnoozed(nowMs) && this.ignoredDistractionApp !== processName) {
      try {
        protectionResult = this.evaluateProtectionApp(processName, settings.captureWindowTitles ? sample.windowTitle : '');
      } catch {}
    }
    const explicitProtectionWarning = Boolean(protectionResult && ['warn', 'prompt', 'block'].includes(protectionResult.action));

    // Drop duplicate or non-monotonic samples for the same process and context to avoid double-counting
    if (previousMs !== null && nowMs <= previousMs && !contextChanged && !idleChanged) {
      return;
    }

    const continuesSameActiveApp = !idle && !previousWasIdle && !contextChanged;

    if (idle && !previousWasIdle) this.onCompanion('idle', 'Looks like you stepped away. Take the time you need.');
    if (!idle && previousWasIdle) this.onCompanion('welcome', 'Welcome back. Ready for the next small step?');
    if (!idle && category === 'productive' && currentFocus?.status === 'running' && appChanged) {
      this.onCompanion('productive', `Nice, back to ${processName.replace(/\.exe$/i, '')}. Keep going at your pace.`);
    }

    this.lastSampleMs = nowMs;
    this.wasIdle = idle;
    this.lastFocusSessionId = activeSessionId;
    this.lastWorkspaceRunId = activeWorkspaceRunId;

    if (idle && !previousWasIdle) {
      // Count extended idle only after the configured threshold is crossed.
      this.idleStartedAt = sample.timestamp;
      this.lastIdleFlushMs = nowMs;
    } else if (idle && this.idleStartedAt && nowMs - this.lastIdleFlushMs >= 15000) {
      this.flushIdle(nowMs);
    } else if (!idle && previousWasIdle && this.idleStartedAt) {
      this.flushIdle(nowMs);
      this.idleStartedAt = null;
      this.lastIdleFlushMs = 0;
    }

    // The interval between two polls belongs to the app seen at the previous poll.
    // Close that interval before switching to the newly observed foreground app.
    if (this.segment && (idle || contextChanged)) {
      if (!previousWasIdle && elapsed > 0) {
        this.segment.seconds += elapsed;
        this.segment.lastAt = sample.timestamp;
      }
      this.flush();
    }

    if (!idle) {
      if (!this.segment) {
        const startedAt = continuesSameActiveApp && elapsed > 0
          ? new Date(nowMs - elapsed * 1000).toISOString()
          : sample.timestamp;
        this.segment = {
          appName: processName,
          title: settings.captureWindowTitles ? sample.windowTitle || null : null,
          category,
          startedAt,
          lastAt: sample.timestamp,
          seconds: continuesSameActiveApp ? elapsed : 0,
          focusSessionId: activeSessionId
        };
        if (this.lastFlushMs === 0) this.lastFlushMs = nowMs;
      } else if (continuesSameActiveApp && elapsed > 0) {
        this.segment.seconds += elapsed;
        this.segment.lastAt = sample.timestamp;
        if (settings.captureWindowTitles && sample.windowTitle) {
          this.segment.title = sample.windowTitle;
        } else if (!settings.captureWindowTitles) {
          this.segment.title = null;
        }
      }

      if (this.lastFlushMs > 0 && nowMs - this.lastFlushMs >= 15000) this.flush();
    }

    const isIgnored = this.ignoredDistractionApp === processName;
    const decision = isIgnored || explicitProtectionWarning
      ? { shouldRemind: false, reason: isIgnored ? 'user-marked-intentional' : 'explicit-protection-rule' }
      : this.distraction.evaluate({
      focusRunning: currentFocus?.status === 'running',
      category,
      processName,
      idleSeconds: sample.idleSeconds,
      idleThresholdSeconds: settings.idleThresholdSeconds,
      thresholdSeconds: settings.distractionThresholdSeconds,
      cooldownSeconds: settings.reminderCooldownSeconds,
      nowMs,
      inQuietHours
    });
    if (explicitProtectionWarning && currentFocus?.status === 'running' && appChanged && !idle) {
      const message = protectionResult?.action === 'warn'
        ? `${processName.replace(/\.exe$/i, '')} is on your focus-protection reminder list.`
        : `${processName.replace(/\.exe$/i, '')} matches a focus-protection rule. The app stays open; switch away if that supports your goal.`;
      this.storage.raw.prepare('INSERT INTO distraction_events (id, app_name, created_at, focus_session_id, message) VALUES (?, ?, ?, ?, ?)')
        .run(randomUUID(), processName, sample.timestamp, currentFocus.id, message);
      this.onDistraction(processName, message);
    } else if (decision.shouldRemind) {
      const message = `You've been on ${processName.replace(/\.exe$/i, '')} for a while. Is this part of your current task?`;
      this.storage.raw.prepare('INSERT INTO distraction_events (id, app_name, created_at, focus_session_id, message) VALUES (?, ?, ?, ?, ?)')
        .run(randomUUID(), processName, sample.timestamp, currentFocus?.id ?? null, message);
      this.onDistraction(processName, message);
    }

    this.lastApp = processName;
    if (nowMs - this.lastDashboardBroadcastAt >= 5000) {
      this.lastDashboardBroadcastAt = nowMs;
      this.onDashboard();
    }
  }

  flush() {
    if (this.segment && this.segment.seconds >= 0.5) {
      const s = this.segment;
      this.storage.raw.prepare('INSERT INTO activity_segments (id, app_name, window_title, category, started_at, ended_at, duration_seconds, focus_session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), s.appName, s.title, s.category, s.startedAt, s.lastAt, Math.max(1, Math.round(s.seconds)), s.focusSessionId);
    }
    this.segment = null;
    this.lastFlushMs = Date.now();
    if (this.idleStartedAt && this.lastSampleMs !== null) this.flushIdle(this.lastSampleMs);
  }

  private flushIdle(endMs: number) {
    if (!this.idleStartedAt) return;
    const startMs = new Date(this.idleStartedAt).getTime();
    const duration = Math.floor((endMs - startMs) / 1000);
    if (Number.isFinite(startMs) && duration > 0) {
      this.storage.raw.prepare('INSERT INTO idle_segments (id, started_at, ended_at, duration_seconds) VALUES (?, ?, ?, ?)')
        .run(randomUUID(), this.idleStartedAt, new Date(endMs).toISOString(), duration);
    }
    this.idleStartedAt = new Date(endMs).toISOString();
    this.lastIdleFlushMs = endMs;
  }

  reset() { this.flush(); this.idleStartedAt = null; this.lastIdleFlushMs = 0; this.lastSampleMs = null; this.lastFlushMs = 0; this.lastApp = ''; this.wasIdle = false; this.lastFocusSessionId = null; this.lastWorkspaceRunId = null; this.ignoredDistractionApp = null; this.distraction.reset(); }

  getRecentActivity(limit = 8) {
    const rows = this.storage.raw.prepare('SELECT id, app_name as appName, window_title as windowTitle, category, started_at as startedAt, ended_at as endedAt, duration_seconds as durationSeconds FROM activity_segments ORDER BY started_at DESC LIMIT ?').all(limit) as Array<{ id: string; appName: string; windowTitle: string | null; category: AppCategory; startedAt: string; endedAt: string; durationSeconds: number }>;
    if (this.segment && this.segment.seconds >= 1) rows.unshift({ id: 'current-segment', appName: this.segment.appName, windowTitle: this.segment.title, category: this.segment.category, startedAt: this.segment.startedAt, endedAt: this.segment.lastAt, durationSeconds: Math.round(this.segment.seconds) });
    return rows.slice(0, limit);
  }

  report(date?: string, flushCurrent = true): DailyReport {
    if (flushCurrent) this.flush();
    const reports = new ReportsService(this.storage, this.focus, undefined as any, this.settings, this.getProfile);
    return reports.generateDailyReport(date);
  }

  todaySummary() {
    const report = this.report(undefined, false);
    const segment = this.segment;
    const isToday = segment ? new Date(segment.startedAt).toLocaleDateString() === new Date().toLocaleDateString() : false;
    const extra = isToday && segment ? Math.round(segment.seconds) : 0;
    const liveIdle = this.idleStartedAt ? Math.max(0, Math.floor((Date.now() - new Date(this.idleStartedAt).getTime()) / 1000)) : 0;
    return { totalActiveSeconds: report.totalActiveSeconds + extra, idleSeconds: report.idleSeconds + liveIdle, productiveSeconds: report.productiveSeconds + (segment?.category === 'productive' && isToday ? extra : 0), distractingSeconds: report.distractingSeconds + (segment?.category === 'distracting' && isToday ? extra : 0), unclassifiedSeconds: report.unclassifiedSeconds + (segment?.category === 'unclassified' && isToday ? extra : 0), focusSeconds: report.focusSeconds, sessionCount: report.sessionCount };
  }
}
