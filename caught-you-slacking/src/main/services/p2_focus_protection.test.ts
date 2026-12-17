import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { Storage } from '../database/storage.js';
import { SettingsService } from './settings.js';
import { P2Service } from './p2.js';
import { BrowserBridgeService } from './browser_bridge.js';
import { ActivityService } from './activity.js';
import { FocusService } from './focus.js';
import {
  isSystemExemptApp,
  evaluateAppProtection,
  generateDnrRules,
  isScheduledWindowActive,
  calculateNextProtectionSchedule
} from '../engines/protection_engine.js';
import type { ProtectionProfileRecord, ProtectionRuleRecord } from '../../shared/types.js';

describe('P2.23 Advanced Focus Protection', () => {
  let storage: Storage | undefined;
  let p2: P2Service;
  let settings: SettingsService;
  let bridge: BrowserBridgeService;
  const vault = { encrypt: (s: string) => s, decrypt: (s: string) => s };
  const TEST_PORT = 49123; // Kept outside the browser-awareness suite's 47839+ test port range

  beforeEach(async () => {
    storage = new Storage(':memory:');
    settings = new SettingsService(storage);
    settings.update({ trackingEnabled: true });
    p2 = new P2Service(storage.raw, vault);
    bridge = new BrowserBridgeService(p2, settings, undefined, TEST_PORT);
    await bridge.start();
  });

  afterEach(async () => {
    if (bridge) {
      await bridge.stop();
    }
    storage?.close();
    storage = undefined;
  });

  describe('Protection Profiles & Strict Mode Opt-In', () => {
    it('creates named protection profiles with standard and custom modes', () => {
      const p1 = p2.saveProtectionProfile({
        name: 'Deep Work',
        mode: 'block-websites',
        enabled: true
      });
      expect(p1.name).toBe('Deep Work');
      expect(p1.mode).toBe('block-websites');
      expect(p1.enabled).toBe(1);

      const p2Custom = p2.saveProtectionProfile({
        name: 'Writing Session',
        mode: 'warn',
        enabled: false
      });
      expect(p2Custom.name).toBe('Writing Session');
      expect(p2Custom.mode).toBe('warn');
      expect(p2Custom.enabled).toBe(0);
    });

    it('requires explicit acknowledgement of data loss and limitations before enabling Strict Mode', () => {
      // Rejects strict mode without acknowledgement
      expect(() => {
        p2.saveProtectionProfile({
          name: 'Extreme Lockdown',
          mode: 'strict',
          strictModeEnabled: true,
          strictModeAcknowledged: false
        });
      }).toThrow(/Strict mode requires explicit user acknowledgement/i);

      // Accepts strict mode when acknowledged
      const profile = p2.saveProtectionProfile({
        name: 'Extreme Lockdown',
        mode: 'strict',
        strictModeEnabled: true,
        strictModeAcknowledged: true
      });
      expect(profile.strict_mode_enabled).toBe(1);
      expect(profile.strict_mode_acknowledged_at).toBeTruthy();
    });

    it('activates profile with bounded duration and auto-expiry', () => {
      const p = p2.saveProtectionProfile({
        name: 'Sprint Focus',
        mode: 'block-websites'
      });

      const activated = p2.activateProtectionProfile(p.id, 25);
      expect(activated.enabled).toBe(1);
      expect(activated.active_until).toBeTruthy();

      const state = p2.getProtectionState();
      expect(state.activeProfile?.id).toBe(p.id);

      // Simulate time jumping past active_until (30 minutes in future)
      const future = new Date(Date.now() + 30 * 60000);
      p2.checkScheduledProtection(future);

      const expiredState = p2.getProtectionState(future);
      const updatedProfile = storage!.raw.prepare('SELECT enabled, active_until FROM p2_protection_profiles WHERE id=?').get(p.id) as { enabled: number; active_until: string | null };
      expect(updatedProfile.enabled).toBe(0);
      expect(updatedProfile.active_until).toBeNull();
    });
  });

  describe('Scheduled Quiet & Protection Windows', () => {
    it('evaluates scheduled windows correctly across weekdays and midnight boundaries', () => {
      const windows = [{
        daysOfWeek: [1, 2, 3, 4, 5],
        startTime: '09:00',
        endTime: '17:00',
        enabled: true
      }];

      // Wednesday 11:30 (active)
      const wednesdayActive = new Date('2026-11-25T11:30:00');
      expect(isScheduledWindowActive(windows, wednesdayActive).isActive).toBe(true);

      // Wednesday 19:30 (outside)
      const wednesdayOutside = new Date('2026-11-25T19:30:00');
      expect(isScheduledWindowActive(windows, wednesdayOutside).isActive).toBe(false);

      // Sunday 11:30 (non-working day)
      const sunday = new Date('2026-11-22T11:30:00');
      expect(isScheduledWindowActive(windows, sunday).isActive).toBe(false);

      // Cross-midnight window: 22:00 to 06:00
      const nightWindows = [{
        daysOfWeek: [1, 2, 3, 4, 5],
        startTime: '22:00',
        endTime: '06:00',
        enabled: true
      }];
      const nightTime = new Date('2026-11-25T23:15:00');
      expect(isScheduledWindowActive(nightWindows, nightTime).isActive).toBe(true);
    });

    it('calculates next upcoming scheduled activation preview', () => {
      const windows = [{
        daysOfWeek: [1, 2, 3, 4, 5], // Monday through Friday
        startTime: '09:00',
        endTime: '17:00',
        enabled: true
      }];

      // From Sunday evening, next activation is Monday 09:00
      const sundayEvening = new Date('2026-11-22T20:00:00');
      const next = calculateNextProtectionSchedule(windows, sundayEvening);
      expect(next).toBeTruthy();
      expect(next?.getDay()).toBe(1); // Monday
      expect(next?.getHours()).toBe(9);
      expect(next?.getMinutes()).toBe(0);
    });

    it('auto-activates and auto-deactivates profile based on schedule triggers', () => {
      const profile = p2.saveProtectionProfile({
        name: 'Workday Quiet Focus',
        mode: 'block-websites',
        enabled: false,
        scheduledWindows: [{
          daysOfWeek: [1, 2, 3, 4, 5],
          startTime: '09:00',
          endTime: '17:00',
          enabled: true
        }]
      });

      // 1. Tick during scheduled hours: Wednesday 10:00
      const workHours = new Date('2026-11-25T10:00:00');
      p2.checkScheduledProtection(workHours);

      let row = storage!.raw.prepare('SELECT enabled, activation_source FROM p2_protection_profiles WHERE id=?').get(profile.id) as { enabled: number; activation_source: string };
      expect(row.enabled).toBe(1);
      expect(row.activation_source).toBe('schedule');

      // 2. Tick after scheduled hours: Wednesday 18:00
      const eveningHours = new Date('2026-11-25T18:00:00');
      p2.checkScheduledProtection(eveningHours);

      row = storage!.raw.prepare('SELECT enabled, activation_source FROM p2_protection_profiles WHERE id=?').get(profile.id) as { enabled: number; activation_source: string };
      expect(row.enabled).toBe(0);
    });
  });

  describe('Website Enforcement & DeclarativeNetRequest (DNR) Rules', () => {
    it('compiles allowlists, blocklists, and temporary exceptions into Chrome MV3 DNR rules', () => {
      const dnr = generateDnrRules({
        blockedDomains: ['reddit.com', 'twitter.com'],
        allowedDomains: ['github.com'],
        exceptions: [{ domain: 'reddit.com', expiresAt: new Date(Date.now() + 600000).toISOString() }],
        profileName: 'Deep Work'
      });

      // reddit.com is in exceptions, so only twitter.com should have a redirect block rule
      expect(dnr.some(r => r.condition.urlFilter === '||twitter.com^' && r.priority === 1)).toBe(true);
      expect(dnr.some(r => r.condition.urlFilter === '||reddit.com^' && r.priority === 1)).toBe(false);

      // github.com has an allow rule with higher priority (2)
      expect(dnr.some(r => r.condition.urlFilter === '||github.com^' && r.priority === 2 && r.action.type === 'allow')).toBe(true);
    });

    it('records website exception with custom duration and reason in audit history', () => {
      const res = p2.saveWebsiteException('news.ycombinator.com', 20, 'Researching technical article');
      expect(res.domain).toBe('news.ycombinator.com');
      expect(res.reason).toBe('Researching technical article');

      const history = p2.getProtectionHistory({ eventType: 'exception_created' });
      expect(history.length).toBeGreaterThanOrEqual(1);
      expect(history[0]!.targetName).toBe('news.ycombinator.com');
      expect(history[0]!.ruleReason).toBe('Researching technical article');
    });

    it('serves active DNR rules and active profile over local loopback bridge', async () => {
      const token = p2.getPairingToken();

      // Configure website rule and active profile
      p2.saveWebsiteRule({ domain: 'distraction.com', category: 'distracting', action: 'block' });
      const prof = p2.saveProtectionProfile({ name: 'Shield Test', mode: 'block-websites', enabled: true });
      p2.setProtectionEnabled(prof.id, true);
      storage!.raw.prepare("INSERT INTO focus_sessions(id,task_title,started_at,planned_minutes,status) VALUES('focus-active','Focused work',?,25,'running')")
        .run(new Date().toISOString());

      const res = await fetch(`http://127.0.0.1:${TEST_PORT}/api/rules`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(res.status).toBe(200);
      const data = await res.json() as { blockedDomains: string[]; dnrRules: unknown[]; activeProfile: { name: string } };

      expect(data.blockedDomains).toContain('distraction.com');
      expect(data.activeProfile?.name).toBe('Shield Test');
      expect(data.dnrRules.length).toBeGreaterThanOrEqual(1);
    });

    it('lifts website blocking as soon as the focus session ends', () => {
      p2.saveWebsiteRule({ domain: 'focus-only.example', category: 'distracting', action: 'block' });
      const profile = p2.saveProtectionProfile({ name: 'Focus only block', mode: 'block-websites', enabled: true });
      p2.setProtectionEnabled(profile.id, true);
      storage!.raw.prepare("INSERT INTO focus_sessions(id,task_title,started_at,planned_minutes,status) VALUES('focus-to-end','Focused work',?,25,'running')")
        .run(new Date().toISOString());

      expect(p2.getBrowserRules().blockedDomains).toContain('focus-only.example');
      storage!.raw.prepare("UPDATE focus_sessions SET status='completed', ended_at=? WHERE id='focus-to-end'")
        .run(new Date().toISOString());

      const afterEnd = p2.getBrowserRules();
      expect(afterEnd.blockedDomains).not.toContain('focus-only.example');
      expect(afterEnd.dnrRules).toHaveLength(0);
    });

    it('pushes the updated rules to an open extension stream when focus ends', async () => {
      p2.saveWebsiteRule({ domain: 'live-update.example', category: 'distracting', action: 'block' });
      const profile = p2.saveProtectionProfile({ name: 'Live updates', mode: 'block-websites', enabled: true });
      p2.setProtectionEnabled(profile.id, true);
      storage!.raw.prepare("INSERT INTO focus_sessions(id,task_title,started_at,planned_minutes,status) VALUES('focus-stream','Focused work',?,25,'running')")
        .run(new Date().toISOString());

      const response = await fetch(`http://127.0.0.1:${TEST_PORT}/api/rules/stream`, {
        headers: { Authorization: `Bearer ${p2.getPairingToken()}` }
      });
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      const initial = decoder.decode((await reader.read()).value);
      expect(initial).toContain('live-update.example');

      storage!.raw.prepare("UPDATE focus_sessions SET status='completed', ended_at=? WHERE id='focus-stream'")
        .run(new Date().toISOString());
      bridge.notifyRulesChanged();

      const update = decoder.decode((await reader.read()).value);
      expect(update).toContain('data:');
      expect(update).toContain('"blockedDomains":[]');
      expect(update).toContain('"dnrRules":[]');
      await reader.cancel();
    });
  });

  describe('User Overrides, Break Overrides & Pause/Resume', () => {
    it('requires explicit acknowledgement for Emergency Override and suspends protection', () => {
      expect(() => {
        p2.emergencyOverride('Need access', false, 30);
      }).toThrow(/Emergency override requires explicit acknowledgement/i);

      const result = p2.emergencyOverride('Urgent client call', true, 30);
      expect(result.isOverridden).toBe(true);

      const state = p2.getProtectionState();
      expect(state.isOverridden).toBe(true);
      // While overridden, DNR block rules are empty
      expect(state.dnrRules.length).toBe(0);

      // Audit log records override
      const history = p2.getProtectionHistory({ eventType: 'override_emergency' });
      expect(history.length).toBe(1);
      expect(history[0]!.ruleReason).toBe('Urgent client call');
    });

    it('enforces a five-second reasoned override delay only for opted-in Strict protection', async () => {
      const strict = p2.saveProtectionProfile({
        name: 'Strict delay', mode: 'strict', enabled: true,
        strictModeEnabled: true, strictModeAcknowledged: true
      });
      p2.setProtectionEnabled(strict.id, true);
      vi.useFakeTimers();
      try {
        const completed = vi.fn();
        const pending = p2.requestEmergencyOverride('Need urgent access', true, 10).then(result => { completed(); return result; });
        await vi.advanceTimersByTimeAsync(4999);
        expect(completed).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        const result = await pending;
        expect(completed).toHaveBeenCalledOnce();
        expect(result.isOverridden).toBe(true);
        expect(result.reason).toBe('Need urgent access');
      } finally {
        vi.useRealTimers();
      }
    });

    it('pauses and resumes protection cleanly via API', async () => {
      const token = p2.getPairingToken();
      const prof = p2.saveProtectionProfile({ name: 'Pause Test', mode: 'block-websites', enabled: true });
      p2.setProtectionEnabled(prof.id, true);

      // Pause via bridge
      const pauseRes = await fetch(`http://127.0.0.1:${TEST_PORT}/api/protection/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ minutes: 15, reason: 'Quick coffee chat' })
      });
      expect(pauseRes.status).toBe(200);

      let state = p2.getProtectionState();
      expect(state.isPaused).toBe(true);
      expect(state.dnrRules.length).toBe(0);

      // Resume via bridge
      const resumeRes = await fetch(`http://127.0.0.1:${TEST_PORT}/api/protection/resume`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(resumeRes.status).toBe(200);

      state = p2.getProtectionState();
      expect(state.isPaused).toBe(false);
    });

    it('relaxes rules when break override is enabled during an active break session', () => {
      const profile = p2.saveProtectionProfile({
        name: 'Break Shield',
        mode: 'strict',
        strictModeEnabled: true,
        strictModeAcknowledged: true,
        breakOverrideEnabled: true,
        enabled: true
      });
      p2.setProtectionEnabled(profile.id, true);

      p2.saveProtectionRule({
        profileId: profile.id,
        entityType: 'application',
        pattern: 'discord.exe',
        action: 'block'
      });

      // Without break: discord.exe is blocked under strict mode
      const resultBefore = p2.evaluateAppEnforcement('discord.exe');
      expect(resultBefore.action).toBe('prompt');
      expect(resultBefore.allowed).toBe(true);

      // Insert active break session
      storage!.raw.prepare(`
        INSERT INTO break_sessions(id, kind, planned_minutes, started_at, status)
        VALUES('break-1', 'short', 5, ?, 'running')
      `).run(new Date().toISOString());

      // With active break: break override allows the app
      const resultDuringBreak = p2.evaluateAppEnforcement('discord.exe');
      expect(resultDuringBreak.allowed).toBe(true);
      expect(resultDuringBreak.action).toBe('allow');
      expect(resultDuringBreak.ruleApplied).toBe('break_override');
    });
  });

  describe('Safe Application Handling & System Exemptions', () => {
    it('hard-exempts operating system and developer processes from blocking', () => {
      const exempt = [
        'explorer.exe',
        'taskmgr.exe',
        'powershell.exe',
        'code.exe',
        'devenv.exe',
        'cmd.exe',
        'node.exe',
        'caught-you-slacking.exe'
      ];

      for (const app of exempt) {
        expect(isSystemExemptApp(app)).toBe(true);
        const evalRes = evaluateAppProtection({
          appName: app,
          profile: { id: 'p', name: 'Strict', mode: 'strict', enabled: 1, strict_mode_enabled: 1, strict_mode_acknowledged_at: 'now', created_at: '', updated_at: '' },
          rules: [{ id: 'r', profile_id: 'p', entity_type: 'application', pattern: app, action: 'block', created_at: '' }]
        });
        expect(evalRes.allowed).toBe(true);
        expect(evalRes.action).toBe('allow');
        expect(evalRes.ruleApplied).toBe('system_exempt');
      }
    });

    it('fails safe when process identity cannot be verified', () => {
      const evalRes = evaluateAppProtection({
        appName: 'unknown_suspicious.exe',
        profile: { id: 'p', name: 'Strict', mode: 'strict', enabled: 1, strict_mode_enabled: 1, strict_mode_acknowledged_at: 'now', created_at: '', updated_at: '' },
        rules: [{ id: 'r', profile_id: 'p', entity_type: 'application', pattern: 'unknown_suspicious.exe', action: 'block', created_at: '' }],
        isProcessVerified: false // Cannot verify process identity
      });

      // Must fail safe (never kill or block unverified processes destructively)
      expect(evalRes.allowed).toBe(true);
      expect(evalRes.action).toBe('verification_failed');
      expect(evalRes.safeHandlingNotice).toContain('never terminated');
    });

    it('presents a confirmation prompt instead of closing an app with unsaved work', () => {
      const evalRes = evaluateAppProtection({
        appName: 'photoshop.exe',
        profile: { id: 'p', name: 'Strict', mode: 'strict', enabled: 1, strict_mode_enabled: 1, strict_mode_acknowledged_at: 'now', created_at: '', updated_at: '' },
        rules: [{ id: 'r', profile_id: 'p', entity_type: 'application', pattern: 'photoshop.exe', action: 'block', created_at: '' }],
        isProcessVerified: true,
        hasUnsavedWork: true // User has unsaved edits
      });

      // Never force-kill unsaved work: shows prompt
      expect(evalRes.action).toBe('prompt');
      expect(evalRes.allowed).toBe(true);
      expect(evalRes.safeHandlingNotice).toContain('application stays open');
    });

    it('defaults to non-destructive warning reminder when not in Strict Mode', () => {
      const profile = p2.saveProtectionProfile({
        name: 'Gentle Focus',
        mode: 'warn',
        enabled: true
      });
      p2.setProtectionEnabled(profile.id, true);

      p2.saveProtectionRule({
        profileId: profile.id,
        entityType: 'application',
        pattern: 'steam.exe',
        action: 'warn'
      });

      const res = p2.evaluateAppEnforcement('steam.exe');
      expect(res.allowed).toBe(true);
      expect(res.action).toBe('warn');
      expect(res.reason).toContain('Non-destructive reminder');
    });

    it('routes strict app rules through a reminder and never closes or hides the foreground app', () => {
      storage!.raw.prepare("UPDATE user_profile SET timezone='UTC', quiet_start_time='22:00', quiet_end_time='07:00'").run();
      const profile = p2.saveProtectionProfile({ name: 'App prompt', mode: 'strict', strictModeEnabled: true, strictModeAcknowledged: true, enabled: true });
      p2.setProtectionEnabled(profile.id, true);
      p2.saveProtectionRule({ profileId: profile.id, entityType: 'application', pattern: 'game.exe', action: 'block' });

      const focus = new FocusService(storage!, () => {});
      focus.start({ taskTitle: 'Write report', plannedMinutes: 25 });
      const reminders: string[] = [];
      const activity = new ActivityService(storage!, settings, focus, (_app, message) => reminders.push(message), () => {}, () => {});
      activity.setProtectionEvaluator((appName, title) => p2.evaluateAppEnforcement(appName, title, true));
      activity.sample({ type: 'sample', timestamp: new Date().toISOString(), processName: 'game.exe', windowTitle: 'Game', idleSeconds: 0 });

      expect(reminders).toHaveLength(1);
      expect(reminders[0]).toContain('The app stays open');
      const history = p2.getProtectionHistory({ limit: 10 });
      expect(history.some(item => item.targetName === 'game.exe' && item.actionTaken === 'prompted')).toBe(true);
      activity.flush();
    });
  });

  describe('Profile & Workspace/Focus Session Interactions', () => {
    it('activates workspace-specific profile when linked workspace run is active', () => {
      const presetId = 'workspace-code-123';
      storage!.raw.prepare(`
        INSERT INTO workspace_presets(id, name, config_json, updated_at)
        VALUES(?, 'Coding Workspace', '{}', ?)
      `).run(presetId, new Date().toISOString());

      const wsProfile = p2.saveProtectionProfile({
        name: 'Code Protection Profile',
        mode: 'block-websites',
        workspaceId: presetId,
        enabled: true
      });
      p2.setProtectionEnabled(wsProfile.id, true);

      // Start focus session linked to workspace run
      const runId = 'run-code-999';
      storage!.raw.prepare(`
        INSERT INTO workspace_runs(id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at)
        VALUES(?, ?, 'Coding Workspace', 'Fix Bug', 50, 'running', '[]', ?)
      `).run(runId, presetId, new Date().toISOString());

      storage!.raw.prepare(`
        INSERT INTO focus_sessions(id, task_title, started_at, planned_minutes, status, workspace_run_id)
        VALUES('focus-ws-1', 'Fix Bug', ?, 50, 'running', ?)
      `).run(new Date().toISOString(), runId);

      const state = p2.getProtectionState();
      expect(state.activeProfile?.id).toBe(wsProfile.id);
      expect(state.activeProfile?.workspace_id).toBe(presetId);
    });

    it('gives precedence to focus-session-only profile when session is active', () => {
      const globalProfile = p2.saveProtectionProfile({
        name: 'Global Default',
        mode: 'warn',
        enabled: true
      });
      p2.setProtectionEnabled(globalProfile.id, true);

      const focusOnlyProfile = p2.saveProtectionProfile({
        name: 'Deep Focus Exclusive',
        mode: 'block-websites',
        focusSessionOnly: true,
        enabled: true
      });
      p2.setProtectionEnabled(focusOnlyProfile.id, true);

      // No focus session running: global profile is active
      let state = p2.getProtectionState();
      expect(state.activeProfile?.id).toBe(globalProfile.id);

      // Start a focus session
      storage!.raw.prepare(`
        INSERT INTO focus_sessions(id, task_title, started_at, planned_minutes, status)
        VALUES('focus-session-exclusive', 'Write Paper', ?, 50, 'running')
      `).run(new Date().toISOString());

      // Focus session running: focus-session-only profile takes precedence
      state = p2.getProtectionState();
      expect(state.activeProfile?.id).toBe(focusOnlyProfile.id);
    });
  });

  describe('Protection Audit History & Transparency', () => {
    it('records every block, warn, override, pause, and expiry in queryable audit history', () => {
      const profile = p2.saveProtectionProfile({
        name: 'Audit Profile',
        mode: 'strict',
        strictModeEnabled: true,
        strictModeAcknowledged: true,
        enabled: true
      });
      p2.setProtectionEnabled(profile.id, true);

      p2.saveProtectionRule({
        profileId: profile.id,
        entityType: 'application',
        pattern: 'game.exe',
        action: 'block',
        reason: 'Gaming restricted during workday'
      });

      // 1. Evaluate app enforcement -> logs a reminder, because apps are never terminated
      p2.evaluateAppEnforcement('game.exe', 'Game Window');

      // 2. Pause protection -> logs pause event
      p2.pauseProtection(10, 'Standup meeting');

      // 3. Resume protection -> logs resume event
      p2.resumeProtection();

      // 4. Emergency override -> logs override event
      p2.emergencyOverride('Critical server incident', true, 15);

      const history = p2.getProtectionHistory({ limit: 50 });
      expect(history.length).toBeGreaterThanOrEqual(4);

      expect(history.some(h => h.eventType === 'warn' && h.actionTaken === 'prompted' && h.targetName === 'game.exe')).toBe(true);
      expect(history.some(h => h.eventType === 'pause')).toBe(true);
      expect(history.some(h => h.eventType === 'resume')).toBe(true);
      expect(history.some(h => h.eventType === 'override_emergency')).toBe(true);

      // Explanations are preserved and visible
      const blockEvent = history.find(h => h.targetName === 'game.exe');
      expect(blockEvent?.ruleReason).toContain('Strict Mode');
    });
  });
});
