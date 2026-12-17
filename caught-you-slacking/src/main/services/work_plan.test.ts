import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { Storage } from '../database/storage.js';
import { ProductivityService } from './productivity.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { SettingsService } from './settings.js';
import { WorkspaceService } from './workspace.js';
import type { CompanionService } from './companion.js';
import { shell } from 'electron';

vi.mock('electron', () => ({ shell: { openExternal: vi.fn(), openPath: vi.fn() } }));

describe('Review, open, interrupt and resume work', () => {
  let storage: Storage;
  let tasks: ProductivityService;
  let focus: FocusService;
  let breaks: BreakService;
  let work: WorkspaceService;
  const presetId = 'starter-study';
  const scout = { setWorkspaceMode: vi.fn(), open: vi.fn(), emit: vi.fn() } as unknown as CompanionService;

  function boot() {
    focus = new FocusService(storage, () => {});
    breaks = new BreakService(storage, focus, () => {});
    focus.setBreakService(breaks);
    work = new WorkspaceService(storage, focus, new SettingsService(storage), scout, breaks);
  }
  beforeEach(() => {
    storage = new Storage(':memory:');
    tasks = new ProductivityService(storage);
    boot();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    storage.close();
  });

  it('reuses a real project task and its single focus session across a restart, then continues from the reflection', async () => {
    const project = tasks.createProject({ name: 'Science' });
    const task = tasks.createTask({ title: 'Read chapter 4', projectId: project.id });
    const preset = work.getConfig(presetId);
    const review = await work.prepareWork({ presetId, taskId: task.id });
    expect(review).toMatchObject({ ready: true, intention: task.title, projectName: project.name, items: [] });
    expect(work.listRuns()).toHaveLength(0);
    expect(focus.current()).toBeNull();
    const run = await work.confirmWork(review.token);
    expect(run.started).toBe(true);
    expect(run.focusSession).toMatchObject({ taskId: task.id, taskTitle: task.title, workspaceRunId: run.runId });
    expect(work.getConfig(presetId).intentionTemplate).toBe(preset.intentionTemplate);
    expect(tasks.listTasks()).toHaveLength(1);
    tasks.createBreadcrumb({ taskId: task.id, sessionId: run.focusSession!.id, text: 'Page 86' });
    boot();
    expect(work.latestWork()).toMatchObject({ taskId: task.id, projectId: project.id, status: 'paused', nextStep: 'Page 86' });
    breaks.start(5, 'short');
    expect((await work.prepareWork({ presetId, runId: run.runId })).token).toBeNull();
    breaks.end(true);
    const resume = await work.prepareWork({ presetId, runId: run.runId });
    expect(resume).toMatchObject({ resuming: true, nextStep: 'Page 86', ready: true });
    const resumed = await work.confirmWork(resume.token);
    expect(resumed.focusSession?.id).toBe(run.focusSession?.id);
    expect(work.listRuns()).toHaveLength(1);
    const ended = focus.end(true);
    tasks.saveSessionReflection({ sessionId: ended.id, outcome: 'partial', nextAction: 'Start the exercises' });
    expect(work.latestWork()).toMatchObject({ status: 'completed', nextStep: 'Start the exercises', actualSeconds: ended.accumulatedSeconds });
    const continued = await work.confirmWork((await work.prepareWork({ presetId, runId: run.runId })).token);
    expect(continued.focusSession?.taskId).toBe(task.id);
    expect(continued.runId).not.toBe(run.runId);
    focus.end(true);
    tasks.completeTask(task.id);
    expect(work.latestWork()).toBeNull();
    expect(tasks.listTasks()).toHaveLength(1);
  });

  it('rejects stale, forged, replayed and concurrent confirmations without starting a second timer', async () => {
    const request = { presetId };
    await expect(work.prepareWork({ ...request, idePath: 'invalid' })).rejects.toThrow();
    const stale = await work.prepareWork(request);
    work.renamePreset(presetId, 'My new workspace');
    await expect(work.confirmWork(stale.token)).rejects.toThrow(/changed/);
    const [a, b] = await Promise.all([work.prepareWork(request), work.prepareWork(request)]);
    const results = await Promise.allSettled([work.confirmWork(a.token), work.confirmWork(b.token)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    await expect(work.confirmWork(a.token)).rejects.toThrow(/review/i);
    expect(work.listRuns()).toHaveLength(1);
    expect(tasks.listTasks()).toHaveLength(0);
    expect((await work.prepareWork(request)).token).toBeNull();
    expect(work.cancelRun(a.runId)).toBe(false);
  });

  it('checks task availability and project membership again on confirmation', async () => {
    const project = tasks.createProject({ name: 'Writing' });
    const task = tasks.createTask({ title: 'Read' });
    const review = await work.prepareWork({ presetId, taskId: task.id });
    tasks.archiveTask(task.id);
    await expect(work.confirmWork(review.token)).rejects.toThrow(/unfinished/);
    tasks.restoreTask(task.id);
    work.saveConfig({ ...work.getConfig(presetId), projectId: project.id });
    await expect(work.prepareWork({ presetId, taskId: task.id })).rejects.toThrow(/different project/);
    expect(work.listRuns()).toHaveLength(0);
  });

  it('rejects unapproved files, unsafe imports and embedded URL credentials', async () => {
    const config = work.getConfig(presetId);
    expect(() => work.approveFileSelection(process.execPath)).toThrow();
    expect(() => work.saveConfig({ ...config, resourcePath: join(process.cwd(), 'README.md') })).toThrow(/picker/);
    expect(() => work.createProfile(presetId, 'Injected', { idePath: process.execPath })).toThrow(/Browse/);
    work.saveConfig({ ...config, docsUrl: 'https://name:pass@example.com' });
    expect((await work.prepareWork({ presetId })).token).toBeNull();
    expect(shell.openExternal).not.toHaveBeenCalled();
    const pkg = work.exportPreset(presetId);
    pkg.preset.idePath = process.execPath;
    pkg.preset.launchArgs = '--unreviewed';
    const imported = work.importPreset(pkg);
    expect(imported.idePath).toBe('');
    expect(imported.launchArgs).toBe('');
  });

  it.runIf(process.platform === 'win32')('previews every document and link, and opens only after confirmation', async () => {
    const resourcePath = join(process.cwd(), 'README.md');
    work.approveFileSelection(resourcePath);
    work.saveConfig({
      ...work.getConfig(presetId), resourcePath,
      docsUrl: 'https://example.org',
      browserShortcuts: [{ id: 'notes', label: 'Notes', url: 'https://example.org/notes' }]
    });
    const preview = await work.prepareWork({ presetId });
    expect(preview.items.map(i => i.id)).toEqual(['file', 'docs', 'shortcut-notes']);
    expect(shell.openPath).not.toHaveBeenCalled();
    const launched = await work.confirmWork(preview.token);
    expect(launched.started).toBe(true);
    expect(shell.openPath).toHaveBeenCalledWith(resourcePath);
    expect(shell.openExternal).toHaveBeenCalledTimes(2);
    expect(work.listRuns()[0]?.launchResults).toHaveLength(3);
    const snapshot = await work.captureRunStateSnapshot(launched.runId);
    snapshot.apps.push({ label: 'Injected', executablePath: process.execPath, processName: 'node', arguments: [] });
    const spawner = vi.fn();
    await expect(work.restoreRunState({ snapshot, confirmRestore: true }, { spawner })).rejects.toThrow(/match/);
    expect(spawner).not.toHaveBeenCalled();
  });

  it.runIf(process.platform === 'win32')('keeps failed and cancelled launches out of active focus', async () => {
    work.saveConfig({ ...work.getConfig(presetId), docsUrl: 'https://example.org' });
    vi.mocked(shell.openExternal).mockRejectedValueOnce(new Error('Offline'));
    const failed = await work.confirmWork((await work.prepareWork({ presetId })).token);
    expect(failed.started).toBe(false);
    const review = await work.prepareWork({ presetId });
    const launch = work.confirmWork(review.token);
    expect(work.cancelRun(review.runId)).toBe(true);
    expect((await launch).started).toBe(false);
    expect(work.listRuns().map(r => r.status).sort()).toEqual(['cancelled', 'failed']);
    expect(focus.current()).toBeNull();
    expect(work.latestWork()).toBeNull();
    expect(tasks.listTasks()).toHaveLength(0);
  });

  it('preserves fractional seconds between checkpoints and excludes time spent paused', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const run = await work.confirmWork((await work.prepareWork({ presetId })).token);
    for (let i = 0; i < 10; i++) { vi.advanceTimersByTime(1900); focus.checkpoint(); }
    focus.pause();
    vi.advanceTimersByTime(60_000);
    focus.resume();
    vi.advanceTimersByTime(2500);
    focus.end(true);
    expect(work.latestWork(run.runId)?.actualSeconds).toBe(21);
  });
});
