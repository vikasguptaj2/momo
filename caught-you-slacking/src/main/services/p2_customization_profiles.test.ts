import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { P2Service } from './p2.js';
import { P1Service } from './p1.js';
import { WorkspaceService } from './workspace.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { SettingsService } from './settings.js';
import { CompanionService } from './companion.js';

describe('P2.7 saved customization profiles', () => {
  let storage: Storage;
  let p2: P2Service;
  let workspace: WorkspaceService;

  beforeEach(() => {
    storage = new Storage(':memory:');
    const settings = new SettingsService(storage);
    const companion = new CompanionService(storage, () => {}, () => ({ preferredName: 'Tester', userType: 'student', currentGoal: 'Study', shortTermObjective: '', workingDays: [1, 2, 3, 4, 5], workStartTime: '09:00', workEndTime: '17:00', breakStartTime: '12:00', breakEndTime: '12:30', quietStartTime: '22:00', quietEndTime: '08:00', timezone: 'UTC', communicationStyle: 'gentle', interactionFrequency: 'normal', defaultFocusMinutes: 25, defaultBreakMinutes: 5, preferredRhythm: 'pomodoro' } as never));
    const focus = new FocusService(storage, () => {});
    const breaks = new BreakService(storage, focus, () => {});
    workspace = new WorkspaceService(storage, focus, settings, companion, breaks);
    const p1 = new P1Service(storage.raw);
    p2 = new P2Service(storage.raw, { encrypt: value => value, decrypt: value => value }, storage, { workspace, p1 });
  });

  afterEach(() => storage.close());

  it('persists dashboard visibility and ordering and rejects an unusable layout', () => {
    const layout = p2.getDashboardLayout();
    const reordered = [...layout].reverse().map((item, index) => ({ ...item, visible: index !== 1 }));
    expect(p2.saveDashboardLayout(reordered)).toEqual(reordered);
    expect(p2.getDashboardLayout()).toEqual(reordered);
    expect(() => p2.saveDashboardLayout(reordered.map(item => ({ ...item, visible: false })))).toThrow(/at least one/i);
  });

  it('applies a role preset after preview approval and can restore the previous active profile', () => {
    const previous = p2.saveCustomization({ name: 'My setup', theme: 'forest', focusMinutes: 42 });
    p2.activateCustomization(previous.id);

    expect(p2.previewRoleCustomizationPreset('student').preview.summary.totalChanges).toBeGreaterThan(0);
    const role = p2.applyRoleCustomizationPreset('student');
    expect(role.name).toBe('Student');
    expect(role.config.focusMinutes).toBe(35);
    expect(role.config.rolePresetId).toBe('student');
    expect(role.config.workspaceSuggestion).toBeTruthy();
    expect(role.config.ritualSuggestions?.length).toBeGreaterThan(0);
    const starterWorkspace = workspace.getConfig('cys-role-student');
    expect(starterWorkspace.kind).toBe('study');
    expect(starterWorkspace.focusMinutes).toBe(35);
    expect(starterWorkspace.idePath).toBe('');
    const starterRitual = storage.raw.prepare('SELECT steps_json FROM scout_rituals WHERE id=?').get('cys-role-student-ritual') as { steps_json: string };
    expect(JSON.parse(starterRitual.steps_json)).toEqual(role.config.ritualSuggestions);
    expect(p2.getActiveCustomization()?.id).toBe(role.id);

    expect(p2.undoCustomizationPreset()?.id).toBe(previous.id);
    expect(p2.getActiveCustomization()?.id).toBe(previous.id);
    expect(p2.getActiveCustomization()?.name).toBe('My setup');
  });

  it('exports portable settings without the machine-specific Scout window position', () => {
    const profile = p2.saveCustomization({ name: 'vikas private setup', scoutPosition: { x: 901, y: 502, displayId: 8 }, basecampEnvironment: 'C:\\Users\\vikas\\private-work', workspaceSuggestion: 'Client Alice - billing folder', ritualSuggestions: ['Private planning note'] });
    const exportText = p2.exportCustomization(profile.id);
    expect(exportText).not.toContain('vikas');
    expect(exportText).not.toContain('private-work');
    expect(exportText).not.toContain('Client Alice');
    const exported = JSON.parse(exportText) as { profile: { name: string; config: Record<string, unknown> } };
    expect(exported.profile.name).toBe('Shared customization');
    expect(exported.profile.config.scoutPosition).toBeNull();
    expect(exported.profile.config.basecampEnvironment).toBeNull();
    expect(exported.profile.config.workspaceSuggestion).toBeNull();
    expect(exported.profile.config.ritualSuggestions).toEqual([]);
  });

  it('adds role starter records once and preserves user edits on reapply and undo', () => {
    p2.previewRoleCustomizationPreset('developer');
    const role = p2.applyRoleCustomizationPreset('developer');
    const workspaceId = 'cys-role-developer';
    const ritualId = 'cys-role-developer-ritual';
    workspace.saveConfig({ ...workspace.getConfig(workspaceId), intentionTemplate: 'My edited build workflow' });
    p2.previewRoleCustomizationPreset('developer');
    p2.applyRoleCustomizationPreset('developer');
    expect(workspace.getConfig(workspaceId).intentionTemplate).toBe('My edited build workflow');
    expect((storage.raw.prepare('SELECT COUNT(*) AS n FROM scout_rituals WHERE id=?').get(ritualId) as { n: number }).n).toBe(1);
    expect(p2.undoCustomizationPreset()?.id).toBe(role.id);
    expect(workspace.getConfig(workspaceId).intentionTemplate).toBe('My edited build workflow');
  });
});
