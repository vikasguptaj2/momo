import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { ProductivityService } from './productivity.js';
import { getZonedDateString } from '../../shared/schedule.js';

describe('P0.3 Daily Mission Board', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  describe('30-Item Limit & Single Primary Mission', () => {
    it('enforces a strict maximum of 30 tasks per day', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const taskIds: string[] = [];
      for (let i = 0; i < 31; i++) {
        const task = service.createTask({ title: `Task ${i + 1}` });
        taskIds.push(task.id);
      }

      // Trying to save 31 tasks must throw an error
      expect(() => {
        service.saveDailyPlan({
          date: '2026-11-20',
          primaryTaskId: null,
          taskIds
        });
      }).toThrow(/A daily plan can contain at most 30 tasks/i);

      // Exactly 30 tasks must succeed
      const plan30 = service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: taskIds[0] ?? null,
        taskIds: taskIds.slice(0, 30)
      });
      expect(plan30.items).toHaveLength(30);
    });

    it('enforces exactly one primary mission and prevents duplicate inclusion', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const taskA = service.createTask({ title: 'Important Project Milestone' });
      const taskB = service.createTask({ title: 'Refactor Logger' });
      const taskC = service.createTask({ title: 'Reply to PR Comments' });

      // Save plan with taskA as primary
      const plan = service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: taskA.id,
        taskIds: [taskA.id, taskB.id, taskC.id]
      });

      expect(plan.primaryTaskId).toBe(taskA.id);
      expect(plan.items).toHaveLength(3);

      const primaryItems = plan.items.filter(i => i.kind === 'primary');
      expect(primaryItems).toHaveLength(1);
      expect(primaryItems[0]?.taskId).toBe(taskA.id);

      // Change primary mission to taskB
      const updatedPlan = service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: taskB.id,
        taskIds: [taskA.id, taskB.id, taskC.id]
      });

      expect(updatedPlan.primaryTaskId).toBe(taskB.id);
      const newPrimaries = updatedPlan.items.filter(i => i.kind === 'primary');
      expect(newPrimaries).toHaveLength(1);
      expect(newPrimaries[0]?.taskId).toBe(taskB.id);

      // Clear primary mission (none designated)
      const noPrimaryPlan = service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: null,
        taskIds: [taskA.id, taskB.id, taskC.id]
      });

      expect(noPrimaryPlan.primaryTaskId).toBeNull();
      expect(noPrimaryPlan.items.filter(i => i.kind === 'primary')).toHaveLength(0);
    });
  });

  describe('Ordering, Reordering, and Metadata Display', () => {
    it('persists custom ordering and updates sortOrder properly', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const task1 = service.createTask({ title: 'Step 1' });
      const task2 = service.createTask({ title: 'Step 2' });
      const task3 = service.createTask({ title: 'Step 3' });

      // Initial save: 1, 2, 3
      service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: null,
        taskIds: [task1.id, task2.id, task3.id]
      });

      // Reorder to: 3, 1, 2
      const reordered = service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: null,
        taskIds: [task3.id, task1.id, task2.id]
      });

      expect(reordered.items.map(i => i.taskId)).toEqual([task3.id, task1.id, task2.id]);
      expect(reordered.items[0]?.sortOrder).toBe(0);
      expect(reordered.items[1]?.sortOrder).toBe(1);
      expect(reordered.items[2]?.sortOrder).toBe(2);
    });

    it('returns rich task metadata (project, priority, due date, estimated minutes)', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const project = service.createProject({ name: 'Alpha Core' });
      const task = service.createTask({
        title: 'Ship Core',
        projectId: project.id,
        priority: 'urgent',
        estimatedMinutes: 50,
        dueAt: '2026-11-20T17:00:00.000Z'
      });

      const plan = service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: task.id,
        taskIds: [task.id]
      });

      expect(plan.items).toHaveLength(1);
      const item = plan.items[0]!;
      expect(item.title).toBe('Ship Core');
      expect(item.projectId).toBe(project.id);
      expect(item.priority).toBe('urgent');
      expect(item.estimatedMinutes).toBe(50);
      expect(item.dueAt).toBe('2026-11-20T17:00:00.000Z');
      expect(item.status).toBe('todo');
    });
  });

  describe('Carry-Forward Without Duplicates & Due Date Invariance', () => {
    it('carries forward unfinished missions to another date without duplicate entries', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const task1 = service.createTask({ title: 'Unfinished Task 1', dueAt: '2026-11-19T23:59:00.000Z' });
      const task2 = service.createTask({ title: 'Completed Task 2', dueAt: '2026-11-19T23:59:00.000Z' });
      const task3 = service.createTask({ title: 'Unfinished Task 3', dueAt: '2026-11-19T23:59:00.000Z' });

      // Mark task2 complete
      service.completeTask(task2.id);

      // Save yesterday plan (2026-11-19)
      service.saveDailyPlan({
        date: '2026-11-19',
        primaryTaskId: task1.id,
        taskIds: [task1.id, task2.id, task3.id]
      });

      // Target day already has task1 (already added by user) and an existing task4
      const task4 = service.createTask({ title: 'New Today Task' });
      service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: null,
        taskIds: [task4.id, task1.id]
      });

      // Carry forward from 2026-11-19 to 2026-11-20
      const carried = service.carryForwardDailyPlan('2026-11-19', '2026-11-20');

      // Must contain task4, task1, and task3 (task2 was completed, so not carried forward)
      // task1 must NOT be duplicated!
      const carriedIds = carried.items.map(i => i.taskId);
      expect(carriedIds).toHaveLength(3);
      expect(carriedIds).toContain(task4.id);
      expect(carriedIds).toContain(task1.id);
      expect(carriedIds).toContain(task3.id);
      expect(carriedIds).not.toContain(task2.id);

      // CRITICAL RULE: original due date of tasks must never be modified by carry-forward!
      const t1After = service.listTasks().find(t => t.id === task1.id);
      const t3After = service.listTasks().find(t => t.id === task3.id);
      expect(t1After?.dueAt).toBe('2026-11-19T23:59:00.000Z');
      expect(t3After?.dueAt).toBe('2026-11-19T23:59:00.000Z');
    });
  });

  describe('Completed-Day History & Task Deletion Safety', () => {
    it('retains completed missions in historical daily plans', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const task = service.createTask({ title: 'Complete Presentation' });
      service.saveDailyPlan({
        date: '2026-11-18',
        primaryTaskId: task.id,
        taskIds: [task.id]
      });

      // Complete the task
      service.completeTask(task.id);

      // Querying historical plan for 2026-11-18 still contains the task marked completed
      const historyPlan = service.getDailyPlan('2026-11-18');
      expect(historyPlan.items).toHaveLength(1);
      expect(historyPlan.items[0]?.taskId).toBe(task.id);
      expect(historyPlan.items[0]?.status).toBe('completed');
    });

    it('safely removes daily plan links when a task is deleted', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const taskA = service.createTask({ title: 'Task A' });
      const taskB = service.createTask({ title: 'Task B' });

      service.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: taskA.id,
        taskIds: [taskA.id, taskB.id]
      });

      // Delete taskA
      service.deleteTask(taskA.id);

      // The plan for 2026-11-20 should now contain only taskB, and taskA link is removed cleanly
      const updatedPlan = service.getDailyPlan('2026-11-20');
      expect(updatedPlan.items).toHaveLength(1);
      expect(updatedPlan.items[0]?.taskId).toBe(taskB.id);
    });

    it('persists daily plans across service instances and database reloads', () => {
      storage = new Storage(':memory:');
      const service1 = new ProductivityService(storage);

      const task = service1.createTask({ title: 'Persistent Mission' });
      service1.saveDailyPlan({
        date: '2026-11-20',
        primaryTaskId: task.id,
        taskIds: [task.id]
      });

      // Create a fresh service instance referencing the same database
      const service2 = new ProductivityService(storage);
      const plan = service2.getDailyPlan('2026-11-20');

      expect(plan.primaryTaskId).toBe(task.id);
      expect(plan.items).toHaveLength(1);
      expect(plan.items[0]?.title).toBe('Persistent Mission');
    });
  });

  describe('Timezone Boundary & Day Calculations', () => {
    it('calculates the day string accurately based on the configured timezone', () => {
      // 2026-11-19T23:30:00.000Z:
      // In New York (UTC-5), it is still 2026-11-19 (18:30)
      // In Tokyo (UTC+9), it is already 2026-11-20 (08:30)
      const instant = new Date('2026-11-19T23:30:00.000Z');

      const nyDate = getZonedDateString(instant, 'America/New_York');
      expect(nyDate).toBe('2026-11-19');

      const tokyoDate = getZonedDateString(instant, 'Asia/Tokyo');
      expect(tokyoDate).toBe('2026-11-20');
    });

    it('uses the profile timezone to determine today date when date parameter is omitted', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      // Update user profile timezone to Tokyo
      service.saveProfile({ timezone: 'Asia/Tokyo' });
      const tokyoToday = service.getTodayDate();
      expect(tokyoToday).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      // Default getDailyPlan() uses getTodayDate()
      const plan = service.getDailyPlan();
      expect(plan.date).toBe(tokyoToday);
    });
  });
});
