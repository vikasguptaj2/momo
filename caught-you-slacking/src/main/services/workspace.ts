import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { access, stat } from 'node:fs/promises';
import { extname, isAbsolute } from 'node:path';
import os from 'node:os';
import { shell } from 'electron';
import type {
  FocusSession,
  WorkspaceConfig,
  WorkspaceLaunchResult,
  WorkspacePreview,
  WorkspacePreviewItem,
  WorkspaceStartResult,
  WorkspaceRunHistoryItem,
  WorkspacePreset,
  AppRule,
  AppCategory,
  P2WorkspaceAppInput,
  WorkspaceDependencyReport,
  WorkspaceExportPackage,
  WorkspaceStateSnapshot,
  WorkspaceRestoreRequest,
  WorkspaceRestoreResult,
  WorkspaceAnalyticsSummary,
  WorkspaceDisplayLayout
} from '../../shared/types.js';
import {
  checkWorkspaceDependencies,
  orchestrateWorkspaceLaunch,
  captureWorkspaceStateSnapshot,
  restoreWorkspaceState,
  exportWorkspaceProfile,
  importWorkspaceProfile,
  calculateWorkspaceAnalytics,
  isValidUrl,
  validateAndInterpolateVariables,
  type AppLaunchSpec,
  type VariableContext
} from '../engines/workspace_engine.js';
import type { Storage } from '../database/storage.js';
import type { FocusService } from './focus.js';
import type { BreakService } from './breaks.js';
import type { SettingsService } from './settings.js';
import type { CompanionService } from './companion.js';

const PRESET_ID = 'coding-workspace-default';
const WORKSPACE_TEMPLATES: Record<NonNullable<WorkspaceConfig['kind']>, Partial<WorkspaceConfig>> = {
  coding: { name: 'Coding Workspace', intentionTemplate: 'Make meaningful progress on my coding project', focusMinutes: 50, scoutMode: 'quiet' },
  study: { name: 'Study Workspace', intentionTemplate: 'Make progress on my study goals', focusMinutes: 45, scoutMode: 'encouraging' },
  writing: { name: 'Writing Workspace', intentionTemplate: 'Make progress on my writing task', focusMinutes: 50, scoutMode: 'quiet' },
  design: { name: 'Design Workspace', intentionTemplate: 'Make progress on my design project', focusMinutes: 60, scoutMode: 'playful' },
  'deep-work': { name: 'Deep Work', intentionTemplate: 'Make focused progress on my most important task', focusMinutes: 75, scoutMode: 'quiet' },
  freelance: { name: 'Freelance Workspace', intentionTemplate: 'Make progress on my client deliverable', focusMinutes: 50, scoutMode: 'encouraging' },
  custom: { name: 'Custom Workspace', intentionTemplate: 'Make progress on my next task', focusMinutes: 50, scoutMode: 'quiet' }
};

export const DEFAULT_WORKSPACE_CONFIG: WorkspaceConfig = {
  id: PRESET_ID,
  kind: 'coding',
  projectId: null,
  name: 'Coding Workspace',
  intentionTemplate: 'Make meaningful progress on my coding project',
  focusMinutes: 50,
  breakMinutes: 10,
  longBreakMinutes: 20,
  longBreakEvery: 3,
  idePath: '',
  projectPath: '',
  terminalPath: '',
  docsUrl: '',
  launchArgs: '',
  workingDirectory: '',
  scoutMode: 'quiet'
};

export class WorkspaceService {
  private readonly approvedExecutablePaths = new Set<string>();
  private readonly approvedFolderPaths = new Set<string>();
  private readonly activeAbortControllers = new Map<string, AbortController>();

  constructor(
    private storage: Storage,
    private focus: FocusService,
    private settings: SettingsService,
    private companion: CompanionService,
    private breaks?: BreakService
  ) {
    this.ensureWorkspaceAppsTable();
    this.ensureDefaultPreset();
    this.ensureStarterPresets();
    this.recoverInterruptedRuns();
    for (const preset of this.listPresets(true)) {
      if (preset.idePath) this.approvedExecutablePaths.add(pathKey(preset.idePath));
      if (preset.terminalPath) this.approvedExecutablePaths.add(pathKey(preset.terminalPath));
      if (preset.projectPath) this.approvedFolderPaths.add(pathKey(preset.projectPath));
      if (preset.workingDirectory) this.approvedFolderPaths.add(pathKey(preset.workingDirectory));
    }
  }

  getConfig(id = PRESET_ID): WorkspaceConfig & { isArchived?: boolean } {
    const row = this.storage.raw.prepare('SELECT config_json, is_archived FROM workspace_presets WHERE id = ?').get(id) as { config_json: string; is_archived?: number } | undefined;
    if (!row) return { ...DEFAULT_WORKSPACE_CONFIG, id };
    try {
      const parsed = JSON.parse(row.config_json) as Partial<WorkspaceConfig>;
      return { ...DEFAULT_WORKSPACE_CONFIG, ...parsed, id, isArchived: Boolean(row.is_archived) };
    } catch {
      return { ...DEFAULT_WORKSPACE_CONFIG, id };
    }
  }

  listPresets(includeArchived = false): WorkspacePreset[] {
    const query = includeArchived
      ? 'SELECT id, config_json, updated_at, is_archived FROM workspace_presets ORDER BY updated_at DESC'
      : 'SELECT id, config_json, updated_at, is_archived FROM workspace_presets WHERE is_archived = 0 ORDER BY updated_at DESC';
    const rows = this.storage.raw.prepare(query).all() as Array<{ id: string; config_json: string; updated_at: string; is_archived: number }>;
    return rows.map(row => {
      let config: Partial<WorkspaceConfig> = {};
      try { config = JSON.parse(row.config_json) as Partial<WorkspaceConfig>; } catch { /* fall back to safe starter */ }
      return {
        ...DEFAULT_WORKSPACE_CONFIG,
        ...config,
        id: row.id,
        updatedAt: row.updated_at,
        isArchived: Boolean(row.is_archived),
        appRules: this.getAppRules(row.id)
      };
    });
  }

  listRuns(limit = 20): WorkspaceRunHistoryItem[] {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = this.storage.raw.prepare('SELECT id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at, completed_at, focus_session_id, config_snapshot_json FROM workspace_runs ORDER BY started_at DESC LIMIT ?').all(safeLimit) as Array<{
      id: string; preset_id: string | null; preset_name: string; task_title: string; focus_minutes: number; status: WorkspaceRunHistoryItem['status']; launch_results_json: string; started_at: string; completed_at: string | null; focus_session_id: string | null; config_snapshot_json: string;
    }>;
    return rows.map(row => ({
      id: row.id,
      presetId: row.preset_id,
      presetName: row.preset_name,
      taskTitle: row.task_title,
      focusMinutes: row.focus_minutes,
      status: row.status,
      launchResults: parseLaunchResults(row.launch_results_json),
      configSnapshot: parseConfigSnapshot(row.config_snapshot_json),
      startedAt: row.started_at,
      completedAt: row.completed_at,
      focusSessionId: row.focus_session_id
    }));
  }

  createPreset(kind: NonNullable<WorkspaceConfig['kind']>): WorkspacePreset {
    const id = randomUUID();
    const template = WORKSPACE_TEMPLATES[kind] ?? WORKSPACE_TEMPLATES.custom;
    const config: WorkspaceConfig = {
      ...DEFAULT_WORKSPACE_CONFIG,
      ...template,
      id,
      kind,
      idePath: '',
      projectPath: '',
      terminalPath: '',
      docsUrl: '',
      launchArgs: '',
      workingDirectory: ''
    };
    this.saveConfig(config);
    return { ...config, id, updatedAt: new Date().toISOString(), isArchived: false, appRules: [] };
  }

  /** Creates a stable, path-free starter for a role preset without replacing a user-edited copy. */
  ensureRoleStarterPreset(
    roleId: string,
    roleName: string,
    kind: NonNullable<WorkspaceConfig['kind']>,
    focusMinutes: number,
    breakMinutes: number,
    scoutMode: WorkspaceConfig['scoutMode']
  ): WorkspacePreset {
    const safeRoleId = roleId.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (!safeRoleId) throw new Error('Role starter id is invalid.');
    const id = `cys-role-${safeRoleId}`;
    const existing = this.storage.raw.prepare('SELECT id FROM workspace_presets WHERE id=?').get(id);
    if (existing) return { ...this.getConfig(id), id, updatedAt: new Date().toISOString(), appRules: this.getAppRules(id) };

    const template = WORKSPACE_TEMPLATES[kind] ?? WORKSPACE_TEMPLATES.custom;
    const config: WorkspaceConfig = {
      ...DEFAULT_WORKSPACE_CONFIG,
      ...template,
      id,
      kind,
      name: `${roleName} starter workspace`,
      focusMinutes,
      breakMinutes,
      scoutMode,
      idePath: '', projectPath: '', terminalPath: '', docsUrl: '', launchArgs: '', workingDirectory: ''
    };
    this.saveConfig(config);
    return { ...config, id, updatedAt: new Date().toISOString(), isArchived: false, appRules: [] };
  }

  createProfile(baseWorkspaceId: string, name: string, overrides: Partial<WorkspaceConfig> = {}): WorkspacePreset {
    const base = this.getConfig(baseWorkspaceId);
    const id = randomUUID();
    const config: WorkspaceConfig = {
      ...base,
      ...overrides,
      id,
      name: name.trim() || `${base.name} Profile`,
      baseWorkspaceId
    };
    if (config.idePath) this.approvedExecutablePaths.add(pathKey(config.idePath));
    if (config.terminalPath) this.approvedExecutablePaths.add(pathKey(config.terminalPath));
    if (config.projectPath) this.approvedFolderPaths.add(pathKey(config.projectPath));
    if (config.workingDirectory) this.approvedFolderPaths.add(pathKey(config.workingDirectory));
    this.saveConfig(config);
    return {
      ...config,
      id,
      updatedAt: new Date().toISOString(),
      isArchived: false,
      appRules: this.getAppRules(id)
    };
  }

  getEffectiveConfig(presetId: string): WorkspaceConfig {
    const preset = this.getConfig(presetId);
    if (!preset.baseWorkspaceId) return preset;

    const base = this.getConfig(preset.baseWorkspaceId);
    return {
      ...base,
      ...preset,
      name: preset.name || base.name,
      kind: preset.kind ?? base.kind,
      idePath: preset.idePath || base.idePath,
      projectPath: preset.projectPath || base.projectPath,
      terminalPath: preset.terminalPath || base.terminalPath,
      docsUrl: preset.docsUrl || base.docsUrl,
      workingDirectory: preset.workingDirectory || base.workingDirectory,
      launchArgs: preset.launchArgs || base.launchArgs,
      focusMinutes: preset.focusMinutes || base.focusMinutes,
      breakMinutes: preset.breakMinutes || base.breakMinutes,
      longBreakMinutes: preset.longBreakMinutes || base.longBreakMinutes,
      longBreakEvery: preset.longBreakEvery || base.longBreakEvery,
      scoutMode: preset.scoutMode || base.scoutMode,
      variables: { ...(base.variables || {}), ...(preset.variables || {}) },
      envVars: { ...(base.envVars || {}), ...(preset.envVars || {}) }
    };
  }

  duplicatePreset(id: string): WorkspacePreset {
    const source = this.getConfig(id);
    const newId = randomUUID();
    const newName = `${source.name} (Copy)`;
    const newConfig: WorkspaceConfig = {
      ...source,
      id: newId,
      name: newName
    };
    if (newConfig.idePath) this.approvedExecutablePaths.add(pathKey(newConfig.idePath));
    if (newConfig.terminalPath) this.approvedExecutablePaths.add(pathKey(newConfig.terminalPath));
    if (newConfig.projectPath) this.approvedFolderPaths.add(pathKey(newConfig.projectPath));
    if (newConfig.workingDirectory) this.approvedFolderPaths.add(pathKey(newConfig.workingDirectory));

    this.saveConfig(newConfig);

    // Duplicate workspace app rules
    const existingRules = this.getAppRules(id);
    for (const rule of existingRules) {
      this.saveAppRule(newId, rule.appName, rule.category);
    }

    // Duplicate workspace apps with independent IDs (clone independence)
    const existingApps = this.getWorkspaceApps(id);
    for (const app of existingApps) {
      this.saveWorkspaceApp({
        ...app,
        id: randomUUID(),
        presetId: newId
      });
    }

    return {
      ...newConfig,
      id: newId,
      updatedAt: new Date().toISOString(),
      isArchived: false,
      appRules: this.getAppRules(newId)
    };
  }

  renamePreset(id: string, name: string): WorkspacePreset {
    if (!name || !name.trim()) {
      throw new Error('Preset name cannot be empty');
    }
    const config = this.getConfig(id);
    const updated = { ...config, name: name.trim() };
    this.saveConfig(updated);
    return {
      ...updated,
      id,
      updatedAt: new Date().toISOString(),
      isArchived: Boolean(config.isArchived),
      appRules: this.getAppRules(id)
    };
  }

  archivePreset(id: string): WorkspacePreset {
    if (id === PRESET_ID || id === 'coding-workspace-default') {
      throw new Error('The default Coding Workspace preset cannot be archived.');
    }
    this.storage.raw.prepare('UPDATE workspace_presets SET is_archived = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    const config = this.getConfig(id);
    return {
      ...config,
      id,
      updatedAt: new Date().toISOString(),
      isArchived: true,
      appRules: this.getAppRules(id)
    };
  }

  restorePreset(id: string): WorkspacePreset {
    this.storage.raw.prepare('UPDATE workspace_presets SET is_archived = 0, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    const config = this.getConfig(id);
    return {
      ...config,
      id,
      updatedAt: new Date().toISOString(),
      isArchived: false,
      appRules: this.getAppRules(id)
    };
  }

  resetPresetToTemplate(id: string): WorkspacePreset {
    const current = this.getConfig(id);
    const kind = current.kind ?? 'custom';
    const template = WORKSPACE_TEMPLATES[kind] ?? WORKSPACE_TEMPLATES.custom;
    const resetConfig: WorkspaceConfig = {
      ...current,
      name: template.name ?? current.name,
      intentionTemplate: template.intentionTemplate ?? current.intentionTemplate,
      focusMinutes: template.focusMinutes ?? current.focusMinutes,
      breakMinutes: template.breakMinutes ?? current.breakMinutes,
      longBreakMinutes: template.longBreakMinutes ?? current.longBreakMinutes,
      longBreakEvery: template.longBreakEvery ?? current.longBreakEvery,
      scoutMode: template.scoutMode ?? current.scoutMode
    };
    this.saveConfig(resetConfig);
    return {
      ...resetConfig,
      id,
      updatedAt: new Date().toISOString(),
      isArchived: Boolean(current.isArchived),
      appRules: this.getAppRules(id)
    };
  }

  deletePreset(id: string) {
    if (id === PRESET_ID) throw new Error('The original Coding Workspace preset cannot be deleted.');
    const active = this.storage.raw.prepare("SELECT id FROM workspace_runs WHERE preset_id=? AND status IN ('preparing','running')").get(id);
    if (active) throw new Error('Finish the active workspace run before deleting this preset.');
    // Retain historical workspace_runs records while detaching preset_id so runs, snapshots, and analytics are preserved!
    this.storage.raw.prepare('UPDATE workspace_runs SET preset_id = NULL WHERE preset_id = ?').run(id);
    this.storage.raw.prepare('DELETE FROM workspace_app_rules WHERE preset_id=?').run(id);
    const tableExists = this.storage.raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='p2_workspace_apps'").get();
    if (tableExists) {
      this.storage.raw.prepare('DELETE FROM p2_workspace_apps WHERE preset_id=?').run(id);
    }
    const result = this.storage.raw.prepare('DELETE FROM workspace_presets WHERE id=?').run(id);
    if (result.changes === 0) throw new Error('Workspace preset not found.');
  }

  getWorkspaceApps(presetId: string): P2WorkspaceAppInput[] {
    const tableExists = this.storage.raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='p2_workspace_apps'").get();
    if (!tableExists) return [];
    const rows = this.storage.raw.prepare('SELECT * FROM p2_workspace_apps WHERE preset_id = ? ORDER BY launch_order, label').all(presetId) as Array<any>;
    const childApps = rows.map(r => ({
      id: r.id,
      presetId: r.preset_id,
      label: r.label,
      executablePath: r.executable_path,
      arguments: (() => { try { return JSON.parse(r.arguments_json || '[]'); } catch { return []; } })(),
      workingDirectory: r.working_directory || '',
      launchOrder: r.launch_order ?? 0,
      delaySeconds: r.delay_seconds ?? 0,
      required: Boolean(r.required),
      healthCheck: r.health_check || 'process_spawn',
      healthCheckTarget: r.health_check_target || '',
      targetDisplayIndex: r.target_display_index ?? 0,
      enabled: Boolean(r.enabled),
      dependsOn: (() => { try { return JSON.parse(r.depends_on_json || '[]'); } catch { return []; } })(),
      waitForProcessTimeoutSeconds: r.wait_for_timeout_seconds ?? 15
    }));

    if (childApps.length === 0) {
      const preset = this.getConfig(presetId);
      if (preset.baseWorkspaceId) {
        return this.getWorkspaceApps(preset.baseWorkspaceId);
      }
    }
    return childApps;
  }

  saveWorkspaceApp(input: P2WorkspaceAppInput) {
    this.ensureWorkspaceAppsTable();
    const id = input.id ?? randomUUID();
    const now = new Date().toISOString();
    const argsJson = JSON.stringify(input.arguments ?? []);
    const dependsJson = JSON.stringify(input.dependsOn ?? []);
    const waitTimeout = input.waitForProcessTimeoutSeconds ?? 15;

    this.storage.raw.prepare(`INSERT INTO p2_workspace_apps(
      id, preset_id, label, executable_path, arguments_json, working_directory,
      launch_order, delay_seconds, required, health_check, health_check_target,
      target_display_index, enabled, depends_on_json, wait_for_timeout_seconds, created_at, updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
      preset_id=excluded.preset_id, label=excluded.label, executable_path=excluded.executable_path,
      arguments_json=excluded.arguments_json, working_directory=excluded.working_directory,
      launch_order=excluded.launch_order, delay_seconds=excluded.delay_seconds, required=excluded.required,
      health_check=excluded.health_check, health_check_target=excluded.health_check_target,
      target_display_index=excluded.target_display_index, enabled=excluded.enabled,
      depends_on_json=excluded.depends_on_json, wait_for_timeout_seconds=excluded.wait_for_timeout_seconds,
      updated_at=excluded.updated_at
    `).run(
      id, input.presetId, input.label, input.executablePath, argsJson,
      input.workingDirectory ?? '', input.launchOrder ?? 0, input.delaySeconds ?? 0,
      input.required ? 1 : 0, input.healthCheck ?? 'process_spawn', input.healthCheckTarget ?? '',
      input.targetDisplayIndex ?? 0, input.enabled === false ? 0 : 1,
      dependsJson, waitTimeout, now, now
    );
    return this.getWorkspaceApps(input.presetId).find(a => a.id === id);
  }

  getWebsiteRules(workspaceId: string): Array<{ domain: string; category: string; action: string }> {
    const tableExists = this.storage.raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='p2_website_rules'").get();
    if (!tableExists) return [];
    return this.storage.raw.prepare('SELECT domain, category, action FROM p2_website_rules WHERE workspace_id = ?').all(workspaceId) as Array<{ domain: string; category: string; action: string }>;
  }

  exportPreset(id: string, options?: { shareable?: boolean }): WorkspaceExportPackage {
    const preset = this.getConfig(id);
    const appRules = this.getAppRules(id);
    const apps = this.getWorkspaceApps(id);
    const websiteRules = this.getWebsiteRules(id);
    return exportWorkspaceProfile(preset, appRules, apps, websiteRules, options);
  }

  importPreset(rawPackage: unknown): WorkspacePreset & { pathsForReview?: string[]; secretsStrippedCount?: number } {
    const { preset, appRules, workspaceApps, websiteRules, pathsForReview, secretsStrippedCount } = importWorkspaceProfile(rawPackage);
    const saved = this.saveConfig(preset);
    for (const r of appRules) {
      this.saveAppRule(saved.id!, r.appName, r.category);
    }
    const tableExists = this.storage.raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='p2_workspace_apps'").get();
    if (tableExists) {
      for (const app of workspaceApps) {
        this.saveWorkspaceApp({ ...app, presetId: saved.id! });
      }
    }
    return {
      ...saved,
      id: saved.id!,
      updatedAt: new Date().toISOString(),
      isArchived: false,
      appRules: this.getAppRules(saved.id!),
      pathsForReview,
      secretsStrippedCount
    };
  }

  async getDependencyReport(idOrConfig: string | WorkspaceConfig): Promise<WorkspaceDependencyReport> {
    const config = typeof idOrConfig === 'string' ? this.getConfig(idOrConfig) : idOrConfig;
    const apps = config.id ? this.getWorkspaceApps(config.id) : [];
    return checkWorkspaceDependencies(config, apps);
  }

  async captureRunStateSnapshot(runId: string, displays?: WorkspaceDisplayLayout[]): Promise<WorkspaceStateSnapshot> {
    const row = this.storage.raw.prepare('SELECT preset_id, config_snapshot_json FROM workspace_runs WHERE id = ?').get(runId) as { preset_id: string | null; config_snapshot_json: string } | undefined;
    const preset = row ? (parseConfigSnapshot(row.config_snapshot_json) ?? DEFAULT_WORKSPACE_CONFIG) : DEFAULT_WORKSPACE_CONFIG;
    const apps = row?.preset_id ? this.getWorkspaceApps(row.preset_id) : [];
    return captureWorkspaceStateSnapshot(runId, preset, apps, displays);
  }

  async restoreRunState(
    request: WorkspaceRestoreRequest,
    options?: { spawner?: (executable: string, args: string[], spawnOptions: any) => Promise<{ pid?: number; exitCode?: number }> }
  ): Promise<WorkspaceRestoreResult> {
    return restoreWorkspaceState(request, options);
  }

  getAnalytics(days = 30): WorkspaceAnalyticsSummary {
    const rows = this.storage.raw.prepare('SELECT preset_id, preset_name, status, started_at, completed_at, focus_minutes, launch_results_json FROM workspace_runs ORDER BY started_at DESC').all() as any[];
    return calculateWorkspaceAnalytics(rows, days);
  }

  cancelRun(runId: string): boolean {
    const active = this.activeAbortControllers.get(runId);
    if (active) {
      active.abort();
      this.activeAbortControllers.delete(runId);
    }
    const res = this.storage.raw.prepare("UPDATE workspace_runs SET status = 'cancelled', completed_at = ? WHERE id = ? AND status IN ('preparing', 'running')").run(new Date().toISOString(), runId);
    return res.changes > 0;
  }

  saveAppRule(presetId: string, appName: string, category: 'productive' | 'distracting' | 'unclassified') {
    const exists = this.storage.raw.prepare('SELECT id FROM workspace_presets WHERE id=?').get(presetId);
    if (!exists) throw new Error('Workspace preset not found.');
    const normalized = appName.trim().toLowerCase().replace(/\.exe$/i, '') + '.exe';
    const updatedAt = new Date().toISOString();
    this.storage.raw.prepare(`INSERT INTO workspace_app_rules (preset_id, app_name, category, updated_at) VALUES (?,?,?,?) ON CONFLICT(preset_id, app_name) DO UPDATE SET category=excluded.category, updated_at=excluded.updated_at`)
      .run(presetId, normalized, category, updatedAt);
  }

  getAppRules(presetId: string): AppRule[] {
    return this.storage.raw.prepare('SELECT app_name AS appName, category, updated_at AS updatedAt FROM workspace_app_rules WHERE preset_id=? ORDER BY app_name').all(presetId) as AppRule[];
  }

  deleteAppRule(presetId: string, appName: string) {
    this.storage.raw.prepare('DELETE FROM workspace_app_rules WHERE preset_id=? AND app_name=?').run(presetId, appName.trim().toLowerCase().replace(/\.exe$/i, '') + '.exe');
  }

  approveExecutableSelection(path: string) {
    this.approvedExecutablePaths.add(pathKey(path));
  }

  approveFolderSelection(path: string) {
    this.approvedFolderPaths.add(pathKey(path));
  }

  saveConfig(input: WorkspaceConfig): WorkspaceConfig {
    const config = normalizeConfig(input);
    const presetId = config.id || PRESET_ID;
    const current = this.getConfig(presetId);
    if (config.idePath && pathKey(config.idePath) !== pathKey(current.idePath) && !this.approvedExecutablePaths.has(pathKey(config.idePath))) {
      throw new Error('Choose the editor executable using the Browse button before saving this workspace.');
    }
    if (config.terminalPath && pathKey(config.terminalPath) !== pathKey(current.terminalPath) && !this.approvedExecutablePaths.has(pathKey(config.terminalPath))) {
      throw new Error('Choose the terminal executable using the Browse button before saving this workspace.');
    }
    if (config.projectPath && pathKey(config.projectPath) !== pathKey(current.projectPath) && !this.approvedFolderPaths.has(pathKey(config.projectPath))) {
      throw new Error('Choose the project folder using the Browse button before saving this workspace.');
    }
    if (config.workingDirectory && pathKey(config.workingDirectory) !== pathKey(current.workingDirectory ?? '') && !this.approvedFolderPaths.has(pathKey(config.workingDirectory))) {
      throw new Error('Choose the working directory folder using the Browse button before saving this workspace.');
    }
    const now = new Date().toISOString();
    this.storage.raw.prepare(`INSERT INTO workspace_presets (id, name, config_json, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, config_json = excluded.config_json, updated_at = excluded.updated_at`)
      .run(presetId, config.name, JSON.stringify({ ...config, id: presetId }), now);
    return config;
  }

  async preview(input: WorkspaceConfig): Promise<WorkspacePreview> {
    const presetId = input.id || PRESET_ID;
    const effective = this.getEffectiveConfig(presetId);
    const config = normalizeConfig({ ...effective, ...input });
    const apps = this.getWorkspaceApps(presetId);
    const depReport = await checkWorkspaceDependencies(config, apps);

    const [ideExists, projectExists, terminalExists, workingDirExists] = await Promise.all([
      isFile(config.idePath),
      isDirectory(config.projectPath),
      config.terminalPath ? isFile(config.terminalPath) : Promise.resolve(false),
      config.workingDirectory ? isDirectory(config.workingDirectory) : Promise.resolve(true)
    ]);
    const activeSession = this.focus.current();
    const activeBreak = this.breaks?.current() ?? null;
    const items: WorkspacePreviewItem[] = [
      {
        id: 'ide',
        label: primaryAppLabel(config.kind),
        detail: config.idePath || 'Choose the primary application executable',
        required: true,
        status: ideExists ? 'ready' : 'missing',
        message: ideExists ? 'Application path verified' : 'Select a valid .exe file'
      },
      {
        id: 'project',
        label: 'Project folder',
        detail: config.projectPath || 'Choose the folder to open',
        required: true,
        status: projectExists ? 'ready' : 'missing',
        message: projectExists ? 'Folder is available' : 'Select an existing project folder'
      },
      {
        id: 'terminal',
        label: 'Terminal',
        detail: config.terminalPath || 'Not configured — optional',
        required: false,
        status: !config.terminalPath ? 'not-configured' : terminalExists ? 'ready' : 'missing',
        message: !config.terminalPath ? 'You can add a terminal later' : terminalExists ? 'Application path verified' : 'The optional terminal path is unavailable'
      },
      {
        id: 'docs',
        label: 'Documentation',
        detail: config.docsUrl || 'Not configured — optional',
        required: false,
        status: !config.docsUrl ? 'not-configured' : isHttpsUrl(config.docsUrl) ? 'ready' : 'missing',
        message: !config.docsUrl ? 'No documentation URL will be opened' : isHttpsUrl(config.docsUrl) ? 'HTTPS link ready to open' : 'Use a valid HTTPS URL'
      }
    ];

    if (config.workingDirectory) {
      items.push({
        id: 'workingDirectory',
        label: 'Working directory',
        detail: config.workingDirectory,
        required: false,
        status: workingDirExists ? 'ready' : 'missing',
        message: workingDirExists ? 'Working directory folder verified' : 'The optional working directory does not exist'
      });
    }

    const blockingIssues: string[] = [];
    if (process.platform !== 'win32') blockingIssues.push('Workspace launching is available on Windows only.');
    if (!ideExists) blockingIssues.push(`Choose a valid ${primaryAppLabel(config.kind)} executable.`);
    if (!projectExists) blockingIssues.push('Choose an existing project folder.');
    if (config.workingDirectory && !workingDirExists) blockingIssues.push('Choose an existing working directory folder or clear the field.');
    if (config.docsUrl && !isHttpsUrl(config.docsUrl)) blockingIssues.push('Use a valid HTTPS documentation URL or clear the optional field.');
    if (activeSession) blockingIssues.push('Finish or cancel your current focus session before starting a workspace.');
    if (activeBreak) blockingIssues.push('Finish or cancel your active break before starting a workspace.');

    // Incorporate any missing required app group items from dependency preflight
    for (const dep of depReport.items) {
      if (dep.required && dep.status === 'missing' && !blockingIssues.some(b => b.includes(dep.target))) {
        blockingIssues.push(dep.message);
      }
    }

    return {
      ready: blockingIssues.length === 0 && depReport.ready,
      hasActiveSession: Boolean(activeSession),
      hasActiveBreak: Boolean(activeBreak),
      trackingEnabled: this.settings.get().trackingEnabled,
      focusMinutes: config.focusMinutes,
      intention: config.intentionTemplate,
      scoutMode: config.scoutMode,
      items,
      blockingIssues
    };
  }

  async start(input: WorkspaceConfig, options?: { signal?: AbortSignal }): Promise<WorkspaceStartResult> {
    const config = this.saveConfig(input);
    const presetId = config.id || PRESET_ID;
    const apps = this.getWorkspaceApps(presetId);
    const depReport = await checkWorkspaceDependencies(config, apps);
    const runId = randomUUID();
    const now = new Date().toISOString();

    if (!depReport.ready) {
      return {
        started: false,
        runId,
        focusSession: null,
        launchResults: depReport.items.filter(i => i.status === 'missing').map(i => ({
          id: (i.id === 'ide' || i.id === 'project' || i.id === 'terminal' || i.id === 'docs' || i.id === 'workingDirectory') ? i.id : 'ide',
          label: i.label,
          status: 'failed',
          message: i.message
        })),
        message: depReport.blockingIssues.join(' ') || 'Workspace dependencies are missing.'
      };
    }

    const abortController = new AbortController();
    this.activeAbortControllers.set(runId, abortController);
    if (options?.signal) {
      options.signal.addEventListener('abort', () => abortController.abort(), { once: true });
    }

    this.storage.raw.prepare(`INSERT INTO workspace_runs
      (id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at, completed_at, focus_session_id, config_snapshot_json)
      VALUES (?, ?, ?, ?, ?, 'preparing', '[]', ?, NULL, NULL, ?)`)
      .run(runId, presetId, config.name, config.intentionTemplate, config.focusMinutes, now, JSON.stringify(config));

    const effective = this.getEffectiveConfig(presetId);
    const varContext: VariableContext = {
      projectDir: effective.projectPath,
      date: new Date().toISOString().slice(0, 10),
      time: new Date().toTimeString().slice(0, 5),
      workspaceName: effective.name,
      userHome: os.homedir(),
      workingDirectory: effective.workingDirectory || effective.projectPath,
      customVariables: effective.variables
    };

    const resolvedProjectPath = validateAndInterpolateVariables(effective.projectPath, varContext);
    const rawCwd = effective.workingDirectory || effective.projectPath;
    const cwd = validateAndInterpolateVariables(rawCwd, varContext);
    const customArgs = parseLaunchArgs(effective.launchArgs).map(arg => validateAndInterpolateVariables(arg, varContext));
    const ideArgs = [...customArgs, resolvedProjectPath];

    const specs: AppLaunchSpec[] = [
      {
        id: 'ide',
        label: primaryAppLabel(effective.kind),
        executablePath: effective.idePath,
        arguments: ideArgs,
        workingDirectory: cwd,
        env: effective.envVars,
        launchOrder: 0,
        delaySeconds: 0,
        required: true,
        healthCheck: 'process_spawn'
      }
    ];

    for (const app of apps) {
      if (app.enabled === false) continue;
      const appArgs = (app.arguments ?? []).map(arg => validateAndInterpolateVariables(arg, varContext));
      const appCwd = app.workingDirectory ? validateAndInterpolateVariables(app.workingDirectory, varContext) : cwd;
      const appTarget = app.healthCheckTarget ? validateAndInterpolateVariables(app.healthCheckTarget, varContext) : undefined;

      specs.push({
        id: app.id ?? `app-${randomUUID()}`,
        label: app.label,
        executablePath: app.executablePath,
        arguments: appArgs,
        workingDirectory: appCwd,
        env: effective.envVars,
        launchOrder: app.launchOrder ?? 1,
        delaySeconds: app.delaySeconds ?? 0,
        required: Boolean(app.required),
        healthCheck: app.healthCheck ?? 'process_spawn',
        healthCheckTarget: appTarget,
        targetDisplayIndex: app.targetDisplayIndex,
        dependsOn: app.dependsOn,
        waitForProcessTimeoutSeconds: app.waitForProcessTimeoutSeconds
      });
    }

    if (effective.terminalPath) {
      specs.push({
        id: 'terminal',
        label: 'Terminal',
        executablePath: effective.terminalPath,
        arguments: [],
        workingDirectory: cwd,
        env: effective.envVars,
        launchOrder: 98,
        delaySeconds: 0,
        required: false,
        healthCheck: 'process_spawn'
      });
    }

    const { results, hasRequiredFailure } = await orchestrateWorkspaceLaunch(specs, { signal: abortController.signal });

    const launchResults: WorkspaceLaunchResult[] = results.map(r => ({
      id: (r.id === 'ide' || r.id === 'project' || r.id === 'terminal' || r.id === 'docs' || r.id === 'workingDirectory') ? r.id : 'ide',
      label: r.label,
      status: (r.status === 'launched' ? 'launched' : r.status === 'failed' ? 'failed' : 'skipped') as WorkspaceLaunchResult['status'],
      message: r.message
    }));

    if (hasRequiredFailure || abortController.signal.aborted) {
      const finalStatus = abortController.signal.aborted ? 'cancelled' : 'failed';
      this.finishRun(runId, finalStatus, launchResults);
      this.activeAbortControllers.delete(runId);
      return {
        started: false,
        runId,
        focusSession: null,
        launchResults,
        message: abortController.signal.aborted
          ? 'Workspace launch cancelled by user.'
          : 'A required application could not be launched. Your focus session was not started.'
      };
    }

    if (config.docsUrl && !isHttpsUrl(config.docsUrl)) {
      launchResults.push({ id: 'docs', label: 'Documentation', status: 'failed', message: 'Skipped because documentation links must use HTTPS.' });
    } else if (config.docsUrl) {
      try {
        await shell.openExternal(config.docsUrl);
        launchResults.push({ id: 'docs', label: 'Documentation', status: 'launched', message: 'Documentation opened in the default browser.' });
      } catch (error) {
        launchResults.push({ id: 'docs', label: 'Documentation', status: 'failed', message: errorMessage(error, 'Could not open documentation.') });
      }
    } else {
      launchResults.push({ id: 'docs', label: 'Documentation', status: 'skipped', message: 'Not configured.' });
    }

    if (config.browserShortcuts?.length) {
      for (const sc of config.browserShortcuts) {
        if (isValidUrl(sc.url)) {
          try {
            await shell.openExternal(sc.url);
          } catch {}
        }
      }
    }

    const taskId = randomUUID();
    const taskTitle = config.intentionTemplate.trim();
    this.companion.setWorkspaceMode(config.scoutMode);
    this.storage.raw.prepare('INSERT INTO tasks (id, title, project_id, created_at, completed_at) VALUES (?, ?, ?, ?, NULL)').run(taskId, taskTitle, config.projectId ?? null, new Date().toISOString());
    let focusSession: FocusSession;
    try {
      focusSession = this.focus.start({ taskId, taskTitle, plannedMinutes: config.focusMinutes, workspaceRunId: runId });
    } catch (error) {
      this.storage.raw.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
      this.companion.clearWorkspaceMode();
      this.finishRun(runId, 'failed', launchResults);
      this.activeAbortControllers.delete(runId);
      return { started: false, runId, focusSession: null, launchResults, message: errorMessage(error, 'Applications opened, but the focus session could not start.') };
    }

    this.finishRun(runId, 'running', launchResults, focusSession.id);
    this.activeAbortControllers.delete(runId);

    if (this.settings.get().showCompanion) {
      this.companion.open();
      this.companion.emit('welcome', `${config.name} is ready. I'll stay nearby while you work on ${taskTitle}.`);
    }

    const partialCount = results.filter(r => r.status === 'failed' && !r.required).length;
    const readyMessage = partialCount > 0
      ? `Your ${config.name.toLowerCase()} is ready with ${partialCount} optional application warning(s). Scout is with you.`
      : `Your ${config.name.toLowerCase()} is ready. Scout is with you.`;

    return { started: true, runId, focusSession, launchResults, message: readyMessage };
  }

  private ensureStarterPresets() {
    this.ensureWorkspaceAppsTable();
    this.ensureDefaultPreset();
    const kinds: Array<NonNullable<WorkspaceConfig['kind']>> = ['study', 'writing', 'design', 'deep-work', 'freelance', 'custom'];
    for (const kind of kinds) {
      const id = `starter-${kind}`;
      const exists = this.storage.raw.prepare('SELECT id FROM workspace_presets WHERE id=?').get(id);
      if (!exists) {
        const template = WORKSPACE_TEMPLATES[kind];
        this.saveConfig({
          ...DEFAULT_WORKSPACE_CONFIG,
          ...template,
          id,
          kind,
          idePath: '',
          projectPath: '',
          terminalPath: '',
          docsUrl: '',
          launchArgs: '',
          workingDirectory: ''
        });
      }
    }
  }

  private ensureWorkspaceAppsTable() {
    this.storage.raw.exec(`
      CREATE TABLE IF NOT EXISTS p2_workspace_apps (
        id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, label TEXT NOT NULL, executable_path TEXT NOT NULL,
        arguments_json TEXT NOT NULL DEFAULT '[]', working_directory TEXT NOT NULL DEFAULT '', launch_order INTEGER NOT NULL DEFAULT 0,
        delay_seconds INTEGER NOT NULL DEFAULT 0, required INTEGER NOT NULL DEFAULT 0, health_check TEXT NOT NULL DEFAULT 'process_spawn',
        health_check_target TEXT NOT NULL DEFAULT '', target_display_index INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_p2_workspace_apps ON p2_workspace_apps(preset_id,launch_order);
    `);
    try { this.storage.raw.exec("ALTER TABLE p2_workspace_apps ADD COLUMN depends_on_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
    try { this.storage.raw.exec("ALTER TABLE p2_workspace_apps ADD COLUMN wait_for_timeout_seconds INTEGER NOT NULL DEFAULT 15"); } catch {}
  }

  private ensureDefaultPreset() {
    const exists = this.storage.raw.prepare('SELECT id FROM workspace_presets WHERE id = ?').get(PRESET_ID);
    if (!exists) this.saveConfig(DEFAULT_WORKSPACE_CONFIG);
  }

  private recoverInterruptedRuns() {
    this.storage.raw.prepare("UPDATE workspace_runs SET status = 'failed', completed_at = ? WHERE status = 'preparing'").run(new Date().toISOString());
  }

  private finishRun(runId: string, status: string, results: WorkspaceLaunchResult[], focusSessionId: string | null = null) {
    const completedAt = status === 'running' ? null : new Date().toISOString();
    this.storage.raw.prepare('UPDATE workspace_runs SET status = ?, launch_results_json = ?, completed_at = ?, focus_session_id = ? WHERE id = ?')
      .run(status, JSON.stringify(results), completedAt, focusSessionId, runId);
  }
}

function primaryAppLabel(kind?: WorkspaceConfig['kind']): string {
  switch (kind) {
    case 'study': return 'Study application';
    case 'writing': return 'Writing application';
    case 'design': return 'Design application';
    case 'deep-work': return 'Primary application';
    case 'freelance': return 'Work application';
    default: return 'Primary application';
  }
}

function pathKey(value: string): string {
  return value.trim().replaceAll('/', '\\').toLowerCase();
}

function normalizeConfig(input: WorkspaceConfig): WorkspaceConfig {
  return {
    ...input,
    projectId: input.projectId ?? null,
    name: input.name.trim(),
    intentionTemplate: input.intentionTemplate.trim(),
    idePath: input.idePath.trim(),
    projectPath: input.projectPath.trim(),
    terminalPath: input.terminalPath.trim(),
    docsUrl: input.docsUrl.trim(),
    launchArgs: (input.launchArgs ?? '').trim(),
    workingDirectory: (input.workingDirectory ?? '').trim()
  };
}

function parseLaunchArgs(argsString?: string): string[] {
  if (!argsString || !argsString.trim()) return [];
  const matches = argsString.trim().match(/"[^"]*"|'[^']*'|\S+/g);
  if (!matches) return [];
  return matches.map(arg => arg.replace(/^["']|["']$/g, ''));
}

async function isFile(path: string): Promise<boolean> {
  if (!path || !isAbsolute(path)) return false;
  try {
    await access(path);
    return (await stat(path)).isFile() && extname(path).toLowerCase() === '.exe';
  } catch {
    return false;
  }
}

async function isDirectory(path: string): Promise<boolean> {
  if (!path || !isAbsolute(path)) return false;
  try {
    await access(path);
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function launchExecutable(executablePath: string, args: string[], cwd: string, hideWindow = true): Promise<void> {
  if (process.platform !== 'win32') return Promise.reject(new Error('Windows application launching is supported only on Windows.'));
  if (!isAbsolute(executablePath) || !isAbsolute(cwd)) return Promise.reject(new Error('Application and working directory paths must be absolute.'));
  if (extname(executablePath).toLowerCase() !== '.exe') return Promise.reject(new Error('Choose a Windows .exe application.'));
  return new Promise((resolve, reject) => {
    const child = spawn(executablePath, args, { cwd, shell: false, windowsHide: hideWindow, detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function parseLaunchResults(value: string): WorkspaceLaunchResult[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is WorkspaceLaunchResult => Boolean(item) && typeof item === 'object'
      && ['ide', 'project', 'terminal', 'docs', 'workingDirectory'].includes(String((item as { id?: unknown }).id))
      && typeof (item as { label?: unknown }).label === 'string'
      && ['launched', 'failed', 'skipped'].includes(String((item as { status?: unknown }).status))
      && typeof (item as { message?: unknown }).message === 'string');
  } catch {
    return [];
  }
}

function parseConfigSnapshot(value: string): WorkspaceConfig | null {
  try {
    const parsed = JSON.parse(value) as Partial<WorkspaceConfig>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.name !== 'string' || typeof parsed.intentionTemplate !== 'string') return null;
    return { ...DEFAULT_WORKSPACE_CONFIG, ...parsed };
  } catch {
    return null;
  }
}
