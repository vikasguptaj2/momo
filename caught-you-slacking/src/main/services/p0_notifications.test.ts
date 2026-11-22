import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { NotificationService, type NativeNotifier } from './notifications.js';
import type { UserProfile } from '../../shared/types.js';

describe('P0.13 Notification Center', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness(options: {
    quietHours?: { start: string; end: string; tz?: string };
    showPrivatePreviews?: boolean;
    notifierSupported?: boolean;
  } = {}) {
    storage = new Storage(':memory:');
    const delivered: Array<{ title: string; body: string }> = [];

    const mockNotifier: NativeNotifier = {
      isSupported: () => options.notifierSupported ?? true,
      notify: (title: string, body: string) => {
        delivered.push({ title, body });
      }
    };

    const mockProfile: UserProfile = {
      id: 'local',
      preferredName: 'Tester',
      userType: 'developer',
      currentGoal: 'Ship P0',
      shortTermObjective: '',
      workingDays: [1, 2, 3, 4, 5],
      workStartTime: '09:00',
      workEndTime: '18:00',
      breakStartTime: '12:00',
      breakEndTime: '13:00',
      quietStartTime: options.quietHours?.start ?? '02:00',
      quietEndTime: options.quietHours?.end ?? '03:00',
      timezone: options.quietHours?.tz ?? 'UTC',
      communicationStyle: 'gentle',
      interactionFrequency: 'balanced',
      defaultFocusMinutes: 25,
      defaultBreakMinutes: 5,
      preferredRhythm: 'pomodoro',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    let privatePreviews = options.showPrivatePreviews ?? false;

    const service = new NotificationService(
      () => mockProfile,
      mockNotifier,
      storage,
      () => ({ showPrivatePreviews: privatePreviews })
    );

    return {
      storage,
      service,
      delivered,
      setPrivatePreviews: (val: boolean) => { privatePreviews = val; }
    };
  }

  describe('Deduplication & Cooldown', () => {
    it('suppresses duplicate notifications with identical dedupeKey within sliding window', () => {
      const { service, delivered } = createHarness();

      const r1 = service.notify('Focus check', 'Are you still there?', { dedupeKey: 'focus_nudge' });
      const r2 = service.notify('Focus check', 'Are you still there?', { dedupeKey: 'focus_nudge' });

      expect(r1).toBe(true);
      expect(r2).toBe(false);
      expect(delivered.length).toBe(1);
    });

    it('allows different dedupe keys without cross-suppression', () => {
      const { service, delivered } = createHarness();

      service.notify('Notice 1', 'Msg 1', { dedupeKey: 'key_1' });
      service.notify('Notice 2', 'Msg 2', { dedupeKey: 'key_2' });

      expect(delivered.length).toBe(2);
    });

    it('bypasses deduplication for critical system notifications', () => {
      const { service, delivered } = createHarness();

      service.notify('Critical alert', 'Monitor stopped', { dedupeKey: 'monitor_state', isCritical: true });
      service.notify('Critical alert', 'Monitor stopped', { dedupeKey: 'monitor_state', isCritical: true });

      expect(delivered.length).toBe(2);
    });
  });

  describe('Quiet Hours Authority', () => {
    it('suppresses non-critical notifications during quiet hours', () => {
      // Quiet hours 22:00 - 08:00 UTC, now is 23:00 UTC
      const { service, delivered } = createHarness({ quietHours: { start: '22:00', end: '08:00' } });
      const now = new Date('2026-04-10T23:00:00Z');

      const result = service.notify('Scout', 'How is it going?', { now, isCritical: false });
      expect(result).toBe(false);
      expect(delivered.length).toBe(0);
    });

    it('delivers non-critical notifications outside quiet hours', () => {
      // Quiet hours 22:00 - 08:00 UTC, now is 14:00 UTC
      const { service, delivered } = createHarness({ quietHours: { start: '22:00', end: '08:00' } });
      const now = new Date('2026-04-10T14:00:00Z');

      const result = service.notify('Scout', 'Keep up the good focus!', { now, isCritical: false });
      expect(result).toBe(true);
      expect(delivered.length).toBe(1);
    });

    it('delivers critical notifications even during quiet hours', () => {
      const { service, delivered } = createHarness({ quietHours: { start: '22:00', end: '08:00' } });
      const now = new Date('2026-04-10T23:30:00Z');

      const result = service.notify('Session ended', 'Your session ended.', { now, isCritical: true });
      expect(result).toBe(true);
      expect(delivered.length).toBe(1);
    });
  });

  describe('Private Previews Masking', () => {
    it('masks private task details by default when private preview is disabled', () => {
      const { service, delivered } = createHarness({ showPrivatePreviews: false });

      service.notify('Task Complete: Secret Patent Filing', 'Finished editing confidential notes', {
        privateTitle: 'Focus Session Complete',
        privateBody: 'Great work! Take a moment to reflect.'
      });

      expect(delivered[0]!.title).toBe('Focus Session Complete');
      expect(delivered[0]!.body).toBe('Great work! Take a moment to reflect.');
    });

    it('reveals explicit task titles and details when user opts into private previews', () => {
      const { service, delivered, setPrivatePreviews } = createHarness({ showPrivatePreviews: true });

      service.notify('Task Complete: Secret Patent Filing', 'Finished editing confidential notes', {
        privateTitle: 'Focus Session Complete',
        privateBody: 'Great work! Take a moment to reflect.'
      });

      expect(delivered[0]!.title).toBe('Task Complete: Secret Patent Filing');
      expect(delivered[0]!.body).toBe('Finished editing confidential notes');
    });
  });

  describe('In-App Notification History Persistence', () => {
    it('persists notifications to SQLite notification_history table', () => {
      const { service } = createHarness();

      service.notify('Focus Complete', 'Well done on completing 25 minutes.', { category: 'focus' });
      service.notify('Break Time', 'Time for a 5-minute break.', { category: 'break' });

      const history = service.listHistory();
      expect(history.length).toBe(2);
      expect(history[0]!.category).toBe('break'); // DESC order
      expect(history[1]!.category).toBe('focus');
      expect(history[0]!.isRead).toBe(false);
    });

    it('filters history by category and marks items as read', () => {
      const { service } = createHarness();

      service.notify('Focus 1', 'Msg', { category: 'focus' });
      service.notify('Recovery 1', 'Msg', { category: 'recovery' });

      const focusHistory = service.listHistory(10, 'focus');
      expect(focusHistory.length).toBe(1);
      expect(focusHistory[0]!.title).toBe('Focus 1');

      service.markAsRead(focusHistory[0]!.id);
      const updated = service.listHistory(10, 'focus');
      expect(updated[0]!.isRead).toBe(true);
    });

    it('clears notification history either globally or by category', () => {
      const { service } = createHarness();

      service.notify('F1', 'Msg', { category: 'focus' });
      service.notify('B1', 'Msg', { category: 'break' });

      service.clearHistory('focus');
      expect(service.listHistory(10, 'focus').length).toBe(0);
      expect(service.listHistory(10, 'break').length).toBe(1);

      service.clearHistory();
      expect(service.listHistory().length).toBe(0);
    });
  });

  describe('Graceful Platform Degradation', () => {
    it('stores notification history safely even when native notification fails or is unsupported', () => {
      const { service } = createHarness({ notifierSupported: false });

      const delivered = service.notify('Test Alert', 'Body text');
      expect(delivered).toBe(false);

      const history = service.listHistory();
      expect(history.length).toBe(1);
      expect(history[0]!.title).toBe('Test Alert');
    });
  });
});
