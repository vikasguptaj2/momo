import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { ScoutService } from './scout.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { RecoveryService } from './recovery.js';
import { WorkspaceService } from './workspace.js';
import { ProductivityService } from './productivity.js';
import { P1Service } from './p1.js';
import { P2Service } from './p2.js';
import { SettingsService } from './settings.js';
import { ReportsService } from './reports.js';
import type { CompanionService } from './companion.js';

describe('Scout local commands', () => {
  let storage: Storage;
  let scout: ScoutService;
  let records: ProductivityService;
  let journal: P1Service;
  let focus: FocusService;
  let breaks: BreakService;
  let planner: P2Service;
  let workspace: WorkspaceService;
  beforeEach(() => {
    storage = new Storage(':memory:');
    records = new ProductivityService(storage);
    journal = new P1Service(storage.raw);
    focus = new FocusService(storage, vi.fn());
    breaks = new BreakService(storage, focus, vi.fn());
    focus.setBreakService(breaks);
    const settings = new SettingsService(storage);
    const companion = { clearWorkspaceMode: vi.fn(), setWorkspaceMode: vi.fn(), emit: vi.fn(), open: vi.fn() } as unknown as CompanionService;
    planner = new P2Service(storage.raw, { encrypt: String, decrypt: String }, storage);
    workspace = new WorkspaceService(storage, focus, settings, companion, breaks);
    const recovery = new RecoveryService(records, focus, companion, vi.fn(), vi.fn(), vi.fn(), breaks);
    scout = new ScoutService({ storage, focus, breaks, recovery, productivity: records, p1: journal, p2: planner, companion, workspace },
      new ReportsService(storage, focus, breaks, settings, () => records.getProfile()), vi.fn());
  });
  afterEach(() => storage.close());

  it.each([
    ['Focus for twenty minutes', 20],
    ['Start a twenty-five minute focus session', 25],
    ['Start a thirty five-minute timer.', 35],
    ['Focus for two hundred and forty minutes', 240],
    ['Start focus for 20min', 20]
  ] as const)('handles %s only on explicit submission', (command, minutes) => {
    scout.ask(command);
    expect(focus.current()?.plannedMinutes).toBe(minutes);
  });

  it('preserves words, punctuation and script outside a duration field', async () => {
    const detail = 'Read chapter Twenty Two, then दस more!';
    scout.ask('Add a task: ' + detail);
    const task = records.listTasks()[0]!;
    expect(task.title).toBe(detail);
    expect(scout.ask('Remember ' + detail).memory).toBe(detail);
    expect(journal.listJournal().items).toHaveLength(0);
    scout.ask('Set my focus duration to one hundred and five minutes.');
    expect(records.getProfile().defaultFocusMinutes).toBe(105);
    scout.ask('Start focus');
    expect(focus.current()?.plannedMinutes).toBe(105);
    scout.ask('Next step: ' + detail);
    expect(records.getLatestBreadcrumb(task.id)?.text).toBe(detail);
    const message = 'Check my notes for ten minutes. ' + detail;
    const execute = vi.fn(async () => 'delivered');
    scout.ask('Remind me in ten minutes to ' + message);
    await planner.runDueAutomations(execute, new Date(Date.now() + 9 * 60000));
    expect(execute).not.toHaveBeenCalled();
    await planner.runDueAutomations(execute, new Date(Date.now() + 11 * 60000));
    expect(execute).toHaveBeenCalledWith({ type: 'notify', message });
  });

  it('routes exact study phrases to review without opening tools or starting a timer', () => {
    records.createProject({ name: 'Study' });
    const english = scout.ask('Start my study workspace').work;
    expect(english?.presetId).toBe('starter-study');
    for (const text of ['Study workspace shuru karo', 'स्टडी वर्कस्पेस शुरू करो', 'स्टडी वर्कस्पेस शुरू करो।']) {
      expect(scout.ask(text).work).toEqual(english);
    }
    workspace.createPreset('study');
    expect(scout.ask('Study workspace shuru karo').work).toBeUndefined();
    expect(scout.ask('स्टडी वर्कस्पेस शुरू करो').page).toBe('workspaces');
    expect(workspace.listRuns()).toHaveLength(0);
    expect(focus.current()).toBeNull();
  });

  it('keeps ambiguous, incomplete and out-of-range requests inert', () => {
    const previous = records.getProfile().defaultFocusMinutes;
    for (const command of [
      'Focus for', 'Focus for twenty thirty minutes', 'Focus for two hundred and forty one minutes',
      'Start a five or ten minute timer', 'Focus for tenminutes', 'Focus for 1 and five minutes',
      'Remind me in one hundred and minutes', 'Remind me in one hundred and sixty nine hours',
      'Remind me in twelve or fifteen minutes to stand up', 'Set focus time to two hundred and forty one minutes',
      'Set focus duration to one twenty', 'Study workspace shuru karo and open a folder',
      'Don’t study workspace shuru karo', 'स्टडी वर्कस्पेस शुरू करो फिर कुछ और', 'Code workspace shuru karo'
    ]) {
      expect(scout.ask(command).work).toBeUndefined();
      expect(focus.current()).toBeNull();
    }
    expect(records.getProfile().defaultFocusMinutes).toBe(previous);
    expect(storage.raw.prepare('SELECT count(*) FROM p2_automations').pluck().get()).toBe(0);
    expect(workspace.listRuns()).toHaveLength(0);
  });

  it('uses one task and one timer through a distraction, break and return', () => {
    scout.ask('Add a task: Read chapter three');
    const task = records.listTasks()[0]!;
    expect(records.getDailyPlan().primaryTaskId).toBe(task.id);
    expect(scout.ask('What should I work on?').message).toContain(task.title);
    scout.ask('Set my focus duration to 18 minutes.');
    scout.ask('Start focus');
    const id = focus.current()!.id;
    expect(focus.current()).toMatchObject({ taskId: task.id, plannedMinutes: 18 });
    scout.ask('Start focus for 20 minutes');
    expect(focus.current()?.id).toBe(id);
    expect(scout.ask('I’m distracted').suggestions).toContain('Take a break');
    scout.ask('Take a break');
    expect(breaks.current()?.focusSessionId).toBe(id);
    expect(focus.current()?.status).toBe('paused');
    expect(scout.ask('Save a next step').draft).toBe('Next step: ');
    scout.ask('Next step: Read page 4');
    expect(records.getLatestBreadcrumb(task.id)?.sessionId).toBe(id);
    expect(scout.ask('Resume work').message).toContain('page 4');
    expect(breaks.current()).toBeNull();
    expect(focus.current()).toMatchObject({ id, status: 'running' });
    expect(scout.ask('How did I perform today?').message).toContain('0 of 1');
  });

  it('uses the reviewed break length and recovers a next step without a linked task', async () => {
    const preset = workspace.getConfig('starter-study');
    workspace.saveConfig({ ...preset, breakMinutes: 13 });
    const preview = await workspace.prepareWork({ presetId: 'starter-study' });
    await workspace.confirmWork(preview.token);
    workspace.saveConfig({ ...preset, breakMinutes: 7 });
    scout.ask('Take a break');
    expect(breaks.current()?.plannedMinutes).toBe(13);
    scout.ask('Next step: Check the index');
    expect(scout.ask('Resume work').message).toContain('Check the index');
    expect(workspace.latestWork()?.nextStep).toBe('Check the index');
  });

  it('explains duration suggestions on request and respects hidden or disabled insights', () => {
    records.saveProfile({ defaultFocusMinutes: 50 });
    const add = storage.raw.prepare("INSERT INTO focus_sessions(id,task_title,started_at,planned_minutes,accumulated_seconds,status) VALUES (?, 'Reading', ?, 25, 1500, 'completed')");
    for (let i = 1; i <= 8; ++i) add.run('example-' + i, new Date().toISOString());
    const answer = scout.ask('How long should I focus?');
    expect(answer.message).toContain('8 completed sessions');
    expect(answer.suggestions).toContain('Focus for 25 minutes');
    expect(records.getProfile().defaultFocusMinutes).toBe(50);
    expect(focus.current()).toBeNull();
    journal.hideInsight('focus-duration-sweetspot');
    expect(scout.ask('How long should I focus?').message).not.toContain('completed sessions');
    journal.restoreAllHiddenInsights();
    journal.setAdaptationEnabled(false);
    expect(scout.ask('How long should I focus?').message).not.toContain('completed sessions');
  });

  it('only prepares a workspace and resumes real saved work', async () => {
    const project = records.createProject({ name: 'Biology' });
    const preset = workspace.getConfig('starter-study');
    workspace.saveConfig({ ...preset, projectId: project.id });
    const task = records.createTask({ title: 'Review', projectId: project.id });
    records.saveDailyPlan({ date: records.getTodayDate(), primaryTaskId: task.id, taskIds: [task.id] });
    const reply = scout.ask('Open my project');
    expect(reply.work).toEqual({ presetId: preset.id, taskId: task.id });
    expect(workspace.listRuns()).toHaveLength(0);
    expect(focus.current()).toBeNull();
    const preview = await workspace.prepareWork(reply.work);
    const run = await workspace.confirmWork(preview.token);
    focus.end(false);
    expect(scout.ask('Continue yesterday’s work').work).toEqual({ runId: run.runId });
    expect(workspace.listRuns()).toHaveLength(1);
    expect(scout.ask('Start my coding workspace').work?.presetId).toBe('coding-workspace-default');
  });

  it('does not persist chat or proposed memories without approval and honors revocation', () => {
    const proposal = scout.ask('Remember that mornings work best');
    expect(proposal.memory).toBe('mornings work best');
    expect(journal.listJournal().items).toHaveLength(0);
    journal.proposeMemory({ title: 'Unapproved', memoryType: 'note', sourceEvent: 'test' });
    const approved = journal.addJournal({ kind: 'memory', title: proposal.memory!, isApprovedMemory: true, scoutMayMention: true });
    expect(scout.ask('What do you remember?').message).toContain(proposal.memory);
    expect(scout.ask('Show memories').message).not.toContain('Unapproved');
    journal.toggleMentionable(approved.id, false);
    expect(scout.ask('Show memories').message).not.toContain(proposal.memory);
    journal.deleteJournal(approved.id);
    expect(scout.ask('Show memories').message).not.toContain(proposal.memory);
  });

  it('schedules a single real notification with no automatic workspace permissions', async () => {
    const execute = vi.fn(async () => 'delivered');
    scout.ask('Remind me in 20 minutes to stretch');
    await planner.runDueAutomations(execute, new Date(Date.now() + 20 * 60000 + 5000));
    expect(execute).toHaveBeenCalledWith({ type: 'notify', message: 'stretch' });
    await planner.runDueAutomations(execute, new Date(Date.now() + 21 * 60000));
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed input and makes no partial changes', () => {
    for (const command of [null, {}, '   ', 'Add a task ' + 'a'.repeat(161), 'Start focus for 800 minutes', 'Run powershell', 'Remind me in 0 minutes']) scout.ask(command);
    expect(focus.current()).toBeNull();
    expect(records.listTasks()).toHaveLength(0);
    expect(storage.raw.prepare('SELECT count(*) FROM p2_automations').pluck().get()).toBe(0);
  });
});
