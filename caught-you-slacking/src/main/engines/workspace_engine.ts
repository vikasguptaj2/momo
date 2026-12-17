import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { access, stat } from 'node:fs/promises';
import { extname, isAbsolute, win32 } from 'node:path';
import os from 'node:os';
import type {
  WorkspaceConfig,
  P2WorkspaceAppInput,
  WorkspaceDependencyReport,
  WorkspaceDependencyItem,
  WorkspaceAppLaunchResult,
  WorkspaceExportPackage,
  WorkspaceImportResult,
  WorkspaceStateSnapshot,
  WorkspaceRestoreRequest,
  WorkspaceRestoreResult,
  WorkspaceAnalyticsSummary,
  WorkspaceDisplayLayout,
  AppRule
} from '../../shared/types.js';
import { workspaceExportPackageSchema } from '../../shared/validation.js';

export interface AppLaunchSpec {
  id: string;
  label: string;
  executablePath: string;
  arguments: string[];
  workingDirectory: string;
  env?: Record<string, string>;
  launchOrder: number;
  delaySeconds: number;
  required: boolean;
  healthCheck: 'process_spawn' | 'file_exists' | 'http_ping' | 'none';
  healthCheckTarget?: string;
  targetDisplayIndex?: number;
  dependsOn?: string[];
  waitForProcessTimeoutSeconds?: number;
}

const DANGEROUS_ENV_VARS = new Set([
  'NODE_OPTIONS',
  'PATH',
  'COMSPEC',
  'ELECTRON_RUN_AS_NODE',
  'NODE_PATH',
  'NODE_EXTRA_CA_CERTS',
  'DOTNET_STARTUP_HOOKS',
  'LD_PRELOAD',
  'DYLD_INSERT_LIBRARIES',
  'PYTHONPATH',
  'PERL5OPT',
  'RUBYOPT',
  'BASH_ENV',
  'ENV',
  'IFS',
  'SHELLOPTS'
]);

export const WINDOWS_STATE_RESTORE_LIMITATION =
  'Application restoration relaunches user-selected executables with their configured paths, arguments, and working directories. Because Windows applications manage their own internal session state, window geometries, and tab restorations independently, internal document contents, unsaved edits, and arbitrary window coordinates cannot be externally forced without app-specific plugin support. Display bounds are recorded for reference.';

/**
 * Sanitizes and validates user-specified environment variables, stripping hazardous injection vectors.
 */
export function sanitizeEnvVars(envVars?: Record<string, string>): Record<string, string> {
  if (!envVars || typeof envVars !== 'object') return {};
  const clean: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(envVars)) {
    const key = rawKey.trim();
    if (!key || DANGEROUS_ENV_VARS.has(key.toUpperCase())) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (typeof rawValue !== 'string') continue;
    // Strip null bytes and control characters
    clean[key] = rawValue.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').slice(0, 2048);
  }
  return clean;
}

export function isValidUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export const ALLOWED_VARIABLE_NAMES = new Set([
  'projectDir',
  'date',
  'time',
  'workspaceName',
  'userHome',
  'workingDirectory'
]);

export interface VariableContext {
  projectDir?: string;
  date?: string;
  time?: string;
  workspaceName?: string;
  userHome?: string;
  workingDirectory?: string;
  customVariables?: Record<string, string>;
}

/**
 * Validates and safely interpolates workspace variables (${projectDir}, ${date}, etc.)
 * Strictly prohibits any shell expansion, command substitutions, or dangerous metacharacters.
 */
export function validateAndInterpolateVariables(text: string, context: VariableContext = {}): string {
  if (!text || typeof text !== 'string') return '';

  const now = new Date();
  const dateStr = context.date || now.toISOString().slice(0, 10);
  const timeStr = context.time || now.toTimeString().slice(0, 5);
  const homeDir = context.userHome || os.homedir();

  const values: Record<string, string> = {
    projectDir: context.projectDir || '',
    date: dateStr,
    time: timeStr,
    workspaceName: context.workspaceName || '',
    userHome: homeDir,
    workingDirectory: context.workingDirectory || '',
    ...(context.customVariables || {})
  };

  const FORBIDDEN_SHELL_PATTERNS = [
    /\$\([^)]*\)/,      // $(cmd)
    /`[^`]*`/,          // `cmd`
    /[;&|><\\]/,        // shell operators ; & | > < \
  ];

  return text.replace(/\$\{([^}]+)\}/g, (_match, rawVarName) => {
    const trimmed = String(rawVarName).trim();

    // Check for dangerous shell metacharacters
    for (const pat of FORBIDDEN_SHELL_PATTERNS) {
      if (pat.test(trimmed)) {
        throw new Error(`Shell expansion and command chaining are strictly prohibited in workspace variable "${trimmed}".`);
      }
    }

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
      throw new Error(`Invalid variable syntax "${trimmed}". Variable names must be alphanumeric identifiers.`);
    }

    if (!(trimmed in values) && !ALLOWED_VARIABLE_NAMES.has(trimmed)) {
      throw new Error(`Unknown variable "${trimmed}". Allowed built-in variables are \${projectDir}, \${date}, \${time}, \${workspaceName}, \${userHome}, \${workingDirectory}.`);
    }

    return values[trimmed] ?? '';
  });
}

/**
 * Detects cyclic dependencies in workspace app groups using depth-first search cycle tracking.
 */
export function detectDependencyCycles(specs: AppLaunchSpec[]): { hasCycle: boolean; cyclePath?: string[] } {
  const specMap = new Map<string, AppLaunchSpec>();
  for (const s of specs) {
    specMap.set(s.id, s);
    specMap.set(s.label, s);
  }

  const adj = new Map<string, string[]>();
  for (const s of specs) {
    const deps = (s.dependsOn ?? [])
      .map(dep => specMap.get(dep)?.id ?? dep)
      .filter(depId => specMap.has(depId));
    adj.set(s.id, deps);
  }

  const visited = new Set<string>();
  const inStack = new Set<string>();
  const parentMap = new Map<string, string>();
  let cyclePath: string[] | undefined;

  function dfs(node: string): boolean {
    visited.add(node);
    inStack.add(node);

    for (const neighbor of adj.get(node) ?? []) {
      if (!visited.has(neighbor)) {
        parentMap.set(neighbor, node);
        if (dfs(neighbor)) return true;
      } else if (inStack.has(neighbor)) {
        // Cycle detected - reconstruct path
        const path = [neighbor];
        let curr = node;
        while (curr !== neighbor && curr) {
          path.push(curr);
          curr = parentMap.get(curr)!;
        }
        path.push(neighbor);
        path.reverse();
        cyclePath = path.map(id => specMap.get(id)?.label || id);
        return true;
      }
    }

    inStack.delete(node);
    return false;
  }

  for (const s of specs) {
    if (!visited.has(s.id)) {
      if (dfs(s.id)) {
        return { hasCycle: true, cyclePath };
      }
    }
  }

  return { hasCycle: false };
}

/**
 * Preflight checks all workspace dependencies, paths, executables and directories.
 */
export async function checkWorkspaceDependencies(
  config: WorkspaceConfig,
  apps: P2WorkspaceAppInput[] = [],
  options?: {
    fileChecker?: (path: string) => Promise<boolean>;
    dirChecker?: (path: string) => Promise<boolean>;
  }
): Promise<WorkspaceDependencyReport> {
  const isFile = options?.fileChecker ?? (async (p: string) => {
    if (!p || !isAbsolute(p)) return false;
    try {
      const s = await stat(p);
      return s.isFile() && extname(p).toLowerCase() === '.exe';
    } catch {
      return false;
    }
  });

  const isDir = options?.dirChecker ?? (async (p: string) => {
    if (!p || !isAbsolute(p)) return false;
    try {
      const s = await stat(p);
      return s.isDirectory();
    } catch {
      return false;
    }
  });

  const items: WorkspaceDependencyItem[] = [];
  const blockingIssues: string[] = [];

  // 1. Primary application (IDE / editor / tool) - Required
  if (config.idePath) {
    const exists = await isFile(config.idePath);
    items.push({
      id: 'ide',
      label: 'Primary application',
      target: config.idePath,
      type: 'executable',
      required: true,
      status: exists ? 'ready' : 'missing',
      message: exists ? 'Verified executable' : 'Executable file not found or not a valid .exe',
      suggestion: exists ? undefined : 'Verify the application path in Workspace Settings.'
    });
    if (!exists) blockingIssues.push(`Primary application (${config.idePath}) is missing.`);
  } else {
    items.push({
      id: 'ide',
      label: 'Primary application',
      target: 'Not configured',
      type: 'executable',
      required: true,
      status: 'missing',
      message: 'No primary executable selected',
      suggestion: 'Select an editor or primary application.'
    });
    blockingIssues.push('Primary application executable must be configured.');
  }

  // 2. Project folder - Required
  if (config.projectPath) {
    const exists = await isDir(config.projectPath);
    items.push({
      id: 'project',
      label: 'Project directory',
      target: config.projectPath,
      type: 'folder',
      required: true,
      status: exists ? 'ready' : 'missing',
      message: exists ? 'Project folder available' : 'Project directory does not exist',
      suggestion: exists ? undefined : 'Choose an existing project folder.'
    });
    if (!exists) blockingIssues.push(`Project folder (${config.projectPath}) does not exist.`);
  } else {
    items.push({
      id: 'project',
      label: 'Project directory',
      target: 'Not configured',
      type: 'folder',
      required: true,
      status: 'missing',
      message: 'No project folder selected',
      suggestion: 'Choose a project directory to open.'
    });
    blockingIssues.push('Project directory must be configured.');
  }

  // 3. Working directory - Optional
  if (config.workingDirectory) {
    const exists = await isDir(config.workingDirectory);
    items.push({
      id: 'workingDirectory',
      label: 'Working directory',
      target: config.workingDirectory,
      type: 'workingDirectory',
      required: false,
      status: exists ? 'ready' : 'missing',
      message: exists ? 'Working directory available' : 'Configured working directory does not exist',
      suggestion: exists ? undefined : 'Clear field or choose an existing directory.'
    });
  }

  // 4. Terminal - Optional
  if (config.terminalPath) {
    const exists = await isFile(config.terminalPath);
    items.push({
      id: 'terminal',
      label: 'Terminal application',
      target: config.terminalPath,
      type: 'executable',
      required: false,
      status: exists ? 'ready' : 'warning',
      message: exists ? 'Terminal executable verified' : 'Optional terminal executable not found',
      suggestion: exists ? undefined : 'Verify the terminal path or clear it to use system default.'
    });
  }

  // 5. Documentation URL - Optional
  if (config.docsUrl) {
    const valid = isValidUrl(config.docsUrl);
    items.push({
      id: 'docs',
      label: 'Documentation link',
      target: config.docsUrl,
      type: 'url',
      required: false,
      status: valid ? 'ready' : 'warning',
      message: valid ? 'Documentation link valid' : 'URL must be a valid HTTP/HTTPS web address',
      suggestion: valid ? undefined : 'Check the documentation URL format.'
    });
  }

  // 6. Browser shortcuts - Optional
  if (config.browserShortcuts?.length) {
    for (const sc of config.browserShortcuts) {
      const valid = isValidUrl(sc.url);
      items.push({
        id: `shortcut-${sc.id}`,
        label: `Shortcut: ${sc.label}`,
        target: sc.url,
        type: 'url',
        required: false,
        status: valid ? 'ready' : 'warning',
        message: valid ? 'Valid web link' : 'Invalid shortcut URL format'
      });
    }
  }

  // 7. Workspace Application Groups
  for (const app of apps) {
    if (app.enabled === false) continue;
    const exists = await isFile(app.executablePath);
    const isReq = Boolean(app.required);
    let cwdStatus: 'ready' | 'warning' = 'ready';
    if (app.workingDirectory) {
      const dirOk = await isDir(app.workingDirectory);
      if (!dirOk) cwdStatus = 'warning';
    }

    const itemStatus = !exists ? (isReq ? 'missing' : 'warning') : (cwdStatus === 'warning' ? 'warning' : 'ready');
    const msg = !exists
      ? (isReq ? `Required application "${app.label}" executable missing` : `Optional application "${app.label}" executable missing`)
      : (cwdStatus === 'warning' ? `Application working directory does not exist` : 'Executable verified');

    items.push({
      id: `app-${app.id ?? app.label}`,
      label: `App: ${app.label} (#${app.launchOrder ?? 0})`,
      target: app.executablePath,
      type: 'executable',
      required: isReq,
      status: itemStatus,
      message: msg,
      suggestion: !exists ? 'Verify path or mark application optional.' : undefined
    });

    if (!exists && isReq) {
      blockingIssues.push(`Required application "${app.label}" (${app.executablePath}) is missing.`);
    }
  }

  const missingRequiredCount = items.filter(i => i.required && i.status === 'missing').length;
  const missingOptionalCount = items.filter(i => !i.required && (i.status === 'missing' || i.status === 'warning')).length;

  return {
    ready: missingRequiredCount === 0,
    canLaunchWithWarnings: missingRequiredCount === 0 && missingOptionalCount > 0,
    items,
    missingRequiredCount,
    missingOptionalCount,
    blockingIssues
  };
}

/**
 * Spawns an executable with safety boundaries:
 * - Strictly shell: false
 * - Windows hide flag
 * - Timeout bound
 * - Health check verification
 */
export async function launchAppWithHealthCheck(
  spec: AppLaunchSpec,
  options?: {
    signal?: AbortSignal;
    timeoutMs?: number;
    spawner?: (executable: string, args: string[], spawnOptions: any) => Promise<{ pid?: number; exitCode?: number }>;
  }
): Promise<WorkspaceAppLaunchResult> {
  const start = Date.now();
  const timeoutMs = options?.timeoutMs ?? 10_000;

  if (options?.signal?.aborted) {
    return {
      id: spec.id,
      label: spec.label,
      executablePath: spec.executablePath,
      status: 'cancelled',
      required: spec.required,
      durationMs: 0,
      message: 'Launch cancelled by user.'
    };
  }

  // Optional delay before launching
  if (spec.delaySeconds > 0) {
    try {
      await sleepWithSignal(spec.delaySeconds * 1000, options?.signal);
    } catch {
      return {
        id: spec.id,
        label: spec.label,
        executablePath: spec.executablePath,
        status: 'cancelled',
        required: spec.required,
        durationMs: Date.now() - start,
        message: 'Launch cancelled during pre-launch delay.'
      };
    }
  }

  if (options?.signal?.aborted) {
    return {
      id: spec.id,
      label: spec.label,
      executablePath: spec.executablePath,
      status: 'cancelled',
      required: spec.required,
      durationMs: Date.now() - start,
      message: 'Launch cancelled by user.'
    };
  }

  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(CYS_|SUPABASE_|CLOUDINARY_|ELECTRON_)|(?:_TOKEN|_SECRET|_PASSWORD|_API_KEY)$/i.test(key)
  ));
  const cleanEnv = {
    ...inherited,
    ...sanitizeEnvVars(spec.env)
  };

  const spawner = options?.spawner ?? ((executable, args, spawnOpts) => {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error(`Launch timed out after ${timeoutMs}ms.`));
        }
      }, timeoutMs);

      try {
        const child = spawn(executable, args, {
          cwd: spawnOpts.cwd,
          env: spawnOpts.env,
          shell: false, // Mandatory security boundary: NEVER use shell: true
          windowsHide: false,
          detached: true,
          stdio: 'ignore'
        });

        child.once('error', err => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        });

        child.once('spawn', () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            const pid = child.pid;
            child.unref();
            resolve({ pid });
          }
        });
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    });
  });

  try {
    const spawnRes = await spawner(spec.executablePath, spec.arguments, {
      cwd: spec.workingDirectory || process.cwd(),
      env: cleanEnv
    });

    // Health check verification
    if (spec.healthCheck === 'http_ping' && spec.healthCheckTarget) {
      const pingOk = await verifyHttpPing(spec.healthCheckTarget, 3000);
      if (!pingOk) {
        throw new Error(`Health check failed: HTTP endpoint ${spec.healthCheckTarget} did not respond.`);
      }
    } else if (spec.healthCheck === 'file_exists' && spec.healthCheckTarget) {
      const fileOk = await verifyFileExists(spec.healthCheckTarget, 3000);
      if (!fileOk) {
        throw new Error(`Health check failed: Expected target file ${spec.healthCheckTarget} not found.`);
      }
    }

    return {
      id: spec.id,
      label: spec.label,
      executablePath: spec.executablePath,
      status: 'launched',
      required: spec.required,
      durationMs: Date.now() - start,
      pid: spawnRes.pid,
      message: 'Launch accepted successfully.'
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown launch error';
    return {
      id: spec.id,
      label: spec.label,
      executablePath: spec.executablePath,
      status: 'failed',
      required: spec.required,
      durationMs: Date.now() - start,
      message: errorMsg
    };
  }
}

/**
 * Dependency-aware workspace app group launch orchestrator:
 * - Detects dependency cycles before execution (A -> B -> A).
 * - Executes in topological stages: apps whose dependencies have succeeded run in parallel.
 * - Handles dependency failures gracefully (dependent apps skipped).
 * - Enforces process timeouts per application.
 * - Handles user cancellation and required application failure boundaries.
 */
export async function orchestrateWorkspaceLaunch(
  specs: AppLaunchSpec[],
  options?: {
    signal?: AbortSignal;
    onStep?: (result: WorkspaceAppLaunchResult) => void;
    spawner?: (executable: string, args: string[], spawnOptions: any) => Promise<{ pid?: number; exitCode?: number }>;
  }
): Promise<{
  allSuccess: boolean;
  hasRequiredFailure: boolean;
  results: WorkspaceAppLaunchResult[];
}> {
  // 1. Dependency cycle detection
  const cycleCheck = detectDependencyCycles(specs);
  if (cycleCheck.hasCycle) {
    const cycleStr = cycleCheck.cyclePath?.join(' -> ') || 'cycle detected';
    throw new Error(`Cyclic workspace app dependency detected: ${cycleStr}`);
  }

  const specMap = new Map<string, AppLaunchSpec>();
  for (const s of specs) {
    specMap.set(s.id, s);
    specMap.set(s.label, s);
  }

  const resultsMap = new Map<string, WorkspaceAppLaunchResult>();
  let hasRequiredFailure = false;

  const remaining = new Set(specs.map(s => s.id));
  const completedIds = new Set<string>();

  while (remaining.size > 0) {
    // Find all specs whose dependencies are already resolved
    const readySpecs: AppLaunchSpec[] = [];
    for (const id of remaining) {
      const spec = specMap.get(id)!;
      const deps = (spec.dependsOn ?? [])
        .map(dep => specMap.get(dep)?.id ?? dep)
        .filter(depId => specMap.has(depId));

      const allDepsMet = deps.every(d => completedIds.has(d));
      if (allDepsMet) {
        readySpecs.push(spec);
      }
    }

    if (readySpecs.length === 0) {
      // Unresolved dependencies (e.g. unknown external id)
      for (const id of remaining) {
        const spec = specMap.get(id)!;
        const res: WorkspaceAppLaunchResult = {
          id: spec.id,
          label: spec.label,
          executablePath: spec.executablePath,
          status: 'skipped',
          required: spec.required,
          durationMs: 0,
          message: 'Skipped due to unresolvable application dependency.'
        };
        resultsMap.set(spec.id, res);
        options?.onStep?.(res);
      }
      break;
    }

    // Sort ready specs by launchOrder
    readySpecs.sort((a, b) => a.launchOrder - b.launchOrder);

    // Group into parallel execution batches by launchOrder tier
    // Apps with the same launchOrder (or independent within the batch) execute in parallel!
    const tiers = new Map<number, AppLaunchSpec[]>();
    for (const spec of readySpecs) {
      const order = spec.launchOrder ?? 0;
      if (!tiers.has(order)) tiers.set(order, []);
      tiers.get(order)!.push(spec);
    }

    const sortedTierKeys = Array.from(tiers.keys()).sort((a, b) => a - b);

    for (const tierKey of sortedTierKeys) {
      const tierSpecs = tiers.get(tierKey)!;

      // Launch all specs in this tier concurrently
      await Promise.all(tierSpecs.map(async (spec) => {
        if (options?.signal?.aborted || hasRequiredFailure) {
          const skippedRes: WorkspaceAppLaunchResult = {
            id: spec.id,
            label: spec.label,
            executablePath: spec.executablePath,
            status: options?.signal?.aborted ? 'cancelled' : 'skipped',
            required: spec.required,
            durationMs: 0,
            message: options?.signal?.aborted ? 'Cancelled by user.' : 'Skipped due to preceding required application failure.'
          };
          resultsMap.set(spec.id, skippedRes);
          options?.onStep?.(skippedRes);
          return;
        }

        // Check if any prerequisite dependency failed
        const deps = (spec.dependsOn ?? []).map(dep => specMap.get(dep)?.id ?? dep);

        const failedDep = deps.find(d => resultsMap.get(d)?.status !== 'launched');
        if (failedDep) {
          if (spec.required) hasRequiredFailure = true;
          const depLabel = specMap.get(failedDep)?.label || failedDep;
          const depRes = resultsMap.get(failedDep);
          const reason = depRes?.status === 'failed' ? 'failed' : 'was skipped';
          const skippedRes: WorkspaceAppLaunchResult = {
            id: spec.id,
            label: spec.label,
            executablePath: spec.executablePath,
            status: 'skipped',
            required: spec.required,
            durationMs: 0,
            message: `Skipped because dependency "${depLabel}" ${reason}.`
          };
          resultsMap.set(spec.id, skippedRes);
          options?.onStep?.(skippedRes);
          return;
        }

        const timeoutMs = (spec.waitForProcessTimeoutSeconds && spec.waitForProcessTimeoutSeconds > 0)
          ? spec.waitForProcessTimeoutSeconds * 1000
          : 10_000;

        const res = await launchAppWithHealthCheck(spec, {
          signal: options?.signal,
          spawner: options?.spawner,
          timeoutMs
        });

        resultsMap.set(spec.id, res);
        options?.onStep?.(res);

        if (res.status === 'failed' && spec.required) {
          hasRequiredFailure = true;
        }
      }));
    }

    for (const spec of readySpecs) {
      remaining.delete(spec.id);
      completedIds.add(spec.id);
    }
  }

  const results = specs.map(s => resultsMap.get(s.id)!);
  const allSuccess = results.every(r => r && r.status === 'launched');
  return { allSuccess, hasRequiredFailure: hasRequiredFailure || results.some(r => r.required && r.status !== 'launched' && r.status !== 'cancelled'), results };
}

/**
 * Captures non-intrusive workspace runtime state metadata for safe user-confirmed restoration.
 * NEVER captures window content, keystrokes, or screenshots.
 */
export function captureWorkspaceStateSnapshot(
  runId: string,
  preset: WorkspaceConfig,
  apps: P2WorkspaceAppInput[] = [],
  displays: WorkspaceDisplayLayout[] = []
): WorkspaceStateSnapshot {
  const displayLayouts = displays.length ? displays : [
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, isPrimary: true, scaleFactor: 1 }
  ];

  const appSnapshots: WorkspaceStateSnapshot['apps'] = [];

  // Primary executable
  if (preset.idePath) {
    appSnapshots.push({
      appId: 'ide',
      label: preset.name || 'Primary application',
      executablePath: preset.idePath,
      processName: win32.basename(preset.idePath),
      arguments: preset.launchArgs ? preset.launchArgs.split(' ').filter(Boolean) : [preset.projectPath],
      workingDirectory: preset.workingDirectory || preset.projectPath,
      targetDisplayIndex: 0,
      required: true
    });
  }

  // App group items
  for (const app of apps) {
    if (app.enabled === false) continue;
    appSnapshots.push({
      appId: app.id,
      label: app.label,
      executablePath: app.executablePath,
      processName: win32.basename(app.executablePath),
      arguments: app.arguments ?? [],
      workingDirectory: app.workingDirectory,
      targetDisplayIndex: app.targetDisplayIndex ?? 0,
      required: Boolean(app.required)
    });
  }

  return {
    runId,
    presetId: preset.id ?? randomUUID(),
    presetName: preset.name,
    timestamp: new Date().toISOString(),
    displays: displayLayouts,
    apps: appSnapshots,
    limitations: [WINDOWS_STATE_RESTORE_LIMITATION]
  };
}

/**
 * Restores applications from a snapshot after explicit user confirmation.
 */
export async function restoreWorkspaceState(
  request: WorkspaceRestoreRequest,
  options?: {
    spawner?: (executable: string, args: string[], spawnOptions: any) => Promise<{ pid?: number; exitCode?: number }>;
  }
): Promise<WorkspaceRestoreResult> {
  if (!request.confirmRestore) {
    throw new Error('User confirmation is required before restoring workspace applications.');
  }

  const selectedSet = request.selectedAppIds ? new Set(request.selectedAppIds) : null;
  const targetApps = request.snapshot.apps.filter(app => !selectedSet || (app.appId && selectedSet.has(app.appId)));

  if (!targetApps.length) {
    return {
      restored: true,
      restoredCount: 0,
      failedCount: 0,
      results: [],
      recoveryActions: [],
      message: 'No applications were selected for restoration.'
    };
  }

  const specs: AppLaunchSpec[] = targetApps.map((app, idx) => ({
    id: app.appId ?? `restore-${idx}`,
    label: app.label,
    executablePath: app.executablePath,
    arguments: app.arguments,
    workingDirectory: app.workingDirectory ?? '',
    launchOrder: idx,
    delaySeconds: 0,
    required: false, // State restoration treats failures gracefully without halting rest
    healthCheck: 'process_spawn',
    targetDisplayIndex: app.targetDisplayIndex
  }));

  const { results } = await orchestrateWorkspaceLaunch(specs, { spawner: options?.spawner });
  const restoredCount = results.filter(r => r.status === 'launched').length;
  const failedCount = results.filter(r => r.status === 'failed').length;

  const recoveryActions: string[] = [];
  if (failedCount > 0) {
    recoveryActions.push('Retry failed applications');
    recoveryActions.push('Verify application paths in Workspace Settings');
    recoveryActions.push('Open applications manually');
  }

  return {
    restored: failedCount === 0,
    restoredCount,
    failedCount,
    results,
    recoveryActions,
    message: failedCount === 0
      ? `Successfully restored all ${restoredCount} application(s).`
      : `Restored ${restoredCount} application(s); ${failedCount} failed to launch.`
  };
}

/**
 * Exports a workspace profile with schema versioning and validation.
 * When `shareable: true` is chosen, secrets and absolute machine paths are stripped.
 */
export function exportWorkspaceProfile(
  preset: WorkspaceConfig,
  appRules: AppRule[] = [],
  workspaceApps: P2WorkspaceAppInput[] = [],
  websiteRules?: Array<{ domain: string; category: string; action: string }>,
  options?: { shareable?: boolean }
): WorkspaceExportPackage {
  const isShareable = Boolean(options?.shareable);

  // Strip secrets
  const cleanEnv: Record<string, string> = {};
  if (preset.envVars) {
    for (const [k, v] of Object.entries(preset.envVars)) {
      if (isShareable && /token|secret|key|password|auth|cred/i.test(k)) {
        continue;
      }
      cleanEnv[k] = v;
    }
  }

  const exportPreset = {
    ...preset,
    envVars: sanitizeEnvVars(cleanEnv)
  };

  let exportApps = [...workspaceApps];

  if (isShareable) {
    exportPreset.idePath = preset.idePath ? '${projectDir}/editor.exe' : '';
    exportPreset.projectPath = preset.projectPath ? '${projectDir}' : '';
    exportPreset.terminalPath = '';
    exportPreset.workingDirectory = '';
    exportPreset.resourcePath = '';
    exportPreset.launchArgs = '';
    exportPreset.variables = {};
    exportPreset.projectId = null;
    exportPreset.baseWorkspaceId = null;
    exportPreset.routineId = null;
    exportPreset.browserShortcuts = [];
    exportPreset.docsUrl = '';
    exportApps = workspaceApps.map(app => {
      return {
        ...app,
        executablePath: win32.basename(app.executablePath),
        arguments: [],
        healthCheckTarget: '',
        workingDirectory: ''
      };
    });
  }

  const pkg: WorkspaceExportPackage = {
    schemaVersion: 'cys.workspace.v2',
    exportedAt: new Date().toISOString(),
    preset: exportPreset,
    appRules: appRules.map(r => ({
      appName: r.appName,
      category: r.category,
      updatedAt: r.updatedAt || new Date().toISOString()
    })),
    workspaceApps: exportApps,
    websiteRules,
    shareable: isShareable
  };

  return workspaceExportPackageSchema.parse(pkg) as WorkspaceExportPackage;
}

/**
 * Imports a workspace profile with schema version validation, size checking,
 * path traversal protection, secret stripping, and machine paths review.
 */
export function importWorkspaceProfile(rawPackageOrJson: unknown): WorkspaceImportResult {
  // 1. Size limit enforcement (512 KB maximum)
  if (typeof rawPackageOrJson === 'string') {
    const byteLength = Buffer.byteLength(rawPackageOrJson, 'utf8');
    if (byteLength > 512 * 1024) {
      throw new Error(`Workspace import package exceeds maximum allowable size of 512 KB (received ${Math.round(byteLength / 1024)} KB).`);
    }
  }

  let parsedData: unknown = rawPackageOrJson;
  if (typeof rawPackageOrJson === 'string') {
    try {
      parsedData = JSON.parse(rawPackageOrJson);
    } catch {
      throw new Error('Invalid JSON format in workspace import package.');
    }
  }

  // 2. Strict schema parse
  const parsed = workspaceExportPackageSchema.parse(parsedData);

  // 3. Path traversal security check
  function checkPathTraversal(pathStr?: string, fieldName?: string) {
    if (!pathStr || typeof pathStr !== 'string') return;
    if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(pathStr) || pathStr.includes('..')) {
      throw new Error(`Path traversal sequence detected in workspace import (${fieldName || 'path'}: "${pathStr}"). Importing paths containing ".." is strictly prohibited.`);
    }
  }

  checkPathTraversal(parsed.preset.idePath, 'idePath');
  checkPathTraversal(parsed.preset.projectPath, 'projectPath');
  checkPathTraversal(parsed.preset.resourcePath, 'resourcePath');
  checkPathTraversal(parsed.preset.terminalPath, 'terminalPath');
  checkPathTraversal(parsed.preset.workingDirectory, 'workingDirectory');

  for (const app of parsed.workspaceApps) {
    checkPathTraversal(app.executablePath, `app "${app.label}" executablePath`);
    if (app.workingDirectory) {
      checkPathTraversal(app.workingDirectory, `app "${app.label}" workingDirectory`);
    }
  }

  // 4. Collect paths for review
  const pathsForReview: string[] = [];
  if (parsed.preset.resourcePath) pathsForReview.push(parsed.preset.resourcePath);
  if (parsed.preset.idePath && parsed.preset.idePath !== '${projectDir}/editor.exe') {
    pathsForReview.push(parsed.preset.idePath);
  }
  if (parsed.preset.projectPath && parsed.preset.projectPath !== '${projectDir}') {
    pathsForReview.push(parsed.preset.projectPath);
  }
  if (parsed.preset.terminalPath) {
    pathsForReview.push(parsed.preset.terminalPath);
  }
  if (parsed.preset.workingDirectory) {
    pathsForReview.push(parsed.preset.workingDirectory);
  }

  for (const app of parsed.workspaceApps) {
    if (app.executablePath) {
      pathsForReview.push(app.executablePath);
    }
    if (app.workingDirectory) {
      pathsForReview.push(app.workingDirectory);
    }
  }

  // 5. Strip secrets on import
  let secretsStrippedCount = 0;
  const cleanEnv: Record<string, string> = {};
  if (parsed.preset.envVars) {
    for (const [k, v] of Object.entries(parsed.preset.envVars)) {
      if (/token|secret|key|password|auth|cred/i.test(k)) {
        secretsStrippedCount++;
        continue;
      }
      cleanEnv[k] = v;
    }
  }

  // Generate completely fresh UUIDs for independence
  const newPresetId = randomUUID();
  const importedPreset: WorkspaceConfig = {
    ...parsed.preset,
    id: newPresetId,
    name: `${parsed.preset.name} (Imported)`,
    envVars: sanitizeEnvVars(cleanEnv)
  };

  const importedAppRules: AppRule[] = parsed.appRules.map(r => ({
    appName: r.appName,
    category: r.category,
    updatedAt: new Date().toISOString()
  }));

  const importedWorkspaceApps: P2WorkspaceAppInput[] = parsed.workspaceApps.map(app => ({
    ...app,
    id: randomUUID(),
    presetId: newPresetId
  }));

  const importedWebsiteRules = (parsed.websiteRules ?? []).map(w => ({
    domain: w.domain,
    category: w.category,
    action: w.action
  }));

  return {
    preset: importedPreset,
    appRules: importedAppRules,
    workspaceApps: importedWorkspaceApps,
    websiteRules: importedWebsiteRules,
    pathsForReview: Array.from(new Set(pathsForReview.filter(Boolean))),
    secretsStrippedCount
  };
}

/**
 * Calculates comprehensive analytics across workspace runs, retaining historical records even if presets change.
 */
export function calculateWorkspaceAnalytics(
  runs: Array<{
    preset_id: string | null;
    preset_name: string;
    status: string;
    started_at: string;
    completed_at: string | null;
    focus_minutes: number;
    launch_results_json: string;
  }>,
  days = 30
): WorkspaceAnalyticsSummary {
  const cutoff = new Date(Date.now() - Math.max(1, Math.min(365, days)) * 86_400_000).toISOString();
  const filtered = runs.filter(r => r.started_at >= cutoff);

  let successfulLaunches = 0;
  let partialFailureLaunches = 0;
  let failedLaunches = 0;
  let totalDurationMs = 0;
  let durationCount = 0;

  const workspaceUsage = new Map<string, { presetId: string | null; presetName: string; runs: number; focusMinutes: number }>();
  const appFailureCounts = new Map<string, { label: string; executablePath: string; count: number }>();

  for (const run of filtered) {
    const key = run.preset_name || 'Unnamed Workspace';
    const existing = workspaceUsage.get(key) ?? {
      presetId: run.preset_id,
      presetName: key,
      runs: 0,
      focusMinutes: 0
    };
    existing.runs++;
    existing.focusMinutes += Number(run.focus_minutes || 0);
    workspaceUsage.set(key, existing);

    // Duration calculation
    if (run.completed_at && run.started_at) {
      const dur = new Date(run.completed_at).getTime() - new Date(run.started_at).getTime();
      if (dur > 0 && dur < 300_000) { // filter outliers > 5min
        totalDurationMs += dur;
        durationCount++;
      }
    }

    let parsedResults: WorkspaceAppLaunchResult[] = [];
    try {
      parsedResults = JSON.parse(run.launch_results_json);
    } catch {}

    const failedApps = Array.isArray(parsedResults) ? parsedResults.filter(r => r.status === 'failed') : [];

    for (const f of failedApps) {
      const fKey = f.executablePath || f.label;
      const fEntry = appFailureCounts.get(fKey) ?? { label: f.label, executablePath: f.executablePath, count: 0 };
      fEntry.count++;
      appFailureCounts.set(fKey, fEntry);
    }

    if (run.status === 'running' || run.status === 'completed') {
      if (failedApps.length > 0) {
        partialFailureLaunches++;
      } else {
        successfulLaunches++;
      }
    } else if (run.status === 'failed' || run.status === 'cancelled') {
      failedLaunches++;
    }
  }

  const totalLaunches = filtered.length;
  const successRate = totalLaunches > 0
    ? Math.round(((successfulLaunches + partialFailureLaunches) / totalLaunches) * 100)
    : 100;
  const avgDuration = durationCount > 0 ? Math.round(totalDurationMs / durationCount) : 0;

  const mostUsedWorkspaces = [...workspaceUsage.values()].sort((a, b) => b.runs - a.runs).slice(0, 10);
  const frequentAppFailures = [...appFailureCounts.values()]
    .map(x => ({ appLabel: x.label, executablePath: x.executablePath, failureCount: x.count }))
    .sort((a, b) => b.failureCount - a.failureCount)
    .slice(0, 10);

  return {
    days,
    from: cutoff,
    to: new Date().toISOString(),
    totalLaunches,
    successfulLaunches,
    partialFailureLaunches,
    failedLaunches,
    successRate,
    averageLaunchDurationMs: avgDuration,
    mostUsedWorkspaces,
    frequentAppFailures
  };
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Aborted'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    }, { once: true });
  });
}

async function verifyHttpPing(url: string, timeoutMs: number): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal, method: 'HEAD' }).catch(() =>
      fetch(url, { signal: controller.signal, method: 'GET' })
    );
    clearTimeout(timer);
    return res.status < 500;
  } catch {
    return false;
  }
}

async function verifyFileExists(filePath: string, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await access(filePath);
      return true;
    } catch {
      await new Promise(r => setTimeout(r, 200));
    }
  }
  return false;
}
