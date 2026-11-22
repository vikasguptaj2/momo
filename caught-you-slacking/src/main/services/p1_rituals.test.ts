import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import { ProductivityService } from './productivity.js';
import type { P1RitualInput } from '../../shared/types.js';

describe('P1.14 Daily Rituals Service', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);
    const productivity = new ProductivityService(storage);
    return { storage, p1, productivity };
  }

  describe('Seeding & Initialization', () => {
    it('seeds the four core daily rituals on fresh install with sorted order', () => {
      const { p1 } = createHarness();
      const state = p1.getState();

      expect(state.rituals.length).toBe(4);
      expect(state.rituals.map(r => r.name)).toEqual([
        'Morning intention',
        'Workday check-in',
        'Break reset',
        'Evening reflection'
      ]);
      expect(state.rituals.map(r => r.ritual_type)).toEqual([
        'morning',
        'work',
        'break',
        'evening'
      ]);
      expect(state.rituals.every(r => r.enabled === 1)).toBe(true);
    });
  });

  describe('Validation & Creation', () => {
    it('rejects rituals with empty or excessively long names', () => {
      const { p1 } = createHarness();

      expect(() => p1.saveRitual({ name: '', ritualType: 'custom', steps: ['Step 1'] })).toThrow(
        'Ritual name must be between 1 and 80 characters.'
      );
      expect(() => p1.saveRitual({ name: '   ', ritualType: 'custom', steps: ['Step 1'] })).toThrow(
        'Ritual name must be between 1 and 80 characters.'
      );
      expect(() => p1.saveRitual({ name: 'x'.repeat(81), ritualType: 'custom', steps: ['Step 1'] })).toThrow(
        'Ritual name must be between 1 and 80 characters.'
      );
    });

    it('rejects unsupported ritual types', () => {
      const { p1 } = createHarness();

      expect(() => p1.saveRitual({
        name: 'Invalid type',
        ritualType: 'party' as unknown as 'custom',
        steps: ['Step 1']
      })).toThrow('Invalid ritual type.');
    });

    it('rejects invalid time of day formats', () => {
      const { p1 } = createHarness();

      expect(() => p1.saveRitual({
        name: 'Invalid time',
        ritualType: 'custom',
        timeOfDay: '25:00',
        steps: ['Step 1']
      })).toThrow('Invalid time of day format (expected HH:mm).');

      expect(() => p1.saveRitual({
        name: 'Invalid time 2',
        ritualType: 'custom',
        timeOfDay: 'noon',
        steps: ['Step 1']
      })).toThrow('Invalid time of day format (expected HH:mm).');
    });

    it('rejects rituals with zero steps or more than 10 steps or empty step content', () => {
      const { p1 } = createHarness();

      expect(() => p1.saveRitual({
        name: 'No steps',
        ritualType: 'custom',
        steps: []
      })).toThrow('Rituals must contain between 1 and 10 steps (max 200 chars each).');

      const elevenSteps = Array.from({ length: 11 }, (_, i) => `Step ${i + 1}`);
      expect(() => p1.saveRitual({
        name: 'Too many steps',
        ritualType: 'custom',
        steps: elevenSteps
      })).toThrow('Rituals must contain between 1 and 10 steps (max 200 chars each).');

      expect(() => p1.saveRitual({
        name: 'Empty step content',
        ritualType: 'custom',
        steps: ['   ']
      })).toThrow('Rituals must contain between 1 and 10 steps (max 200 chars each).');

      expect(() => p1.saveRitual({
        name: 'Long step',
        ritualType: 'custom',
        steps: ['s'.repeat(201)]
      })).toThrow('Rituals must contain between 1 and 10 steps (max 200 chars each).');
    });

    it('creates a valid custom ritual with steps, recurrence, and target action', () => {
      const { p1 } = createHarness();

      const state = p1.saveRitual({
        name: 'Midday stretch & hydrate',
        ritualType: 'break',
        timeOfDay: '14:30',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Fill water glass', 'Roll shoulders', 'Look out window for 20 seconds'],
        targetAction: 'break_reset'
      });

      const custom = state.rituals.find(r => r.name === 'Midday stretch & hydrate');
      expect(custom).toBeDefined();
      expect(custom?.ritual_type).toBe('break');
      expect(custom?.time_of_day).toBe('14:30');
      expect(JSON.parse(custom?.days_of_week_json || '[]')).toEqual([1, 2, 3, 4, 5]);
      expect(JSON.parse(custom?.steps_json || '[]')).toHaveLength(3);
      expect(custom?.target_action).toBe('break_reset');
      expect(custom?.enabled).toBe(1);
    });
  });

  describe('Management: Edit, Duplicate, Reorder, Toggle & Delete', () => {
    it('edits an existing ritual without changing its sort order', () => {
      const { p1 } = createHarness();
      const initial = p1.getState().rituals[0]!;

      p1.saveRitual({
        id: initial.id,
        name: 'Updated Morning Routine',
        ritualType: 'morning',
        timeOfDay: '08:00',
        steps: ['Updated step 1', 'Updated step 2']
      });

      const updated = p1.getState().rituals.find(r => r.id === initial.id);
      expect(updated?.name).toBe('Updated Morning Routine');
      expect(updated?.time_of_day).toBe('08:00');
      expect(updated?.sort_order).toBe(initial.sort_order);
    });

    it('duplicates a ritual creating an independent copy with (Copy) suffix', () => {
      const { p1 } = createHarness();
      const original = p1.getState().rituals[0]!;

      const state = p1.duplicateRitual(original.id);
      expect(state.rituals.length).toBe(5);

      const copy = state.rituals.find(r => r.name === `${original.name} (Copy)`);
      expect(copy).toBeDefined();
      expect(copy?.id).not.toBe(original.id);
      expect(copy?.ritual_type).toBe(original.ritual_type);
      expect(copy?.steps_json).toBe(original.steps_json);
      expect(copy?.sort_order).toBeGreaterThan(original.sort_order);
    });

    it('reorders rituals according to an array of IDs', () => {
      const { p1 } = createHarness();
      const current = p1.getState().rituals;
      const reversedIds = current.map(r => r.id).reverse();

      const state = p1.reorderRituals(reversedIds);
      expect(state.rituals[0]?.id).toBe(reversedIds[0]);
      expect(state.rituals[state.rituals.length - 1]?.id).toBe(reversedIds[reversedIds.length - 1]);
    });

    it('toggles ritual enabled and disabled state', () => {
      const { p1 } = createHarness();
      const target = p1.getState().rituals[0]!;

      // Disable
      p1.toggleRitual(target.id, false);
      let r = p1.getState().rituals.find(x => x.id === target.id);
      expect(r?.enabled).toBe(0);

      // Re-enable
      p1.toggleRitual(target.id, true);
      r = p1.getState().rituals.find(x => x.id === target.id);
      expect(r?.enabled).toBe(1);
    });

    it('deletes a custom ritual cleanly', () => {
      const { p1 } = createHarness();
      const target = p1.getState().rituals[0]!;

      const state = p1.deleteRitual(target.id);
      expect(state.rituals.length).toBe(3);
      expect(state.rituals.some(r => r.id === target.id)).toBe(false);
    });
  });

  describe('Explicit Completion, Journal Achievements & Idempotency', () => {
    it('marks a ritual complete and creates an achievement journal entry', () => {
      const { p1 } = createHarness();
      const ritual = p1.getState().rituals[0]!;

      const state = p1.completeRitual(ritual.id, 'Felt grounded and focused');

      // Completion record exists
      expect(state.completions.length).toBe(1);
      expect(state.completions[0]?.ritual_id).toBe(ritual.id);
      expect(state.completions[0]?.note).toBe('Felt grounded and focused');
      expect(state.completions[0]?.occurrence_date).toBeDefined();

      // Last completed at updated on ritual
      const updatedRitual = state.rituals.find(r => r.id === ritual.id);
      expect(updatedRitual?.last_completed_at).toBeDefined();

      // Achievement created in journal
      const achievement = state.journal.find(j => j.linked_ritual_id === ritual.id);
      expect(achievement).toBeDefined();
      expect(achievement?.kind).toBe('achievement');
      expect(achievement?.title).toContain(ritual.name);
      expect(achievement?.body).toBe('Felt grounded and focused');
    });

    it('prevents duplicate completions for the same scheduled occurrence date', () => {
      const { p1 } = createHarness();
      const ritual = p1.getState().rituals[0]!;

      // First completion succeeds
      p1.completeRitual(ritual.id, 'First completion');

      // Second completion on the same occurrence date throws error
      expect(() => p1.completeRitual(ritual.id, 'Duplicate attempt')).toThrow(
        'Ritual already completed for today.'
      );

      // No duplicate completions in database
      const completions = p1.getRitualHistory();
      expect(completions.length).toBe(1);
    });

    it('strictly prohibits completing a disabled ritual', () => {
      const { p1 } = createHarness();
      const ritual = p1.getState().rituals[0]!;

      // Disable the ritual
      p1.toggleRitual(ritual.id, false);

      // Attempting to complete via stale UI or IPC must throw
      expect(() => p1.completeRitual(ritual.id, 'Stale UI completion')).toThrow(
        'Cannot complete a disabled ritual.'
      );

      // No completion or achievement created
      expect(p1.getState().completions.length).toBe(0);
      expect(p1.getState().journal.filter(j => j.linked_ritual_id === ritual.id).length).toBe(0);
    });
  });

  describe('Snooze & Skip Without Penalty', () => {
    it('snoozes a ritual by setting snoozed_until to future timestamp', () => {
      const { p1 } = createHarness();
      const ritual = p1.getState().rituals[0]!;

      p1.snoozeRitual(ritual.id, 20);

      const updated = p1.getState().rituals.find(r => r.id === ritual.id);
      expect(updated?.snoozed_until).toBeDefined();
      const snoozedTime = new Date(updated!.snoozed_until!).getTime();
      expect(snoozedTime).toBeGreaterThan(Date.now() + 18 * 60000);
    });

    it('skips a ritual without reducing relationship tier or milestones', () => {
      const { p1 } = createHarness();
      const ritual = p1.getState().rituals[0]!;
      const initialTier = p1.getState().relationship.tier;

      // Skip the ritual
      const state = p1.skipRitual(ritual.id, 'In meetings all morning');

      const updated = state.rituals.find(r => r.id === ritual.id);
      expect(updated?.last_skipped_at).toBeDefined();
      expect(updated?.snoozed_until).toBeNull();

      // Tone boundary: Relationship tier and milestones are unaffected
      expect(state.relationship.tier).toBe(initialTier);
      expect(state.relationship.tierTitle).toBeDefined();
    });
  });

  describe('Scheduler, Recurrence, Quiet Hours & Timezone Handling', () => {
    it('excludes rituals from getDueRituals() during user quiet hours', () => {
      const { storage, p1 } = createHarness();

      // Configure quiet hours as 22:00 to 08:00
      storage.raw.prepare(`
        UPDATE user_profile SET quiet_start_time = '22:00', quiet_end_time = '08:00', timezone = 'UTC'
      `).run();

      // Set ritual time to 07:00 (inside quiet hours)
      const ritual = p1.getState().rituals[0]!;
      p1.saveRitual({ id: ritual.id, name: ritual.name, ritualType: ritual.ritual_type, timeOfDay: '07:00', steps: ['Step 1'] });

      // Simulate a timestamp at 07:30 UTC (during quiet hours)
      const quietTime = new Date('2026-11-20T07:30:00.000Z');
      const due = p1.getDueRituals(quietTime);

      expect(due).toEqual([]);
    });

    it('returns due rituals when time has arrived outside quiet hours', () => {
      const { storage, p1 } = createHarness();

      storage.raw.prepare(`
        UPDATE user_profile SET quiet_start_time = '22:00', quiet_end_time = '08:00', timezone = 'UTC'
      `).run();

      // 2026-11-20 is a Friday (weekday 5)
      const fridayMorning = new Date('2026-11-20T09:30:00.000Z');

      const due = p1.getDueRituals(fridayMorning);
      // 'Morning intention' (08:30) and 'Workday check-in' (09:00) should be due!
      const dueNames = due.map(d => d.name);
      expect(dueNames).toContain('Morning intention');
      expect(dueNames).toContain('Workday check-in');
      // 'Evening reflection' (18:00) should NOT be due yet
      expect(dueNames).not.toContain('Evening reflection');
    });

    it('excludes snoozed or already completed rituals from getDueRituals()', () => {
      const { storage, p1 } = createHarness();
      storage.raw.prepare(`
        UPDATE user_profile SET quiet_start_time = '22:00', quiet_end_time = '08:00', timezone = 'UTC'
      `).run();

      const fridayMorning = new Date('2026-11-20T09:30:00.000Z');
      const morningRitual = p1.getState().rituals.find(r => r.name === 'Morning intention')!;

      // Complete it for Friday occurrence date
      p1.completeRitual(morningRitual.id, '', fridayMorning);

      const dueAfterComplete = p1.getDueRituals(fridayMorning);
      expect(dueAfterComplete.some(d => d.id === morningRitual.id)).toBe(false);

      // Snooze 'Workday check-in'
      const workRitual = p1.getState().rituals.find(r => r.name === 'Workday check-in')!;
      p1.snoozeRitual(workRitual.id, 60);

      const dueAfterSnooze = p1.getDueRituals(fridayMorning);
      expect(dueAfterSnooze.some(d => d.id === workRitual.id)).toBe(false);
    });

    it('respects day-of-week recurrence schedule', () => {
      const { storage, p1 } = createHarness();
      storage.raw.prepare(`
        UPDATE user_profile SET quiet_start_time = '22:00', quiet_end_time = '08:00', timezone = 'UTC'
      `).run();

      // Create a weekend-only ritual (Saturday=6, Sunday=0)
      p1.saveRitual({
        name: 'Weekend garden check',
        ritualType: 'custom',
        timeOfDay: '09:00',
        daysOfWeek: [0, 6],
        steps: ['Water herbs']
      });

      // 2026-11-20 is a Friday
      const friday = new Date('2026-11-20T10:00:00.000Z');
      const dueOnFriday = p1.getDueRituals(friday);
      expect(dueOnFriday.some(d => d.name === 'Weekend garden check')).toBe(false);

      // 2026-11-21 is a Saturday
      const saturday = new Date('2026-11-21T10:00:00.000Z');
      const dueOnSaturday = p1.getDueRituals(saturday);
      expect(dueOnSaturday.some(d => d.name === 'Weekend garden check')).toBe(true);
    });
  });

  describe('History & Soft Reference Resilience', () => {
    it('preserves completion records and names even after ritual is deleted', () => {
      const { p1 } = createHarness();
      p1.saveRitual({
        name: 'Temporary ritual',
        ritualType: 'custom',
        steps: ['One step']
      });

      const temp = p1.getState().rituals.find(r => r.name === 'Temporary ritual')!;
      p1.completeRitual(temp.id, 'Completed before deletion');

      // Delete the ritual
      p1.deleteRitual(temp.id);

      // Completion history remains readable with fallback name
      const history = p1.getRitualHistory();
      expect(history.length).toBeGreaterThanOrEqual(1);
      const record = history.find(h => h.ritual_id === temp.id);
      expect(record).toBeDefined();
      expect(record?.note).toBe('Completed before deletion');
    });

    it('reflects completed rituals in weekly review metrics', () => {
      const { p1 } = createHarness();
      const r = p1.getState().rituals[0]!;

      p1.completeRitual(r.id, 'Weekly review test');
      const weekly = p1.getWeeklyReview();

      expect(weekly.ritualsCompleted).toBeGreaterThanOrEqual(1);
    });
  });
});
