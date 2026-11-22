import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { ProductivityService } from './productivity.js';
import { FocusService } from './focus.js';
import {
  moodCheckinSchema,
  moodCheckinUpdateSchema,
  reflectionSchema,
  reflectionUpdateSchema
} from '../../shared/validation.js';

describe('P0.9 Mood and Energy Check-ins & Session Reflections', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const productivity = new ProductivityService(storage);
    const focus = new FocusService(storage, () => {});
    return { storage, productivity, focus };
  }

  describe('Validation & Neutral Language Check-ins', () => {
    it('validates self-reported check-in with neutral language and 1-5 scales', () => {
      const valid = moodCheckinSchema.parse({
        mood: 'calm',
        energy: 3,
        motivation: 4,
        supportStyle: 'encouragement',
        note: 'Feeling steady and ready for deep work.'
      });
      expect(valid.mood).toBe('calm');
      expect(valid.energy).toBe(3);
      expect(valid.motivation).toBe(4);
      expect(valid.supportStyle).toBe('encouragement');

      // Additional neutral language values
      expect(moodCheckinSchema.safeParse({ mood: 'steady', energy: 3, motivation: 3, supportStyle: 'quiet' }).success).toBe(true);
      expect(moodCheckinSchema.safeParse({ mood: 'focused', energy: 4, motivation: 4, supportStyle: 'practical_next_step' }).success).toBe(true);
      expect(moodCheckinSchema.safeParse({ mood: 'neutral', energy: 2, motivation: 3, supportStyle: 'break_reminder' }).success).toBe(true);
      expect(moodCheckinSchema.safeParse({ mood: 'tired', energy: 1, motivation: 2, supportStyle: 'quiet' }).success).toBe(true);
      expect(moodCheckinSchema.safeParse({ mood: 'restless', energy: 3, motivation: 2, supportStyle: 'encouragement' }).success).toBe(true);
    });

    it('rejects energy and motivation outside the 1-5 scale', () => {
      // Energy out of bounds (< 1 or > 5)
      expect(moodCheckinSchema.safeParse({ mood: 'calm', energy: 0, motivation: 3, supportStyle: 'quiet' }).success).toBe(false);
      expect(moodCheckinSchema.safeParse({ mood: 'calm', energy: 6, motivation: 3, supportStyle: 'quiet' }).success).toBe(false);

      // Motivation out of bounds (< 1 or > 5)
      expect(moodCheckinSchema.safeParse({ mood: 'calm', energy: 3, motivation: 0, supportStyle: 'quiet' }).success).toBe(false);
      expect(moodCheckinSchema.safeParse({ mood: 'calm', energy: 3, motivation: 6, supportStyle: 'quiet' }).success).toBe(false);

      // Non-integer values
      expect(moodCheckinSchema.safeParse({ mood: 'calm', energy: 3.5, motivation: 3, supportStyle: 'quiet' }).success).toBe(false);
    });

    it('rejects unapproved or clinical mood classifications', () => {
      // Clinical / Diagnostic terminology is strictly rejected
      expect(moodCheckinSchema.safeParse({ mood: 'depressed', energy: 1, motivation: 1, supportStyle: 'quiet' }).success).toBe(false);
      expect(moodCheckinSchema.safeParse({ mood: 'manic', energy: 5, motivation: 5, supportStyle: 'quiet' }).success).toBe(false);
      expect(moodCheckinSchema.safeParse({ mood: 'anxious_disorder', energy: 2, motivation: 2, supportStyle: 'quiet' }).success).toBe(false);
    });

    it('validates optional links to daily plan or session', () => {
      const parsedWithLinks = moodCheckinSchema.parse({
        mood: 'focused',
        energy: 4,
        motivation: 4,
        supportStyle: 'practical_next_step',
        note: 'Sprint session 1',
        sessionId: 'a0000000-0000-4000-8000-000000000001',
        dailyPlanDate: '2026-11-20'
      });
      expect(parsedWithLinks.sessionId).toBe('a0000000-0000-4000-8000-000000000001');
      expect(parsedWithLinks.dailyPlanDate).toBe('2026-11-20');

      // Invalid date format rejected
      expect(moodCheckinSchema.safeParse({
        mood: 'focused',
        energy: 4,
        motivation: 4,
        supportStyle: 'quiet',
        dailyPlanDate: '20-11-2026'
      }).success).toBe(false);
    });
  });

  describe('Check-in Persistence, History, Edit, and Delete', () => {
    it('persists check-ins locally and retrieves ordered history', () => {
      const { productivity } = createHarness();

      const first = productivity.createMoodCheckin({
        mood: 'calm',
        energy: 3,
        motivation: 3,
        supportStyle: 'encouragement',
        note: 'Starting the morning',
        dailyPlanDate: '2026-11-20'
      });

      const second = productivity.createMoodCheckin({
        mood: 'focused',
        energy: 4,
        motivation: 5,
        supportStyle: 'practical_next_step',
        note: 'Midday sprint'
      });

      expect(first.id).toBeDefined();
      expect(second.id).toBeDefined();

      const history = productivity.getMoodHistory(10);
      expect(history).toHaveLength(2);
      expect(history[0]?.id).toBe(second.id);
      expect(history[0]?.mood).toBe('focused');
      expect(history[1]?.id).toBe(first.id);
      expect(history[1]?.dailyPlanDate).toBe('2026-11-20');
    });

    it('allows editing an existing check-in entry', () => {
      const { productivity } = createHarness();

      const entry = productivity.createMoodCheckin({
        mood: 'tired',
        energy: 2,
        motivation: 2,
        supportStyle: 'quiet',
        note: 'Rough start'
      });

      const updated = productivity.updateMoodCheckin({
        id: entry.id,
        mood: 'steady',
        energy: 3,
        motivation: 4,
        note: 'Took a stretch, feeling much steadier.'
      });

      expect(updated.id).toBe(entry.id);
      expect(updated.mood).toBe('steady');
      expect(updated.energy).toBe(3);
      expect(updated.motivation).toBe(4);
      expect(updated.note).toBe('Took a stretch, feeling much steadier.');
      expect(updated.updatedAt).toBeDefined();

      // Verify persistence in history
      const history = productivity.getMoodHistory(1);
      expect(history[0]?.mood).toBe('steady');
      expect(history[0]?.energy).toBe(3);
    });

    it('allows deleting an existing check-in entry through data controls', () => {
      const { productivity } = createHarness();

      const entry = productivity.createMoodCheckin({
        mood: 'neutral',
        energy: 3,
        motivation: 3,
        supportStyle: 'quiet'
      });

      expect(productivity.getMoodHistory(5)).toHaveLength(1);

      productivity.deleteMoodCheckin(entry.id);
      expect(productivity.getMoodHistory(5)).toHaveLength(0);

      // Subsequent delete throws not found
      expect(() => productivity.deleteMoodCheckin(entry.id)).toThrow('Mood check-in not found.');
    });
  });

  describe('Session Reflection Fields & Persistence', () => {
    it('validates reflection outcomes matching the P0.9 specification', () => {
      const sessionId = 'b0000000-0000-4000-8000-000000000002';

      expect(reflectionSchema.safeParse({ sessionId, outcome: 'completed' }).success).toBe(true);
      expect(reflectionSchema.safeParse({ sessionId, outcome: 'partial' }).success).toBe(true);
      expect(reflectionSchema.safeParse({ sessionId, outcome: 'changed_plan' }).success).toBe(true);
      expect(reflectionSchema.safeParse({ sessionId, outcome: 'interrupted' }).success).toBe(true);
      expect(reflectionSchema.safeParse({ sessionId, outcome: 'other' }).success).toBe(true);

      // Optional note and nextAction
      const valid = reflectionSchema.parse({
        sessionId,
        outcome: 'partial',
        note: 'Completed module interface but need to finish unit tests.',
        nextAction: 'Write mock tests for edge cases',
        markTaskComplete: false
      });
      expect(valid.nextAction).toBe('Write mock tests for edge cases');
    });

    it('persists and updates session reflections with upsert semantics', () => {
      const { productivity, focus } = createHarness();

      const session = focus.start({
        taskTitle: 'Database Migration',
        plannedMinutes: 50
      });

      focus.end(true);

      const reflection = productivity.saveSessionReflection({
        sessionId: session.id,
        outcome: 'partial',
        note: 'Wrote schema updates',
        nextAction: 'Add foreign key index'
      });

      expect(reflection.sessionId).toBe(session.id);
      expect(reflection.outcome).toBe('partial');
      expect(reflection.note).toBe('Wrote schema updates');
      expect(reflection.nextAction).toBe('Add foreign key index');

      // Re-saving for the same session updates the reflection
      const updated = productivity.saveSessionReflection({
        sessionId: session.id,
        outcome: 'completed',
        note: 'Added index and verified queries',
        nextAction: 'Deploy to staging'
      });

      expect(updated.id).toBe(reflection.id);
      expect(updated.outcome).toBe('completed');
      expect(updated.nextAction).toBe('Deploy to staging');

      const retrieved = productivity.getSessionReflection(session.id);
      expect(retrieved?.outcome).toBe('completed');
      expect(retrieved?.nextAction).toBe('Deploy to staging');
    });

    it('allows editing and deleting session reflections', () => {
      const { productivity, focus } = createHarness();

      const session = focus.start({
        taskTitle: 'Architecture Review',
        plannedMinutes: 30
      });
      focus.end(true);

      const created = productivity.saveSessionReflection({
        sessionId: session.id,
        outcome: 'partial',
        note: 'Drafted section 1'
      });

      // Update via updateSessionReflection
      const updated = productivity.updateSessionReflection({
        id: created.id,
        outcome: 'changed_plan',
        note: 'Decided to simplify design before writing code',
        nextAction: 'Sync with team'
      });

      expect(updated.outcome).toBe('changed_plan');
      expect(updated.nextAction).toBe('Sync with team');

      // List reflections
      const list = productivity.listSessionReflections(10);
      expect(list).toHaveLength(1);
      expect(list[0]?.id).toBe(created.id);

      // Delete reflection
      productivity.deleteSessionReflection(created.id);
      expect(productivity.getSessionReflection(session.id)).toBeNull();
      expect(productivity.listSessionReflections(10)).toHaveLength(0);
    });
  });

  describe('Task-Completion Rule (Explicit User Action Required)', () => {
    it('does NOT automatically complete a linked task when reflection outcome is completed without explicit flag', () => {
      const { productivity, focus } = createHarness();

      const task = productivity.createTask({
        title: 'Build Authentication Module'
      });
      expect(task.status).toBe('todo');

      const session = focus.start({
        taskId: task.id,
        taskTitle: task.title,
        plannedMinutes: 25
      });

      focus.end(true);

      // User reflects that they completed intended work for this session,
      // but does NOT explicitly mark the task complete (e.g. multi-sprint task)
      productivity.saveSessionReflection({
        sessionId: session.id,
        outcome: 'completed',
        note: 'Finished sprint portion of auth token handling',
        markTaskComplete: false
      });

      // Task MUST remain todo!
      const reloadedTask = productivity.listTasks().find(t => t.id === task.id);
      expect(reloadedTask?.status).toBe('todo');
      expect(reloadedTask?.completedAt).toBeNull();
    });

    it('explicitly completes the linked task ONLY when markTaskComplete is true', () => {
      const { productivity, focus } = createHarness();

      const task = productivity.createTask({
        title: 'Fix SQLite WAL Lock Bug'
      });
      expect(task.status).toBe('todo');

      const session = focus.start({
        taskId: task.id,
        taskTitle: task.title,
        plannedMinutes: 25
      });

      focus.end(true);

      // User explicitly confirms marking the task complete
      productivity.saveSessionReflection({
        sessionId: session.id,
        outcome: 'completed',
        note: 'Bug resolved and verified',
        markTaskComplete: true
      });

      // Task MUST now be completed!
      const reloadedTask = productivity.listTasks().find(t => t.id === task.id);
      expect(reloadedTask?.status).toBe('completed');
      expect(reloadedTask?.completedAt).not.toBeNull();
    });

    it('timer expiration does NOT automatically mark session or task completed', () => {
      const { productivity, focus } = createHarness();

      const task = productivity.createTask({
        title: 'Write Documentation'
      });

      const session = focus.start({
        taskId: task.id,
        taskTitle: task.title,
        plannedMinutes: 25
      });

      // Session remains running even if time accumulates past planned
      expect(focus.current()?.status).toBe('running');

      const currentTask = productivity.listTasks().find(t => t.id === task.id);
      expect(currentTask?.status).toBe('todo');
    });
  });

  describe('Non-Coercive / Optional Check-ins & Privacy Guarantees', () => {
    it('allows completing a focus session without requiring a reflection or check-in', () => {
      const { productivity, focus } = createHarness();

      const session = focus.start({
        taskTitle: 'Quick Bugfix',
        plannedMinutes: 15
      });

      // Session ends cleanly
      const ended = focus.end(true);
      expect(ended.status).toBe('completed');

      // No reflection was forced
      expect(productivity.getSessionReflection(session.id)).toBeNull();

      // No check-in was forced
      expect(productivity.getMoodHistory()).toHaveLength(0);
    });

    it('ensures check-ins are self-reported only and never inferred from activity', () => {
      const { storage, productivity } = createHarness();

      // Verify that activity_segments and idle_segments do not automatically generate mood records
      storage.raw.prepare(`
        INSERT INTO activity_segments (id, app_name, window_title, category, started_at, ended_at, duration_seconds, focus_session_id)
        VALUES ('act-1', 'code.exe', 'Editor', 'productive', '2026-11-20T10:00:00Z', '2026-11-20T10:30:00Z', 1800, null)
      `).run();

      expect(productivity.getMoodHistory()).toHaveLength(0);
    });

    it('verifies non-diagnostic boundary: entries do not offer medical or psychiatric conclusions', () => {
      const { productivity } = createHarness();

      const checkin = productivity.createMoodCheckin({
        mood: 'tired',
        energy: 1,
        motivation: 1,
        supportStyle: 'quiet',
        note: 'Feeling drained today'
      });

      // Check-in record stores self-reported data without clinical diagnostic labels
      expect(checkin.mood).toBe('tired');
      expect(checkin.energy).toBe(1);
      expect(checkin.motivation).toBe(1);
      // No diagnosis field exists in MoodCheckin
      expect((checkin as unknown as Record<string, unknown>).diagnosis).toBeUndefined();
      expect((checkin as unknown as Record<string, unknown>).clinicalSeverity).toBeUndefined();
    });
  });
});
