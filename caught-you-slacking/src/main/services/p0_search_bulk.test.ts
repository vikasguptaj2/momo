import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { ProductivityService } from './productivity.js';
import type { TaskPriority, TaskStatus } from '../../shared/types.js';

describe('P0.14 Search, Command Palette & Bulk Actions', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const productivity = new ProductivityService(storage);
    return { storage, productivity };
  }

  describe('FTS5 Full-Text Search Over Tasks', () => {
    it('indexes tasks and retrieves matches on title and description', () => {
      const { productivity } = createHarness();

      productivity.createTask({
        title: 'Design Database Migrations',
        description: 'Implement versioned SQLite schema transitions'
      });
      productivity.createTask({
        title: 'Write Electron IPC Handlers',
        description: 'Expose secure channels for renderer'
      });
      productivity.createTask({
        title: 'Configure Vitest Test Harness',
        description: 'Run unit and integration suites'
      });

      const migrationResults = productivity.searchTasksFts('migrations');
      expect(migrationResults.length).toBe(1);
      expect(migrationResults[0]!.title).toBe('Design Database Migrations');

      const ipcResults = productivity.searchTasksFts('electron');
      expect(ipcResults.length).toBe(1);
      expect(ipcResults[0]!.title).toBe('Write Electron IPC Handlers');
    });

    it('keeps FTS5 index synchronized across updates and deletions via SQLite triggers', () => {
      const { productivity } = createHarness();

      const task = productivity.createTask({
        title: 'Draft architecture blueprint',
        description: 'Draft initial wireframes'
      });

      expect(productivity.searchTasksFts('blueprint').length).toBe(1);

      // Update task
      productivity.updateTask({
        id: task.id,
        title: 'Finalize production architecture document',
        description: 'Includes Windows reliability and recovery invariants'
      });

      // Old term no longer matches; new term matches
      expect(productivity.searchTasksFts('blueprint').length).toBe(0);
      expect(productivity.searchTasksFts('reliability').length).toBe(1);

      // Delete task
      productivity.deleteTask(task.id);
      expect(productivity.searchTasksFts('reliability').length).toBe(0);
    });

    it('handles special punctuation and FTS syntax characters safely without throwing errors', () => {
      const { productivity } = createHarness();

      productivity.createTask({
        title: 'Fix issue #102: "Unexpected token" in JSON parser',
        description: 'Ensure safe error boundary (C:\\Users\\...)'
      });

      // Characters that break raw FTS5 if unescaped: quotes, asterisks, brackets, colons, hyphens
      expect(() => productivity.searchTasksFts('token" AND (test:102)*')).not.toThrow();
      const results = productivity.searchTasksFts('token');
      expect(results.length).toBe(1);
    });

    it('excludes archived tasks from default search results', () => {
      const { productivity } = createHarness();

      const task = productivity.createTask({ title: 'Refactor old legacy service' });
      productivity.archiveTask(task.id);

      const results = productivity.searchTasksFts('legacy');
      expect(results.length).toBe(0);
    });
  });

  describe('Bulk Task Actions', () => {
    it('applies bulk status changes transactionally with audit history', () => {
      const { productivity } = createHarness();

      const t1 = productivity.createTask({ title: 'Task 1' });
      const t2 = productivity.createTask({ title: 'Task 2' });
      const t3 = productivity.createTask({ title: 'Task 3' });

      const result = productivity.applyBulkTaskAction({
        taskIds: [t1.id, t2.id, t3.id],
        action: 'set_status',
        value: 'completed' as TaskStatus
      });

      expect(result.affectedCount).toBe(3);
      expect(result.undoId).toBeDefined();

      expect(productivity.getTask(t1.id)?.status).toBe('completed');
      expect(productivity.getTask(t2.id)?.status).toBe('completed');
      expect(productivity.getTask(t3.id)?.status).toBe('completed');

      const history = productivity.getTaskHistory(t1.id);
      expect(history.some(h => h.changeType === 'status' && h.newValue === 'completed')).toBe(true);
    });

    it('applies bulk priority updates', () => {
      const { productivity } = createHarness();

      const t1 = productivity.createTask({ title: 'Task A', priority: 'low' });
      const t2 = productivity.createTask({ title: 'Task B', priority: 'medium' });

      productivity.applyBulkTaskAction({
        taskIds: [t1.id, t2.id],
        action: 'set_priority',
        value: 'urgent' as TaskPriority
      });

      expect(productivity.getTask(t1.id)?.priority).toBe('urgent');
      expect(productivity.getTask(t2.id)?.priority).toBe('urgent');
    });

    it('applies bulk project assignment and due dates', () => {
      const { productivity } = createHarness();
      const project = productivity.createProject({ name: 'Backend Work' });

      const t1 = productivity.createTask({ title: 'Task X' });
      const t2 = productivity.createTask({ title: 'Task Y' });

      productivity.applyBulkTaskAction({
        taskIds: [t1.id, t2.id],
        action: 'set_project',
        value: project.id
      });

      expect(productivity.getTask(t1.id)?.projectId).toBe(project.id);
      expect(productivity.getTask(t2.id)?.projectId).toBe(project.id);

      productivity.applyBulkTaskAction({
        taskIds: [t1.id, t2.id],
        action: 'set_due_date',
        value: '2026-12-31T23:59:59.000Z'
      });

      expect(productivity.getTask(t1.id)?.dueAt).toBe('2026-12-31T23:59:59.000Z');
      expect(productivity.getTask(t2.id)?.dueAt).toBe('2026-12-31T23:59:59.000Z');
    });

    it('applies bulk archive and restore', () => {
      const { productivity } = createHarness();

      const t1 = productivity.createTask({ title: 'Archivable 1' });
      const t2 = productivity.createTask({ title: 'Archivable 2' });

      productivity.applyBulkTaskAction({
        taskIds: [t1.id, t2.id],
        action: 'archive'
      });

      expect(productivity.getTask(t1.id)?.isArchived).toBe(true);
      expect(productivity.getTask(t2.id)?.isArchived).toBe(true);

      productivity.applyBulkTaskAction({
        taskIds: [t1.id, t2.id],
        action: 'restore'
      });

      expect(productivity.getTask(t1.id)?.isArchived).toBe(false);
      expect(productivity.getTask(t2.id)?.isArchived).toBe(false);
    });
  });

  describe('Bulk Action Undo Window', () => {
    it('successfully restores prior task states when undo is requested', () => {
      const { productivity } = createHarness();

      const t1 = productivity.createTask({ title: 'Task Alpha', priority: 'low' });
      const t2 = productivity.createTask({ title: 'Task Beta', priority: 'medium' });

      const bulkResult = productivity.applyBulkTaskAction({
        taskIds: [t1.id, t2.id],
        action: 'set_priority',
        value: 'urgent' as TaskPriority
      });

      expect(productivity.getTask(t1.id)?.priority).toBe('urgent');
      expect(productivity.getTask(t2.id)?.priority).toBe('urgent');

      // Undo bulk action
      const undoResult = productivity.undoBulkAction(bulkResult.undoId);
      expect(undoResult.restoredCount).toBe(2);

      expect(productivity.getTask(t1.id)?.priority).toBe('low');
      expect(productivity.getTask(t2.id)?.priority).toBe('medium');
    });

    it('restores tasks that were deleted in bulk', () => {
      const { productivity } = createHarness();

      const t1 = productivity.createTask({ title: 'Del 1' });
      const t2 = productivity.createTask({ title: 'Del 2' });

      const bulkResult = productivity.applyBulkTaskAction({
        taskIds: [t1.id, t2.id],
        action: 'delete'
      });

      expect(productivity.getTask(t1.id)).toBeNull();
      expect(productivity.getTask(t2.id)).toBeNull();

      // Undo bulk deletion
      productivity.undoBulkAction(bulkResult.undoId);

      const restored1 = productivity.getTask(t1.id);
      const restored2 = productivity.getTask(t2.id);

      expect(restored1).not.toBeNull();
      expect(restored1?.title).toBe('Del 1');
      expect(restored2).not.toBeNull();
      expect(restored2?.title).toBe('Del 2');
    });

    it('rejects expired or non-existent undo operations gracefully', () => {
      const { productivity } = createHarness();
      expect(() => productivity.undoBulkAction('non-existent-undo-id')).toThrow('Undo operation expired or invalid.');
    });
  });
});
