import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { ProductivityService } from './productivity.js';
import { FocusService } from './focus.js';

describe('P0.2 Projects and Tasks', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  describe('Project Lifecycle & Safe Dependency Handling', () => {
    it('creates, edits, archives, and restores a project', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const project = service.createProject({
        name: 'Quantum Engine',
        description: 'Next-gen simulation tool',
        color: '#10B981'
      });
      expect(project.id).toBeDefined();
      expect(project.name).toBe('Quantum Engine');
      expect(project.status).toBe('active');
      expect(project.color).toBe('#10B981');

      const updated = service.updateProject({
        id: project.id,
        name: 'Quantum Engine Pro',
        status: 'on_hold'
      });
      expect(updated.name).toBe('Quantum Engine Pro');
      expect(updated.status).toBe('on_hold');

      // Archive project
      const archived = service.archiveProject(project.id);
      expect(archived.status).toBe('archived');

      // By default, listProjects() hides archived projects
      const activeList = service.listProjects(false);
      expect(activeList.some(p => p.id === project.id)).toBe(false);

      // includeArchived = true includes it
      const allList = service.listProjects(true);
      expect(allList.some(p => p.id === project.id)).toBe(true);

      // Restore project
      const restored = service.restoreProject(project.id);
      expect(restored.status).toBe('active');
      expect(service.listProjects(false).some(p => p.id === project.id)).toBe(true);
    });

    it('prevents accidental deletion of projects containing tasks', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const project = service.createProject({ name: 'Web Portal' });
      service.createTask({ title: 'Build Header', projectId: project.id });

      // Direct deletion must throw
      expect(() => service.deleteProject(project.id)).toThrow(
        /Cannot delete project with existing tasks/i
      );

      // Project should still exist
      expect(service.listProjects(true).some(p => p.id === project.id)).toBe(true);
    });

    it('allows project deletion when reassigning tasks to another project or unassigned', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const projA = service.createProject({ name: 'Alpha' });
      const projB = service.createProject({ name: 'Beta' });
      const task = service.createTask({ title: 'Task in Alpha', projectId: projA.id });

      // Reassign to projB on deletion
      service.deleteProject(projA.id, { reassignToProjectId: projB.id });

      expect(service.listProjects(true).some(p => p.id === projA.id)).toBe(false);
      const updatedTasks = service.listTasks({ projectId: projB.id });
      expect(updatedTasks.some(t => t.id === task.id)).toBe(true);

      // Now delete projB by reassigning to unassigned (null)
      service.deleteProject(projB.id, { reassignToProjectId: null });
      const unassignedTasks = service.listTasks({ projectId: 'unassigned' });
      expect(unassignedTasks.some(t => t.id === task.id)).toBe(true);
    });

    it('deletes an empty project cleanly', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const proj = service.createProject({ name: 'Empty Project' });
      service.deleteProject(proj.id);
      expect(service.listProjects(true).some(p => p.id === proj.id)).toBe(false);
    });
  });

  describe('Task Lifecycle, 1-Level Subtasks & History Log', () => {
    it('creates task with full bounds, priority including urgent, and logs created history', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const task = service.createTask({
        title: 'Ship Critical Patch',
        description: 'Urgent hotfix for memory leak in auth bridge',
        priority: 'urgent',
        estimatedMinutes: 45,
        dueAt: '2026-11-20T18:00:00.000Z'
      });

      expect(task.id).toBeDefined();
      expect(task.title).toBe('Ship Critical Patch');
      expect(task.priority).toBe('urgent');
      expect(task.estimatedMinutes).toBe(45);
      expect(task.status).toBe('todo');
      expect(task.isArchived).toBe(false);

      const history = service.getTaskHistory(task.id);
      expect(history.length).toBeGreaterThanOrEqual(1);
      expect(history[0]?.changeType).toBe('created');
    });

    it('enforces strictly 1-level subtasks and validates parent/project associations', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const project = service.createProject({ name: 'Compiler' });
      const parentTask = service.createTask({ title: 'Parser', projectId: project.id });

      // Valid subtask
      const subtask = service.createTask({
        title: 'Token Lexer',
        parentTaskId: parentTask.id,
        projectId: project.id
      });
      expect(subtask.parentTaskId).toBe(parentTask.id);

      // Attempting subtask of subtask must fail
      expect(() => {
        service.createTask({
          title: 'Sub-subtask',
          parentTaskId: subtask.id
        });
      }).toThrow(/Subtasks can only be one level deep/i);

      // Attempting to make parent task into a subtask must fail
      const grandParent = service.createTask({ title: 'Grammar' });
      expect(() => {
        service.updateTask({
          id: parentTask.id,
          parentTaskId: grandParent.id
        });
      }).toThrow(/A task with subtasks cannot become a subtask/i);

      // Attempting to attach subtask to different project must fail
      const otherProject = service.createProject({ name: 'Runtime' });
      expect(() => {
        service.createTask({
          title: 'Invalid Project Subtask',
          parentTaskId: parentTask.id,
          projectId: otherProject.id
        });
      }).toThrow(/A subtask must belong to the same project as its parent/i);
    });

    it('logs detailed task history for field changes', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const task = service.createTask({ title: 'Documentation', priority: 'low' });

      service.updateTask({
        id: task.id,
        priority: 'high',
        status: 'in_progress',
        estimatedMinutes: 60,
        dueAt: '2026-11-25T12:00:00.000Z'
      });

      const history = service.getTaskHistory(task.id);
      const changeTypes = history.map(h => h.changeType);

      expect(changeTypes).toContain('priority');
      expect(changeTypes).toContain('status');
      expect(changeTypes).toContain('estimate');
      expect(changeTypes).toContain('due_date');
    });

    it('reopens completed tasks and resets completedAt', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const task = service.createTask({ title: 'Write tests' });
      const completed = service.completeTask(task.id);
      expect(completed.status).toBe('completed');
      expect(completed.completedAt).not.toBeNull();

      const reopened = service.reopenTask(task.id);
      expect(reopened.status).toBe('todo');
      expect(reopened.completedAt).toBeNull();
    });

    it('archives and restores tasks properly', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const task = service.createTask({ title: 'Old Sprint Review' });

      service.archiveTask(task.id);
      expect(service.listTasks({ isArchived: false }).some(t => t.id === task.id)).toBe(false);
      expect(service.listTasks({ isArchived: true }).some(t => t.id === task.id)).toBe(true);

      service.restoreTask(task.id);
      expect(service.listTasks({ isArchived: false }).some(t => t.id === task.id)).toBe(true);
      expect(service.listTasks({ isArchived: true }).some(t => t.id === task.id)).toBe(false);
    });

    it('preserves historical focus sessions with task title snapshot when a task is deleted', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const task = service.createTask({ title: 'Deep Work on AI' });

      // Insert a historical focus session referencing this task
      const sessionId = 'session-test-p02-1';
      storage.raw.prepare(`
        INSERT INTO focus_sessions (id, task_id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(sessionId, task.id, 'Deep Work on AI', new Date().toISOString(), 25, 1500, 'completed');

      // Delete the task
      service.deleteTask(task.id);

      // Verify task is deleted
      expect(service.listTasks({ search: 'Deep Work on AI' })).toHaveLength(0);

      // Verify focus session still exists and task_title snapshot is intact
      const session = storage.raw.prepare('SELECT * FROM focus_sessions WHERE id = ?').get(sessionId) as {
        task_id: string | null;
        task_title: string;
      };
      expect(session).toBeDefined();
      expect(session.task_title).toBe('Deep Work on AI');
      expect(session.task_id).toBeNull();
    });

    it('does NOT automatically complete a task when a focus session ends', () => {
      storage = new Storage(':memory:');
      const focus = new FocusService(storage, () => {});
      const service = new ProductivityService(storage);

      const task = service.createTask({ title: 'Complex Refactor' });

      // Start focus session linked to task
      focus.start({
        taskId: task.id,
        taskTitle: task.title,
        plannedMinutes: 25
      });

      // Complete the focus session
      focus.end(true);

      // The task must REMAIN 'todo', not auto-completed!
      const afterTask = service.listTasks().find(t => t.id === task.id);
      expect(afterTask?.status).toBe('todo');
    });
  });

  describe('Search, Filtering, and Sorting', () => {
    it('filters tasks by project, status, priority, and due date', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const project = service.createProject({ name: 'Infrastructure' });

      service.createTask({ title: 'Deploy DB', projectId: project.id, priority: 'high', dueAt: '2026-11-20T10:00:00.000Z' });
      const completedTask = service.createTask({ title: 'Configure TLS', projectId: project.id, priority: 'medium' });
      service.completeTask(completedTask.id);
      service.createTask({ title: 'Personal Grocery', projectId: null, priority: 'low' });

      // Filter by project
      const projTasks = service.listTasks({ projectId: project.id });
      expect(projTasks).toHaveLength(2);

      // Filter by unassigned
      const unassigned = service.listTasks({ projectId: 'unassigned' });
      expect(unassigned).toHaveLength(1);
      expect(unassigned[0]?.title).toBe('Personal Grocery');

      // Filter by status
      const completed = service.listTasks({ status: 'completed' });
      expect(completed).toHaveLength(1);
      expect(completed[0]?.title).toBe('Configure TLS');

      // Filter by priority
      const highPriority = service.listTasks({ priority: 'high' });
      expect(highPriority).toHaveLength(1);
      expect(highPriority[0]?.title).toBe('Deploy DB');

      // Filter by dueDate: has_date vs no_date
      const hasDate = service.listTasks({ dueDate: 'has_date' });
      expect(hasDate).toHaveLength(1);
      expect(hasDate[0]?.title).toBe('Deploy DB');

      const noDate = service.listTasks({ dueDate: 'no_date' });
      expect(noDate.length).toBeGreaterThanOrEqual(2);
    });

    it('searches across title and description', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      service.createTask({ title: 'Frontend UI polishing', description: 'Ensure contrast and WCAG compliance' });
      service.createTask({ title: 'Backend API tuning', description: 'Optimize postgres queries' });

      const contrastResults = service.listTasks({ search: 'contrast' });
      expect(contrastResults).toHaveLength(1);
      expect(contrastResults[0]?.title).toBe('Frontend UI polishing');

      const queryResults = service.listTasks({ search: 'queries' });
      expect(queryResults).toHaveLength(1);
      expect(queryResults[0]?.title).toBe('Backend API tuning');
    });

    it('sorts tasks by priority and updated_at', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      service.createTask({ title: 'Low Priority', priority: 'low' });
      service.createTask({ title: 'Urgent Task', priority: 'urgent' });
      service.createTask({ title: 'Medium Priority', priority: 'medium' });

      const sortedByPriority = service.listTasks({ sortBy: 'priority', sortOrder: 'asc' });
      expect(sortedByPriority[0]?.priority).toBe('urgent');
      expect(sortedByPriority[1]?.priority).toBe('medium');
      expect(sortedByPriority[2]?.priority).toBe('low');
    });
  });
});
