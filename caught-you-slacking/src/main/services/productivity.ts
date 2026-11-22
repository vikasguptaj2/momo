import { randomUUID } from 'node:crypto';
import type {
  BreadcrumbRecord, BulkTaskActionInput, BulkTaskActionResult, CreateProjectInput, CreateTaskInput, DailyPlan, DailyPlanItem, MoodCheckin, MoodValue, ProjectRecord,
  RecoveryEvent, RecoveryResponseInput, ReflectionOutcome, ReturnRampStatus, SaveDailyPlanInput, SaveMoodCheckinInput,
  SaveReflectionInput, SessionReflection, TaskHistoryItem, TaskListOptions, TaskPriority, TaskRecord, TaskStatus, UpdateMoodCheckinInput,
  UpdateProjectInput, UpdateReflectionInput, UpdateTaskInput, UserProfile
} from '../../shared/types.js';
import type { Storage } from '../database/storage.js';
import { validateSchedule, getZonedDateString } from '../../shared/schedule.js';

const PROFILE_ID = 'local';

export class ProductivityService {
  private bulkUndoStore = new Map<string, { snapshot: TaskRecord[]; action: string; expiresAt: number }>();

  constructor(private storage: Storage) {}

  getProfile(): UserProfile {
    const row = this.storage.raw.prepare('SELECT * FROM user_profile WHERE id = ?').get(PROFILE_ID) as ProfileRow | undefined;
    if (!row) throw new Error('Local profile could not be initialized.');
    let workingDays: number[] = [1, 2, 3, 4, 5];
    try {
      const parsed = JSON.parse(row.working_days_json);
      if (Array.isArray(parsed) && parsed.length > 0) {
        workingDays = parsed.filter((x: unknown) => Number.isInteger(x) && Number(x) >= 0 && Number(x) <= 6);
      }
    } catch { /* safe default */ }
    if (workingDays.length === 0) workingDays = [1, 2, 3, 4, 5];

    return {
      id: row.id,
      preferredName: row.preferred_name,
      userType: row.user_type as UserProfile['userType'],
      currentGoal: row.current_goal,
      shortTermObjective: row.short_term_objective ?? '',
      workingDays,
      workStartTime: row.work_start_time,
      workEndTime: row.work_end_time,
      breakStartTime: row.break_start_time,
      breakEndTime: row.break_end_time,
      quietStartTime: row.quiet_start_time,
      quietEndTime: row.quiet_end_time,
      timezone: row.timezone,
      communicationStyle: row.communication_style as UserProfile['communicationStyle'],
      interactionFrequency: row.interaction_frequency as UserProfile['interactionFrequency'],
      defaultFocusMinutes: row.default_focus_minutes ?? 25,
      defaultBreakMinutes: row.default_break_minutes ?? 5,
      preferredRhythm: (row.preferred_rhythm as UserProfile['preferredRhythm']) ?? 'pomodoro',
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  saveProfile(input: Partial<UserProfile>): UserProfile {
    const current = this.getProfile();
    const merged = { ...current, ...input };
    const validation = validateSchedule({
      workingDays: merged.workingDays,
      workStartTime: merged.workStartTime,
      workEndTime: merged.workEndTime,
      breakStartTime: merged.breakStartTime,
      breakEndTime: merged.breakEndTime,
      quietStartTime: merged.quietStartTime,
      quietEndTime: merged.quietEndTime,
      timezone: merged.timezone
    });
    if (!validation.valid) {
      throw new Error(validation.errors.join(' '));
    }
    const now = new Date().toISOString();
    this.storage.raw.prepare(`
      UPDATE user_profile SET
        preferred_name=?, user_type=?, current_goal=?, short_term_objective=?,
        working_days_json=?, work_start_time=?, work_end_time=?,
        break_start_time=?, break_end_time=?, quiet_start_time=?, quiet_end_time=?,
        timezone=?, communication_style=?, interaction_frequency=?,
        default_focus_minutes=?, default_break_minutes=?, preferred_rhythm=?,
        updated_at=?
      WHERE id=?
    `).run(
      merged.preferredName,
      merged.userType,
      merged.currentGoal,
      merged.shortTermObjective ?? '',
      JSON.stringify(merged.workingDays),
      merged.workStartTime,
      merged.workEndTime,
      merged.breakStartTime,
      merged.breakEndTime,
      merged.quietStartTime,
      merged.quietEndTime,
      merged.timezone,
      merged.communicationStyle,
      merged.interactionFrequency,
      merged.defaultFocusMinutes ?? 25,
      merged.defaultBreakMinutes ?? 5,
      merged.preferredRhythm ?? 'pomodoro',
      now,
      PROFILE_ID
    );
    return this.getProfile();
  }

  resetProfile(): UserProfile {
    const now = new Date().toISOString();
    const defaultTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    this.storage.raw.prepare(`
      UPDATE user_profile SET
        preferred_name='Friend', user_type='custom', current_goal='', short_term_objective='',
        working_days_json='[1,2,3,4,5]', work_start_time='09:00', work_end_time='18:00',
        break_start_time='13:00', break_end_time='14:00', quiet_start_time='22:00', quiet_end_time='08:00',
        timezone=?, communication_style='gentle', interaction_frequency='normal',
        default_focus_minutes=25, default_break_minutes=5, preferred_rhythm='pomodoro',
        updated_at=?
      WHERE id=?
    `).run(defaultTz, now, PROFILE_ID);
    return this.getProfile();
  }

  listProjects(includeArchived = false): ProjectRecord[] {
    const rows = this.storage.raw.prepare(`SELECT p.*, COUNT(t.id) AS task_count, SUM(CASE WHEN t.status='completed' THEN 1 ELSE 0 END) AS completed_task_count FROM projects p LEFT JOIN tasks t ON t.project_id=p.id ${includeArchived ? '' : "WHERE p.status != 'archived'"} GROUP BY p.id ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'on_hold' THEN 1 ELSE 2 END, p.updated_at DESC`).all() as ProjectRow[];
    return rows.map(mapProject);
  }

  createProject(input: CreateProjectInput): ProjectRecord {
    const now = new Date().toISOString(); const id = randomUUID();
    this.storage.raw.prepare('INSERT INTO projects (id, name, description, status, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.name.trim(), input.description?.trim() ?? '', 'active', input.color ?? '#D6A84B', now, now);
    return this.getProject(id)!;
  }

  updateProject(input: UpdateProjectInput): ProjectRecord {
    const current = this.getProject(input.id);
    if (!current) throw new Error('Project not found.');
    const next = { ...current, ...input, updatedAt: new Date().toISOString() };
    this.storage.raw.prepare('UPDATE projects SET name=?, description=?, status=?, color=?, updated_at=? WHERE id=?')
      .run(next.name, next.description, next.status, next.color, next.updatedAt, input.id);
    return this.getProject(input.id)!;
  }

  archiveProject(id: string): ProjectRecord {
    const current = this.getProject(id);
    if (!current) throw new Error('Project not found.');
    const now = new Date().toISOString();
    this.storage.raw.prepare("UPDATE projects SET status='archived', updated_at=? WHERE id=?").run(now, id);
    return this.getProject(id)!;
  }

  restoreProject(id: string): ProjectRecord {
    const current = this.getProject(id);
    if (!current) throw new Error('Project not found.');
    const now = new Date().toISOString();
    this.storage.raw.prepare("UPDATE projects SET status='active', updated_at=? WHERE id=?").run(now, id);
    return this.getProject(id)!;
  }

  deleteProject(id: string, options?: { reassignToProjectId?: string | null }): void {
    const current = this.getProject(id);
    if (!current) throw new Error('Project not found.');
    const countRow = this.storage.raw.prepare('SELECT COUNT(*) AS count FROM tasks WHERE project_id=?').get(id) as { count: number };
    if (countRow.count > 0) {
      if (options && 'reassignToProjectId' in options) {
        const targetId = options.reassignToProjectId;
        if (targetId) {
          if (targetId === id) throw new Error('Cannot reassign tasks to the project being deleted.');
          const target = this.getProject(targetId);
          if (!target) throw new Error('Target reassignment project does not exist.');
          this.storage.raw.prepare('UPDATE tasks SET project_id=?, updated_at=? WHERE project_id=?').run(targetId, new Date().toISOString(), id);
        } else {
          this.storage.raw.prepare('UPDATE tasks SET project_id=NULL, updated_at=? WHERE project_id=?').run(new Date().toISOString(), id);
        }
      } else {
        throw new Error('Cannot delete project with existing tasks. Reassign or archive the project first.');
      }
    }
    const result = this.storage.raw.prepare('DELETE FROM projects WHERE id=?').run(id);
    if (result.changes === 0) throw new Error('Project not found.');
  }

  getProject(id: string): ProjectRecord | null {
    const row = this.storage.raw.prepare('SELECT p.*, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) AS task_count, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id AND t.status=\'completed\') AS completed_task_count FROM projects p WHERE p.id=?').get(id) as ProjectRow | undefined;
    return row ? mapProject(row) : null;
  }

  listTasks(options: TaskListOptions = {}): TaskRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (options.isArchived === true) {
      clauses.push('is_archived = 1');
    } else {
      clauses.push('is_archived = 0');
    }

    if (options.projectId !== undefined) {
      if (options.projectId === null || options.projectId === 'unassigned') {
        clauses.push('project_id IS NULL');
      } else if (options.projectId !== 'all') {
        clauses.push('project_id = ?');
        params.push(options.projectId);
      }
    }

    if (options.status && options.status !== 'all') {
      clauses.push('status = ?');
      params.push(options.status);
    }

    if (options.priority && options.priority !== 'all') {
      clauses.push('priority = ?');
      params.push(options.priority);
    }

    if (options.search && options.search.trim()) {
      clauses.push('(title LIKE ? OR description LIKE ?)');
      const q = `%${options.search.trim()}%`;
      params.push(q, q);
    }

    if (options.dueDate && options.dueDate !== 'all') {
      const today = localDate();
      const now = new Date().toISOString();
      if (options.dueDate === 'today') {
        clauses.push('due_at LIKE ?');
        params.push(`${today}%`);
      } else if (options.dueDate === 'overdue') {
        clauses.push("due_at IS NOT NULL AND due_at != '' AND due_at < ? AND status NOT IN ('completed', 'cancelled')");
        params.push(now);
      } else if (options.dueDate === 'upcoming') {
        clauses.push("due_at IS NOT NULL AND due_at != '' AND due_at >= ? AND status NOT IN ('completed', 'cancelled')");
        params.push(now);
      } else if (options.dueDate === 'has_date') {
        clauses.push("due_at IS NOT NULL AND due_at != ''");
      } else if (options.dueDate === 'no_date') {
        clauses.push("(due_at IS NULL OR due_at = '')");
      }
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const order = options.sortOrder === 'desc' ? 'DESC' : 'ASC';
    let orderBy = "CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, sort_order ASC, created_at DESC";
    if (options.sortBy === 'manual') {
      orderBy = `sort_order ${order}, created_at DESC`;
    } else if (options.sortBy === 'priority') {
      orderBy = `CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ${order}, sort_order ASC`;
    } else if (options.sortBy === 'due_date') {
      orderBy = `CASE WHEN due_at IS NULL OR due_at = '' THEN 1 ELSE 0 END, due_at ${order}, sort_order ASC`;
    } else if (options.sortBy === 'updated') {
      orderBy = `updated_at ${order}, created_at DESC`;
    } else if (options.sortBy === 'created') {
      orderBy = `created_at ${order}`;
    }

    const limit = Math.max(1, Math.min(500, options.limit ?? 200));
    const offset = Math.max(0, options.offset ?? 0);

    params.push(limit, offset);
    const rows = this.storage.raw.prepare(
      `SELECT * FROM tasks ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
    ).all(...params) as TaskRow[];

    return rows.map(mapTask);
  }

  private recordTaskHistory(taskId: string, changeType: string, oldValue: string | null, newValue: string | null, description: string): void {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.storage.raw.prepare(
      'INSERT INTO task_history (id, task_id, change_type, old_value, new_value, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, taskId, changeType, oldValue, newValue, description, now);
  }

  getTaskHistory(taskId: string): TaskHistoryItem[] {
    const rows = this.storage.raw.prepare('SELECT * FROM task_history WHERE task_id=? ORDER BY created_at DESC').all(taskId) as Array<{
      id: string; task_id: string; change_type: string; old_value: string | null; new_value: string | null; description: string; created_at: string;
    }>;
    return rows.map(r => ({
      id: r.id, taskId: r.task_id, changeType: r.change_type, oldValue: r.old_value, newValue: r.new_value, description: r.description, createdAt: r.created_at
    }));
  }

  createTask(input: CreateTaskInput): TaskRecord {
    if (input.projectId && !this.getProject(input.projectId)) throw new Error('Selected project does not exist.');
    const parent = input.parentTaskId ? this.getTask(input.parentTaskId) : null;
    if (input.parentTaskId && !parent) throw new Error('Parent task does not exist.');
    if (parent?.parentTaskId) throw new Error('Subtasks can only be one level deep.');
    if (parent?.projectId && input.projectId && parent.projectId !== input.projectId) {
      throw new Error('A subtask must belong to the same project as its parent.');
    }
    const projectId = input.projectId ?? parent?.projectId ?? null;
    const now = new Date().toISOString();
    const id = randomUUID();
    this.storage.raw.prepare(
      `INSERT INTO tasks (id,title,description,project_id,status,priority,estimated_minutes,due_at,parent_task_id,sort_order,is_archived,created_at,updated_at,completed_at) VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?,NULL)`
    ).run(id, input.title.trim(), input.description?.trim() ?? '', projectId, 'todo', input.priority ?? parent?.priority ?? 'medium', input.estimatedMinutes ?? null, input.dueAt ?? null, input.parentTaskId ?? null, 0, now, now);

    this.recordTaskHistory(id, 'created', null, null, 'Task created');
    return this.getTask(id)!;
  }

  updateTask(input: UpdateTaskInput): TaskRecord {
    const current = this.getTask(input.id);
    if (!current) throw new Error('Task not found.');
    const next = { ...current, ...input };
    if (next.projectId && !this.getProject(next.projectId)) throw new Error('Selected project does not exist.');
    if (next.parentTaskId === input.id) throw new Error('A task cannot be its own parent.');
    if (next.parentTaskId) {
      const parent = this.getTask(next.parentTaskId);
      if (!parent) throw new Error('Parent task does not exist.');
      if (parent.parentTaskId) throw new Error('Subtasks can only be one level deep.');
      if (!input.projectId && !current.projectId) next.projectId = parent.projectId;
      if (parent.projectId && next.projectId && parent.projectId !== next.projectId) {
        throw new Error('A subtask must belong to the same project as its parent.');
      }
    }
    const child = this.storage.raw.prepare('SELECT id FROM tasks WHERE parent_task_id=? LIMIT 1').get(input.id);
    if (child && next.parentTaskId) throw new Error('A task with subtasks cannot become a subtask.');
    const now = new Date().toISOString();
    const completedAt = next.status === 'completed' ? (current.completedAt ?? now) : null;
    const isArchived = next.isArchived !== undefined ? (next.isArchived ? 1 : 0) : (current.isArchived ? 1 : 0);

    this.storage.raw.prepare(
      `UPDATE tasks SET title=?, description=?, project_id=?, status=?, priority=?, estimated_minutes=?, due_at=?, parent_task_id=?, sort_order=?, is_archived=?, updated_at=?, completed_at=? WHERE id=?`
    ).run(next.title.trim(), next.description ?? '', next.projectId ?? null, next.status ?? 'todo', next.priority ?? 'medium', next.estimatedMinutes ?? null, next.dueAt ?? null, next.parentTaskId ?? null, next.sortOrder ?? 0, isArchived, now, completedAt, input.id);

    // Diff logging
    if (input.status && input.status !== current.status) {
      this.recordTaskHistory(input.id, 'status', current.status ?? 'todo', input.status, `Status changed from ${current.status ?? 'todo'} to ${input.status}`);
    }
    if (input.dueAt !== undefined && input.dueAt !== current.dueAt) {
      this.recordTaskHistory(input.id, 'due_date', current.dueAt ?? null, input.dueAt ?? null, 'Due date changed');
    }
    if (input.estimatedMinutes !== undefined && input.estimatedMinutes !== current.estimatedMinutes) {
      this.recordTaskHistory(input.id, 'estimate', current.estimatedMinutes != null ? String(current.estimatedMinutes) : null, input.estimatedMinutes != null ? String(input.estimatedMinutes) : null, `Estimate changed from ${current.estimatedMinutes ?? 'none'}m to ${input.estimatedMinutes ?? 'none'}m`);
    }
    if (input.projectId !== undefined && input.projectId !== current.projectId) {
      this.recordTaskHistory(input.id, 'project', current.projectId ?? null, input.projectId ?? null, 'Project changed');
    }
    if (input.priority && input.priority !== current.priority) {
      this.recordTaskHistory(input.id, 'priority', current.priority ?? 'medium', input.priority, `Priority changed from ${current.priority ?? 'medium'} to ${input.priority}`);
    }
    if (input.title && input.title.trim() !== current.title) {
      this.recordTaskHistory(input.id, 'title', current.title, input.title.trim(), 'Title updated');
    }
    if (input.description !== undefined && input.description !== current.description) {
      this.recordTaskHistory(input.id, 'description', null, null, 'Description updated');
    }
    if (input.isArchived !== undefined && Boolean(input.isArchived) !== Boolean(current.isArchived)) {
      this.recordTaskHistory(input.id, input.isArchived ? 'archived' : 'restored', null, null, input.isArchived ? 'Task archived' : 'Task restored');
    }

    return this.getTask(input.id)!;
  }

  completeTask(id: string): TaskRecord {
    return this.updateTask({ id, status: 'completed' });
  }

  reopenTask(id: string): TaskRecord {
    const task = this.getTask(id);
    if (!task) throw new Error('Task not found.');
    return this.updateTask({ id, status: 'todo' });
  }

  archiveTask(id: string): TaskRecord {
    const task = this.getTask(id);
    if (!task) throw new Error('Task not found.');
    return this.updateTask({ id, isArchived: true });
  }

  restoreTask(id: string): TaskRecord {
    const task = this.getTask(id);
    if (!task) throw new Error('Task not found.');
    return this.updateTask({ id, isArchived: false });
  }

  deleteTask(id: string): void {
    const task = this.getTask(id);
    if (!task) throw new Error('Task not found.');
    // Historical focus sessions retain their task_title snapshot while task_id is set to null
    this.storage.raw.prepare('UPDATE focus_sessions SET task_id=NULL WHERE task_id=?').run(id);
    this.storage.raw.prepare('DELETE FROM daily_plan_items WHERE task_id=?').run(id);
    this.storage.raw.prepare('UPDATE tasks SET parent_task_id=NULL WHERE parent_task_id=?').run(id);
    this.storage.raw.prepare('DELETE FROM task_history WHERE task_id=?').run(id);
    const result = this.storage.raw.prepare('DELETE FROM tasks WHERE id=?').run(id);
    if (result.changes === 0) throw new Error('Task not found.');
  }

  getTask(id: string): TaskRecord | null {
    const row = this.storage.raw.prepare('SELECT * FROM tasks WHERE id=?').get(id) as TaskRow | undefined;
    return row ? mapTask(row) : null;
  }

  getTodayDate(): string {
    try {
      const profile = this.getProfile();
      return getZonedDateString(new Date(), profile.timezone);
    } catch {
      return getZonedDateString(new Date());
    }
  }

  getDailyPlan(date?: string): DailyPlan {
    const targetDate = date ?? this.getTodayDate();
    assertDate(targetDate);
    const rows = this.storage.raw.prepare(`
      SELECT
        dpi.task_id AS taskId,
        dpi.kind,
        dpi.sort_order AS sortOrder,
        t.title,
        t.status,
        t.priority,
        t.estimated_minutes AS estimatedMinutes,
        t.project_id AS projectId,
        t.due_at AS dueAt,
        t.completed_at AS completedAt
      FROM daily_plan_items dpi
      JOIN tasks t ON t.id=dpi.task_id
      WHERE dpi.date=?
      ORDER BY CASE dpi.kind WHEN 'primary' THEN 0 ELSE 1 END, dpi.sort_order ASC
    `).all(targetDate) as Array<{
      taskId: string;
      kind: 'primary' | 'mission';
      sortOrder: number;
      title: string;
      status: TaskStatus;
      priority: TaskPriority;
      estimatedMinutes: number | null;
      projectId: string | null;
      dueAt: string | null;
      completedAt: string | null;
    }>;
    const primary = rows.find(row => row.kind === 'primary');
    const updated = this.storage.raw.prepare('SELECT MAX(created_at) AS updatedAt FROM daily_plan_items WHERE date=?').get(targetDate) as { updatedAt: string | null };
    return {
      date: targetDate,
      primaryTaskId: primary?.taskId ?? null,
      items: rows.map(row => ({
        taskId: row.taskId,
        title: row.title,
        status: row.status,
        priority: row.priority,
        kind: row.kind,
        sortOrder: row.sortOrder,
        estimatedMinutes: row.estimatedMinutes,
        projectId: row.projectId,
        dueAt: row.dueAt,
        completedAt: row.completedAt
      })),
      updatedAt: updated?.updatedAt ?? null
    };
  }

  saveDailyPlan(input: SaveDailyPlanInput): DailyPlan {
    assertDate(input.date);
    const pId = input.primaryTaskId ? input.primaryTaskId.trim() : null;
    let uniqueIds = [...new Set(input.taskIds.filter(Boolean))];
    if (pId && !uniqueIds.includes(pId)) {
      uniqueIds.unshift(pId);
    }
    if (uniqueIds.length > 30) throw new Error('A daily plan can contain at most 30 tasks.');

    if (uniqueIds.length > 0) {
      const exists = this.storage.raw.prepare(`SELECT id FROM tasks WHERE id IN (${uniqueIds.map(() => '?').join(',')})`).all(...uniqueIds) as Array<{ id: string }>;
      if (exists.length !== uniqueIds.length) throw new Error('One or more selected tasks do not exist.');
    }

    const now = new Date().toISOString();
    const save = this.storage.raw.transaction(() => {
      this.storage.raw.prepare('DELETE FROM daily_plan_items WHERE date=?').run(input.date);
      const insert = this.storage.raw.prepare('INSERT INTO daily_plan_items (date, task_id, kind, sort_order, created_at) VALUES (?, ?, ?, ?, ?)');
      uniqueIds.forEach((taskId, index) => {
        const kind = taskId === pId ? 'primary' : 'mission';
        insert.run(input.date, taskId, kind, index, now);
      });
    });
    save();
    return this.getDailyPlan(input.date);
  }

  carryForwardDailyPlan(fromDate: string, toDate?: string): DailyPlan {
    assertDate(fromDate);
    const targetDate = toDate ?? this.getTodayDate();
    assertDate(targetDate);
    if (fromDate === targetDate) throw new Error('Choose a different source date.');
    const source = this.getDailyPlan(fromDate);
    const target = this.getDailyPlan(targetDate);
    const existingIds = new Set(target.items.map(item => item.taskId));
    // Unfinished missions not already in target plan
    const unfinished = source.items
      .filter(item => !['completed', 'cancelled'].includes(item.status))
      .map(item => item.taskId)
      .filter(id => !existingIds.has(id));
    const merged = [...target.items.map(item => item.taskId), ...unfinished].slice(0, 30);
    const primaryTaskId = target.primaryTaskId ?? (source.primaryTaskId && merged.includes(source.primaryTaskId) ? source.primaryTaskId : null);
    return this.saveDailyPlan({ date: targetDate, primaryTaskId, taskIds: merged });
  }

  createMoodCheckin(input: SaveMoodCheckinInput): MoodCheckin {
    const id = randomUUID();
    const now = new Date().toISOString();
    const note = input.note?.trim() ?? '';
    const sessionId = input.sessionId ?? null;
    const dailyPlanDate = input.dailyPlanDate ?? null;
    this.storage.raw.prepare('INSERT INTO mood_checkins (id,mood,energy,motivation,support_style,note,created_at,session_id,daily_plan_date,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, input.mood, input.energy, input.motivation, input.supportStyle, note, now, sessionId, dailyPlanDate, now);
    return { id, mood: input.mood, energy: input.energy, motivation: input.motivation, supportStyle: input.supportStyle, note, createdAt: now, sessionId, dailyPlanDate, updatedAt: now };
  }

  updateMoodCheckin(input: UpdateMoodCheckinInput): MoodCheckin {
    const existing = this.storage.raw.prepare('SELECT * FROM mood_checkins WHERE id=?').get(input.id) as MoodRow | undefined;
    if (!existing) throw new Error('Mood check-in not found.');
    const now = new Date().toISOString();
    const mood = input.mood ?? (existing.mood as MoodValue);
    const energy = input.energy ?? existing.energy;
    const motivation = input.motivation ?? existing.motivation;
    const supportStyle = input.supportStyle ?? existing.support_style;
    const note = input.note !== undefined ? input.note.trim() : existing.note;
    const sessionId = input.sessionId !== undefined ? input.sessionId : (existing.session_id ?? null);
    const dailyPlanDate = input.dailyPlanDate !== undefined ? input.dailyPlanDate : (existing.daily_plan_date ?? null);
    this.storage.raw.prepare('UPDATE mood_checkins SET mood=?, energy=?, motivation=?, support_style=?, note=?, session_id=?, daily_plan_date=?, updated_at=? WHERE id=?')
      .run(mood, energy, motivation, supportStyle, note, sessionId, dailyPlanDate, now, input.id);
    return { id: existing.id, mood, energy, motivation, supportStyle, note, createdAt: existing.created_at, sessionId, dailyPlanDate, updatedAt: now };
  }

  deleteMoodCheckin(id: string): void {
    const result = this.storage.raw.prepare('DELETE FROM mood_checkins WHERE id=?').run(id);
    if (result.changes === 0) throw new Error('Mood check-in not found.');
  }

  getMoodHistory(limit = 14): MoodCheckin[] {
    const rows = this.storage.raw.prepare('SELECT * FROM mood_checkins ORDER BY created_at DESC LIMIT ?').all(Math.max(1, Math.min(limit, 100))) as MoodRow[];
    return rows.map(row => ({
      id: row.id,
      mood: row.mood as MoodValue,
      energy: row.energy,
      motivation: row.motivation,
      supportStyle: row.support_style,
      note: row.note,
      createdAt: row.created_at,
      sessionId: row.session_id ?? null,
      dailyPlanDate: row.daily_plan_date ?? null,
      updatedAt: row.updated_at || undefined
    }));
  }

  saveSessionReflection(input: SaveReflectionInput): SessionReflection {
    const session = this.storage.raw.prepare('SELECT id, task_id AS taskId FROM focus_sessions WHERE id=?').get(input.sessionId) as { id: string; taskId: string | null } | undefined;
    if (!session) throw new Error('Focus session not found.');
    const existing = this.storage.raw.prepare('SELECT id, created_at AS createdAt FROM session_reflections WHERE session_id=?').get(input.sessionId) as { id: string; createdAt: string } | undefined;
    const now = new Date().toISOString();
    const id = existing?.id ?? randomUUID();
    const note = input.note?.trim() ?? '';
    const nextAction = input.nextAction?.trim() ?? '';
    this.storage.raw.prepare(`INSERT INTO session_reflections (id,session_id,outcome,note,next_action,created_at,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET outcome=excluded.outcome,note=excluded.note,next_action=excluded.next_action,updated_at=excluded.updated_at`)
      .run(id, input.sessionId, input.outcome, note, nextAction, existing?.createdAt ?? now, now);

    // Explicit user action to mark a linked task complete
    if (input.markTaskComplete === true && session.taskId) {
      this.completeTask(session.taskId);
    }

    return { id, sessionId: input.sessionId, outcome: input.outcome, note, nextAction, createdAt: existing?.createdAt ?? now, updatedAt: now };
  }

  updateSessionReflection(input: UpdateReflectionInput): SessionReflection {
    const existing = this.storage.raw.prepare('SELECT * FROM session_reflections WHERE id=?').get(input.id) as {
      id: string; session_id: string; outcome: string; note: string; next_action: string; created_at: string;
    } | undefined;
    if (!existing) throw new Error('Session reflection not found.');
    const now = new Date().toISOString();
    const outcome = input.outcome ?? (existing.outcome as ReflectionOutcome);
    const note = input.note !== undefined ? input.note.trim() : existing.note;
    const nextAction = input.nextAction !== undefined ? input.nextAction.trim() : (existing.next_action ?? '');
    this.storage.raw.prepare('UPDATE session_reflections SET outcome=?, note=?, next_action=?, updated_at=? WHERE id=?')
      .run(outcome, note, nextAction, now, input.id);

    if (input.markTaskComplete === true) {
      const session = this.storage.raw.prepare('SELECT task_id AS taskId FROM focus_sessions WHERE id=?').get(existing.session_id) as { taskId: string | null } | undefined;
      if (session?.taskId) {
        this.completeTask(session.taskId);
      }
    }

    return { id: existing.id, sessionId: existing.session_id, outcome, note, nextAction, createdAt: existing.created_at, updatedAt: now };
  }

  deleteSessionReflection(id: string): void {
    const result = this.storage.raw.prepare('DELETE FROM session_reflections WHERE id=?').run(id);
    if (result.changes === 0) throw new Error('Session reflection not found.');
  }

  getSessionReflection(sessionId: string): SessionReflection | null {
    const row = this.storage.raw.prepare('SELECT id, session_id AS sessionId, outcome, note, next_action AS nextAction, created_at AS createdAt, updated_at AS updatedAt FROM session_reflections WHERE session_id=?').get(sessionId) as { id: string; sessionId: string; outcome: ReflectionOutcome; note: string; nextAction: string; createdAt: string; updatedAt?: string } | undefined;
    return row ?? null;
  }

  listSessionReflections(limit = 30): SessionReflection[] {
    const rows = this.storage.raw.prepare('SELECT id, session_id AS sessionId, outcome, note, next_action AS nextAction, created_at AS createdAt, updated_at AS updatedAt FROM session_reflections ORDER BY created_at DESC LIMIT ?')
      .all(Math.max(1, Math.min(limit, 100))) as Array<{ id: string; sessionId: string; outcome: ReflectionOutcome; note: string; nextAction: string; createdAt: string; updatedAt?: string }>;
    return rows;
  }

  recordRecovery(input: RecoveryResponseInput & { outcome?: string }, focusSessionId: string | null): RecoveryEvent {
    const id = randomUUID(); const now = new Date().toISOString();
    const defaultOutcome = input.action === 'restart' ? 'returned' : input.action === 'break' ? 'break' : input.action === 'intentional' ? 'intentional' : input.action === 'replan' ? 'replanned' : input.action === 'snooze' ? 'snoozed' : 'dismissed';
    const outcome = input.outcome || defaultOutcome;
    this.storage.raw.prepare('INSERT INTO recovery_events (id,focus_session_id,app_name,action,outcome,created_at) VALUES (?,?,?,?,?,?)')
      .run(id, focusSessionId, input.appName?.trim() ?? '', input.action, outcome, now);
    return { id, focusSessionId, appName: input.appName?.trim() ?? '', action: input.action, outcome, createdAt: now };
  }

  getRecoveryHistory(limit = 20): RecoveryEvent[] {
    const boundedLimit = Math.max(1, Math.min(limit, 100));
    const rows = this.storage.raw.prepare('SELECT id, focus_session_id AS focusSessionId, app_name AS appName, action, outcome, created_at AS createdAt FROM recovery_events ORDER BY created_at DESC LIMIT ?').all(boundedLimit) as RecoveryEvent[];
    return rows;
  }

  getRecoverySummary(date = localDate()) {
    assertDate(date);
    const start = new Date(`${date}T00:00:00`).toISOString(); const end = new Date(new Date(`${date}T00:00:00`).getTime() + 86400000).toISOString();
    const prompts = this.storage.raw.prepare('SELECT COUNT(*) AS count FROM distraction_events WHERE created_at>=? AND created_at<?').get(start, end) as { count: number };
    const rows = this.storage.raw.prepare('SELECT action, COUNT(*) AS count FROM recovery_events WHERE created_at>=? AND created_at<? GROUP BY action').all(start, end) as Array<{ action: string; count: number }>;
    const count = (action: string) => rows.find(row => row.action === action)?.count ?? 0;
    return {
      prompts: prompts.count,
      returned: count('restart'),
      breaks: count('break'),
      dismissed: count('dismiss'),
      replanned: count('replan'),
      snoozed: count('snooze'),
      intentional: count('intentional')
    };
  }

  reportTaskOutcomes(date: string) {
    assertDate(date); const start = new Date(`${date}T00:00:00`).toISOString(); const end = new Date(new Date(`${date}T00:00:00`).getTime() + 86400000).toISOString();
    const rows = this.storage.raw.prepare(`SELECT outcome, COUNT(*) AS count FROM session_reflections WHERE created_at>=? AND created_at<? GROUP BY outcome`).all(start, end) as Array<{ outcome: ReflectionOutcome; count: number }>;
    const count = (outcome: ReflectionOutcome) => rows.find(row => row.outcome === outcome)?.count ?? 0;
    return { completed: count('completed'), partial: count('partial'), blocked: count('blocked'), noProgress: count('no_progress') };
  }

  // --- P0.12 Work Breadcrumbs ---
  createBreadcrumb(input: { taskId?: string | null; sessionId?: string | null; text: string }): BreadcrumbRecord {
    const trimmed = input.text.trim();
    if (!trimmed) throw new Error('Breadcrumb text cannot be empty.');
    const id = randomUUID();
    const now = new Date().toISOString();
    this.storage.raw.prepare(`
      INSERT INTO breadcrumbs (id, task_id, session_id, text, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, input.taskId ?? null, input.sessionId ?? null, trimmed, now);

    return {
      id,
      taskId: input.taskId ?? null,
      sessionId: input.sessionId ?? null,
      text: trimmed,
      createdAt: now
    };
  }

  listBreadcrumbs(taskId?: string | null, limit = 20): BreadcrumbRecord[] {
    const boundedLimit = Math.max(1, Math.min(limit, 100));
    let rows: Array<{ id: string; task_id: string | null; session_id: string | null; text: string; created_at: string }>;
    if (taskId) {
      rows = this.storage.raw.prepare(`
        SELECT id, task_id, session_id, text, created_at FROM breadcrumbs
        WHERE task_id = ?
        ORDER BY created_at DESC
        LIMIT ?
      `).all(taskId, boundedLimit) as typeof rows;
    } else {
      rows = this.storage.raw.prepare(`
        SELECT id, task_id, session_id, text, created_at FROM breadcrumbs
        ORDER BY created_at DESC
        LIMIT ?
      `).all(boundedLimit) as typeof rows;
    }

    return rows.map(r => ({
      id: r.id,
      taskId: r.task_id,
      sessionId: r.session_id,
      text: r.text,
      createdAt: r.created_at
    }));
  }

  getLatestBreadcrumb(taskId: string): BreadcrumbRecord | null {
    const row = this.storage.raw.prepare(`
      SELECT id, task_id, session_id, text, created_at FROM breadcrumbs
      WHERE task_id = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(taskId) as { id: string; task_id: string | null; session_id: string | null; text: string; created_at: string } | undefined;

    if (!row) return null;
    return {
      id: row.id,
      taskId: row.task_id,
      sessionId: row.session_id,
      text: row.text,
      createdAt: row.created_at
    };
  }

  // --- P0.12 Quick Capture ---
  quickCapture(text: string, projectId?: string | null): TaskRecord {
    const trimmed = text.trim();
    if (!trimmed) throw new Error('Task text cannot be empty.');

    let targetProjectId = projectId ?? null;
    if (!targetProjectId) {
      const inboxRow = this.storage.raw.prepare("SELECT id FROM projects WHERE LOWER(name) = 'inbox' LIMIT 1").get() as { id: string } | undefined;
      if (inboxRow) {
        targetProjectId = inboxRow.id;
      } else {
        const inbox = this.createProject({ name: 'Inbox', description: 'Quick captured tasks', color: '#4A90E2' });
        targetProjectId = inbox.id;
      }
    }

    return this.createTask({
      title: trimmed,
      projectId: targetProjectId,
      priority: 'medium'
    });
  }

  // --- P0.12 Return Ramp ---
  recordLastActiveAt(timestamp?: string): void {
    const now = timestamp || new Date().toISOString();
    this.storage.raw.prepare(`
      INSERT OR REPLACE INTO user_settings (key, value) VALUES ('last_active_at', ?)
    `).run(JSON.stringify(now));
  }

  checkReturnRamp(thresholdDays = 3, now?: Date): ReturnRampStatus {
    const row = this.storage.raw.prepare("SELECT value FROM user_settings WHERE key = 'last_active_at'").get() as { value: string } | undefined;
    if (!row) {
      this.recordLastActiveAt(now?.toISOString());
      return { isEligible: false, daysAbsent: 0, lastActiveAt: null };
    }

    try {
      const lastActiveIso = JSON.parse(row.value) as string;
      const lastActiveTime = new Date(lastActiveIso).getTime();
      const currentTime = now?.getTime() ?? Date.now();
      const diffMs = currentTime - lastActiveTime;
      const daysAbsent = Math.floor(diffMs / (24 * 60 * 60 * 1000));

      return {
        isEligible: daysAbsent >= thresholdDays,
        daysAbsent: Math.max(0, daysAbsent),
        lastActiveAt: lastActiveIso
      };
    } catch {
      return { isEligible: false, daysAbsent: 0, lastActiveAt: null };
    }
  }

  // --- P0.14 Full-Text Search (FTS5) ---
  searchTasksFts(query: string, limit = 20): TaskRecord[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const boundedLimit = Math.max(1, Math.min(limit, 100));

    try {
      const sanitized = trimmed.replace(/["'*^(){}[\]:+\-~]/g, ' ').trim();
      if (sanitized) {
        const ftsQuery = sanitized.split(/\s+/).filter(Boolean).map(term => `"${term}"*`).join(' ');
        const rows = this.storage.raw.prepare(`
          SELECT t.* FROM tasks_fts f
          JOIN tasks t ON t.id = f.task_id
          WHERE tasks_fts MATCH ? AND t.is_archived = 0
          ORDER BY rank
          LIMIT ?
        `).all(ftsQuery, boundedLimit) as TaskRow[];
        if (rows.length > 0) {
          return rows.map(mapTask);
        }
      }
    } catch {
      // Fallback below
    }

    const pattern = `%${trimmed}%`;
    const rows = this.storage.raw.prepare(`
      SELECT * FROM tasks
      WHERE (title LIKE ? OR description LIKE ?) AND is_archived = 0
      ORDER BY updated_at DESC
      LIMIT ?
    `).all(pattern, pattern, boundedLimit) as TaskRow[];
    return rows.map(mapTask);
  }

  // --- P0.14 Bulk Task Actions & Undo ---
  private cleanExpiredUndos(): void {
    const now = Date.now();
    for (const [k, v] of this.bulkUndoStore.entries()) {
      if (now > v.expiresAt) this.bulkUndoStore.delete(k);
    }
  }

  applyBulkTaskAction(input: BulkTaskActionInput): BulkTaskActionResult {
    if (!input.taskIds || input.taskIds.length === 0) {
      return { undoId: '', affectedCount: 0, message: 'No tasks selected' };
    }
    const placeholders = input.taskIds.map(() => '?').join(',');
    const targetRows = this.storage.raw.prepare(`SELECT * FROM tasks WHERE id IN (${placeholders})`).all(...input.taskIds) as TaskRow[];
    if (targetRows.length === 0) {
      return { undoId: '', affectedCount: 0, message: 'No matching tasks found' };
    }
    const snapshot = targetRows.map(mapTask);
    const now = new Date().toISOString();

    const tx = this.storage.raw.transaction(() => {
      switch (input.action) {
        case 'set_status': {
          const status = input.value as TaskStatus;
          const completedAt = status === 'completed' ? now : null;
          this.storage.raw.prepare(`
            UPDATE tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id IN (${placeholders})
          `).run(status, completedAt, now, ...input.taskIds);
          for (const t of snapshot) {
            this.recordTaskHistory(t.id, 'status', t.status ?? 'todo', status, `Bulk updated status to ${status}`);
          }
          break;
        }
        case 'set_priority': {
          const priority = input.value as TaskPriority;
          this.storage.raw.prepare(`
            UPDATE tasks SET priority = ?, updated_at = ? WHERE id IN (${placeholders})
          `).run(priority, now, ...input.taskIds);
          for (const t of snapshot) {
            this.recordTaskHistory(t.id, 'priority', t.priority ?? 'medium', priority, `Bulk updated priority to ${priority}`);
          }
          break;
        }
        case 'set_project': {
          const projectId = (input.value as string) || null;
          this.storage.raw.prepare(`
            UPDATE tasks SET project_id = ?, updated_at = ? WHERE id IN (${placeholders})
          `).run(projectId, now, ...input.taskIds);
          for (const t of snapshot) {
            this.recordTaskHistory(t.id, 'project_id', t.projectId ?? 'none', projectId ?? 'none', 'Bulk assigned project');
          }
          break;
        }
        case 'set_due_date': {
          const dueAt = (input.value as string) || null;
          this.storage.raw.prepare(`
            UPDATE tasks SET due_at = ?, updated_at = ? WHERE id IN (${placeholders})
          `).run(dueAt, now, ...input.taskIds);
          for (const t of snapshot) {
            this.recordTaskHistory(t.id, 'due_at', t.dueAt ?? 'none', dueAt ?? 'none', 'Bulk updated due date');
          }
          break;
        }
        case 'archive': {
          this.storage.raw.prepare(`
            UPDATE tasks SET is_archived = 1, updated_at = ? WHERE id IN (${placeholders})
          `).run(now, ...input.taskIds);
          for (const t of snapshot) {
            this.recordTaskHistory(t.id, 'archive', '0', '1', 'Bulk archived task');
          }
          break;
        }
        case 'restore': {
          this.storage.raw.prepare(`
            UPDATE tasks SET is_archived = 0, updated_at = ? WHERE id IN (${placeholders})
          `).run(now, ...input.taskIds);
          for (const t of snapshot) {
            this.recordTaskHistory(t.id, 'archive', '1', '0', 'Bulk restored task');
          }
          break;
        }
        case 'delete': {
          this.storage.raw.prepare(`
            DELETE FROM tasks WHERE id IN (${placeholders})
          `).run(...input.taskIds);
          for (const t of snapshot) {
            this.recordTaskHistory(t.id, 'delete', t.title, null, 'Bulk deleted task');
          }
          break;
        }
        default:
          throw new Error(`Unsupported bulk action: ${input.action}`);
      }
    });

    tx();

    const undoId = randomUUID();
    this.cleanExpiredUndos();
    this.bulkUndoStore.set(undoId, {
      snapshot,
      action: input.action,
      expiresAt: Date.now() + 30_000
    });

    return {
      undoId,
      affectedCount: snapshot.length,
      message: `Successfully applied ${input.action} to ${snapshot.length} task(s).`
    };
  }

  undoBulkAction(undoId: string): { restoredCount: number; message: string } {
    const entry = this.bulkUndoStore.get(undoId);
    if (!entry) {
      throw new Error('Undo operation expired or invalid.');
    }
    if (Date.now() > entry.expiresAt) {
      this.bulkUndoStore.delete(undoId);
      throw new Error('Undo operation expired.');
    }

    const { snapshot, action } = entry;
    const now = new Date().toISOString();

    const tx = this.storage.raw.transaction(() => {
      if (action === 'delete') {
        const insertStmt = this.storage.raw.prepare(`
          INSERT INTO tasks (id, title, description, project_id, status, priority, estimated_minutes, due_at, parent_task_id, sort_order, is_archived, created_at, updated_at, completed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const t of snapshot) {
          insertStmt.run(
            t.id, t.title, t.description ?? '', t.projectId ?? null, t.status ?? 'todo', t.priority ?? 'medium',
            t.estimatedMinutes ?? null, t.dueAt ?? null, t.parentTaskId ?? null, t.sortOrder ?? 0,
            t.isArchived ? 1 : 0, t.createdAt, now, t.completedAt ?? null
          );
          this.recordTaskHistory(t.id, 'undo_delete', null, t.title, 'Undid bulk deletion');
        }
      } else {
        const updateStmt = this.storage.raw.prepare(`
          UPDATE tasks SET
            title = ?, description = ?, project_id = ?, status = ?, priority = ?,
            estimated_minutes = ?, due_at = ?, parent_task_id = ?, sort_order = ?,
            is_archived = ?, updated_at = ?, completed_at = ?
          WHERE id = ?
        `);
        for (const t of snapshot) {
          updateStmt.run(
            t.title, t.description ?? '', t.projectId ?? null, t.status ?? 'todo', t.priority ?? 'medium',
            t.estimatedMinutes ?? null, t.dueAt ?? null, t.parentTaskId ?? null, t.sortOrder ?? 0,
            t.isArchived ? 1 : 0, now, t.completedAt ?? null, t.id
          );
          this.recordTaskHistory(t.id, 'undo_bulk', null, null, `Undid bulk ${action}`);
        }
      }
    });

    tx();
    this.bulkUndoStore.delete(undoId);
    return { restoredCount: snapshot.length, message: `Successfully restored ${snapshot.length} task(s).` };
  }
}

interface ProfileRow {
  id: string;
  preferred_name: string;
  user_type: string;
  current_goal: string;
  short_term_objective?: string;
  working_days_json: string;
  work_start_time: string;
  work_end_time: string;
  break_start_time: string;
  break_end_time: string;
  quiet_start_time: string;
  quiet_end_time: string;
  timezone: string;
  communication_style: string;
  interaction_frequency: string;
  default_focus_minutes?: number;
  default_break_minutes?: number;
  preferred_rhythm?: string;
  created_at: string;
  updated_at: string;
}
interface ProjectRow { id: string; name: string; description: string; status: ProjectRecord['status']; color: string; created_at: string; updated_at: string; task_count?: number; completed_task_count?: number; }
interface TaskRow {
  id: string;
  title: string;
  description: string;
  project_id: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  estimated_minutes: number | null;
  due_at: string | null;
  parent_task_id: string | null;
  sort_order: number;
  is_archived?: number;
  created_at: string;
  updated_at?: string;
  completed_at: string | null;
}
interface MoodRow { id: string; mood: string; energy: number; motivation: number; support_style: string; note: string; created_at: string; session_id?: string | null; daily_plan_date?: string | null; updated_at?: string; }
function mapProject(row: ProjectRow): ProjectRecord { return { id: row.id, name: row.name, description: row.description, status: row.status, color: row.color, createdAt: row.created_at, updatedAt: row.updated_at, taskCount: Number(row.task_count ?? 0), completedTaskCount: Number(row.completed_task_count ?? 0) }; }
function mapTask(row: TaskRow): TaskRecord {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    projectId: row.project_id,
    status: row.completed_at && row.status === 'todo' ? 'completed' : row.status,
    priority: row.priority,
    estimatedMinutes: row.estimated_minutes,
    dueAt: row.due_at,
    parentTaskId: row.parent_task_id,
    sortOrder: row.sort_order,
    isArchived: Boolean(row.is_archived),
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    completedAt: row.completed_at
  };
}
function localDate(tz?: string) { return getZonedDateString(new Date(), tz); }
function assertDate(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(`${value}T00:00:00`).getTime())) throw new Error('A valid date in YYYY-MM-DD format is required.'); }
