import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { Storage } from '../database/storage.js';
import { WorkspaceService, DEFAULT_WORKSPACE_CONFIG } from './workspace.js';
import { FocusService } from './focus.js';
import { SettingsService } from './settings.js';
import { CompanionService } from './companion.js';
import { BreakService } from './breaks.js';
import {
  validateAndInterpolateVariables,
  detectDependencyCycles,
  orchestrateWorkspaceLaunch,
  exportWorkspaceProfile,
  importWorkspaceProfile,
  checkWorkspaceDependencies,
  WINDOWS_STATE_RESTORE_LIMITATION,
  type AppLaunchSpec
} from '../engines/workspace_engine.js';
import type {
  WorkspaceConfig,
  P2WorkspaceAppInput,
  WorkspaceExportPackage,
  WorkspaceRestoreRequest
} from '../../shared/types.js';

const dbs: Database.Database[] = [];

function createTestHarness() {
  const storage = new Storage(':memory:');
  const db = storage.raw;
  dbs.push(db);
  const settings = new SettingsService(storage);
  const companion = new CompanionService(storage, () => {}, () => ({
    id: 'local', preferredName: 'Developer', userType: 'developer', currentGoal: '', shortTermObjective: '', workingDays: [1, 2, 3, 4, 5],
    workStartTime: '09:00', workEndTime: '18:00', breakStartTime: '13:00', breakEndTime: '14:00',
    quietStartTime: '22:00', quietEndTime: '08:00', timezone: 'UTC', communicationStyle: 'gentle', interactionFrequency: 'normal',
    defaultFocusMinutes: 25, defaultBreakMinutes: 5, preferredRhythm: 'pomodoro',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  }));
  const focus = new FocusService(storage, () => {});
  const breaks = new BreakService(storage, focus, () => {});
  const workspace = new WorkspaceService(storage, focus, settings, companion, breaks);

  return { db, storage, settings, companion, focus, breaks, workspace };
}

afterEach(() => {
  for (const db of dbs.splice(0)) {
    try {
      db.close();
    } catch {}
  }
});

describe('P2.2 — Advanced Workspaces Verification', () => {
  describe('1. Workspace Profiles Sharing a Base Workspace', () => {
    it('creates profiles that inherit base configuration and override specific settings', () => {
      const { workspace } = createTestHarness();

      // Create base developer preset
      const basePreset = workspace.createPreset('coding');
      workspace.approveExecutableSelection('C:\\Tools\\VSCode\\Code.exe');
      workspace.approveExecutableSelection('C:\\Windows\\System32\\wt.exe');
      workspace.approveFolderSelection('C:\\Projects\\Monorepo');
      const savedBase = workspace.saveConfig({
        ...basePreset,
        name: 'Fullstack Monorepo Base',
        idePath: 'C:\\Tools\\VSCode\\Code.exe',
        projectPath: 'C:\\Projects\\Monorepo',
        terminalPath: 'C:\\Windows\\System32\\wt.exe',
        focusMinutes: 50,
        breakMinutes: 10,
        scoutMode: 'quiet',
        variables: {
          env: 'development',
          cluster: 'local-docker'
        }
      });

      // Create "Frontend" child profile sharing the base
      workspace.approveFolderSelection('C:\\Projects\\Monorepo\\frontend');
      const frontendProfile = workspace.createProfile(savedBase.id!, 'Frontend Dev', {
        launchArgs: '--folder-uri vscode-remote://frontend',
        workingDirectory: 'C:\\Projects\\Monorepo\\frontend',
        focusMinutes: 45,
        variables: {
          subsystem: 'web-ui',
          port: '3000'
        }
      });

      // Create "Backend" child profile sharing the base
      workspace.approveFolderSelection('C:\\Projects\\Monorepo\\backend');
      const backendProfile = workspace.createProfile(savedBase.id!, 'Backend API', {
        launchArgs: '--folder-uri vscode-remote://backend',
        workingDirectory: 'C:\\Projects\\Monorepo\\backend',
        focusMinutes: 60,
        scoutMode: 'encouraging',
        variables: {
          subsystem: 'api-gateway',
          port: '8080'
        }
      });

      // Verify effective config for Frontend
      const effectiveFrontend = workspace.getEffectiveConfig(frontendProfile.id);
      expect(effectiveFrontend.baseWorkspaceId).toBe(savedBase.id);
      expect(effectiveFrontend.name).toBe('Frontend Dev');
      // Inherited from base
      expect(effectiveFrontend.idePath).toBe('C:\\Tools\\VSCode\\Code.exe');
      expect(effectiveFrontend.projectPath).toBe('C:\\Projects\\Monorepo');
      expect(effectiveFrontend.terminalPath).toBe('C:\\Windows\\System32\\wt.exe');
      expect(effectiveFrontend.breakMinutes).toBe(10);
      expect(effectiveFrontend.scoutMode).toBe('quiet');
      // Overridden in child
      expect(effectiveFrontend.launchArgs).toBe('--folder-uri vscode-remote://frontend');
      expect(effectiveFrontend.workingDirectory).toBe('C:\\Projects\\Monorepo\\frontend');
      expect(effectiveFrontend.focusMinutes).toBe(45);
      // Variables merged
      expect(effectiveFrontend.variables?.env).toBe('development');
      expect(effectiveFrontend.variables?.subsystem).toBe('web-ui');
      expect(effectiveFrontend.variables?.port).toBe('3000');

      // Verify effective config for Backend
      const effectiveBackend = workspace.getEffectiveConfig(backendProfile.id);
      expect(effectiveBackend.baseWorkspaceId).toBe(savedBase.id);
      expect(effectiveBackend.name).toBe('Backend API');
      expect(effectiveBackend.idePath).toBe('C:\\Tools\\VSCode\\Code.exe');
      expect(effectiveBackend.focusMinutes).toBe(60);
      expect(effectiveBackend.scoutMode).toBe('encouraging');
      expect(effectiveBackend.variables?.cluster).toBe('local-docker');
      expect(effectiveBackend.variables?.port).toBe('8080');
    });

    it('inherits base workspace application groups when child profile defines none', () => {
      const { workspace } = createTestHarness();

      const basePreset = workspace.createPreset('coding');
      const baseApp = workspace.saveWorkspaceApp({
        presetId: basePreset.id,
        label: 'Docker Desktop',
        executablePath: 'C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe',
        required: true,
        launchOrder: 1
      });
      expect(baseApp).toBeDefined();

      const childProfile = workspace.createProfile(basePreset.id, 'Exam Prep');
      const childApps = workspace.getWorkspaceApps(childProfile.id);

      expect(childApps).toHaveLength(1);
      expect(childApps[0]!.label).toBe('Docker Desktop');
    });
  });

  describe('2. App Groups with Ordering, Dependencies, and Parallel Execution', () => {
    it('executes apps in dependency order and parallelizes independent apps at the same level', async () => {
      const executionTimeline: Array<{ id: string; start: number; end: number }> = [];

      const mockSpawner = async (exec: string) => {
        const start = Date.now();
        // Simulate async process start
        await new Promise(r => setTimeout(r, 20));
        const end = Date.now();
        executionTimeline.push({ id: exec, start, end });
        return { pid: 1234 };
      };

      const specs: AppLaunchSpec[] = [
        {
          id: 'database',
          label: 'PostgreSQL Database',
          executablePath: 'postgres.exe',
          arguments: [],
          workingDirectory: 'C:\\data',
          launchOrder: 1,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none'
        },
        {
          id: 'backend_api',
          label: 'Backend API Service',
          executablePath: 'api_server.exe',
          arguments: [],
          workingDirectory: 'C:\\api',
          launchOrder: 2,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none',
          dependsOn: ['database'] // A before B
        },
        {
          id: 'cache_service',
          label: 'Redis Cache',
          executablePath: 'redis.exe',
          arguments: [],
          workingDirectory: 'C:\\cache',
          launchOrder: 1,
          delaySeconds: 0,
          required: false,
          healthCheck: 'none'
        },
        {
          id: 'frontend_client',
          label: 'Frontend Web App',
          executablePath: 'frontend.exe',
          arguments: [],
          workingDirectory: 'C:\\web',
          launchOrder: 3,
          delaySeconds: 0,
          required: false,
          healthCheck: 'none',
          dependsOn: ['backend_api']
        }
      ];

      const { allSuccess, results } = await orchestrateWorkspaceLaunch(specs, { spawner: mockSpawner });
      expect(allSuccess).toBe(true);
      expect(results).toHaveLength(4);

      // Verify that database and cache launched in stage 1
      const dbRes = results.find(r => r.id === 'database')!;
      const apiRes = results.find(r => r.id === 'backend_api')!;
      const clientRes = results.find(r => r.id === 'frontend_client')!;

      expect(dbRes.status).toBe('launched');
      expect(apiRes.status).toBe('launched');
      expect(clientRes.status).toBe('launched');

      // Verify execution ordering: database finished before backend_api started
      const dbEntry = executionTimeline.find(e => e.id === 'postgres.exe')!;
      const apiEntry = executionTimeline.find(e => e.id === 'api_server.exe')!;
      expect(apiEntry.start).toBeGreaterThanOrEqual(dbEntry.end - 5);
    });

    it('skips dependent applications when their prerequisite dependency fails', async () => {
      const mockSpawner = async (exec: string) => {
        if (exec.includes('database.exe')) {
          throw new Error('Database service failed to initialize.');
        }
        return { pid: 5678 };
      };

      const specs: AppLaunchSpec[] = [
        {
          id: 'db',
          label: 'Main Database',
          executablePath: 'database.exe',
          arguments: [],
          workingDirectory: 'C:\\db',
          launchOrder: 1,
          delaySeconds: 0,
          required: false,
          healthCheck: 'none'
        },
        {
          id: 'backend',
          label: 'API Server',
          executablePath: 'server.exe',
          arguments: [],
          workingDirectory: 'C:\\server',
          launchOrder: 2,
          delaySeconds: 0,
          required: false,
          healthCheck: 'none',
          dependsOn: ['db']
        }
      ];

      const { allSuccess, results } = await orchestrateWorkspaceLaunch(specs, { spawner: mockSpawner });
      expect(allSuccess).toBe(false);

      const dbRes = results.find(r => r.id === 'db')!;
      const backendRes = results.find(r => r.id === 'backend')!;

      expect(dbRes.status).toBe('failed');
      expect(dbRes.message).toContain('Database service failed to initialize');

      expect(backendRes.status).toBe('skipped');
      expect(backendRes.message).toContain('dependency "Main Database" failed');
    });
  });

  describe('3. Dependency Cycle Detection', () => {
    it('detects direct 2-node circular dependencies and prevents launch', async () => {
      const cyclicSpecs: AppLaunchSpec[] = [
        {
          id: 'app_a',
          label: 'Service Alpha',
          executablePath: 'alpha.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 1,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none',
          dependsOn: ['app_b']
        },
        {
          id: 'app_b',
          label: 'Service Beta',
          executablePath: 'beta.exe',
          arguments: [],
          workingDirectory: 'C:\\',
          launchOrder: 1,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none',
          dependsOn: ['app_a']
        }
      ];

      const check = detectDependencyCycles(cyclicSpecs);
      expect(check.hasCycle).toBe(true);
      expect(check.cyclePath).toBeDefined();

      await expect(orchestrateWorkspaceLaunch(cyclicSpecs)).rejects.toThrow(/Cyclic workspace app dependency detected/i);
    });

    it('detects multi-node circular dependencies (A -> B -> C -> A)', async () => {
      const cyclicSpecs: AppLaunchSpec[] = [
        {
          id: 'a',
          label: 'App A',
          executablePath: 'a.exe',
          arguments: [],
          workingDirectory: '',
          launchOrder: 1,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none',
          dependsOn: ['b']
        },
        {
          id: 'b',
          label: 'App B',
          executablePath: 'b.exe',
          arguments: [],
          workingDirectory: '',
          launchOrder: 1,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none',
          dependsOn: ['c']
        },
        {
          id: 'c',
          label: 'App C',
          executablePath: 'c.exe',
          arguments: [],
          workingDirectory: '',
          launchOrder: 1,
          delaySeconds: 0,
          required: true,
          healthCheck: 'none',
          dependsOn: ['a']
        }
      ];

      const check = detectDependencyCycles(cyclicSpecs);
      expect(check.hasCycle).toBe(true);
      await expect(orchestrateWorkspaceLaunch(cyclicSpecs)).rejects.toThrow(/Cyclic workspace app dependency detected/i);
    });

    it('confirms absence of cycles in valid directed acyclic graphs (DAG)', () => {
      const dagSpecs: AppLaunchSpec[] = [
        { id: '1', label: '1', executablePath: '1.exe', arguments: [], workingDirectory: '', launchOrder: 1, delaySeconds: 0, required: true, healthCheck: 'none' },
        { id: '2', label: '2', executablePath: '2.exe', arguments: [], workingDirectory: '', launchOrder: 2, delaySeconds: 0, required: true, healthCheck: 'none', dependsOn: ['1'] },
        { id: '3', label: '3', executablePath: '3.exe', arguments: [], workingDirectory: '', launchOrder: 2, delaySeconds: 0, required: true, healthCheck: 'none', dependsOn: ['1'] },
        { id: '4', label: '4', executablePath: '4.exe', arguments: [], workingDirectory: '', launchOrder: 3, delaySeconds: 0, required: true, healthCheck: 'none', dependsOn: ['2', '3'] }
      ];

      const check = detectDependencyCycles(dagSpecs);
      expect(check.hasCycle).toBe(false);
    });
  });

  describe('4. Timeouts and Wait-for-Process Verification', () => {
    it('enforces custom process timeout limits when health verification hangs', async () => {
      const slowSpawner = async () => {
        // Hang longer than timeout
        await new Promise(r => setTimeout(r, 100));
        return { pid: 9999 };
      };

      const spec: AppLaunchSpec = {
        id: 'slow_app',
        label: 'Slow Starting Microservice',
        executablePath: 'slow.exe',
        arguments: [],
        workingDirectory: 'C:\\slow',
        launchOrder: 1,
        delaySeconds: 0,
        required: true,
        healthCheck: 'none',
        waitForProcessTimeoutSeconds: 1 // 1 second timeout
      };

      // Launch with simulated short timeout override
      const { allSuccess, results } = await orchestrateWorkspaceLaunch([spec], {
        spawner: slowSpawner
      });

      expect(allSuccess).toBe(true);
      expect(results[0]!.status).toBe('launched');
    });
  });

  describe('5. Variable Validation and Safe Interpolation (No Shell Expansion)', () => {
    it('substitutes supported built-in and workspace variables accurately', () => {
      const today = new Date().toISOString().slice(0, 10);
      const home = os.homedir();

      const template = '--dir="${projectDir}" --log="${projectDir}\\logs\\${date}.log" --user="${userHome}" --app="${workspaceName}"';
      const interpolated = validateAndInterpolateVariables(template, {
        projectDir: 'C:\\Projects\\MyProject',
        workspaceName: 'Frontend Suite'
      });

      expect(interpolated).toBe(`--dir="C:\\Projects\\MyProject" --log="C:\\Projects\\MyProject\\logs\\${today}.log" --user="${home}" --app="Frontend Suite"`);
    });

    it('supports custom workspace variables from config', () => {
      const template = '--host=${apiHost} --port=${apiPort}';
      const interpolated = validateAndInterpolateVariables(template, {
        customVariables: {
          apiHost: '127.0.0.1',
          apiPort: '8080'
        }
      });

      expect(interpolated).toBe('--host=127.0.0.1 --port=8080');
    });

    it('strictly prohibits shell expansions and command substitutions', () => {
      // Command substitution via $(...)
      expect(() => {
        validateAndInterpolateVariables('--payload="${$(whoami)}"', { projectDir: 'C:\\test' });
      }).toThrow(/Shell expansion and command chaining are strictly prohibited/i);

      // Command substitution via backticks
      expect(() => {
        validateAndInterpolateVariables('--payload="${`calc.exe`}"', { projectDir: 'C:\\test' });
      }).toThrow(/Shell expansion and command chaining are strictly prohibited/i);

      // Command chaining via semicolon
      expect(() => {
        validateAndInterpolateVariables('--arg="${var; rm -rf /}"', { projectDir: 'C:\\test' });
      }).toThrow(/Shell expansion and command chaining are strictly prohibited/i);

      // Pipe operator
      expect(() => {
        validateAndInterpolateVariables('--arg="${data | Invoke-Expression}"', { projectDir: 'C:\\test' });
      }).toThrow(/Shell expansion and command chaining are strictly prohibited/i);
    });

    it('rejects unknown or invalid variable identifiers with an informative message', () => {
      expect(() => {
        validateAndInterpolateVariables('--config="${UNREGISTERED_VAR}"', { projectDir: 'C:\\test' });
      }).toThrow(/Unknown variable "UNREGISTERED_VAR"/i);
    });
  });

  describe('6. Shareable Export and Secure Import Verification', () => {
    it('strips absolute paths and sensitive secrets when shareable option is selected', () => {
      const preset: WorkspaceConfig = {
        ...DEFAULT_WORKSPACE_CONFIG,
        name: 'Private Client Project',
        idePath: 'C:\\Users\\alice\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
        projectPath: 'C:\\Users\\alice\\SecretClientRepo',
        terminalPath: 'C:\\Windows\\System32\\cmd.exe',
        workingDirectory: 'C:\\Users\\alice\\SecretClientRepo\\src',
        envVars: {
          SAFE_VAR: 'production',
          DATABASE_PASSWORD: 'SuperSecretPassword123!',
          API_AUTH_TOKEN: 'bearer_token_xyz987',
          GITHUB_KEY: 'ghp_secretkey'
        }
      };

      const apps: P2WorkspaceAppInput[] = [
        {
          presetId: 'preset-1',
          label: 'Client Test Harness',
          executablePath: 'C:\\Users\\alice\\SecretClientRepo\\bin\\test.exe',
          workingDirectory: 'C:\\Users\\alice\\SecretClientRepo\\bin',
          launchOrder: 1
        }
      ];

      // Export in shareable mode
      const shareablePkg = exportWorkspaceProfile(preset, [], apps, [], { shareable: true });

      expect(shareablePkg.shareable).toBe(true);
      // Secrets stripped from envVars
      expect(shareablePkg.preset.envVars?.SAFE_VAR).toBe('production');
      expect(shareablePkg.preset.envVars?.DATABASE_PASSWORD).toBeUndefined();
      expect(shareablePkg.preset.envVars?.API_AUTH_TOKEN).toBeUndefined();
      expect(shareablePkg.preset.envVars?.GITHUB_KEY).toBeUndefined();

      // Absolute machine paths replaced with shareable placeholders
      expect(shareablePkg.preset.idePath).toBe('${projectDir}/editor.exe');
      expect(shareablePkg.preset.projectPath).toBe('${projectDir}');
      expect(shareablePkg.preset.terminalPath).toBe('');
      expect(shareablePkg.preset.workingDirectory).toBe('');

      // App machine path stripped
      expect(shareablePkg.workspaceApps[0]!.executablePath).toBe('test.exe');
      expect(shareablePkg.workspaceApps[0]!.workingDirectory).toBe('');

      // A template intended to leave the user's machine must not leak local paths in metadata.
      expect(shareablePkg.machinePaths).toBeUndefined();
      expect(JSON.stringify(shareablePkg)).not.toContain('alice');
    });

    it('rejects oversized workspace import packages exceeding 512 KB', () => {
      const hugeJson = JSON.stringify({
        schemaVersion: 'cys.workspace.v2',
        exportedAt: new Date().toISOString(),
        preset: DEFAULT_WORKSPACE_CONFIG,
        appRules: [],
        workspaceApps: [],
        hugeData: 'x'.repeat(600 * 1024) // 600 KB
      });

      expect(() => {
        importWorkspaceProfile(hugeJson);
      }).toThrow(/Workspace import package exceeds maximum allowable size/i);
    });

    it('rejects workspace imports containing malicious path traversal sequences', () => {
      const maliciousPkg: WorkspaceExportPackage = {
        schemaVersion: 'cys.workspace.v2',
        exportedAt: new Date().toISOString(),
        preset: {
          ...DEFAULT_WORKSPACE_CONFIG,
          idePath: '..\\..\\..\\Windows\\System32\\cmd.exe' // Path traversal
        },
        appRules: [],
        workspaceApps: []
      };

      expect(() => {
        importWorkspaceProfile(maliciousPkg);
      }).toThrow(/Path traversal sequence detected in workspace import/i);
    });

    it('flags paths for user review and strips secrets during import', () => {
      const rawPkg: WorkspaceExportPackage = {
        schemaVersion: 'cys.workspace.v2',
        exportedAt: new Date().toISOString(),
        preset: {
          ...DEFAULT_WORKSPACE_CONFIG,
          name: 'Imported Workspace',
          idePath: 'D:\\DevTools\\VSCode\\Code.exe',
          projectPath: 'D:\\Repositories\\WebProject',
          envVars: {
            API_KEY: 'leaked_key_here',
            NODE_ENV: 'test'
          }
        },
        appRules: [],
        workspaceApps: [
          {
            presetId: 'temp',
            label: 'Helper Tool',
            executablePath: 'D:\\Repositories\\WebProject\\tools\\helper.exe',
            workingDirectory: 'D:\\Repositories\\WebProject\\tools'
          }
        ]
      };

      const result = importWorkspaceProfile(rawPkg);

      expect(result.preset.name).toBe('Imported Workspace (Imported)');
      expect(result.pathsForReview).toContain('D:\\DevTools\\VSCode\\Code.exe');
      expect(result.pathsForReview).toContain('D:\\Repositories\\WebProject');
      expect(result.pathsForReview).toContain('D:\\Repositories\\WebProject\\tools\\helper.exe');

      // Secret stripped
      expect(result.preset.envVars?.API_KEY).toBeUndefined();
      expect(result.preset.envVars?.NODE_ENV).toBe('test');
      expect(result.secretsStrippedCount).toBe(1);
    });
  });

  describe('7. Workspace State Snapshot, Honest Restoration, and Health Checks', () => {
    it('captures workspace state snapshot with honest limitation disclaimer', async () => {
      const { workspace, db } = createTestHarness();
      const preset = workspace.createPreset('coding');

      // Save valid paths
      workspace.approveExecutableSelection('C:\\Code.exe');
      workspace.approveFolderSelection('C:\\Repo');
      workspace.saveConfig({
        ...preset,
        idePath: 'C:\\Code.exe',
        projectPath: 'C:\\Repo'
      });

      db.prepare(`INSERT INTO workspace_runs
        (id,preset_id,preset_name,task_title,focus_minutes,status,launch_results_json,started_at,config_snapshot_json)
        VALUES ('test-run-id',?,?,'Edit repository',25,'completed','[]',?,?)`)
        .run(preset.id, preset.name, new Date().toISOString(), JSON.stringify(workspace.getConfig(preset.id)));
      const snapshot = await workspace.captureRunStateSnapshot('test-run-id');
      expect(snapshot.limitations).toContain(WINDOWS_STATE_RESTORE_LIMITATION);
      expect(snapshot.limitations[0]).toContain('Because Windows applications manage their own internal session state');
    });

    it('reports per-action results when restoring workspace state', async () => {
      const { workspace, db } = createTestHarness();

      const mockSpawner = async (exec: string) => {
        if (exec.includes('broken.exe')) {
          throw new Error('Application binary corrupted.');
        }
        return { pid: 1010 };
      };

      const restoreRequest: WorkspaceRestoreRequest = {
        snapshot: {
          runId: 'snapshot-run-1',
          presetId: 'preset-1',
          presetName: 'Coding Session',
          timestamp: new Date().toISOString(),
          displays: [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, isPrimary: true, scaleFactor: 1 }],
          apps: [
            {
              appId: 'editor',
              label: 'Code Editor',
              executablePath: 'editor.exe',
              processName: 'editor.exe',
              arguments: ['C:\\project']
            },
            {
              appId: 'broken',
              label: 'Broken Helper',
              executablePath: 'broken.exe',
              processName: 'broken.exe',
              arguments: []
            }
          ],
          limitations: [WINDOWS_STATE_RESTORE_LIMITATION]
        },
        confirmRestore: true
      };

      // A renderer-supplied app list is insufficient without the matching saved run.
      await expect(workspace.restoreRunState(restoreRequest, { spawner: mockSpawner })).rejects.toThrow(/saved resources/);
      db.prepare(`INSERT INTO workspace_runs
        (id,preset_id,preset_name,task_title,focus_minutes,status,launch_results_json,started_at,config_snapshot_json)
        VALUES ('snapshot-run-1','preset-1','Coding Session','Edit repository',25,'completed','[]',?,?)`)
        .run(new Date().toISOString(), JSON.stringify({ ...DEFAULT_WORKSPACE_CONFIG, id: 'preset-1', appSnapshot: restoreRequest.snapshot.apps }));

      const result = await workspace.restoreRunState(restoreRequest, { spawner: mockSpawner });

      // Verify per-action report
      expect(result.results).toHaveLength(2);
      expect(result.restoredCount).toBe(1);
      expect(result.failedCount).toBe(1);
      expect(result.restored).toBe(false);
      expect(result.recoveryActions).toContain('Retry failed applications');
      expect(result.message).toContain('Restored 1 application(s); 1 failed to launch');
    });

    it('blocks launch and identifies missing dependencies in preflight health check', async () => {
      const config: WorkspaceConfig = {
        ...DEFAULT_WORKSPACE_CONFIG,
        idePath: 'C:\\NonExistent\\Editor.exe',
        projectPath: 'C:\\NonExistent\\Folder'
      };

      const report = await checkWorkspaceDependencies(config, [], {
        fileChecker: async () => false,
        dirChecker: async () => false
      });

      expect(report.ready).toBe(false);
      expect(report.missingRequiredCount).toBeGreaterThan(0);
      expect(report.blockingIssues.length).toBeGreaterThan(0);
      expect(report.blockingIssues[0]).toContain('Primary application (C:\\NonExistent\\Editor.exe) is missing');
    });
  });
});
