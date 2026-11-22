import { afterEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { ProductivityService } from './productivity.js';
import { CompanionService } from './companion.js';
import { NotificationService } from './notifications.js';
import {
  isWithinQuietHours,
  isWithinWorkHours,
  isWithinBreakWindow,
  isWorkday,
  localDayBoundary,
  getZonedTimeParts,
  validateSchedule,
  isValidIanaTimezone
} from '../../shared/schedule.js';
import type { CompanionEvent } from '../../shared/types.js';

describe('P0.1 Profile, Preferences, Schedule & Quiet Hours', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  describe('ProductivityService Profile CRUD & Defaults', () => {
    it('initializes default profile with all P0.1 required fields', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);
      const profile = service.getProfile();

      expect(profile.preferredName).toBe('Friend');
      expect(profile.userType).toBe('custom');
      expect(profile.currentGoal).toBe('');
      expect(profile.shortTermObjective).toBe('');
      expect(profile.workingDays).toEqual([1, 2, 3, 4, 5]);
      expect(profile.workStartTime).toBe('09:00');
      expect(profile.workEndTime).toBe('18:00');
      expect(profile.breakStartTime).toBe('13:00');
      expect(profile.breakEndTime).toBe('14:00');
      expect(profile.quietStartTime).toBe('22:00');
      expect(profile.quietEndTime).toBe('08:00');
      expect(isValidIanaTimezone(profile.timezone)).toBe(true);
      expect(profile.communicationStyle).toBe('gentle');
      expect(profile.interactionFrequency).toBe('normal');
      expect(profile.defaultFocusMinutes).toBe(25);
      expect(profile.defaultBreakMinutes).toBe(5);
      expect(profile.preferredRhythm).toBe('pomodoro');
    });

    it('saves and updates profile with new work styles and objectives', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      const updated = service.saveProfile({
        preferredName: 'Maya',
        userType: 'writer-designer',
        currentGoal: 'Publish design system handbook',
        shortTermObjective: 'Draft typography guidelines chapter',
        communicationStyle: 'concise',
        interactionFrequency: 'minimal',
        defaultFocusMinutes: 50,
        defaultBreakMinutes: 10,
        preferredRhythm: 'flow',
        workingDays: [1, 2, 3, 4],
        workStartTime: '10:00',
        workEndTime: '19:00',
        timezone: 'America/New_York'
      });

      expect(updated.preferredName).toBe('Maya');
      expect(updated.userType).toBe('writer-designer');
      expect(updated.currentGoal).toBe('Publish design system handbook');
      expect(updated.shortTermObjective).toBe('Draft typography guidelines chapter');
      expect(updated.communicationStyle).toBe('concise');
      expect(updated.interactionFrequency).toBe('minimal');
      expect(updated.defaultFocusMinutes).toBe(50);
      expect(updated.defaultBreakMinutes).toBe(10);
      expect(updated.preferredRhythm).toBe('flow');
      expect(updated.workingDays).toEqual([1, 2, 3, 4]);
      expect(updated.workStartTime).toBe('10:00');
      expect(updated.workEndTime).toBe('19:00');
      expect(updated.timezone).toBe('America/New_York');
    });

    it('resets profile back to factory defaults', () => {
      storage = new Storage(':memory:');
      const service = new ProductivityService(storage);

      service.saveProfile({
        preferredName: 'CustomUser',
        userType: 'freelancer',
        currentGoal: 'Finish project',
        defaultFocusMinutes: 90
      });

      const reset = service.resetProfile();
      expect(reset.preferredName).toBe('Friend');
      expect(reset.userType).toBe('custom');
      expect(reset.currentGoal).toBe('');
      expect(reset.defaultFocusMinutes).toBe(25);
      expect(reset.defaultBreakMinutes).toBe(5);
      expect(reset.preferredRhythm).toBe('pomodoro');
    });

    it('preserves profile updates across simulated app restarts', () => {
      // In-memory or temporary database snapshot test
      storage = new Storage(':memory:');
      const service1 = new ProductivityService(storage);
      service1.saveProfile({
        preferredName: 'DevPioneer',
        userType: 'developer',
        currentGoal: 'Refactor core engine',
        shortTermObjective: 'Pass all tests'
      });

      // Verify immediate read
      expect(service1.getProfile().preferredName).toBe('DevPioneer');

      // Simulate re-instantiating the service (as occurs upon Electron startup)
      const service2 = new ProductivityService(storage);
      const reloaded = service2.getProfile();
      expect(reloaded.preferredName).toBe('DevPioneer');
      expect(reloaded.userType).toBe('developer');
      expect(reloaded.currentGoal).toBe('Refactor core engine');
      expect(reloaded.shortTermObjective).toBe('Pass all tests');
    });
  });

  describe('Schedule Validation & Contradictory Logic', () => {
    it('rejects empty working days', () => {
      const result = validateSchedule({
        workingDays: [],
        workStartTime: '09:00',
        workEndTime: '17:00',
        breakStartTime: '12:00',
        breakEndTime: '13:00',
        quietStartTime: '22:00',
        quietEndTime: '08:00',
        timezone: 'UTC'
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('At least one working day'))).toBe(true);
    });

    it('rejects invalid IANA timezones', () => {
      const result = validateSchedule({
        workingDays: [1, 2, 3],
        workStartTime: '09:00',
        workEndTime: '17:00',
        breakStartTime: '12:00',
        breakEndTime: '13:00',
        quietStartTime: '22:00',
        quietEndTime: '08:00',
        timezone: 'NotARealTimezone/FakePlace'
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('Invalid IANA timezone'))).toBe(true);
    });

    it('rejects zero-duration work, break, or quiet ranges (contradictory schedules)', () => {
      expect(validateSchedule({
        workingDays: [1, 2, 3],
        workStartTime: '09:00',
        workEndTime: '09:00',
        breakStartTime: '12:00',
        breakEndTime: '13:00',
        quietStartTime: '22:00',
        quietEndTime: '08:00',
        timezone: 'UTC'
      }).valid).toBe(false);

      expect(validateSchedule({
        workingDays: [1, 2, 3],
        workStartTime: '09:00',
        workEndTime: '17:00',
        breakStartTime: '12:00',
        breakEndTime: '12:00',
        quietStartTime: '22:00',
        quietEndTime: '08:00',
        timezone: 'UTC'
      }).valid).toBe(false);

      expect(validateSchedule({
        workingDays: [1, 2, 3],
        workStartTime: '09:00',
        workEndTime: '17:00',
        breakStartTime: '12:00',
        breakEndTime: '13:00',
        quietStartTime: '22:00',
        quietEndTime: '22:00',
        timezone: 'UTC'
      }).valid).toBe(false);
    });

    it('rejects schedules where work hours are completely enclosed inside quiet hours', () => {
      const result = validateSchedule({
        workingDays: [1, 2, 3],
        workStartTime: '09:00',
        workEndTime: '17:00',
        breakStartTime: '12:00',
        breakEndTime: '13:00',
        quietStartTime: '08:00',
        quietEndTime: '18:00',
        timezone: 'UTC'
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('completely enclosed within quiet hours'))).toBe(true);
    });
  });

  describe('Timezone & DST Awareness', () => {
    it('correctly maps UTC instants to local time across timezones', () => {
      // 12:00:00 UTC
      const date = new Date('2026-06-15T12:00:00.000Z');

      // UTC
      const utc = getZonedTimeParts(date, 'UTC');
      expect(utc.hour).toBe(12);
      expect(utc.minute).toBe(0);

      // Asia/Kolkata is UTC + 5:30 -> 17:30
      const ist = getZonedTimeParts(date, 'Asia/Kolkata');
      expect(ist.hour).toBe(17);
      expect(ist.minute).toBe(30);

      // America/New_York in June is EDT (UTC - 4) -> 08:00
      const edt = getZonedTimeParts(date, 'America/New_York');
      expect(edt.hour).toBe(8);
      expect(edt.minute).toBe(0);
    });

    it('handles Daylight Saving Time (DST) transitions safely', () => {
      // New York winter (EST = UTC-5) vs summer (EDT = UTC-4)
      const winterDate = new Date('2026-01-15T17:00:00.000Z');
      const summerDate = new Date('2026-07-15T16:00:00.000Z');

      // Both correspond to 12:00 noon local time in New York despite different UTC offsets
      const winterNY = getZonedTimeParts(winterDate, 'America/New_York');
      expect(winterNY.hour).toBe(12);
      expect(winterNY.minute).toBe(0);

      const summerNY = getZonedTimeParts(summerDate, 'America/New_York');
      expect(summerNY.hour).toBe(12);
      expect(summerNY.minute).toBe(0);

      // Work hours 09:00 - 18:00 Monday-Friday
      expect(isWithinWorkHours(winterDate, [4], '09:00', '18:00', 'America/New_York')).toBe(true);
      expect(isWithinWorkHours(summerDate, [3], '09:00', '18:00', 'America/New_York')).toBe(true);

      // Europe/London: GMT (winter UTC+0) vs BST (summer UTC+1)
      const winterLondon = new Date('2026-01-15T12:00:00.000Z');
      const summerLondon = new Date('2026-07-15T11:00:00.000Z');
      expect(getZonedTimeParts(winterLondon, 'Europe/London').hour).toBe(12);
      expect(getZonedTimeParts(summerLondon, 'Europe/London').hour).toBe(12);

      // Asia/Kolkata: constant UTC+5:30 (no DST)
      const kolkataTime = new Date('2026-07-15T12:00:00.000Z');
      expect(getZonedTimeParts(kolkataTime, 'Asia/Kolkata').hour).toBe(17);
      expect(getZonedTimeParts(kolkataTime, 'Asia/Kolkata').minute).toBe(30);

      // isWorkday utility verification
      expect(isWorkday(winterDate, [1, 2, 3, 4, 5], 'America/New_York')).toBe(true); // Thursday
      expect(isWorkday(new Date('2026-01-18T12:00:00.000Z'), [1, 2, 3, 4, 5], 'America/New_York')).toBe(false); // Sunday

      // localDayBoundary returns exact UTC window for a local calendar day
      const boundary = localDayBoundary('2026-06-15', 'Europe/London');
      expect(boundary.startIso).toBe('2026-06-14T23:00:00.000Z'); // 00:00 BST = 23:00 UTC previous day
      expect(boundary.endIso).toBe('2026-06-15T23:00:00.000Z');
    });
  });

  describe('Overnight & Same-Day Quiet Hours Boundaries', () => {
    const tz = 'America/New_York';

    it('evaluates overnight quiet hours (22:00 to 08:00) accurately around exact boundary instants', () => {
      // 21:59 local NY (02:59 UTC next day in EDT) -> quiet hours INACTIVE
      const at2159 = new Date('2026-07-15T01:59:00.000Z'); // 21:59 EDT
      expect(isWithinQuietHours(at2159, '22:00', '08:00', tz)).toBe(false);

      // 22:00 local NY -> quiet hours ACTIVE
      const at2200 = new Date('2026-07-15T02:00:00.000Z'); // 22:00 EDT
      expect(isWithinQuietHours(at2200, '22:00', '08:00', tz)).toBe(true);

      // 23:59 local NY -> quiet hours ACTIVE
      const at2359 = new Date('2026-07-15T03:59:00.000Z');
      expect(isWithinQuietHours(at2359, '22:00', '08:00', tz)).toBe(true);

      // 00:00 local NY midnight -> quiet hours ACTIVE
      const at0000 = new Date('2026-07-15T04:00:00.000Z');
      expect(isWithinQuietHours(at0000, '22:00', '08:00', tz)).toBe(true);

      // 07:59 local NY -> quiet hours ACTIVE
      const at0759 = new Date('2026-07-15T11:59:00.000Z');
      expect(isWithinQuietHours(at0759, '22:00', '08:00', tz)).toBe(true);

      // 08:00 local NY -> quiet hours INACTIVE (quiet window ends)
      const at0800 = new Date('2026-07-15T12:00:00.000Z');
      expect(isWithinQuietHours(at0800, '22:00', '08:00', tz)).toBe(false);

      // 14:00 afternoon local NY -> quiet hours INACTIVE
      const at1400 = new Date('2026-07-15T18:00:00.000Z');
      expect(isWithinQuietHours(at1400, '22:00', '08:00', tz)).toBe(false);
    });

    it('evaluates same-day quiet hours (13:00 to 15:00) accurately', () => {
      const at1259 = new Date('2026-07-15T16:59:00.000Z'); // 12:59 EDT
      const at1300 = new Date('2026-07-15T17:00:00.000Z'); // 13:00 EDT
      const at1430 = new Date('2026-07-15T18:30:00.000Z'); // 14:30 EDT
      const at1500 = new Date('2026-07-15T19:00:00.000Z'); // 15:00 EDT

      expect(isWithinQuietHours(at1259, '13:00', '15:00', tz)).toBe(false);
      expect(isWithinQuietHours(at1300, '13:00', '15:00', tz)).toBe(true);
      expect(isWithinQuietHours(at1430, '13:00', '15:00', tz)).toBe(true);
      expect(isWithinQuietHours(at1500, '13:00', '15:00', tz)).toBe(false);
    });

    it('evaluates overnight quiet hours in Europe/London and Asia/Kolkata across boundaries', () => {
      // Europe/London summer (BST = UTC+1): 22:00 BST = 21:00 UTC
      const londonQuietActive = new Date('2026-07-15T21:30:00.000Z'); // 22:30 BST
      const londonQuietInactive = new Date('2026-07-15T15:00:00.000Z'); // 16:00 BST
      expect(isWithinQuietHours(londonQuietActive, '22:00', '08:00', 'Europe/London')).toBe(true);
      expect(isWithinQuietHours(londonQuietInactive, '22:00', '08:00', 'Europe/London')).toBe(false);

      // Asia/Kolkata (IST = UTC+5:30): 22:00 IST = 16:30 UTC
      const kolkataQuietActive = new Date('2026-07-15T17:00:00.000Z'); // 22:30 IST
      const kolkataQuietInactive = new Date('2026-07-15T08:00:00.000Z'); // 13:30 IST
      expect(isWithinQuietHours(kolkataQuietActive, '22:00', '08:00', 'Asia/Kolkata')).toBe(true);
      expect(isWithinQuietHours(kolkataQuietInactive, '22:00', '08:00', 'Asia/Kolkata')).toBe(false);
    });
  });

  describe('Preference Gates in Companion & Notification Services', () => {
    it('suppresses unprompted distraction and ambient emissions during quiet hours', () => {
      storage = new Storage(':memory:');
      const productivity = new ProductivityService(storage);

      // Set quiet hours: 22:00 to 08:00 in UTC
      productivity.saveProfile({
        quietStartTime: '22:00',
        quietEndTime: '08:00',
        timezone: 'UTC'
      });

      const events: CompanionEvent[] = [];
      const companion = new CompanionService(
        storage,
        event => events.push(event),
        () => productivity.getProfile()
      );

      // Mock Date to 23:00 UTC (quiet hours ACTIVE)
      const mockQuietDate = new Date('2026-05-10T23:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(mockQuietDate);

      try {
        // Distraction nudge during quiet hours should be suppressed
        companion.emit('distraction', 'Time to return to your mission?');
        expect(events.length).toBe(0);

        // Ambient idle reaction during quiet hours should be suppressed
        companion.emit('idle', 'Stepped away?');
        expect(events.length).toBe(0);

        // Ambient productive reaction during quiet hours should be suppressed
        companion.emit('productive', 'Great flow!');
        expect(events.length).toBe(0);

        // User manual / explicit actions (welcome, complete, focus) are NOT suppressed by quiet hours
        companion.emit('welcome', 'I am here.');
        expect(events.length).toBe(1);
        expect(events[0]?.kind).toBe('welcome');
      } finally {
        vi.useRealTimers();
      }
    });

    it('suppresses ambient reactions when interaction frequency is minimal/low', () => {
      storage = new Storage(':memory:');
      const productivity = new ProductivityService(storage);

      productivity.saveProfile({
        interactionFrequency: 'minimal',
        workStartTime: '08:00',
        workEndTime: '20:00',
        quietStartTime: '22:00',
        quietEndTime: '06:00',
        workingDays: [1, 2, 3, 4, 5],
        timezone: 'UTC'
      });

      const events: CompanionEvent[] = [];
      const companion = new CompanionService(
        storage,
        event => events.push(event),
        () => productivity.getProfile()
      );

      // 14:00 UTC on a Wednesday (Work hours active, quiet hours inactive)
      const activeWorkTime = new Date('2026-05-13T14:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(activeWorkTime);

      try {
        // Because frequency is 'minimal', ambient idle/productive is gated off
        companion.emit('productive', 'Doing well!');
        expect(events.length).toBe(0);

        companion.emit('idle', 'Away from keyboard.');
        expect(events.length).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('suppresses non-critical notifications during quiet hours while allowing critical notifications', () => {
      storage = new Storage(':memory:');
      const productivity = new ProductivityService(storage);

      productivity.saveProfile({
        quietStartTime: '22:00',
        quietEndTime: '08:00',
        timezone: 'UTC'
      });

      const mockSend = vi.fn();
      const notifService = new NotificationService(
        () => productivity.getProfile(),
        { isSupported: () => true, notify: mockSend }
      );

      // At 23:30 UTC (quiet hours active)
      const quietNow = new Date('2026-05-10T23:30:00.000Z');

      // 1. Non-critical notification (e.g. distraction nudge) must be suppressed during quiet hours
      const nonCriticalResult = notifService.notify('A gentle nudge', 'Checking in', {
        isCritical: false,
        now: quietNow
      });
      expect(nonCriticalResult).toBe(false);
      expect(mockSend).not.toHaveBeenCalled();

      // 2. Critical notification (e.g. user session completion) passes through even during quiet hours
      const criticalResult = notifService.notify('Focus session complete', 'Nice work on that sprint!', {
        isCritical: true,
        now: quietNow
      });
      expect(criticalResult).toBe(true);
      expect(mockSend).toHaveBeenCalledWith('Focus session complete', 'Nice work on that sprint!');

      // 3. At 11:00 UTC (quiet hours inactive), non-critical notification is delivered
      const normalNow = new Date('2026-05-10T11:00:00.000Z');
      const normalResult = notifService.notify('A gentle nudge', 'Checking in', {
        isCritical: false,
        now: normalNow
      });
      expect(normalResult).toBe(true);
      expect(mockSend).toHaveBeenCalledWith('A gentle nudge', 'Checking in');
    });
  });
});
