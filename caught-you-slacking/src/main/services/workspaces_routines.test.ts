import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { WorkspaceService, DEFAULT_WORKSPACE_CONFIG } from './workspace.js';
import { RoutineService } from './routines.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { SettingsService } from './settings.js';
import { CompanionService } from './companion.js';
import { ActivityService } from './activity.js';
import type { WorkspaceConfig, RoutineStep } from '../../shared/types.js';

describe('P0.4 Workspaces and Manually Started Routines', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createServices() {
    if (!storage) storage = new Storage(':memory:');
    const settings = new SettingsService(storage);
    const companion = new CompanionService(storage, () => {}, () => ({
      id: 'local',
      preferredName: 'Tester',
      userType: 'developer',
      currentGoal: 'Build reliable software',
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
    const focus = new FocusService(storage, () => {});
    const breaks = new BreakService(storage, focus, () => {});
    const workspace = new WorkspaceService(storage, focus, settings, companion, breaks);
    const routines = new RoutineService(storage, focus, breaks);
    return { storage, settings, companion, focus, breaks, workspace, routines };
  }

  describe('Workspace Presets & Templates', () => {
    it('seeds all 7 starter presets on initialization', () => {
      const { workspace } = createServices();
      const presets = workspace.listPresets(true);

      const kinds = presets.map(p => p.kind);
      expect(kinds).toContain('coding');
      expect(kinds).toContain('study');
      expect(kinds).toContain('writing');
      expect(kinds).toContain('design');
      expect(kinds).toContain('deep-work');
      expect(kinds).toContain('freelance');
      expect(kinds).toContain('custom');

      // The default coding preset has fixed ID
      const defaultPreset = workspace.getConfig('coding-workspace-default');
      expect(defaultPreset.name).toBe('Coding Workspace');
      expect(defaultPreset.focusMinutes).toBe(50);
    });

    it('allows creating, editing, and duplicating a preset', () => {
      const { workspace } = createServices();

      // Create a design preset
      const created = workspace.createPreset('design');
      expect(created.kind).toBe('design');
      expect(created.name).toBe('Design Workspace');
      expect(created.focusMinutes).toBe(60);

      // Add a workspace app rule
      workspace.saveAppRule(created.id, 'figma.exe', 'productive');
      workspace.saveAppRule(created.id, 'twitter.exe', 'distracting');
      const rules = workspace.getAppRules(created.id);
      expect(rules).toHaveLength(2);

      // Edit config
      const updated = workspace.saveConfig({
        ...created,
        name: 'UI/UX Design Studio',
        intentionTemplate: 'Design dashboard components',
        focusMinutes: 75,
        launchArgs: '--profile Default',
        workingDirectory: ''
      });
      expect(updated.name).toBe('UI/UX Design Studio');
      expect(updated.focusMinutes).toBe(75);
      expect(updated.launchArgs).toBe('--profile Default');

      // Duplicate preset
      const duplicated = workspace.duplicatePreset(created.id);
      expect(duplicated.id).not.toBe(created.id);
      expect(duplicated.name).toBe('UI/UX Design Studio (Copy)');
      expect(duplicated.focusMinutes).toBe(75);
      expect(duplicated.launchArgs).toBe('--profile Default');

      // Verify that rules were copied to the new preset
      const duplicatedRules = workspace.getAppRules(duplicated.id);
      expect(duplicatedRules).toHaveLength(2);
      expect(duplicatedRules.map(r => r.appName)).toContain('figma.exe');
      expect(duplicatedRules.map(r => r.appName)).toContain('twitter.exe');
    });

    it('allows renaming a preset with validation', () => {
      const { workspace } = createServices();
      const preset = workspace.createPreset('writing');

      const renamed = workspace.renamePreset(preset.id, 'Novel Drafts');
      expect(renamed.name).toBe('Novel Drafts');

      expect(() => workspace.renamePreset(preset.id, '   ')).toThrow(/Preset name cannot be empty/i);
    });

    it('allows archiving and restoring presets, protecting the default preset', () => {
      const { workspace } = createServices();

      // Default coding preset cannot be archived
      expect(() => workspace.archivePreset('coding-workspace-default')).toThrow(/default Coding Workspace preset cannot be archived/i);

      const preset = workspace.createPreset('study');
      expect(preset.isArchived).toBe(false);

      // Archive preset
      const archived = workspace.archivePreset(preset.id);
      expect(archived.isArchived).toBe(true);

      // Hides archived by default
      const activeList = workspace.listPresets(false);
      expect(activeList.some(p => p.id === preset.id)).toBe(false);

      // Shows when requested
      const allList = workspace.listPresets(true);
      expect(allList.some(p => p.id === preset.id)).toBe(true);

      // Restore preset
      const restored = workspace.restorePreset(preset.id);
      expect(restored.isArchived).toBe(false);
      expect(workspace.listPresets(false).some(p => p.id === preset.id)).toBe(true);
    });

    it('resets a preset to its template defaults without overwriting other presets or clearing user paths', () => {
      const { workspace } = createServices();

      const preset = workspace.createPreset('freelance');
      workspace.saveConfig({
        ...preset,
        name: 'Client Alpha Project',
        intentionTemplate: 'Fix production crash',
        focusMinutes: 90,
        scoutMode: 'playful'
      });

      // Another preset exists
      const other = workspace.createPreset('study');

      // Reset freelance preset
      const reset = workspace.resetPresetToTemplate(preset.id);
      expect(reset.name).toBe('Freelance Workspace');
      expect(reset.intentionTemplate).toBe('Make progress on my client deliverable');
      expect(reset.focusMinutes).toBe(50);
      expect(reset.scoutMode).toBe('encouraging');

      // Other preset was not affected
      const otherFetched = workspace.getConfig(other.id);
      expect(otherFetched.name).toBe('Study Workspace');
    });

    it('protects presets against accidental deletion when active runs exist and protects default preset', () => {
      const { workspace, storage } = createServices();

      // Cannot delete default preset
      expect(() => workspace.deletePreset('coding-workspace-default')).toThrow(/original Coding Workspace preset cannot be deleted/i);

      const preset = workspace.createPreset('custom');

      // Fake an active workspace run for this preset
      storage.raw.prepare(`INSERT INTO workspace_runs (id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at) VALUES ('run-active', ?, 'Custom', 'Task', 25, 'running', '[]', datetime('now'))`)
        .run(preset.id);

      expect(() => workspace.deletePreset(preset.id)).toThrow(/Finish the active workspace run before deleting this preset/i);

      // Complete the run
      storage.raw.prepare(`UPDATE workspace_runs SET status='completed' WHERE id='run-active'`).run();

      // Now deletion succeeds
      workspace.deletePreset(preset.id);
      expect(workspace.listPresets(true).some(p => p.id === preset.id)).toBe(false);
    });
  });

  describe('Workspace Activity Rules & Scoping', () => {
    it('applies workspace app rules only while the matching workspace run is actively running', () => {
      const { storage, settings, focus } = createServices();
      settings.update({ trackingEnabled: true });

      // Create preset and add rule
      storage.raw.prepare(`INSERT INTO workspace_presets (id, name, config_json, updated_at, is_archived) VALUES ('test-preset', 'Test', '{}', datetime('now'), 0)`).run();
      storage.raw.prepare(`INSERT INTO workspace_app_rules (preset_id, app_name, category, updated_at) VALUES ('test-preset', 'specialtool.exe', 'productive', datetime('now'))`).run();
      storage.raw.prepare(`INSERT INTO workspace_app_rules (preset_id, app_name, category, updated_at) VALUES ('test-preset', 'slack.exe', 'distracting', datetime('now'))`).run();

      // Global rule has slack as productive
      storage.raw.prepare(`INSERT INTO app_rules (app_name, category, updated_at) VALUES ('slack.exe', 'productive', datetime('now'))`).run();

      let distractionAppName = '';
      const activity = new ActivityService(
        storage,
        settings,
        focus,
        (appName) => { distractionAppName = appName; },
        () => {},
        () => {}
      );

      // Start focus session linked to a workspace run that is currently running
      storage.raw.prepare(`INSERT INTO workspace_runs (id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at) VALUES ('w-run-1', 'test-preset', 'Test', 'Focus', 50, 'running', '[]', datetime('now'))`).run();
      const session = focus.start({ taskTitle: 'Test session', plannedMinutes: 50, workspaceRunId: 'w-run-1' });

      // Sample specialtool.exe - should be productive because of active workspace rule
      const t0 = new Date('2026-03-31T10:00:00.000Z').getTime();
      activity.sample({
        type: 'sample',
        processName: 'specialtool.exe',
        windowTitle: 'Tool',
        timestamp: new Date(t0).toISOString(),
        idleSeconds: 0
      });
      activity.sample({
        type: 'sample',
        processName: 'specialtool.exe',
        windowTitle: 'Tool',
        timestamp: new Date(t0 + 2000).toISOString(),
        idleSeconds: 0
      });
      activity.flush();

      const segments = storage.raw.prepare(`SELECT app_name, category FROM activity_segments WHERE app_name='specialtool.exe'`).all() as Array<{ app_name: string; category: string }>;
      expect(segments).toHaveLength(1);
      expect(segments[0]?.category).toBe('productive');

      // Now complete the focus session (which completes the workspace run)
      focus.end(true);

      // Start a normal focus session without workspace
      focus.start({ taskTitle: 'Ordinary session', plannedMinutes: 25 });

      // Sample specialtool.exe again - now without active workspace run, it should be unclassified
      const t1 = t0 + 10000;
      activity.sample({
        type: 'sample',
        processName: 'specialtool.exe',
        windowTitle: 'Tool',
        timestamp: new Date(t1).toISOString(),
        idleSeconds: 0
      });
      activity.sample({
        type: 'sample',
        processName: 'specialtool.exe',
        windowTitle: 'Tool',
        timestamp: new Date(t1 + 2000).toISOString(),
        idleSeconds: 0
      });
      activity.flush();

      const postSegments = storage.raw.prepare(`SELECT app_name, category FROM activity_segments WHERE app_name='specialtool.exe' ORDER BY started_at DESC`).all() as Array<{ app_name: string; category: string }>;
      expect(postSegments[0]?.category).toBe('unclassified');
    });
  });

  describe('Launch Preview & Safe Path Validation', () => {
    it('validates paths and surfaces optional tools without blocking preview readiness', async () => {
      const { workspace } = createServices();

      const config: WorkspaceConfig = {
        name: 'Preview Test',
        kind: 'coding',
        intentionTemplate: 'Test preview',
        focusMinutes: 50,
        breakMinutes: 10,
        longBreakMinutes: 20,
        longBreakEvery: 3,
        idePath: 'C:\\NonExistent\\fake_editor.exe',
        projectPath: 'C:\\NonExistent\\fake_folder',
        terminalPath: 'C:\\NonExistent\\fake_terminal.exe',
        docsUrl: 'https://docs.example.com',
        launchArgs: '--profile Test',
        workingDirectory: '',
        scoutMode: 'quiet'
      };

      const preview = await workspace.preview(config);
      // Because fake_editor.exe and fake_folder do not exist, preview is not ready
      expect(preview.ready).toBe(false);
      expect(preview.blockingIssues.length).toBeGreaterThan(0);

      // Terminal item is marked missing, but labelled optional
      const terminalItem = preview.items.find(i => i.id === 'terminal');
      expect(terminalItem).toBeDefined();
      expect(terminalItem?.required).toBe(false);
      expect(terminalItem?.status).toBe('missing');

      // Docs item is HTTPS, so it is ready
      const docsItem = preview.items.find(i => i.id === 'docs');
      expect(docsItem).toBeDefined();
      expect(docsItem?.status).toBe('ready');
    });

    it('blocks preview if an active focus session or active break is currently running', async () => {
      const { workspace, focus } = createServices();

      focus.start({ taskTitle: 'Existing Session', plannedMinutes: 25 });

      const preview = await workspace.preview({
        ...DEFAULT_WORKSPACE_CONFIG,
        name: 'Blocked Test'
      });
      expect(preview.ready).toBe(false);
      expect(preview.hasActiveSession).toBe(true);
      expect(preview.blockingIssues).toContain('Finish or cancel your current focus session before starting a workspace.');
    });
  });

  describe('Historical Runs and Config Snapshot', () => {
    it('records runs with config snapshots and links to focus sessions', () => {
      const { storage, workspace } = createServices();

      const snapshot: WorkspaceConfig = {
        ...DEFAULT_WORKSPACE_CONFIG,
        name: 'Historical Workspace',
        focusMinutes: 45
      };

      const runId = 'history-test-run-1';
      storage.raw.prepare(`
        INSERT INTO workspace_runs (id, preset_id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at, completed_at, focus_session_id, config_snapshot_json)
        VALUES (?, 'coding-workspace-default', 'Historical Workspace', 'Write API docs', 45, 'completed', '[]', datetime('now'), datetime('now'), 'session-123', ?)
      `).run(runId, JSON.stringify(snapshot));

      const runs = workspace.listRuns(5);
      const found = runs.find(r => r.id === runId);
      expect(found).toBeDefined();
      expect(found?.taskTitle).toBe('Write API docs');
      expect(found?.focusSessionId).toBe('session-123');
      expect(found?.configSnapshot?.name).toBe('Historical Workspace');
      expect(found?.configSnapshot?.focusMinutes).toBe(45);
    });
  });

  describe('P0 Routines Lifecycle & Invariants', () => {
    it('seeds built-in starter routines and lists them', () => {
      const { routines } = createServices();
      const list = routines.list();

      expect(list.length).toBeGreaterThanOrEqual(3);
      const names = list.map(r => r.name);
      expect(names).toContain('Daily Work Start');
      expect(names).toContain('Study Cycle');
      expect(names).toContain('Client Delivery');

      const daily = list.find(r => r.name === 'Daily Work Start');
      expect(daily?.isBuiltIn).toBe(true);
      expect(daily?.steps.length).toBe(5);
    });

    it('allows creating custom routines with validated steps and running through the steps', () => {
      const { routines } = createServices();

      const customSteps: RoutineStep[] = [
        { id: 's1', kind: 'review_missions', title: 'Review morning missions', durationMinutes: null },
        { id: 's2', kind: 'focus', title: 'Deep dive task', durationMinutes: 45 },
        { id: 's3', kind: 'reflection', title: 'Write closing log', durationMinutes: null }
      ];

      const created = routines.create({
        name: 'My Morning Flow',
        description: 'Consistent morning sequence',
        steps: customSteps
      });
      expect(created.name).toBe('My Morning Flow');
      expect(created.steps).toHaveLength(3);

      // Start the routine
      const run = routines.start(created.id);
      expect(run.status).toBe('running');
      expect(run.currentStepIndex).toBe(0);

      // Advance step 1
      const step1 = routines.completeCurrentStep();
      expect(step1?.currentStepIndex).toBe(1);
      expect(step1?.status).toBe('running');

      // Advance step 2
      const step2 = routines.completeCurrentStep();
      expect(step2?.currentStepIndex).toBe(2);
      expect(step2?.status).toBe('running');

      // Advance step 3 (final step)
      const finished = routines.completeCurrentStep();
      expect(finished?.status).toBe('completed');
      expect(finished?.completedAt).toBeDefined();

      // Active routine is now cleared
      expect(routines.current()).toBeNull();

      // Run appears in history
      const history = routines.history(5);
      expect(history.some(h => h.id === run.id && h.status === 'completed')).toBe(true);
    });

    it('prevents completing a focus or break step while its linked session is actively running', () => {
      const { routines, focus, breaks } = createServices();

      const created = routines.create({
        name: 'Gated Routine',
        steps: [
          { id: 'g1', kind: 'focus', title: 'Focus Step', durationMinutes: 25 },
          { id: 'g2', kind: 'break', title: 'Break Step', durationMinutes: 5 }
        ]
      });

      routines.start(created.id);

      // Start active focus session
      focus.start({ taskTitle: 'Focus Step', plannedMinutes: 25 });

      // Attempting to complete the focus step while focus session is running must fail
      expect(() => {
        routines.completeCurrentStep();
      }).toThrow(/Finish your active focus session before completing this routine step/i);

      // Complete focus session
      focus.end(true);

      // Now completing focus step succeeds and moves to break step
      const atBreak = routines.completeCurrentStep();
      expect(atBreak?.currentStepIndex).toBe(1);

      // Start active break
      breaks.start(5, 'short');

      // Attempting to complete the break step while break is running must fail
      expect(() => {
        routines.completeCurrentStep();
      }).toThrow(/Finish your active break before completing this routine step/i);

      // Complete break
      breaks.end(true);

      // Now completing break step succeeds and finishes the routine
      const completed = routines.completeCurrentStep();
      expect(completed?.status).toBe('completed');
    });

    it('recovers safely after restart, preserving running routine and step index', () => {
      const { storage, routines: routines1 } = createServices();

      const created = routines1.create({
        name: 'Restart Recovery Routine',
        steps: [
          { id: 'r1', kind: 'review_missions', title: 'Step 1', durationMinutes: null },
          { id: 'r2', kind: 'focus', title: 'Step 2', durationMinutes: 30 },
          { id: 'r3', kind: 'reflection', title: 'Step 3', durationMinutes: null }
        ]
      });

      routines1.start(created.id);
      routines1.completeCurrentStep(); // advances to step 1 (Step 2)

      expect(routines1.current()?.currentStepIndex).toBe(1);

      // Simulate app restart by instantiating a fresh RoutineService against the same storage
      const routinesRestarted = new RoutineService(storage);

      const recovered = routinesRestarted.current();
      expect(recovered).toBeDefined();
      expect(recovered?.routineName).toBe('Restart Recovery Routine');
      expect(recovered?.status).toBe('running');
      expect(recovered?.currentStepIndex).toBe(1);
    });

    it('allows cancelling an active routine', () => {
      const { routines } = createServices();
      const list = routines.list();
      const starter = list[0]!;

      routines.start(starter.id);
      expect(routines.current()).not.toBeNull();

      routines.cancelCurrent();
      expect(routines.current()).toBeNull();

      const history = routines.history(5);
      expect(history[0]?.status).toBe('cancelled');
    });
  });
});
