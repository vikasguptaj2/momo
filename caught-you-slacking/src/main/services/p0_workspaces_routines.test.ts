import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { Storage } from '../database/storage.js';
import { WorkspaceService, DEFAULT_WORKSPACE_CONFIG } from './workspace.js';
import { RoutineService } from './routines.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { SettingsService } from './settings.js';
import { CompanionService } from './companion.js';
import { ActivityService } from './activity.js';
import type { ActivitySample, UserProfile, WorkspaceConfig } from '../../shared/types.js';

describe('P0.4 Workspaces & Manual Routines', () => {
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
    focus.setBreakService(breaks);
    const mockProfile: UserProfile = {
      id: 'local',
      preferredName: 'Tester',
      userType: 'developer',
      currentGoal: 'Ship P0',
      shortTermObjective: '',
      workingDays: [1, 2, 3, 4, 5],
      workStartTime: '09:00',
      workEndTime: '18:00',
      breakStartTime: '12:00',
      breakEndTime: '13:00',
      quietStartTime: '22:00',
      quietEndTime: '08:00',
      timezone: 'UTC',
      communicationStyle: 'concise',
      interactionFrequency: 'balanced',
      defaultFocusMinutes: 50,
      defaultBreakMinutes: 10,
      preferredRhythm: 'pomodoro',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    const companion = new CompanionService(storage, () => {}, () => mockProfile);
    const workspace = new WorkspaceService(storage, focus, settings, companion, breaks);
    const routines = new RoutineService(storage, focus, breaks);

    return { storage, settings, focus, breaks, companion, workspace, routines, mockProfile };
  }

  describe('Workspaces CRUD & Template Independence', () => {
    it('seeds default starter presets for all required work kinds', () => {
      const { workspace } = createHarness();
      const presets = workspace.listPresets(true);

      const kinds = presets.map(p => p.kind);
      expect(kinds).toContain('coding');
      expect(kinds).toContain('study');
      expect(kinds).toContain('writing');
      expect(kinds).toContain('design');
      expect(kinds).toContain('deep-work');
      expect(kinds).toContain('freelance');
      expect(kinds).toContain('custom');
    });

    it('creates, renames, duplicates, archives and restores a workspace preset', () => {
      const { workspace } = createHarness();

      // Create
      const created = workspace.createPreset('study');
      expect(created.id).toBeDefined();
      expect(created.kind).toBe('study');
      expect(created.name).toBe('Study Workspace');

      // Rename
      const renamed = workspace.renamePreset(created.id, 'Exam Preparation');
      expect(renamed.name).toBe('Exam Preparation');

      // Reject empty rename
      expect(() => workspace.renamePreset(created.id, '   ')).toThrow('Preset name cannot be empty');

      // Duplicate
      const copy = workspace.duplicatePreset(created.id);
      expect(copy.id).not.toBe(created.id);
      expect(copy.name).toBe('Exam Preparation (Copy)');

      // Archive & restore
      const archived = workspace.archivePreset(created.id);
      expect(archived.isArchived).toBe(true);

      const restored = workspace.restorePreset(created.id);
      expect(restored.isArchived).toBe(false);
    });

    it('prevents archiving or deleting the default Coding preset', () => {
      const { workspace } = createHarness();
      expect(() => workspace.archivePreset('coding-workspace-default')).toThrow('cannot be archived');
      expect(() => workspace.deletePreset('coding-workspace-default')).toThrow('cannot be deleted');
    });

    it('blocks preset deletion while a workspace run is active, and preserves history when deleted', () => {
      const { workspace, storage } = createHarness();
      const custom = workspace.createPreset('custom');

      // Insert an active workspace run for this preset
      storage.raw.prepare(`INSERT INTO workspace_runs (id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at, completed_at, focus_session_id, config_snapshot_json)
        VALUES ('run-1', ?, 'Active Run', 'Working', 50, 'running', '[]', ?, NULL, NULL, '{}')`)
        .run(custom.id, new Date().toISOString());

      expect(() => workspace.deletePreset(custom.id)).toThrow('Finish the active workspace run before deleting this preset.');

      // Mark the run completed
      storage.raw.prepare("UPDATE workspace_runs SET status = 'completed' WHERE id = 'run-1'").run();

      // Now deletion succeeds and detaches preset_id so historical run records are preserved
      workspace.deletePreset(custom.id);

      const runRow = storage.raw.prepare("SELECT preset_id, preset_name FROM workspace_runs WHERE id = 'run-1'").get() as { preset_id: string | null; preset_name: string };
      expect(runRow.preset_id).toBeNull();
      expect(runRow.preset_name).toBe('Active Run');
    });

    it('clones independent app rules on duplication without cross-mutation', () => {
      const { workspace } = createHarness();
      const original = workspace.createPreset('coding');

      workspace.saveAppRule(original.id, 'code.exe', 'productive');
      workspace.saveAppRule(original.id, 'steam.exe', 'distracting');

      const copy = workspace.duplicatePreset(original.id);
      expect(copy.appRules?.length).toBe(2);

      // Modify copy rule
      workspace.saveAppRule(copy.id, 'steam.exe', 'productive');

      const originalRules = workspace.getAppRules(original.id);
      const copyRules = workspace.getAppRules(copy.id);

      const originalSteam = originalRules.find(r => r.appName === 'steam.exe');
      const copySteam = copyRules.find(r => r.appName === 'steam.exe');

      expect(originalSteam?.category).toBe('distracting');
      expect(copySteam?.category).toBe('productive');
    });

    it('resets preset to template without overwriting custom configured paths', () => {
      const { workspace } = createHarness();
      const preset = workspace.createPreset('writing');

      workspace.approveExecutableSelection('C:\\Tools\\Editor.exe');
      workspace.approveFolderSelection('C:\\Projects\\Novel');

      workspace.saveConfig({
        ...preset,
        name: 'My Custom Novel',
        focusMinutes: 120,
        idePath: 'C:\\Tools\\Editor.exe',
        projectPath: 'C:\\Projects\\Novel'
      });

      const reset = workspace.resetPresetToTemplate(preset.id);
      expect(reset.focusMinutes).toBe(50); // reset to writing template focus duration
      expect(reset.idePath).toBe('C:\\Tools\\Editor.exe'); // preserved
      expect(reset.projectPath).toBe('C:\\Projects\\Novel'); // preserved
    });
  });

  describe('Path Validation, HTTPS Links & Preview Safety', () => {
    it('generates a full preview with blocking issues for missing or invalid paths', async () => {
      const { workspace } = createHarness();
      const config: WorkspaceConfig = {
        ...DEFAULT_WORKSPACE_CONFIG,
        name: 'Test Setup',
        idePath: 'C:\\NonExistent\\Tool.exe',
        projectPath: 'C:\\NonExistent\\Folder',
        terminalPath: 'C:\\NonExistent\\Term.exe',
        docsUrl: 'http://insecure-docs.example.com', // Insecure HTTP
        launchArgs: '--debug',
        workingDirectory: 'C:\\NonExistent\\Cwd'
      };

      const preview = await workspace.preview(config);
      expect(preview.ready).toBe(false);
      expect(preview.blockingIssues.some(b => b.includes('HTTPS'))).toBe(true);
      expect(preview.blockingIssues.some(b => b.includes('executable'))).toBe(true);
      expect(preview.blockingIssues.some(b => b.includes('folder'))).toBe(true);

      const docsItem = preview.items.find(i => i.id === 'docs');
      expect(docsItem?.status).toBe('missing');
    });

    it('blocks starting a workspace when an active focus session or break is running', async () => {
      const { workspace, focus } = createHarness();

      focus.start({ taskTitle: 'Running Task', plannedMinutes: 25 });

      const preview = await workspace.preview(DEFAULT_WORKSPACE_CONFIG);
      expect(preview.ready).toBe(false);
      expect(preview.hasActiveSession).toBe(true);
      expect(preview.blockingIssues.some(b => b.includes('focus session'))).toBe(true);
    });

    it('recovers interrupted workspace runs in preparing state on service startup', () => {
      const { storage, focus, settings, companion, breaks } = createHarness();

      // Insert an orphaned preparing run as if process died mid-launch
      storage.raw.prepare(`INSERT INTO workspace_runs (id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at, completed_at, focus_session_id, config_snapshot_json)
        VALUES ('orphaned-run', 'coding-workspace-default', 'Crashed', 'Task', 25, 'preparing', '[]', ?, NULL, NULL, '{}')`)
        .run(new Date().toISOString());

      // Creating a new WorkspaceService simulates app restart
      new WorkspaceService(storage, focus, settings, companion, breaks);

      const row = storage.raw.prepare("SELECT status, completed_at FROM workspace_runs WHERE id = 'orphaned-run'").get() as { status: string; completed_at: string | null };
      expect(row.status).toBe('failed');
      expect(row.completed_at).not.toBeNull();
    });
  });

  describe('Workspace App Rules Scoping in Activity Classification', () => {
    it('applies workspace app rule overrides only while the workspace focus session is running', () => {
      const { storage, settings, focus, workspace, mockProfile } = createHarness();
      settings.update({ trackingEnabled: true });

      // Global rule: discord.exe is distracting
      storage.raw.prepare("INSERT INTO app_rules (app_name, category, updated_at) VALUES ('discord.exe', 'distracting', ?)")
        .run(new Date().toISOString());

      // Workspace preset rule: discord.exe is productive for this specific team workspace
      const teamPreset = workspace.createPreset('custom');
      workspace.saveAppRule(teamPreset.id, 'discord.exe', 'productive');

      let classifiedCategory = '';
      const onDistraction = vi.fn();
      const activity = new ActivityService(
        storage,
        settings,
        focus,
        onDistraction,
        () => {},
        () => {},
        () => mockProfile
      );

      // 1. Without active workspace session: discord.exe is distracting (global rule)
      const sample1: ActivitySample = {
        type: 'sample',
        timestamp: '2026-06-01T10:00:00.000Z',
        processName: 'discord.exe',
        windowTitle: 'Team Chat',
        idleSeconds: 0
      };
      activity.sample(sample1);

      // Check classified segment in DB
      let seg = storage.raw.prepare("SELECT category FROM activity_segments WHERE app_name = 'discord.exe' ORDER BY started_at DESC LIMIT 1").get() as { category: string } | undefined;
      // Close segment by sending next sample
      activity.sample({ type: 'sample', timestamp: '2026-06-01T10:00:05.000Z', processName: 'code.exe', windowTitle: 'Code', idleSeconds: 0 });
      seg = storage.raw.prepare("SELECT category FROM activity_segments WHERE app_name = 'discord.exe' ORDER BY started_at DESC LIMIT 1").get() as { category: string } | undefined;
      expect(seg?.category).toBe('distracting');

      // 2. Start a workspace run for teamPreset
      const runId = 'team-run-123';
      storage.raw.prepare(`INSERT INTO workspace_runs (id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at, completed_at, focus_session_id, config_snapshot_json)
        VALUES (?, ?, 'Team Sync', 'Sync with team', 25, 'running', '[]', ?, NULL, NULL, '{}')`)
        .run(runId, teamPreset.id, new Date().toISOString());

      focus.start({ taskTitle: 'Team Sync', plannedMinutes: 25, workspaceRunId: runId });

      // 3. Now sample discord.exe during the active workspace run: override applies -> productive
      activity.sample({ type: 'sample', timestamp: '2026-06-01T10:01:00.000Z', processName: 'discord.exe', windowTitle: 'Team Chat', idleSeconds: 0 });
      activity.sample({ type: 'sample', timestamp: '2026-06-01T10:01:05.000Z', processName: 'code.exe', windowTitle: 'Code', idleSeconds: 0 });

      const seg2 = storage.raw.prepare("SELECT category FROM activity_segments WHERE app_name = 'discord.exe' ORDER BY started_at DESC LIMIT 1").get() as { category: string } | undefined;
      expect(seg2?.category).toBe('productive');

      // 4. End the focus session -> workspace run completes
      focus.end(true);

      // 5. Sample discord.exe again after workspace session ended: reverts to global rule -> distracting
      activity.sample({ type: 'sample', timestamp: '2026-06-01T10:02:00.000Z', processName: 'discord.exe', windowTitle: 'Team Chat', idleSeconds: 0 });
      activity.sample({ type: 'sample', timestamp: '2026-06-01T10:02:05.000Z', processName: 'code.exe', windowTitle: 'Code', idleSeconds: 0 });

      const seg3 = storage.raw.prepare("SELECT category FROM activity_segments WHERE app_name = 'discord.exe' ORDER BY started_at DESC LIMIT 1").get() as { category: string } | undefined;
      expect(seg3?.category).toBe('distracting');
    });
  });

  describe('Manual Routines Lifecycle & Invariants', () => {
    it('seeds built-in starter routines and lists them', () => {
      const { routines } = createHarness();
      const list = routines.list();

      expect(list.length).toBeGreaterThanOrEqual(3);
      const dailyStart = list.find(r => r.id === 'starter-routine-daily-start');
      expect(dailyStart).toBeDefined();
      expect(dailyStart?.isBuiltIn).toBe(true);
      expect(dailyStart?.steps.length).toBe(5);
    });

    it('enforces step bounds and CRUD rules for custom routines', () => {
      const { routines } = createHarness();

      // Empty name rejected
      expect(() => routines.create({ name: '   ', steps: [{ id: 's1', kind: 'focus', title: 'Work', durationMinutes: 25 }] }))
        .toThrow('Routine name is required.');

      // Zero steps rejected
      expect(() => routines.create({ name: 'Empty', steps: [] }))
        .toThrow('A routine must contain between 1 and 12 steps.');

      // Valid routine creation
      const created = routines.create({
        name: 'Sprint Loop',
        description: 'Deep sprint sequence',
        steps: [
          { id: '1', kind: 'review_missions', title: 'Select priority outcome', durationMinutes: null },
          { id: '2', kind: 'focus', title: 'Sprint block', durationMinutes: 45 },
          { id: '3', kind: 'break', title: 'Hydrate & walk', durationMinutes: 10 }
        ]
      });

      expect(created.id).toBeDefined();
      expect(created.isBuiltIn).toBe(false);
      expect(created.steps.length).toBe(3);

      // Delete custom routine
      routines.delete(created.id);
      expect(routines.list().find(r => r.id === created.id)).toBeUndefined();

      // Built-in deletion blocked
      expect(() => routines.delete('starter-routine-daily-start')).toThrow('Built-in routines cannot be deleted');
    });

    it('manages routine run lifecycle: start, advance, step lock during active session, complete', () => {
      const { routines, focus, breaks } = createHarness();
      const list = routines.list();
      const dailyStart = list.find(r => r.id === 'starter-routine-daily-start')!;

      // 1. Start routine
      const run = routines.start(dailyStart.id);
      expect(run.status).toBe('running');
      expect(run.currentStepIndex).toBe(0);

      // Cannot start second routine while one is running
      expect(() => routines.start(dailyStart.id)).toThrow('Finish or cancel the current routine before starting another.');

      // 2. Advance step 0 (review_missions)
      const afterStep0 = routines.completeCurrentStep();
      expect(afterStep0?.currentStepIndex).toBe(1);

      // Advance step 1 (workspace)
      const afterStep1 = routines.completeCurrentStep();
      expect(afterStep1?.currentStepIndex).toBe(2); // Step 2 is focus step

      // 3. Step 2 is 'focus': start a focus session
      focus.start({ taskTitle: 'Routine Focus Block', plannedMinutes: 50 });

      // STEP LOCK: Cannot complete the focus step while the focus session is running
      expect(() => routines.completeCurrentStep()).toThrow('Finish your active focus session before completing this routine step.');

      // Pause focus: still locked because session is active!
      focus.pause();
      expect(() => routines.completeCurrentStep()).toThrow('Finish your active focus session before completing this routine step.');

      // End focus session
      focus.end(true);

      // Now advancing focus step succeeds
      const afterStep2 = routines.completeCurrentStep();
      expect(afterStep2?.currentStepIndex).toBe(3); // Step 3 is break step

      // Step 3 is 'break': start a break session
      breaks.start(10, 'short');

      // STEP LOCK: Cannot complete break step while break is running
      expect(() => routines.completeCurrentStep()).toThrow('Finish your active break before completing this routine step.');

      // End break
      breaks.end(true);

      // Advance break step
      const afterStep3 = routines.completeCurrentStep();
      expect(afterStep3?.currentStepIndex).toBe(4); // Step 4 is reflection step

      // Complete last step -> routine completes!
      const finalRun = routines.completeCurrentStep();
      expect(finalRun?.status).toBe('completed');
      expect(routines.current()).toBeNull();

      // Check run history
      const history = routines.history(10);
      expect(history.length).toBeGreaterThanOrEqual(1);
      expect(history[0]!.id).toBe(run.id);
      expect(history[0]!.status).toBe('completed');
    });

    it('blocks starting a routine when a focus session or break is already active', () => {
      const { routines, focus } = createHarness();
      focus.start({ taskTitle: 'Pre-existing focus', plannedMinutes: 25 });

      expect(() => routines.start('starter-routine-daily-start')).toThrow('Finish your current focus session or break before starting a routine.');
    });

    it('recovers interrupted routine runs on restart without corrupting step index', () => {
      const { storage, focus, breaks } = createHarness();
      const now = new Date().toISOString();

      // Simulate a running routine interrupted at step 2 across an app restart
      const steps = [
        { id: 's1', kind: 'review_missions', title: 'Step 1', durationMinutes: null },
        { id: 's2', kind: 'focus', title: 'Step 2', durationMinutes: 25 },
        { id: 's3', kind: 'reflection', title: 'Step 3', durationMinutes: null }
      ];

      storage.raw.prepare(`INSERT INTO routine_runs (id, routine_id, routine_name, steps_json, current_step_index, status, started_at, completed_at)
        VALUES ('int-run', 'starter-routine-daily-start', 'Daily Work Start', ?, 1, 'running', ?, NULL)`)
        .run(JSON.stringify(steps), now);

      // Instantiate a new RoutineService (simulates restart)
      const freshRoutines = new RoutineService(storage, focus, breaks);

      const active = freshRoutines.current();
      expect(active).not.toBeNull();
      expect(active?.id).toBe('int-run');
      expect(active?.currentStepIndex).toBe(1);
      expect(active?.status).toBe('running');
    });
  });
});
