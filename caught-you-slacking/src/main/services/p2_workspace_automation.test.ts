import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { Storage } from '../database/storage.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { SettingsService } from './settings.js';
import { CompanionService } from './companion.js';
import { WorkspaceService, DEFAULT_WORKSPACE_CONFIG } from './workspace.js';
import {
  checkWorkspaceDependencies,
  orchestrateWorkspaceLaunch,
  captureWorkspaceStateSnapshot,
  restoreWorkspaceState,
  exportWorkspaceProfile,
  importWorkspaceProfile,
  calculateWorkspaceAnalytics,
  sanitizeEnvVars,
  WINDOWS_STATE_RESTORE_LIMITATION,
  type AppLaunchSpec
} from '../engines/workspace_engine.js';
import type {
  WorkspaceConfig,
  P2WorkspaceAppInput,
  WorkspaceRestoreRequest,
  WorkspaceDisplayLayout
} from '../../shared/types.js';

describe('P2.20 Advanced Workspace Automation', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const settings = new SettingsService(storage);
    const focus = new FocusService(storage, () => {});
    const breaks = new BreakService(storage, focus, () => {});
    const companion = new CompanionService(storage, () => {}, () => ({
      id: 'local',
      preferredName: 'Tester',
      userType: 'developer',
      currentGoal: 'Work effectively',
      shortTermObjective: '',
      workingDays: [1, 2, 3, 4, 5],
      workStartTime: '09:00',
      workEndTime: '17:00',
      breakStartTime: '12:00',
      breakEndTime: '12:30',
      quietStartTime: '22:00',
      quietEndTime: '08:00',
      timezone: 'UTC',
      communicationStyle: 'supportive',
      interactionFrequency: 'balanced',
      defaultFocusMinutes: 25,
      defaultBreakMinutes: 5,
      preferredRhythm: 'pomodoro',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));
    const workspace = new WorkspaceService(storage, focus, settings, companion, breaks);
    return { storage, settings, focus, breaks, companion, workspace };
  }

  describe('Import / Export Validation & Schema Independence', () => {
    it('exports a workspace profile conforming to schema version cys.workspace.v2', () => {
      const { workspace } = createHarness();
      const preset = workspace.saveConfig({
        ...DEFAULT_WORKSPACE_CONFIG,
        name: 'Backend Dev',
        envVars: { PORT: '3000', SAFE_KEY: 'abc' },
        browserShortcuts: [{ id: 'sc1', label: 'API Docs', url: 'https://api.example.com', category: 'docs' }]
      });

      workspace.saveAppRule(preset.id!, 'postgres.exe', 'productive');

      const pkg = workspace.exportPreset(preset.id!);
      expect(pkg.schemaVersion).toBe('cys.workspace.v2');
      expect(pkg.preset.name).toBe('Backend Dev');
      expect(pkg.preset.envVars?.PORT).toBe('3000');
      expect(pkg.preset.browserShortcuts?.[0]?.url).toBe('https://api.example.com');
      expect(pkg.appRules.some(r => r.appName === 'postgres.exe')).toBe(true);
    });

    it('sanitizes dangerous environment variables upon export and import', () => {
      const rawEnv = {
        NODE_OPTIONS: '--inspect=9229',
        LD_PRELOAD: '/malicious.so',
        SAFE_ENV: 'normal_value',
        INVALID_KEY$: 'bad'
      };
      const cleaned = sanitizeEnvVars(rawEnv);
      expect(cleaned.NODE_OPTIONS).toBeUndefined();
      expect(cleaned.LD_PRELOAD).toBeUndefined();
      expect(cleaned['INVALID_KEY$']).toBeUndefined();
      expect(cleaned.SAFE_ENV).toBe('normal_value');
    });

    it('rejects invalid or corrupted export packages during import', () => {
      const invalidPkg = {
        schemaVersion: 'cys.workspace.v999',
        preset: { name: '' }
      };
      expect(() => importWorkspaceProfile(invalidPkg)).toThrow();
    });

    it('regenerates unique IDs on import to prevent collision and ensure independence', () => {
      const { workspace } = createHarness();
      const originalPreset = workspace.createPreset('coding');

      const exported = workspace.exportPreset(originalPreset.id);
      const imported = workspace.importPreset(exported);

      expect(imported.id).not.toBe(originalPreset.id);
      expect(imported.name).toContain('(Imported)');

      // The original and imported presets coexist independently
      const list = workspace.listPresets();
      expect(list.some(p => p.id === originalPreset.id)).toBe(true);
      expect(list.some(p => p.id === imported.id)).toBe(true);
    });
  });

  describe('Template Clone Independence', () => {
    it('duplicates preset, app rules, and workspace apps with complete independence', () => {
      const { workspace, storage } = createHarness();
      const original = workspace.createPreset('study');
      workspace.saveAppRule(original.id, 'anki.exe', 'productive');

      // Add a workspace app to the original preset
      storage.raw.prepare(`INSERT INTO p2_workspace_apps (
        id, preset_id, label, executable_path, arguments_json, working_directory, launch_order, delay_seconds, required, health_check, health_check_target, target_display_index, enabled, created_at, updated_at
      ) VALUES ('app-1', ?, 'Anki Flashcards', 'C:\\Apps\\anki.exe', '[]', 'C:\\', 1, 0, 0, 'process_spawn', '', 0, 1, '2026-01-01', '2026-01-01')`)
      .run(original.id);

      const clone = workspace.duplicatePreset(original.id);
      expect(clone.id).not.toBe(original.id);
      expect(clone.name).toBe(`${original.name} (Copy)`);

      const originalApps = workspace.getWorkspaceApps(original.id);
      const cloneApps = workspace.getWorkspaceApps(clone.id);

      expect(originalApps).toHaveLength(1);
      expect(cloneApps).toHaveLength(1);
      expect(cloneApps[0]!.id).not.toBe(originalApps[0]!.id);
      expect(cloneApps[0]!.presetId).toBe(clone.id);

      // Deleting or modifying clone app leaves original untouched
      storage.raw.prepare('DELETE FROM p2_workspace_apps WHERE preset_id = ?').run(clone.id);
      expect(workspace.getWorkspaceApps(clone.id)).toHaveLength(0);
      expect(workspace.getWorkspaceApps(original.id)).toHaveLength(1);
    });
  });

  describe('Preflight Dependency Detection', () => {
    it('detects missing required executables and directories with clear reports', async () => {
      const config: WorkspaceConfig = {
        name: 'Missing Dep Workspace',
        intentionTemplate: 'Study',
        focusMinutes: 50,
        breakMinutes: 10,
        longBreakMinutes: 20,
        longBreakEvery: 3,
        idePath: 'C:\\NonExistent\\Editor.exe',
        projectPath: 'C:\\NonExistent\\ProjectFolder',
        terminalPath: 'C:\\NonExistent\\Terminal.exe',
        docsUrl: 'https://docs.example.com',
        scoutMode: 'quiet'
      };

      const apps: P2WorkspaceAppInput[] = [
        {
          presetId: 'w1',
          label: 'Required Tool',
          executablePath: 'C:\\Tools\\MissingRequired.exe',
          required: true
        },
        {
          presetId: 'w1',
          label: 'Optional Helper',
          executablePath: 'C:\\Tools\\MissingOptional.exe',
          required: false
        }
      ];

      // Custom deterministic mock file and directory checker
      const mockFileChecker = async (p: string) => p.includes('Editor.exe'); // Editor exists, but Project & Tools missing
      const mockDirChecker = async (p: string) => false; // Project folder missing

      const report = await checkWorkspaceDependencies(config, apps, {
        fileChecker: mockFileChecker,
        dirChecker: mockDirChecker
      });

      expect(report.ready).toBe(false);
      expect(report.missingRequiredCount).toBeGreaterThan(0);
      expect(report.blockingIssues.some(b => b.includes('Project directory must be configured') || b.includes('ProjectFolder'))).toBe(true);
      expect(report.items.some(i => i.label.includes('Optional Helper') && i.status === 'warning')).toBe(true);
    });

    it('allows launch with warnings when only optional dependencies are missing', async () => {
      const config: WorkspaceConfig = {
        name: 'Ready With Warnings',
        intentionTemplate: 'Code',
        focusMinutes: 50,
        breakMinutes: 10,
        longBreakMinutes: 20,
        longBreakEvery: 3,
        idePath: 'C:\\Valid\\IDE.exe',
        projectPath: 'C:\\Valid\\Project',
        terminalPath: 'C:\\Missing\\Terminal.exe', // optional
        docsUrl: '',
        scoutMode: 'quiet'
      };

      const apps: P2WorkspaceAppInput[] = [
        {
          presetId: 'w1',
          label: 'Optional Slack',
          executablePath: 'C:\\Apps\\Slack.exe',
          required: false
        }
      ];

      const report = await checkWorkspaceDependencies(config, apps, {
        fileChecker: async p => p.includes('IDE.exe'),
        dirChecker: async p => p.includes('Project')
      });

      expect(report.ready).toBe(true);
      expect(report.canLaunchWithWarnings).toBe(true);
      expect(report.missingRequiredCount).toBe(0);
      expect(report.missingOptionalCount).toBe(2); // Terminal and Slack
    });
  });

  describe('Sequential Launch Orchestration & Ordering', () => {
    it('executes applications strictly in launchOrder sequence', async () => {
      const launchedOrder: string[] = [];

      const specs: AppLaunchSpec[] = [
        {
          id: 'app-3',
          label: 'Third App',
          executablePath: 'C:\\app3.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 30,
          delaySeconds: 0,
          required: false,
          healthCheck: 'none'
        },
        {
          id: 'app-1',
          label: 'First App',
          executablePath: 'C:\\app1.exe',
          arguments: ['--flag'],
          workingDirectory: 'C:\\',
          launchOrder: 10,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none'
        },
        {
          id: 'app-2',
          label: 'Second App',
          executablePath: 'C:\\app2.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 20,
          delaySeconds: 0,
          required: false,
          healthCheck: 'none'
        }
      ];

      const mockSpawner = async (exe: string) => {
        launchedOrder.push(exe);
        return { pid: 1234 };
      };

      const result = await orchestrateWorkspaceLaunch(specs, { spawner: mockSpawner });
      expect(result.allSuccess).toBe(true);
      expect(launchedOrder).toEqual(['C:\\app1.exe', 'C:\\app2.exe', 'C:\\app3.exe']);
    });
  });

  describe('Cancellation Handling', () => {
    it('halts remaining launches and returns cancelled status when AbortSignal triggers', async () => {
      const controller = new AbortController();
      const launched: string[] = [];

      const specs: AppLaunchSpec[] = [
        {
          id: 'app-1',
          label: 'App 1',
          executablePath: 'C:\\app1.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 1,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none'
        },
        {
          id: 'app-2',
          label: 'App 2',
          executablePath: 'C:\\app2.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 2,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none'
        }
      ];

      const mockSpawner = async (exe: string) => {
        launched.push(exe);
        // User cancels launch after app1
        controller.abort();
        return { pid: 100 };
      };

      const result = await orchestrateWorkspaceLaunch(specs, {
        signal: controller.signal,
        spawner: mockSpawner
      });

      expect(launched).toEqual(['C:\\app1.exe']);
      expect(result.results[1]?.status).toBe('cancelled');
    });
  });

  describe('Partial Failure Handling (Optional vs Required)', () => {
    it('continues launch sequence when an optional application fails', async () => {
      const launched: string[] = [];

      const specs: AppLaunchSpec[] = [
        {
          id: 'app-1',
          label: 'Optional Helper',
          executablePath: 'C:\\fails.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 1,
          delaySeconds: 0,
          required: false,
          healthCheck: 'none'
        },
        {
          id: 'app-2',
          label: 'Required IDE',
          executablePath: 'C:\\success.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 2,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none'
        }
      ];

      const mockSpawner = async (exe: string) => {
        if (exe.includes('fails.exe')) {
          throw new Error('Access denied or executable missing.');
        }
        launched.push(exe);
        return { pid: 200 };
      };

      const result = await orchestrateWorkspaceLaunch(specs, { spawner: mockSpawner });
      expect(result.hasRequiredFailure).toBe(false);
      expect(result.allSuccess).toBe(false);
      expect(result.results[0]?.status).toBe('failed');
      expect(result.results[1]?.status).toBe('launched');
      expect(launched).toEqual(['C:\\success.exe']);
    });

    it('halts launch sequence immediately when a required application fails', async () => {
      const launched: string[] = [];

      const specs: AppLaunchSpec[] = [
        {
          id: 'app-1',
          label: 'Required DB',
          executablePath: 'C:\\db_fail.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 1,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none'
        },
        {
          id: 'app-2',
          label: 'Frontend',
          executablePath: 'C:\\frontend.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 2,
          delaySeconds: 0,
          required: false,
          healthCheck: 'none'
        }
      ];

      const mockSpawner = async (exe: string) => {
        if (exe.includes('db_fail.exe')) throw new Error('Port collision.');
        launched.push(exe);
        return { pid: 300 };
      };

      const result = await orchestrateWorkspaceLaunch(specs, { spawner: mockSpawner });
      expect(result.hasRequiredFailure).toBe(true);
      expect(result.results[0]?.status).toBe('failed');
      expect(result.results[1]?.status).toBe('skipped');
      expect(launched).toHaveLength(0);
    });
  });

  describe('State Snapshot & User-Confirmed Restoration', () => {
    it('captures process metadata and multi-monitor bounds without screenshots or window content', () => {
      const config: WorkspaceConfig = {
        id: 'ws-snap',
        name: 'Full Stack',
        intentionTemplate: 'Sprint',
        focusMinutes: 50,
        breakMinutes: 10,
        longBreakMinutes: 20,
        longBreakEvery: 3,
        idePath: 'C:\\VSCode\\Code.exe',
        projectPath: 'C:\\Projects\\App',
        terminalPath: '',
        docsUrl: '',
        scoutMode: 'quiet'
      };

      const apps: P2WorkspaceAppInput[] = [
        {
          id: 'app-browser',
          presetId: 'ws-snap',
          label: 'Chrome Dev',
          executablePath: 'C:\\Chrome\\chrome.exe',
          arguments: ['--new-window'],
          targetDisplayIndex: 1
        }
      ];

      const displays: WorkspaceDisplayLayout[] = [
        { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, isPrimary: true, scaleFactor: 1 },
        { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, isPrimary: false, scaleFactor: 1.25 }
      ];

      const snapshot = captureWorkspaceStateSnapshot('run-123', config, apps, displays);
      expect(snapshot.presetName).toBe('Full Stack');
      expect(snapshot.displays).toHaveLength(2);
      expect(snapshot.apps).toHaveLength(2);
      expect(snapshot.apps[1]?.targetDisplayIndex).toBe(1);
      expect(snapshot.limitations).toContain(WINDOWS_STATE_RESTORE_LIMITATION);

      // Verify no sensitive window pixels/screenshots exist in metadata
      expect((snapshot as any).screenshot).toBeUndefined();
      expect((snapshot as any).windowContents).toBeUndefined();
    });

    it('requires explicit user confirmation before restoring application state', async () => {
      const unconfirmedReq: WorkspaceRestoreRequest = {
        snapshot: {
          runId: 'r1',
          presetId: 'p1',
          presetName: 'Test',
          timestamp: '2026-01-01',
          displays: [],
          apps: [{ label: 'App', executablePath: 'C:\\app.exe', processName: 'app.exe', arguments: [] }],
          limitations: []
        },
        confirmRestore: false
      };

      await expect(restoreWorkspaceState(unconfirmedReq)).rejects.toThrow(/confirmation is required/i);
    });

    it('restores user-selected subset of applications and supplies recovery actions on failure', async () => {
      const req: WorkspaceRestoreRequest = {
        snapshot: {
          runId: 'r1',
          presetId: 'p1',
          presetName: 'Test',
          timestamp: '2026-01-01',
          displays: [],
          apps: [
            { appId: 'a1', label: 'App 1', executablePath: 'C:\\app1.exe', processName: 'app1.exe', arguments: [] },
            { appId: 'a2', label: 'App 2', executablePath: 'C:\\app2.exe', processName: 'app2.exe', arguments: [] }
          ],
          limitations: [WINDOWS_STATE_RESTORE_LIMITATION]
        },
        selectedAppIds: ['a1'], // Only restore a1
        confirmRestore: true
      };

      const restored: string[] = [];
      const mockSpawner = async (exe: string) => {
        restored.push(exe);
        return { pid: 400 };
      };

      const result = await restoreWorkspaceState(req, { spawner: mockSpawner });
      expect(result.restored).toBe(true);
      expect(result.restoredCount).toBe(1);
      expect(restored).toEqual(['C:\\app1.exe']);
    });
  });

  describe('Workspace Run Analytics & Historical Retention', () => {
    it('aggregates launch success rates, average duration, and most-used workspaces', () => {
      const now = Date.now();
      const runs = [
        {
          preset_id: 'ws-1',
          preset_name: 'Coding',
          status: 'completed',
          started_at: new Date(now - 3 * 86_400_000).toISOString(),
          completed_at: new Date(now - 3 * 86_400_000 + 2000).toISOString(),
          focus_minutes: 50,
          launch_results_json: JSON.stringify([{ id: 'ide', label: 'IDE', status: 'launched' }])
        },
        {
          preset_id: 'ws-1',
          preset_name: 'Coding',
          status: 'running',
          started_at: new Date(now - 2 * 86_400_000).toISOString(),
          completed_at: new Date(now - 2 * 86_400_000 + 3000).toISOString(),
          focus_minutes: 50,
          launch_results_json: JSON.stringify([
            { id: 'ide', label: 'IDE', status: 'launched' },
            { id: 'app', label: 'Slack', status: 'failed', executablePath: 'C:\\slack.exe' }
          ])
        },
        {
          preset_id: 'ws-2',
          preset_name: 'Design',
          status: 'failed',
          started_at: new Date(now - 1 * 86_400_000).toISOString(),
          completed_at: null,
          focus_minutes: 30,
          launch_results_json: JSON.stringify([{ id: 'ide', label: 'Photoshop', status: 'failed', executablePath: 'C:\\ps.exe' }])
        }
      ];

      const analytics = calculateWorkspaceAnalytics(runs, 30);
      expect(analytics.totalLaunches).toBe(3);
      expect(analytics.successfulLaunches).toBe(1);
      expect(analytics.partialFailureLaunches).toBe(1);
      expect(analytics.failedLaunches).toBe(1);
      expect(analytics.mostUsedWorkspaces[0]?.presetName).toBe('Coding');
      expect(analytics.mostUsedWorkspaces[0]?.runs).toBe(2);
      expect(analytics.frequentAppFailures.some(f => f.appLabel === 'Slack')).toBe(true);
    });

    it('preserves historical workspace runs and snapshots when a preset is deleted', () => {
      const { workspace, storage } = createHarness();
      const preset = workspace.createPreset('writing');

      const nowIso = new Date().toISOString();
      // Create a historical workspace run for this preset
      storage.raw.prepare(`INSERT INTO workspace_runs (
        id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at, completed_at, focus_session_id, config_snapshot_json
      ) VALUES ('run-writing-1', ?, 'Writing Workspace', 'Write chapter 1', 45, 'completed', '[]', ?, ?, 'f1', ?)`
      ).run(preset.id, nowIso, nowIso, JSON.stringify(preset));

      expect(workspace.listRuns(10)).toHaveLength(1);

      // Delete the preset
      workspace.deletePreset(preset.id);

      // Verify preset is deleted from workspace_presets
      expect(() => workspace.getConfig(preset.id)).not.toThrow(); // returns default fallback
      expect(workspace.listPresets().some(p => p.id === preset.id)).toBe(false);

      // Historical run remains intact for audits and analytics!
      const runs = workspace.listRuns(10);
      expect(runs).toHaveLength(1);
      expect(runs[0]!.presetName).toBe('Writing Workspace');
      expect(runs[0]!.configSnapshot?.intentionTemplate).toBe(preset.intentionTemplate);

      // Analytics still correctly reflects the historical run
      const analytics = workspace.getAnalytics(30);
      expect(analytics.totalLaunches).toBe(1);
      expect(analytics.mostUsedWorkspaces[0]?.presetName).toBe('Writing Workspace');
    });
  });
});
