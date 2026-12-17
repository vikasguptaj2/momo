import { randomUUID } from 'node:crypto';
import { win32 } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { shell } from 'electron';
import { workspaceConfigSchema, workspaceAppGroupItemSchema } from '../../shared/validation.js';
import type { WorkContext, WorkPreview } from '../../shared/work.js';
import { workInput, prepareResources, validDocument, type LaunchPlan, type WorkInput } from './work_plan.js';
import type {
  FocusSession,
  WorkspaceConfig,
  WorkspaceLaunchResult,
  WorkspacePreview,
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
  calculateWorkspaceAnalytics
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

type WorkSource = {
  config: WorkspaceConfig;
  apps: P2WorkspaceAppInput[];
  taskId: string | null;
  taskTitle: string;
  projectName: string | null;
  resuming: boolean;
  nextStep: string | null;
};

type Review = {
  input: WorkInput;
  source: WorkSource;
  plan: LaunchPlan;
  runId: string;
  expiresAt: number;
};

export class WorkspaceService {
  private readonly reviews = new Map<string, Review>();
  private readonly approvedFiles = new Set<string>();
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
    this.storage.raw.exec('CREATE INDEX IF NOT EXISTS idx_breadcrumbs_session ON breadcrumbs(session_id, created_at)');
    for (const preset of this.listPresets(true)) {
      if (preset.idePath) this.approvedExecutablePaths.add(pathKey(preset.idePath));
      if (preset.terminalPath) this.approvedExecutablePaths.add(pathKey(preset.terminalPath));
      if (preset.projectPath) this.approvedFolderPaths.add(pathKey(preset.projectPath));
      if (preset.workingDirectory) this.approvedFolderPaths.add(pathKey(preset.workingDirectory));
      if (preset.resourcePath) this.approvedFiles.add(pathKey(preset.resourcePath));
    }
  }

  getConfig(id = PRESET_ID): WorkspaceConfig & { isArchived?: boolean } {
    const row = this.storage.raw.prepare('SELECT config_json, is_archived FROM workspace_presets WHERE id = ?').get(id) as { config_json: string; is_archived?: number } | undefined;
    if (!row) return { ...DEFAULT_WORKSPACE_CONFIG, id };
    try {
      const parsed = JSON.parse(row.config_json) as Partial<WorkspaceConfig>;
      return { ...workspaceConfigSchema.strip().parse({ ...DEFAULT_WORKSPACE_CONFIG, ...parsed, id }), isArchived: Boolean(row.is_archived) };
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
    const rows = this.storage.raw.prepare(`
      SELECT r.*, f.accumulated_seconds, f.status AS focus_status, f.planned_minutes
      FROM workspace_runs r LEFT JOIN focus_sessions f ON f.id=r.focus_session_id
      ORDER BY r.started_at DESC, r.rowid DESC LIMIT ?
    `).all(safeLimit) as Array<{
      accumulated_seconds: number | null; focus_status: FocusSession['status'] | null; planned_minutes: number | null;
      id: string; preset_id: string | null; preset_name: string; task_title: string; focus_minutes: number; status: WorkspaceRunHistoryItem['status']; launch_results_json: string; started_at: string; completed_at: string | null; focus_session_id: string | null; config_snapshot_json: string;
    }>;
    return rows.map(row => ({
      id: row.id,
      presetId: row.preset_id,
      presetName: row.preset_name,
      taskTitle: row.task_title,
      focusMinutes: row.planned_minutes ?? row.focus_minutes,
      actualSeconds: row.accumulated_seconds ?? undefined,
      focusStatus: row.focus_status ?? undefined,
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
    this.saveConfig(workspaceConfigSchema.parse(config));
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

  getWorkspaceApps(presetId: string, seen = new Set<string>()): P2WorkspaceAppInput[] {
    if (seen.has(presetId) || seen.size > 20) throw new Error('Check this workspace’s parent profiles for a cycle.');
    seen.add(presetId);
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
        return this.getWorkspaceApps(preset.baseWorkspaceId, seen);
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
    // Foreign machine paths and command lines must never become approved launch targets.
    const saved = this.saveConfig({
      ...preset, baseWorkspaceId: null, projectId: null, routineId: null,
      idePath: '', terminalPath: '', projectPath: '', workingDirectory: '', resourcePath: '',
      envVars: {}, variables: {}, launchArgs: ''
    });
    for (const r of appRules) {
      this.saveAppRule(saved.id!, r.appName, r.category);
    }
    const tableExists = this.storage.raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='p2_workspace_apps'").get();
    if (tableExists) {
      for (const app of workspaceApps) {
        this.saveWorkspaceApp({
          ...app, presetId: saved.id!, enabled: false, executablePath: '', arguments: [],
          workingDirectory: '', healthCheck: 'process_spawn', healthCheckTarget: ''
        });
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
    const preset = row && parseConfigSnapshot(row.config_snapshot_json);
    if (!row || !preset) throw new Error('No saved resources are available for this session.');
    const snapshot = captureWorkspaceStateSnapshot(runId, preset, [], displays);
    const saved = JSON.parse(row.config_snapshot_json) as { appSnapshot?: WorkspaceStateSnapshot['apps'] };
    if (saved.appSnapshot) snapshot.apps = saved.appSnapshot;
    return snapshot;
  }

  async restoreRunState(
    request: WorkspaceRestoreRequest,
    options?: { spawner?: (executable: string, args: string[], spawnOptions: any) => Promise<{ pid?: number; exitCode?: number }> }
  ): Promise<WorkspaceRestoreResult> {
    const snapshot = await this.captureRunStateSnapshot(request.snapshot.runId);
    if (!isDeepStrictEqual(snapshot.apps, request.snapshot.apps)) throw new Error('The saved applications do not match this request.');
    return restoreWorkspaceState({ ...request, snapshot }, options);
  }

  getAnalytics(days = 30): WorkspaceAnalyticsSummary {
    const rows = this.storage.raw.prepare('SELECT preset_id, preset_name, status, started_at, completed_at, focus_minutes, launch_results_json FROM workspace_runs ORDER BY started_at DESC').all() as any[];
    return calculateWorkspaceAnalytics(rows, days);
  }

  cancelRun(runId: string): boolean {
    const active = this.activeAbortControllers.get(runId);
    if (!active) return false;
    active.abort();
    return true;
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

  isApprovedApplication(input: P2WorkspaceAppInput): boolean {
    const file = pathKey(input.executablePath);
    return this.approvedExecutablePaths.has(file) || this.getWorkspaceApps(input.presetId).some(app =>
      app.id === input.id && pathKey(app.executablePath) === file);
  }

  approveExecutableSelection(path: string) {
    this.approvedExecutablePaths.add(pathKey(path));
  }

  approveFolderSelection(path: string) {
    this.approvedFolderPaths.add(pathKey(path));
  }

  approveFileSelection(path: string) {
    if (!validDocument(path)) throw new Error('Choose a supported document or image.');
    this.approvedFiles.add(pathKey(path));
  }

  saveConfig(input: WorkspaceConfig): WorkspaceConfig {
    const config = normalizeConfig(input);
    const presetId = config.id || PRESET_ID;
    const current = this.getConfig(presetId);
    if (config.resourcePath && (!validDocument(config.resourcePath) || !this.approvedFiles.has(pathKey(config.resourcePath)))) {
      throw new Error('Choose a document using the file picker.');
    }
    if (config.baseWorkspaceId === presetId) throw new Error('A workspace cannot be its own parent.');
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


  latestWork(runId?: unknown): WorkContext | null {
    const id = z.string().uuid().optional().parse(runId);
    const row = this.storage.raw.prepare(`
      SELECT r.id AS runId, r.preset_id AS presetId, r.preset_name AS presetName,
        f.id AS sessionId, f.task_id AS taskId, f.task_title AS taskTitle, f.status,
        f.accumulated_seconds AS actualSeconds, t.project_id AS projectId,
        r.config_snapshot_json AS snapshot,
        COALESCE(NULLIF(ref.next_action, ''), (
          SELECT text FROM breadcrumbs WHERE session_id=f.id
          ORDER BY created_at DESC, rowid DESC LIMIT 1
        )) AS nextStep
      FROM workspace_runs r
      JOIN focus_sessions f ON f.id=r.focus_session_id AND f.workspace_run_id=r.id
      JOIN workspace_presets p ON p.id=r.preset_id
      LEFT JOIN tasks t ON t.id=f.task_id
      LEFT JOIN session_reflections ref ON ref.session_id=f.id
      WHERE ${id ? 'r.id=?' : `f.status IN ('running','paused') OR (
        p.is_archived=0 AND (
          (t.is_archived=0 AND t.status NOT IN ('completed','cancelled') AND t.completed_at IS NULL)
          OR (f.task_id IS NULL AND (f.status='cancelled' OR COALESCE(ref.outcome,'') != 'completed'))
        )
      )`}
      ORDER BY r.started_at DESC, r.rowid DESC LIMIT 1
    `).get(...(id ? [id] : [])) as WorkContext & { snapshot: string } | undefined;
    if (!row) return null;
    const { snapshot, ...context } = row;
    const original = parseConfigSnapshot(snapshot);
    if (!context.taskId) context.projectId = original?.projectId ?? null;
    if (original && Number.isInteger(original.breakMinutes) && original.breakMinutes >= 1 && original.breakMinutes <= 60) {
      context.breakMinutes = original.breakMinutes;
    }
    const current = context.status === 'running' && this.focus.current();
    if (current && current.id === context.sessionId) context.actualSeconds = this.focus.getRunningElapsedSeconds(current);
    return context;
  }

  private resolveWork(input: WorkInput): WorkSource {
    const { presetId } = input;
    const preset = this.storage.raw.prepare('SELECT is_archived FROM workspace_presets WHERE id=?').get(presetId) as { is_archived: number } | undefined;
    if (!preset || preset.is_archived) throw new Error('Choose an available workspace.');
    const previous = input.runId ? this.latestWork(input.runId) : null;
    if (input.runId && (!previous || previous.presetId !== presetId || (input.taskId && input.taskId !== previous.taskId))) {
      throw new Error('This session does not match the selected workspace or task. Review your selection.');
    }
    const resuming = previous?.status === 'paused';
    const config = normalizeConfig(this.getEffectiveConfig(presetId));
    const apps = this.getWorkspaceApps(presetId).filter(a => a.enabled !== false).map(a => workspaceAppGroupItemSchema.parse(a));
    const taskId = previous?.taskId ?? input.taskId ?? null;
    let taskTitle = previous?.taskTitle ?? config.intentionTemplate;
    let nextStep = previous?.nextStep ?? null;
    if (taskId) {
      const task = this.storage.raw.prepare(`SELECT title, project_id FROM tasks
        WHERE id=? AND is_archived=0 AND completed_at IS NULL AND status NOT IN ('completed','cancelled')`)
        .get(taskId) as { title: string; project_id: string | null } | undefined;
      if (!task) throw new Error('Choose an unfinished task that is still available.');
      if (config.projectId && config.projectId !== task.project_id) throw new Error('The task belongs to a different project. Review the project selection.');
      config.projectId = task.project_id;
      if (!resuming) taskTitle = task.title;
      if (!nextStep) {
        const crumb = this.storage.raw.prepare('SELECT text FROM breadcrumbs WHERE task_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1')
          .get(taskId) as { text: string } | undefined;
        nextStep = crumb?.text ?? null;
      }
    }
    const project = config.projectId && this.storage.raw.prepare("SELECT name FROM projects WHERE id=? AND status NOT IN ('archived','completed')")
      .get(config.projectId) as { name: string } | undefined;
    if (config.projectId && !project) throw new Error('Choose an available project.');
    return { config, apps, taskId, taskTitle, nextStep, projectName: project ? project.name : null, resuming };
  }

  private describeLaunch(config: WorkspaceConfig, plan: LaunchPlan, resumeId?: string): WorkspacePreview {
    const activeSession = this.focus.current();
    const activeBreak = this.breaks?.current();
    const blockingIssues = [...plan.blockingIssues];
    if (resumeId) {
      if (activeSession?.status !== 'paused' || activeSession.workspaceRunId !== resumeId) {
        blockingIssues.push('The paused session has changed. Check your current session.');
      }
    } else if (activeSession) blockingIssues.push('Finish or cancel your current focus session before starting a workspace.');
    if (activeBreak) blockingIssues.push('Finish or cancel your active break before starting a workspace.');
    if (this.activeAbortControllers.size) blockingIssues.push('A workspace is already opening.');
    return {
      ready: !blockingIssues.length,
      hasActiveSession: Boolean(activeSession),
      hasActiveBreak: Boolean(activeBreak),
      trackingEnabled: this.settings.get().trackingEnabled,
      focusMinutes: resumeId && activeSession ? activeSession.plannedMinutes : config.focusMinutes,
      intention: config.intentionTemplate,
      scoutMode: config.scoutMode,
      items: plan.items,
      blockingIssues
    };
  }

  async preview(input: WorkspaceConfig): Promise<WorkspacePreview> {
    const config = normalizeConfig(input);
    const plan = await prepareResources(config, this.getWorkspaceApps(config.id || PRESET_ID));
    return this.describeLaunch(config, plan);
  }

  async prepareWork(raw: unknown): Promise<WorkPreview> {
    const input = workInput.parse(raw);
    const source = this.resolveWork(input);
    const { config, apps, resuming, taskTitle, projectName, nextStep } = source;
    const plan = await prepareResources(config, apps);
    const runId = resuming ? input.runId! : randomUUID();
    const preview = this.describeLaunch(config, plan, resuming ? runId : undefined);
    const token = preview.ready ? randomUUID() : null;
    if (token) {
      for (const [id, review] of this.reviews) {
        if (review.expiresAt <= Date.now() || this.reviews.size >= 6) this.reviews.delete(id);
      }
      this.reviews.set(token, { input, source, plan, runId, expiresAt: Date.now() + 300_000 });
    }
    return { ...preview, intention: taskTitle, runId, token, resuming, projectName, nextStep };
  }

  async confirmWork(raw: unknown): Promise<WorkspaceStartResult & { presetId: string; resuming: boolean }> {
    const token = z.string().uuid().parse(raw);
    const review = this.reviews.get(token);
    this.reviews.delete(token);
    if (!review || review.expiresAt <= Date.now()) throw new Error('Review the launch again before starting.');
    const { input, source, plan, runId } = review;
    const { config, taskTitle, taskId, resuming } = source;
    const { presetId } = input;
    const check = this.describeLaunch(config, plan, resuming ? runId : undefined);
    if (!check.ready) throw new Error(check.blockingIssues.join(' '));
    const ensureUnchanged = () => {
      if (!isDeepStrictEqual(source, this.resolveWork(input))) throw new Error('Your work changed. Review the launch again.');
    };
    ensureUnchanged();

    const release = this.focus.reserveForWorkspace(runId);
    const controller = new AbortController();
    this.activeAbortControllers.set(runId, controller);
    const launchResults: WorkspaceLaunchResult[] = [];
    let focusSession: FocusSession;
    try {
      if (!resuming) {
        // Keep the actual checked arguments for historical restores, independent of future edits.
        const appSnapshot = plan.specs.map(s => ({
          appId: s.id, label: s.label, executablePath: s.executablePath, processName: win32.basename(s.executablePath),
          arguments: s.arguments, workingDirectory: s.workingDirectory, required: s.required,
          targetDisplayIndex: s.targetDisplayIndex ?? 0
        }));
        const snapshot = JSON.stringify({ ...config, envVars: undefined, variables: undefined, appSnapshot });
        this.storage.raw.prepare(`INSERT INTO workspace_runs
          (id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at, config_snapshot_json)
          VALUES (?, ?, ?, ?, ?, 'preparing', '[]', ?, ?)`)
          .run(runId, presetId, config.name, taskTitle, config.focusMinutes, new Date().toISOString(), snapshot);
      }
      const { signal } = controller;
      const skip = new Set(plan.items.filter(i => i.status === 'missing').map(i => i.id));
      for (const item of plan.items.filter(i => skip.has(i.id))) {
        launchResults.push({ id: item.id, label: item.label, status: 'failed', message: item.message || 'Unavailable.' });
      }
      const specs = plan.specs.filter(s => !skip.has(s.id));
      const launched = await orchestrateWorkspaceLaunch(specs, { signal });
      for (const { id, label, status, message } of launched.results) {
        launchResults.push({ id, label, status: status === 'cancelled' ? 'skipped' : status, message });
      }
      if (launched.hasRequiredFailure) throw new Error('A required application could not open.');
      for (const { id, label, type, target } of plan.resources) {
        signal.throwIfAborted();
        try {
          if (type === 'link') await shell.openExternal(target);
          else {
            const error = await shell.openPath(target);
            if (error) throw new Error(error);
          }
          launchResults.push({ id, label, status: 'launched', message: 'Opened.' });
        } catch (error) {
          launchResults.push({ id, label, status: 'failed', message: errorMessage(error, 'Could not open this resource.') });
          throw new Error('Check the resource and try again.');
        }
      }
      signal.throwIfAborted();
      ensureUnchanged();
      focusSession = this.storage.raw.transaction(() => {
        if (resuming) return this.focus.resume(runId);
        const session = this.focus.start({ taskId, taskTitle, plannedMinutes: config.focusMinutes, workspaceRunId: runId });
        this.finishRun(runId, 'running', launchResults, session.id);
        return session;
      })();
    } catch (error) {
      const cancelled = controller.signal.aborted;
      if (!resuming) this.finishRun(runId, cancelled ? 'cancelled' : 'failed', launchResults);
      return {
        started: false, runId, presetId, resuming, focusSession: null, launchResults,
        message: cancelled ? 'Launch cancelled.' : errorMessage(error, 'Your workspace could not open.')
      };
    } finally {
      release();
      this.activeAbortControllers.delete(runId);
    }
    this.companion.setWorkspaceMode(config.scoutMode);
    if (this.settings.get().showCompanion) {
      this.companion.open();
      this.companion.emit('welcome', `${config.name} is ready. I’ll stay nearby while you work on ${taskTitle}.`);
    }
    return {
      started: true, runId, presetId, resuming, focusSession, launchResults,
      message: launchResults.some(r => r.status !== 'launched')
        ? 'Your timer is running. Review the optional resources that could not open.'
        : resuming ? 'Your timer has resumed.' : 'Your focus session has started.'
    };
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

function pathKey(value: string): string {
  return value.trim().replaceAll('/', '\\').toLowerCase();
}

function normalizeConfig(raw: WorkspaceConfig): WorkspaceConfig {
  const input = workspaceConfigSchema.strip().parse(raw);
  return {
    ...input,
    projectId: input.projectId ?? null,
    name: input.name.trim(),
    intentionTemplate: input.intentionTemplate.trim(),
    idePath: input.idePath.trim(),
    projectPath: input.projectPath.trim(),
    resourcePath: (input.resourcePath ?? '').trim(),
    terminalPath: input.terminalPath.trim(),
    docsUrl: input.docsUrl.trim(),
    launchArgs: (input.launchArgs ?? '').trim(),
    workingDirectory: (input.workingDirectory ?? '').trim()
  };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function parseLaunchResults(value: string): WorkspaceLaunchResult[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is WorkspaceLaunchResult => Boolean(item) && typeof item === 'object'
      && typeof (item as { id?: unknown }).id === 'string'
      && typeof (item as { label?: unknown }).label === 'string'
      && ['launched', 'failed', 'skipped'].includes(String((item as { status?: unknown }).status))
      && typeof (item as { message?: unknown }).message === 'string');
  } catch {
    return [];
  }
}

function parseConfigSnapshot(value: string): WorkspaceConfig | null {
  try {
    const { appSnapshot: _snapshot, ...parsed } = JSON.parse(value) as Partial<WorkspaceConfig> & { appSnapshot?: unknown };
    if (!parsed || typeof parsed !== 'object' || typeof parsed.name !== 'string' || typeof parsed.intentionTemplate !== 'string') return null;
    return { ...DEFAULT_WORKSPACE_CONFIG, ...parsed };
  } catch {
    return null;
  }
}
