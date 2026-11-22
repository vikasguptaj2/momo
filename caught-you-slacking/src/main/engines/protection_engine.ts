/**
 * Pure engine for P2.23 Advanced Focus Protection.
 * Handles DNR (Declarative Net Request) rule compilation, scheduled window calculation,
 * app enforcement evaluation, system process exemption, and auto-expiry logic.
 * Zero side-effects, 100% testable.
 */

import type {
  ProtectionScheduleWindow,
  DnrRule,
  AppEnforcementResult,
  ProtectionProfileRecord,
  ProtectionRuleRecord
} from '../../shared/types.js';

// Critical OS binaries, shell hosts, and essential developer tools that must NEVER be terminated or blocked.
export const SYSTEM_EXEMPT_APPS = new Set<string>([
  'explorer.exe',
  'taskmgr.exe',
  'system',
  'registry',
  'electron.exe',
  'cmd.exe',
  'powershell.exe',
  'pwsh.exe',
  'conhost.exe',
  'code.exe',
  'devenv.exe',
  'cys.exe',
  'caught-you-slacking.exe',
  'git.exe',
  'node.exe',
  'runtimebroker.exe',
  'csrss.exe',
  'lsass.exe',
  'services.exe',
  'smss.exe',
  'wininit.exe',
  'winlogon.exe',
  'dwm.exe',
  'svchost.exe',
  'searchhost.exe',
  'startmenuexperiencehost.exe',
  'shellexperiencehost.exe'
]);

/**
 * Checks whether an application executable is a system-exempt or core OS process.
 */
export function isSystemExemptApp(appName: string): boolean {
  if (!appName || typeof appName !== 'string') return true;
  const clean = appName.trim().toLowerCase().replace(/^.*[/\\]/, '');
  return SYSTEM_EXEMPT_APPS.has(clean) || SYSTEM_EXEMPT_APPS.has(`${clean}.exe`);
}

/**
 * Evaluates application enforcement against active protection settings.
 * Default behavior remains non-destructive warnings.
 * Strict mode requires explicit opt-in and acknowledgement.
 * Even in strict mode, processes are NEVER terminated automatically if they cannot be verified
 * or might contain unsaved work; launch prevention and blocking prompts are used instead.
 */
export function evaluateAppProtection(params: {
  appName: string;
  profile: ProtectionProfileRecord | null;
  rules: ProtectionRuleRecord[];
  isProcessVerified?: boolean;
  hasUnsavedWork?: boolean;
  isPaused?: boolean;
  isOverridden?: boolean;
  isBreakActive?: boolean;
}): AppEnforcementResult {
  const {
    appName,
    profile,
    rules,
    isProcessVerified = true,
    hasUnsavedWork = false,
    isPaused = false,
    isOverridden = false,
    isBreakActive = false
  } = params;

  const normalizedApp = appName.trim().toLowerCase().replace(/^.*[/\\]/, '');

  // 1. System/critical apps are always exempt
  if (isSystemExemptApp(normalizedApp)) {
    return {
      appName,
      allowed: true,
      action: 'allow',
      reason: 'Application is a protected system or developer process exempt from blocking.',
      ruleApplied: 'system_exempt'
    };
  }

  // 2. Emergency Override takes absolute precedence
  if (isOverridden) {
    return {
      appName,
      allowed: true,
      action: 'allow',
      reason: 'Protection is currently suspended via Emergency Override.',
      ruleApplied: 'emergency_override'
    };
  }

  // 3. Paused protection allows activity
  if (isPaused) {
    return {
      appName,
      allowed: true,
      action: 'allow',
      reason: 'Focus protection is temporarily paused by user request.',
      ruleApplied: 'protection_paused'
    };
  }

  // 4. No active profile
  if (!profile || !profile.enabled) {
    return {
      appName,
      allowed: true,
      action: 'allow',
      reason: 'No focus protection profile is currently active.',
      ruleApplied: 'no_active_profile'
    };
  }

  // 5. Fail-safe: if process identity cannot be verified, do NOT terminate
  if (!isProcessVerified) {
    return {
      appName,
      allowed: true,
      action: 'verification_failed',
      reason: 'Process identity could not be verified securely. Failing safe to avoid data loss.',
      ruleApplied: 'fail_safe_verification',
      safeHandlingNotice: 'Unverified processes are never terminated or blocked.'
    };
  }

  // 6. Check explicit allowlist rules for this profile
  const allowRule = rules.find(
    r => r.entity_type === 'application' &&
      r.action === 'allow' &&
      r.pattern.trim().toLowerCase() === normalizedApp
  );
  if (allowRule) {
    return {
      appName,
      allowed: true,
      action: 'allow',
      reason: `Application "${appName}" is explicitly allowed in profile "${profile.name}".`,
      ruleApplied: allowRule.id
    };
  }

  // 7. Check blocklist / warning rules for this profile
  const blockRule = rules.find(
    r => r.entity_type === 'application' &&
      (r.action === 'block' || r.action === 'warn') &&
      r.pattern.trim().toLowerCase() === normalizedApp
  );

  if (!blockRule) {
    return {
      appName,
      allowed: true,
      action: 'allow',
      reason: 'No matching application restriction rule in active profile.',
      ruleApplied: 'none'
    };
  }

  // If break is active and break override is enabled on profile, relax warning
  if (isBreakActive && profile.break_override_enabled) {
    return {
      appName,
      allowed: true,
      action: 'allow',
      reason: 'Application allowed during active break session via Break Override.',
      ruleApplied: 'break_override'
    };
  }

  // 8. Determine action based on profile mode and strict mode opt-in
  const isStrict = Boolean(profile.strict_mode_enabled && profile.strict_mode_acknowledged_at);

  if (isStrict && blockRule.action === 'block') {
    // Safety guardrail: Never force-kill an app with unsaved work!
    if (hasUnsavedWork) {
      return {
        appName,
        allowed: false,
        action: 'prompt',
        reason: `Application "${appName}" is restricted under Strict Mode, but contains unsaved work. Showing confirmation prompt instead of closing.`,
        ruleApplied: blockRule.id,
        safeHandlingNotice: 'Protected from termination to prevent data loss.'
      };
    }

    return {
      appName,
      allowed: false,
      action: 'block',
      reason: `Application "${appName}" blocked under Strict Mode in profile "${profile.name}".`,
      ruleApplied: blockRule.id,
      safeHandlingNotice: 'Non-destructive launch prevention applied.'
    };
  }

  // Default non-destructive behavior: Warn
  return {
    appName,
    allowed: true,
    action: 'warn',
    reason: `Application "${appName}" matches rule "${blockRule.pattern}" in profile "${profile.name}". Non-destructive reminder raised.`,
    ruleApplied: blockRule.id
  };
}

/**
 * Compiles website rules, allowlists, exceptions, and profile settings into
 * standard Chrome/Edge Manifest V3 Declarative Net Request (DNR) rules.
 */
export function generateDnrRules(params: {
  blockedDomains: string[];
  allowedDomains?: string[];
  exceptions?: Array<{ domain: string; expiresAt: string }>;
  profileName?: string;
  reason?: string;
  isPaused?: boolean;
  isOverridden?: boolean;
}): DnrRule[] {
  const {
    blockedDomains,
    allowedDomains = [],
    exceptions = [],
    profileName = 'Focus Protection',
    reason = 'Distracting website restricted during focus.',
    isPaused = false,
    isOverridden = false
  } = params;

  // If paused or overridden, no block rules are produced
  if (isPaused || isOverridden) {
    return [];
  }

  const dnrRules: DnrRule[] = [];
  let ruleId = 1;

  // Filter out any domains that have active exceptions or are in allowedDomains
  const activeExceptionDomains = new Set(
    exceptions.map(e => e.domain.trim().toLowerCase())
  );
  const allowSet = new Set(allowedDomains.map(d => d.trim().toLowerCase()));

  // 1. Allow rules (Priority 2) for explicit exceptions
  for (const domain of allowedDomains) {
    if (!domain) continue;
    dnrRules.push({
      id: ruleId++,
      priority: 2,
      action: { type: 'allow' },
      condition: {
        urlFilter: `||${domain}^`,
        resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest']
      }
    });
  }

  // 2. Block rules (Priority 1) for restricted domains
  for (const rawDomain of blockedDomains) {
    const domain = rawDomain.trim().toLowerCase();
    if (!domain) continue;
    if (allowSet.has(domain) || activeExceptionDomains.has(domain)) {
      continue;
    }

    const redirectPath = `/blocked.html?domain=${encodeURIComponent(domain)}&profile=${encodeURIComponent(profileName)}&reason=${encodeURIComponent(reason)}`;

    dnrRules.push({
      id: ruleId++,
      priority: 1,
      action: {
        type: 'redirect',
        redirect: {
          extensionPath: redirectPath
        }
      },
      condition: {
        urlFilter: `||${domain}^`,
        resourceTypes: ['main_frame']
      }
    });
  }

  return dnrRules;
}

/**
 * Checks if the current local time falls within any scheduled quiet/protection window.
 */
export function isScheduledWindowActive(
  windows: ProtectionScheduleWindow[],
  now: Date = new Date()
): { isActive: boolean; activeWindow?: ProtectionScheduleWindow } {
  if (!Array.isArray(windows) || windows.length === 0) {
    return { isActive: false };
  }

  const currentDay = now.getDay();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  for (const w of windows) {
    if (w.enabled === false) continue;
    if (!w.daysOfWeek.includes(currentDay)) continue;

    const [startH, startM] = w.startTime.split(':').map(Number);
    const [endH, endM] = w.endTime.split(':').map(Number);
    if (startH === undefined || startM === undefined || endH === undefined || endM === undefined) continue;

    const startMinutes = startH * 60 + startM;
    const endMinutes = endH * 60 + endM;

    if (startMinutes <= endMinutes) {
      if (currentMinutes >= startMinutes && currentMinutes < endMinutes) {
        return { isActive: true, activeWindow: w };
      }
    } else {
      // Crosses midnight (e.g. 22:00 to 06:00)
      if (currentMinutes >= startMinutes || currentMinutes < endMinutes) {
        return { isActive: true, activeWindow: w };
      }
    }
  }

  return { isActive: false };
}

/**
 * Calculates the next upcoming scheduled activation time for a profile with schedule windows.
 */
export function calculateNextProtectionSchedule(
  windows: ProtectionScheduleWindow[],
  fromDate: Date = new Date()
): Date | null {
  if (!Array.isArray(windows) || windows.length === 0) return null;

  let earliest: Date | null = null;

  for (let dayOffset = 0; dayOffset < 8; dayOffset++) {
    const candidateDay = new Date(fromDate.getTime() + dayOffset * 86400000);
    const dayOfWeek = candidateDay.getDay();

    for (const w of windows) {
      if (w.enabled === false) continue;
      if (!w.daysOfWeek.includes(dayOfWeek)) continue;

      const [startH, startM] = w.startTime.split(':').map(Number);
      if (startH === undefined || startM === undefined) continue;

      const windowStart = new Date(candidateDay);
      windowStart.setHours(startH, startM, 0, 0);

      if (windowStart.getTime() > fromDate.getTime()) {
        if (!earliest || windowStart.getTime() < earliest.getTime()) {
          earliest = windowStart;
        }
      }
    }
  }

  return earliest;
}

/**
 * Evaluates whether an active auto-expiry or pause timestamp has expired.
 */
export function isTimestampExpired(isoTimestamp: string | null | undefined, now: Date = new Date()): boolean {
  if (!isoTimestamp) return false;
  const target = new Date(isoTimestamp).getTime();
  if (Number.isNaN(target)) return true;
  return now.getTime() >= target;
}
