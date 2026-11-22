import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { ProductivityService } from './productivity.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';

describe('P0.12 Daily-Flow Boosters', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const productivity = new ProductivityService(storage);
    const focusEvents: Array<{ kind: string; message: string }> = [];
    const focus = new FocusService(storage, (kind, message) => {
      focusEvents.push({ kind, message });
    });
    const breaks = new BreakService(storage, focus, () => {});
    focus.setBreakService(breaks);

    return { storage, productivity, focus, breaks, focusEvents };
  }

  describe('Just Start 10-Minute Starter Flow', () => {
    it('launches a low-friction 10-minute starter session linked to primary mission', () => {
      const { productivity, focus } = createHarness();
      const task = productivity.createTask({ title: 'Implement Auth Gate', priority: 'high' });
      const today = new Date().toISOString().slice(0, 10);
      productivity.saveDailyPlan({ date: today, primaryTaskId: task.id, taskIds: [task.id] });

      const plan = productivity.getDailyPlan(today);
      const primary = plan.items.find(i => i.kind === 'primary');
      expect(primary).toBeDefined();
      expect(primary?.taskId).toBe(task.id);

      // Just Start launches a 10-minute starter block
      const session = focus.start({
        taskId: primary!.taskId,
        taskTitle: primary!.title,
        plannedMinutes: 10
      });

      expect(session.plannedMinutes).toBe(10);
      expect(session.taskTitle).toBe('Implement Auth Gate');
      expect(session.status).toBe('running');
    });

    it('emits deadline timer event when 10 minutes expire without auto-completing task', () => {
      const { productivity, focus, storage, focusEvents } = createHarness();
      const task = productivity.createTask({ title: 'Write unit tests' });
      focus.start({ taskId: task.id, taskTitle: task.title, plannedMinutes: 10 });

      // Fast-forward session accumulated time by 10 minutes (600 seconds)
      storage.raw.prepare("UPDATE focus_sessions SET accumulated_seconds = 600 WHERE status = 'running'").run();

      focus.checkDeadline();

      expect(focusEvents.some(e => e.kind === 'timer' && e.message.includes('10-minute focus block'))).toBe(true);
      // Crucial P0 rule: Timer expiry NEVER auto-completes task
      const updatedTask = productivity.getTask(task.id);
      expect(updatedTask?.status).toBe('todo');
      expect(updatedTask?.completedAt).toBeNull();
    });
  });

  describe('Quick Capture', () => {
    it('captures fleeting ideas into tasks routed automatically to an Inbox project', () => {
      const { productivity } = createHarness();

      const task = productivity.quickCapture('Order spare USB-C cable');
      expect(task.title).toBe('Order spare USB-C cable');
      expect(task.status).toBe('todo');
      expect(task.priority).toBe('medium');
      expect(task.projectId).toBeDefined();

      const project = productivity.getProject(task.projectId!);
      expect(project?.name).toBe('Inbox');
    });

    it('reuses existing Inbox project for subsequent quick captures', () => {
      const { productivity } = createHarness();

      const task1 = productivity.quickCapture('Item 1');
      const task2 = productivity.quickCapture('Item 2');

      expect(task1.projectId).toBe(task2.projectId);
      const projects = productivity.listProjects().filter(p => p.name.toLowerCase() === 'inbox');
      expect(projects.length).toBe(1);
    });

    it('allows explicit projectId override during quick capture', () => {
      const { productivity } = createHarness();
      const customProject = productivity.createProject({ name: 'Work Project' });

      const task = productivity.quickCapture('Refactor module', customProject.id);
      expect(task.projectId).toBe(customProject.id);
    });

    it('rejects empty or whitespace-only quick capture text', () => {
      const { productivity } = createHarness();
      expect(() => productivity.quickCapture('   ')).toThrow('Task text cannot be empty.');
    });
  });

  describe('Work Breadcrumbs', () => {
    it('records and lists breadcrumbs linked to tasks and focus sessions', () => {
      const { productivity } = createHarness();
      const task = productivity.createTask({ title: 'Build Database Migration' });

      const crumb1 = productivity.createBreadcrumb({
        taskId: task.id,
        sessionId: 'session-123',
        text: 'Left off at table alteration for notification_history'
      });

      expect(crumb1.id).toBeDefined();
      expect(crumb1.text).toBe('Left off at table alteration for notification_history');
      expect(crumb1.taskId).toBe(task.id);

      const crumb2 = productivity.createBreadcrumb({
        taskId: task.id,
        text: 'Next step: run migrations and verify triggers'
      });

      const list = productivity.listBreadcrumbs(task.id);
      expect(list.length).toBe(2);
      expect(list[0]!.id).toBe(crumb2.id); // Most recent first
      expect(list[1]!.id).toBe(crumb1.id);
    });

    it('retrieves the single latest breadcrumb for task resume guidance', () => {
      const { productivity } = createHarness();
      const task = productivity.createTask({ title: 'Refactor UI' });

      productivity.createBreadcrumb({ taskId: task.id, text: 'First note' });
      productivity.createBreadcrumb({ taskId: task.id, text: 'Latest checkpoint note' });

      const latest = productivity.getLatestBreadcrumb(task.id);
      expect(latest?.text).toBe('Latest checkpoint note');
    });

    it('rejects empty breadcrumb text', () => {
      const { productivity } = createHarness();
      expect(() => productivity.createBreadcrumb({ text: '   ' })).toThrow('Breadcrumb text cannot be empty.');
    });
  });

  describe('Return Ramp (Gentle Welcome After Absence)', () => {
    it('flags eligibility when user was absent for 3 or more days', () => {
      const { productivity } = createHarness();

      // Simulate last active 4 days ago
      const fourDaysAgo = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();
      productivity.recordLastActiveAt(fourDaysAgo);

      const status = productivity.checkReturnRamp(3);
      expect(status.isEligible).toBe(true);
      expect(status.daysAbsent).toBe(4);
      expect(status.lastActiveAt).toBe(fourDaysAgo);
    });

    it('does not flag eligibility when user was active recently (e.g. 1 day ago)', () => {
      const { productivity } = createHarness();

      const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();
      productivity.recordLastActiveAt(oneDayAgo);

      const status = productivity.checkReturnRamp(3);
      expect(status.isEligible).toBe(false);
      expect(status.daysAbsent).toBe(1);
    });

    it('initializes last active on first run without triggering return ramp', () => {
      const { productivity } = createHarness();

      const status = productivity.checkReturnRamp(3);
      expect(status.isEligible).toBe(false);
      expect(status.daysAbsent).toBe(0);
    });
  });
});
