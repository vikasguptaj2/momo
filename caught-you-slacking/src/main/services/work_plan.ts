import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute } from 'node:path';
import { z } from 'zod';
import type { WorkspaceConfig, P2WorkspaceAppInput, WorkspacePreviewItem } from '../../shared/types.js';
import { detectDependencyCycles, validateAndInterpolateVariables, type AppLaunchSpec } from '../engines/workspace_engine.js';

export const workInput = z.object({
  presetId: z.string().min(1).max(80),
  taskId: z.string().min(1).max(80).optional(),
  runId: z.string().uuid().optional()
}).strict();

export type WorkInput = z.infer<typeof workInput>;

const allowedFiles = new Set(['.pdf', '.txt', '.md', '.docx', '.xlsx', '.pptx', '.png', '.jpg', '.jpeg']);

export function validDocument(path: string) {
  return isAbsolute(path) && allowedFiles.has(extname(path).toLowerCase()) && !path.slice(2).includes(':');
}

function validLink(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}

export type Resource = { id: string; label: string; target: string; type: 'file' | 'folder' | 'link' };

export interface LaunchPlan {
  specs: AppLaunchSpec[];
  resources: Resource[];
  items: WorkspacePreviewItem[];
  blockingIssues: string[];
}

/** Resolve the arguments once. The UI reviews the exact values that the launcher will use. */
export async function prepareResources(config: WorkspaceConfig, apps: P2WorkspaceAppInput[]): Promise<LaunchPlan> {
  const specs: AppLaunchSpec[] = [];
  const items: WorkspacePreviewItem[] = [];
  const blockingIssues: string[] = [];
  const resources: Resource[] = [];
  const rawCwd = config.workingDirectory || config.projectPath;
  const now = new Date();
  const interpolate = (text: string) => validateAndInterpolateVariables(text, {
    projectDir: config.projectPath,
    date: now.toISOString().slice(0, 10),
    time: now.toTimeString().slice(0, 5),
    workspaceName: config.name,
    userHome: homedir(),
    workingDirectory: rawCwd,
    customVariables: config.variables
  });
  if (config.idePath) {
    const args = (config.launchArgs?.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(s => interpolate(s.replace(/^["']|["']$/g, '')));
    if (config.projectPath) args.push(config.projectPath);
    specs.push({
      id: 'ide', label: 'Primary application', executablePath: config.idePath, arguments: args,
      workingDirectory: rawCwd || dirname(config.idePath), launchOrder: 0, delaySeconds: 0,
      env: config.envVars, required: true, healthCheck: 'process_spawn'
    });
  } else if (config.projectPath) {
    resources.push({ id: 'project', label: 'Project folder', target: config.projectPath, type: 'folder' });
  }
  for (const app of apps) {
    if (app.enabled === false) continue;
    specs.push({
      id: app.id || app.label, label: app.label, executablePath: app.executablePath,
      arguments: (app.arguments ?? []).map(interpolate),
      workingDirectory: app.workingDirectory ? interpolate(app.workingDirectory) : rawCwd || dirname(app.executablePath),
      env: config.envVars, launchOrder: app.launchOrder ?? 1, delaySeconds: app.delaySeconds ?? 0,
      required: Boolean(app.required), healthCheck: app.healthCheck ?? 'process_spawn',
      healthCheckTarget: app.healthCheckTarget ? interpolate(app.healthCheckTarget) : undefined,
      targetDisplayIndex: app.targetDisplayIndex, dependsOn: app.dependsOn,
      waitForProcessTimeoutSeconds: app.waitForProcessTimeoutSeconds
    });
  }
  if (config.terminalPath) {
    specs.push({
      id: 'terminal', label: 'Terminal', executablePath: config.terminalPath, arguments: [],
      workingDirectory: rawCwd || dirname(config.terminalPath), launchOrder: 98, delaySeconds: 0,
      env: config.envVars, required: false, healthCheck: 'process_spawn'
    });
  }
  if (config.resourcePath) resources.push({ id: 'file', label: 'Document', target: config.resourcePath, type: 'file' });
  if (config.docsUrl) resources.push({ id: 'docs', label: 'Reference', target: config.docsUrl, type: 'link' });
  for (const shortcut of config.browserShortcuts ?? []) {
    resources.push({ id: 'shortcut-' + shortcut.id, label: shortcut.label, target: shortcut.url, type: 'link' });
  }
  if ((resources.length || specs.length) && process.platform !== 'win32') blockingIssues.push('Resource launch requires Windows.');
  const uniqueSpecs = new Set(specs.map(s => s.id));
  if (uniqueSpecs.size !== specs.length) blockingIssues.push('Two applications have the same identifier.');
  if (detectDependencyCycles(specs).hasCycle) blockingIssues.push('Resolve the circular dependency between applications.');

  const checks = new Map<string, Promise<import('node:fs').Stats | null>>();
  const info = (path: string) => {
    if (!checks.has(path)) checks.set(path, isAbsolute(path) ? stat(path).catch(() => null) : Promise.resolve(null));
    return checks.get(path)!;
  };
  const append = (id: string, label: string, detail: string, required: boolean, issue?: string, message?: string) => {
    items.push({ id, label, detail, required, status: issue ? 'missing' : 'ready', message: issue || message });
    if (issue && required) blockingIssues.push(issue);
  };
  if (config.idePath && config.projectPath) {
    append('project', 'Project folder', config.projectPath, true, (await info(config.projectPath))?.isDirectory() ? undefined : 'Choose an existing project folder.');
  }
  if (config.workingDirectory) {
    append('workingDirectory', 'Working directory', config.workingDirectory, true, (await info(config.workingDirectory))?.isDirectory() ? undefined : 'Choose an existing working folder.');
  }
  for (const spec of specs.sort((a, b) => a.launchOrder - b.launchOrder)) {
    const missingDep = spec.dependsOn?.find(d => !specs.some(s => s.id === d || s.label === d));
    if (missingDep) blockingIssues.push(spec.label + ' depends on a missing application. Check ' + missingDep + '.');
    const executable = extname(spec.executablePath).toLowerCase() === '.exe' && (await info(spec.executablePath))?.isFile();
    const directory = (await info(spec.workingDirectory))?.isDirectory();
    const issue = !executable ? spec.label + ' needs an existing .exe executable.' : !directory ? spec.label + ' needs an existing working folder.' : undefined;
    const details = [spec.executablePath, ...spec.arguments.map(arg => JSON.stringify(arg))].join(' ');
    const effects = ['In ' + spec.workingDirectory];
    if (spec.healthCheckTarget) effects.push('Check ' + spec.healthCheckTarget);
    if (spec.delaySeconds) effects.push('Delay ' + spec.delaySeconds + ' s');
    if (spec.env && Object.keys(spec.env).length) effects.push('Environment keys ' + Object.keys(spec.env).join(', '));
    append(spec.id, spec.label, details, spec.required, issue, effects.join(' · '));
  }
  for (const r of resources) {
    const issue = r.type === 'link'
      ? validLink(r.target) ? undefined : 'Use an HTTPS link without credentials.'
      : r.type === 'folder'
        ? (await info(r.target))?.isDirectory() ? undefined : 'Choose an existing project folder.'
        : validDocument(r.target) && (await info(r.target))?.isFile() ? undefined : 'Choose an existing supported document.';
    append(r.id, r.label, r.target, true, issue);
  }
  return { specs, resources, items, blockingIssues };
}
