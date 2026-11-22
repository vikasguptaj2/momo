import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import { RoutineService } from './routines.js';
import type { P1Ritual } from '../../shared/types.js';

describe('P1.3 Scout Rituals and Simple Scheduling', () => {
  let storage: Storage;
  let p1: P1Service;
  let routines: RoutineService;

  beforeEach(() => {
    storage = new Storage(':memory:');
    p1 = new P1Service(storage.raw);
    routines = new RoutineService(storage);
  });

  afterEach(() => {
    storage.close();
  });

  describe('1. Timezone and DST Handling', () => {
    it('evaluates ritual due times correctly according to user profile IANA timezone', () => {
      // Set user profile to Asia/Tokyo (UTC+9)
      storage.raw.prepare(`
        UPDATE user_profile SET timezone = 'Asia/Tokyo', quiet_start_time = '23:00', quiet_end_time = '06:00'
      `).run();

      // Create a ritual scheduled for 09:00 Tokyo time on weekdays
      p1.saveRitual({
        name: 'Morning Tea & Intention',
        ritualType: 'morning',
        timeOfDay: '09:00',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Breathe', 'Review key intention']
      });

      // 2026-11-23 00:00:00 UTC is 2026-11-23 09:00:00 in Tokyo (Monday morning 9 AM)
      const tokyoNineAmUtc = new Date('2026-11-23T00:00:00.000Z');
      const dueInTokyo = p1.getDueRituals(tokyoNineAmUtc);
      const teaRitual = dueInTokyo.find(r => r.name === 'Morning Tea & Intention');
      expect(teaRitual).toBeDefined();

      // 2026-11-22 23:00:00 UTC is 2026-11-23 08:00:00 in Tokyo (Monday 8 AM - before 9 AM)
      const tokyoEightAmUtc = new Date('2026-11-22T23:00:00.000Z');
      const dueEarlier = p1.getDueRituals(tokyoEightAmUtc);
      expect(dueEarlier.find(r => r.name === 'Morning Tea & Intention')).toBeUndefined();
    });

    it('handles America/New_York across standard and daylight saving transitions', () => {
      storage.raw.prepare(`
        UPDATE user_profile SET timezone = 'America/New_York', quiet_start_time = '23:00', quiet_end_time = '06:00'
      `).run();

      p1.saveRitual({
        name: 'Afternoon Check-in',
        ritualType: 'work',
        timeOfDay: '14:00',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Check energy']
      });

      // July 15, 2026 (EDT = UTC-4): 18:00:00 UTC is 14:00 EDT (Wednesday)
      const edtTwoPmUtc = new Date('2026-07-15T18:00:00.000Z');
      const dueEdt = p1.getDueRituals(edtTwoPmUtc);
      expect(dueEdt.find(r => r.name === 'Afternoon Check-in')).toBeDefined();

      // December 16, 2026 (EST = UTC-5): 19:00:00 UTC is 14:00 EST (Wednesday)
      const estTwoPmUtc = new Date('2026-12-16T19:00:00.000Z');
      const dueEst = p1.getDueRituals(estTwoPmUtc);
      expect(dueEst.find(r => r.name === 'Afternoon Check-in')).toBeDefined();
    });
  });

  describe('2. Quiet Hours Reminder Suppression', () => {
    it('suppresses due rituals completely when local time is within quiet hours', () => {
      storage.raw.prepare(`
        UPDATE user_profile SET timezone = 'UTC', quiet_start_time = '22:00', quiet_end_time = '08:00'
      `).run();

      p1.saveRitual({
        name: 'Evening Reflection',
        ritualType: 'evening',
        timeOfDay: '18:00',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Reflect on the day']
      });

      // At 23:30 UTC (inside 22:00 -> 08:00 quiet hours), quiet hours must suppress reminders
      const quietTime = new Date('2026-11-23T23:30:00.000Z');
      const dueDuringQuiet = p1.getDueRituals(quietTime);
      expect(dueDuringQuiet).toEqual([]);

      // At 19:00 UTC (outside quiet hours), the ritual is due
      const activeTime = new Date('2026-11-23T19:00:00.000Z');
      const dueActive = p1.getDueRituals(activeTime);
      expect(dueActive.some(r => r.name === 'Evening Reflection')).toBe(true);
    });
  });

  describe('3. App-Closed Catchup Behavior (Never Missed or Punished)', () => {
    it('marks rituals as catchup and available when app starts after scheduled time', () => {
      storage.raw.prepare(`
        UPDATE user_profile SET timezone = 'UTC', quiet_start_time = '23:00', quiet_end_time = '06:00'
      `).run();

      p1.saveRitual({
        name: 'Morning Intention',
        ritualType: 'morning',
        timeOfDay: '08:30',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Choose primary mission']
      });

      // App opened at 14:00 UTC (5.5 hours after 08:30 scheduled time)
      const afternoonLaunch = new Date('2026-11-23T14:00:00.000Z');
      const dueRituals = p1.getDueRituals(afternoonLaunch);
      const morningRitual = dueRituals.find(r => r.name === 'Morning Intention');

      expect(morningRitual).toBeDefined();
      expect(morningRitual?.is_catchup).toBe(true);

      // Verify points and relationship status remain completely intact with zero punishment
      const relationship = p1.getRelationshipStatus();
      expect(relationship.points).toBeGreaterThanOrEqual(0);
      expect(relationship.tier).toBe(1);
    });
  });

  describe('4. Snooze and Skip Idempotency', () => {
    it('hides snoozed rituals from due list until snooze window elapses', () => {
      storage.raw.prepare(`
        UPDATE user_profile SET timezone = 'UTC', quiet_start_time = '23:00', quiet_end_time = '06:00'
      `).run();

      const state = p1.saveRitual({
        name: 'Midday Stretch',
        ritualType: 'break',
        timeOfDay: '12:00',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Stand up', 'Stretch shoulders']
      });
      const ritual = state.rituals.find(r => r.name === 'Midday Stretch')!;

      const noon = new Date('2026-11-23T12:05:00.000Z');
      expect(p1.getDueRituals(noon).some(r => r.id === ritual.id)).toBe(true);

      // Snooze by 15 minutes starting from noon
      p1.snoozeRitual(ritual.id, 15, noon);

      // 5 minutes later (12:10 UTC on Monday), still snoozed
      const fiveMinLater = new Date('2026-11-23T12:10:00.000Z');
      expect(p1.getDueRituals(fiveMinLater).some(r => r.id === ritual.id)).toBe(false);

      // 20 minutes later (12:25 UTC on Monday), snooze has elapsed and ritual is due again
      const twentyMinLater = new Date('2026-11-23T12:25:00.000Z');
      expect(p1.getDueRituals(twentyMinLater).some(r => r.id === ritual.id)).toBe(true);
    });

    it('skips ritual for today idempotently with zero penalty and reschedules for tomorrow', () => {
      storage.raw.prepare(`
        UPDATE user_profile SET timezone = 'UTC', quiet_start_time = '23:00', quiet_end_time = '06:00'
      `).run();

      const state = p1.saveRitual({
        name: 'Daily Shutdown',
        ritualType: 'evening',
        timeOfDay: '17:00',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Write shutdown note']
      });
      const ritual = state.rituals.find(r => r.name === 'Daily Shutdown')!;

      const todayEvening = new Date('2026-11-23T17:30:00.000Z');

      // Skip today
      p1.skipRitual(ritual.id, 'Taking early evening off', todayEvening);
      // Repeated skip is completely idempotent
      p1.skipRitual(ritual.id, 'Taking early evening off', todayEvening);

      // Now it is not due today
      expect(p1.getDueRituals(todayEvening).some(r => r.id === ritual.id)).toBe(false);

      // Tomorrow at 17:30 UTC (Tuesday), it is due again naturally
      const tomorrowEvening = new Date('2026-11-24T17:30:00.000Z');
      expect(p1.getDueRituals(tomorrowEvening).some(r => r.id === ritual.id)).toBe(true);
    });
  });

  describe('5. Duplicate Reminder Suppression and Dispatch', () => {
    it('dispatches notifications and suppresses duplicates across polls', () => {
      storage.raw.prepare(`
        UPDATE user_profile SET timezone = 'UTC', quiet_start_time = '23:00', quiet_end_time = '06:00'
      `).run();

      p1.saveRitual({
        name: 'Focus Warmup',
        ritualType: 'work',
        timeOfDay: '10:00',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Choose task']
      });

      const now = new Date('2026-11-23T10:15:00.000Z');
      const notifiedKeys = new Set<string>();

      const mockNotifier = (ritual: P1Ritual, occurrenceDate: string) => {
        const key = `${ritual.id}:${occurrenceDate}`;
        if (notifiedKeys.has(key)) return false;
        notifiedKeys.add(key);
        return true;
      };

      // First check: should notify
      const run1 = p1.checkAndDispatchDueRituals(now, mockNotifier);
      expect(run1.due.length).toBeGreaterThan(0);
      expect(run1.notified.some(r => r.name === 'Focus Warmup')).toBe(true);

      // Second check 1 minute later: deduplication suppresses notification
      const oneMinuteLater = new Date('2026-11-23T10:16:00.000Z');
      const run2 = p1.checkAndDispatchDueRituals(oneMinuteLater, mockNotifier);
      expect(run2.notified).toHaveLength(0);
    });
  });

  describe('6. Relationship Point Awarding and Completion Rules', () => {
    it('awards 10 relationship points on completion and prevents duplicate completion on same day', () => {
      storage.raw.prepare(`
        UPDATE user_profile SET timezone = 'UTC'
      `).run();

      const state = p1.saveRitual({
        name: 'Morning Intention',
        ritualType: 'morning',
        timeOfDay: '08:00',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: ['Choose primary task']
      });
      const ritual = state.rituals.find(r => r.name === 'Morning Intention')!;

      const completedTime = new Date('2026-11-23T08:15:00.000Z');
      const updatedState = p1.completeRitual(ritual.id, 'Decided to focus on P1.3 rituals.', completedTime);

      // Completed ritual recorded
      expect(updatedState.completions?.some(c => c.ritual_id === ritual.id)).toBe(true);

      // Relationship points awarded
      const relationship = p1.getRelationshipStatus();
      expect(relationship.points).toBe(10);
      expect(relationship.dailyPointsToday).toBe(10);

      // Attempting duplicate completion on the same day throws an error
      expect(() => {
        p1.completeRitual(ritual.id, 'Duplicate attempt', completedTime);
      }).toThrow('Ritual already completed for today.');

      // Once completed today, it is no longer due today
      expect(p1.getDueRituals(completedTime).some(r => r.id === ritual.id)).toBe(false);
    });
  });

  describe('7. Routine Template Integration', () => {
    it('lists available routine templates from P0.4 routines', () => {
      const templates = p1.getRoutineTemplates();
      expect(templates.length).toBeGreaterThanOrEqual(3);
      expect(templates.some(t => t.name === 'Daily Work Start')).toBe(true);
      expect(templates.some(t => t.name === 'Study Cycle')).toBe(true);
    });

    it('saves ritual linked to routine template and auto-populates steps if steps omitted', () => {
      const templates = p1.getRoutineTemplates();
      const dailyStart = templates.find(t => t.name === 'Daily Work Start')!;
      expect(dailyStart).toBeDefined();

      const state = p1.saveRitual({
        name: 'Workday Routine Kickoff',
        ritualType: 'work',
        timeOfDay: '09:00',
        daysOfWeek: [1, 2, 3, 4, 5],
        steps: [], // Omitted: should auto-populate from routine template
        routineId: dailyStart.id
      });

      const saved = state.rituals.find(r => r.name === 'Workday Routine Kickoff')!;
      expect(saved).toBeDefined();
      expect(saved.routine_id).toBe(dailyStart.id);

      const parsedSteps = JSON.parse(saved.steps_json);
      expect(parsedSteps.length).toBeGreaterThan(0);
      expect(parsedSteps).toContain('Review today’s missions');
    });
  });
});
