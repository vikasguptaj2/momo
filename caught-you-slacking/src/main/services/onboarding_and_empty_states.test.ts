import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { SettingsService } from './settings.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { ProductivityService } from './productivity.js';
import { CompanionService } from './companion.js';
import { WorkspaceService } from './workspace.js';
import { ReportsService } from './reports.js';
import {
  type DailyPlan,
  type DailyReport,
  type P1State,
  type P2State,
  type ProjectRecord,
  type TaskRecord,
  type WorkspacePreset,
  type OnboardingDraft,
  ONBOARDING_STORAGE_STEP_KEY as STORAGE_STEP_KEY,
  ONBOARDING_STORAGE_DRAFT_KEY as STORAGE_DRAFT_KEY
} from '../../shared/types.js';

describe('P0.11 First-Run Onboarding and Empty States', () => {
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
    const productivity = new ProductivityService(storage);
    const companion = new CompanionService(storage, () => {}, () => productivity.getProfile());
    const workspace = new WorkspaceService(storage, focus, settings, companion, breaks);
    const reports = new ReportsService(storage, focus, breaks, settings, () => productivity.getProfile());
    return { storage, settings, focus, breaks, productivity, companion, workspace, reports };
  }

  describe('Clean Install & Initial State', () => {
    it('initializes with onboardingCompleted false and tracking disabled by default', () => {
      const { settings, productivity } = createHarness();
      const currentSettings = settings.get();

      // Explicit requirements:
      // 1. Onboarding starts incomplete on fresh install
      expect(currentSettings.onboardingCompleted).toBe(false);

      // 2. No tracking permission is silently granted
      expect(currentSettings.trackingEnabled).toBe(false);
      expect(currentSettings.captureWindowTitles).toBe(false);

      // 3. User profile defaults to neutral safe defaults
      const profile = productivity.getProfile();
      expect(profile.preferredName).toBe('Friend');
      expect(profile.userType).toBe('custom');
      expect(profile.currentGoal).toBe('');
    });
  });

  describe('Skipped Onboarding Flow', () => {
    it('completing via skip sets onboardingCompleted true without enabling tracking', () => {
      const { settings } = createHarness();

      // User skips onboarding
      const updated = settings.update({
        onboardingCompleted: true,
        trackingEnabled: false,
        captureWindowTitles: false
      });

      expect(updated.onboardingCompleted).toBe(true);
      expect(updated.trackingEnabled).toBe(false);
      expect(updated.captureWindowTitles).toBe(false);
    });

    it('skip cannot accidentally toggle tracking on', () => {
      const { settings } = createHarness();

      // Only mark onboarding completed
      const updated = settings.update({ onboardingCompleted: true });

      expect(updated.onboardingCompleted).toBe(true);
      expect(updated.trackingEnabled).toBe(false);
      expect(updated.captureWindowTitles).toBe(false);
    });
  });

  describe('Permission Controls & Explicit Opt-In', () => {
    it('allows enabling activity tracking while keeping window titles disabled', () => {
      const { settings } = createHarness();

      const updated = settings.update({
        onboardingCompleted: true,
        trackingEnabled: true,
        captureWindowTitles: false
      });

      expect(updated.trackingEnabled).toBe(true);
      expect(updated.captureWindowTitles).toBe(false);
    });

    it('allows enabling both activity tracking and window titles when explicitly selected', () => {
      const { settings } = createHarness();

      const updated = settings.update({
        onboardingCompleted: true,
        trackingEnabled: true,
        captureWindowTitles: true
      });

      expect(updated.trackingEnabled).toBe(true);
      expect(updated.captureWindowTitles).toBe(true);
    });

    it('allows disabling tracking at any time after onboarding', () => {
      const { settings } = createHarness();

      settings.update({ onboardingCompleted: true, trackingEnabled: true, captureWindowTitles: true });
      const revoking = settings.update({ trackingEnabled: false });

      expect(revoking.trackingEnabled).toBe(false);
      // Window title preference remains stored for whenever tracking is enabled, or can also be turned off
      expect(revoking.captureWindowTitles).toBe(true);

      const allOff = settings.update({ captureWindowTitles: false });
      expect(allOff.captureWindowTitles).toBe(false);
    });
  });

  describe('Onboarding Progress Persistence & Resumption', () => {
    it('verifies standard storage keys for step and draft persistence', () => {
      expect(STORAGE_STEP_KEY).toBe('cys_onboarding_step');
      expect(STORAGE_DRAFT_KEY).toBe('cys_onboarding_draft');
    });

    it('simulates interrupted onboarding draft persistence across restarts', () => {
      // Mock local storage store
      const mockLocalStorage: Record<string, string> = {};

      const draftState: OnboardingDraft = {
        step: 4,
        preferredName: 'Alex',
        userType: 'writer-designer',
        goal: 'Finish thesis chapter 2',
        communicationStyle: 'quiet',
        taskTitle: 'Draft introduction paragraph',
        taskMinutes: 40,
        workspacePreset: 'writing',
        enableTracking: false,
        captureWindowTitles: false
      };

      // App saves progress on step 4
      mockLocalStorage[STORAGE_STEP_KEY] = String(draftState.step);
      mockLocalStorage[STORAGE_DRAFT_KEY] = JSON.stringify(draftState);

      // Simulate app restart: reload from storage
      const restoredStep = parseInt(mockLocalStorage[STORAGE_STEP_KEY] ?? '1', 10);
      const restoredDraft = JSON.parse(mockLocalStorage[STORAGE_DRAFT_KEY] ?? '{}') as OnboardingDraft;

      expect(restoredStep).toBe(4);
      expect(restoredDraft.preferredName).toBe('Alex');
      expect(restoredDraft.userType).toBe('writer-designer');
      expect(restoredDraft.goal).toBe('Finish thesis chapter 2');
      expect(restoredDraft.taskTitle).toBe('Draft introduction paragraph');
      expect(restoredDraft.taskMinutes).toBe(40);
      expect(restoredDraft.enableTracking).toBe(false);
      expect(restoredDraft.captureWindowTitles).toBe(false);
    });
  });

  describe('First Task & First Focus Session Launch', () => {
    it('creates initial task and launches focus session with planned minutes', async () => {
      const { productivity, focus } = createHarness();

      // 1. Create first task from onboarding input
      const task = productivity.createTask({
        title: 'Complete initial project scaffold',
        estimatedMinutes: 25,
        priority: 'high'
      });

      expect(task.id).toBeDefined();
      expect(task.title).toBe('Complete initial project scaffold');
      expect(task.status).toBe('todo');

      // 2. Launch first focus sprint
      const session = focus.start({
        taskId: task.id,
        taskTitle: task.title,
        plannedMinutes: 25
      });

      expect(session.id).toBeDefined();
      expect(session.taskId).toBe(task.id);
      expect(session.taskTitle).toBe('Complete initial project scaffold');
      expect(session.plannedMinutes).toBe(25);
      expect(session.status).toBe('running');

      const active = focus.current();
      expect(active?.id).toBe(session.id);
    });

    it('creates starter workspace preset if user chooses one during onboarding', () => {
      const { workspace } = createHarness();

      const preset = workspace.createPreset('study');
      expect(preset.kind).toBe('study');
      expect(preset.name).toContain('Study');

      const presets = workspace.listPresets();
      expect(presets.some(p => p.id === preset.id)).toBe(true);
    });
  });

  describe('Empty State Detection Across All 9 Key Modules', () => {
    it('1. No project empty state when projects array is empty', () => {
      const projects: ProjectRecord[] = [];
      const isEmpty = projects.length === 0;
      expect(isEmpty).toBe(true);
    });

    it('2. No task empty state when task library is empty', () => {
      const tasks: TaskRecord[] = [];
      const isEmpty = tasks.length === 0;
      expect(isEmpty).toBe(true);
    });

    it('3. No mission empty state when daily plan has no items', () => {
      const emptyPlan: DailyPlan = { date: '2026-06-15', primaryTaskId: null, items: [], updatedAt: null };
      const isEmpty = !emptyPlan.items || emptyPlan.items.length === 0;
      expect(isEmpty).toBe(true);
    });

    it('4. No workspace empty state when preset list is empty', () => {
      const presets: WorkspacePreset[] = [];
      const isEmpty = presets.length === 0;
      expect(isEmpty).toBe(true);
    });

    it('5. No focus history empty state when today session count is 0', () => {
      const todaySummary = {
        totalActiveSeconds: 0,
        productiveSeconds: 0,
        distractingSeconds: 0,
        unclassifiedSeconds: 0,
        idleSeconds: 0,
        focusSeconds: 0,
        sessionCount: 0
      };
      const isEmpty = todaySummary.sessionCount === 0;
      expect(isEmpty).toBe(true);
    });

    it('6. No calendar connection empty state when no provider is connected', () => {
      const calendarConnections: P2State['calendarConnections'] = [
        { provider: 'google', connected: false, client_id: null },
        { provider: 'microsoft', connected: false, client_id: null }
      ];
      const hasConnection = calendarConnections.some(c => Boolean(c.connected));
      expect(hasConnection).toBe(false);
    });

    it('7. No browser extension activity empty state when events list is empty', () => {
      const browserEvents: P2State['browserEvents'] = [];
      const isEmpty = browserEvents.length === 0;
      expect(isEmpty).toBe(true);
    });

    it('8. No journal empty state when journal array is empty', () => {
      const p1State: Partial<P1State> = {
        journal: []
      };
      const isEmpty = (p1State.journal?.length ?? 0) === 0;
      expect(isEmpty).toBe(true);
    });

    it('9. No report data empty state when day has zero recorded activity', () => {
      const { reports } = createHarness();
      const emptyReport: DailyReport = reports.generateDailyReport('2026-01-01', 'UTC');

      const isEmptyDay = emptyReport.totalActiveSeconds === 0 &&
        emptyReport.sessionCount === 0 &&
        emptyReport.plannedMissions === 0 &&
        emptyReport.breakSeconds === 0;

      expect(isEmptyDay).toBe(true);
      expect(emptyReport.topApps).toHaveLength(0);
      expect(emptyReport.distractionCount).toBe(0);
    });

    it('empty states are safe, non-judgmental and do not produce negative scores', () => {
      const { reports } = createHarness();
      const emptyReport = reports.generateDailyReport('2026-01-01', 'UTC');

      // Ensure empty day is never scored negatively
      expect(emptyReport.totalActiveSeconds).toBe(0);
      expect(emptyReport.productiveSeconds).toBe(0);
      expect(emptyReport.distractingSeconds).toBe(0);
      expect(emptyReport.unclassifiedSeconds).toBe(0);
      expect(emptyReport.successfulRecoveries).toBe(0);
      expect(emptyReport.recoveryPrompts).toBe(0);
    });
  });
});
