import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { SettingsService } from './settings.js';
import { P2Service } from './p2.js';
import {
  parseGoogleEvent,
  parseMicrosoftEvent,
  computeBusyWindows,
  computeAvailableSlots,
  checkMeetingOverlap,
  generateFocusSuggestions,
  detectTaskCalendarDrift,
  type NormalizedCalendarEvent,
  type BusyWindow
} from '../engines/calendar_engine.js';
import type { CalendarEventItem } from '../../shared/types.js';

describe('P2.22 Calendar & External Integrations', () => {
  let storage: Storage | undefined;
  let p2: P2Service;
  let settings: SettingsService;
  const vault = {
    encrypt: (s: string) => `ENC:${s}`,
    decrypt: (s: string) => s.startsWith('ENC:') ? s.slice(4) : s
  };

  beforeEach(() => {
    storage = new Storage(':memory:');
    settings = new SettingsService(storage);
    p2 = new P2Service(storage.raw, vault);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    storage?.close();
    storage = undefined;
  });

  describe('Connection Management & OAuth PKCE Security', () => {
    it('configures calendar provider client ID and tenant safely', () => {
      p2.configureCalendar('google', 'google-client-id-123');
      p2.configureCalendar('microsoft', 'ms-client-id-456', 'organizations');

      const state = p2.getState();
      const conns = state.calendarConnections as Array<Record<string, unknown>>;
      const gConn = conns.find(c => c.provider === 'google');
      const mConn = conns.find(c => c.provider === 'microsoft');

      expect(gConn?.client_id).toBe('google-client-id-123');
      expect(Boolean(gConn?.connected)).toBe(false);
      expect(mConn?.client_id).toBe('ms-client-id-456');
      expect(mConn?.tenant_id).toBe('organizations');
      expect(Boolean(mConn?.connected)).toBe(false);
    });

    it('generates PKCE OAuth authorization URL with secure state and verifier', () => {
      p2.configureCalendar('google', 'test-client-id.apps.googleusercontent.com');
      const authUrl = p2.beginCalendarOAuth('google');

      expect(authUrl).toContain('https://accounts.google.com/o/oauth2/v2/auth');
      expect(authUrl).toContain('client_id=test-client-id.apps.googleusercontent.com');
      expect(authUrl).toContain('code_challenge=');
      expect(authUrl).toContain('code_challenge_method=S256');
      expect(authUrl).toContain('state=');

      // State is recorded in p2_config under oauth_google
      const row = storage!.raw.prepare("SELECT value FROM p2_config WHERE key='oauth_google'").get() as { value: string };
      expect(row).toBeDefined();
      const parsed = JSON.parse(row.value);
      expect(parsed.state.length).toBeGreaterThan(16);
      expect(parsed.verifier.length).toBeGreaterThan(16);
    });

    it('rejects OAuth callback when state is missing, expired, or mismatched', async () => {
      p2.configureCalendar('google', 'test-client-id');
      p2.beginCalendarOAuth('google');

      const callbackUrl = 'http://127.0.0.1:47831/oauth/google?code=some-code&state=wrong-state';
      await expect(p2.handleOAuthCallback('google', callbackUrl))
        .rejects.toThrow(/expired or the state check failed/i);
    });

    it('handles successful OAuth code exchange and stores tokens strictly encrypted', async () => {
      p2.configureCalendar('google', 'test-client-id');
      p2.beginCalendarOAuth('google');
      const row = storage!.raw.prepare("SELECT value FROM p2_config WHERE key='oauth_google'").get() as { value: string };
      const parsedState = JSON.parse(row.value);

      // Mock token endpoint and profile endpoint
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
        const urlStr = url.toString();
        if (urlStr === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({
            access_token: 'secret-access-token-xyz',
            refresh_token: 'secret-refresh-token-abc',
            expires_in: 3600
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (urlStr === 'https://www.googleapis.com/oauth2/v2/userinfo') {
          return new Response(JSON.stringify({
            email: 'engineer@example.com',
            name: 'Lead Engineer'
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Not found', { status: 404 });
      });

      const callbackUrl = `http://127.0.0.1:47831/oauth/google?code=auth-code-123&state=${parsedState.state}`;
      const res = await p2.handleOAuthCallback('google', callbackUrl);
      expect(res.provider).toBe('google');
      expect(res.accountEmail).toBe('engineer@example.com');
      expect(res.displayName).toBe('Lead Engineer');

      // Verify tokens in DB are encrypted
      const dbRow = storage!.raw.prepare('SELECT * FROM p2_calendar_connections WHERE provider=?').get('google') as {
        encrypted_access_token: string;
        encrypted_refresh_token: string;
        connected: number;
        display_name: string;
      };
      expect(dbRow.encrypted_access_token).toBe('ENC:secret-access-token-xyz');
      expect(dbRow.encrypted_refresh_token).toBe('ENC:secret-refresh-token-abc');
      expect(dbRow.connected).toBe(1);
      expect(dbRow.display_name).toBe('Lead Engineer');

      // Verify tokens are NEVER leaked in getState()
      const publicState = p2.getState();
      const conns = publicState.calendarConnections as Array<Record<string, unknown>>;
      const conn = conns.find(c => c.provider === 'google');
      expect(conn?.encrypted_access_token).toBeUndefined();
      expect(conn?.encrypted_refresh_token).toBeUndefined();
      expect(conn?.access_token).toBeUndefined();
    });

    it('refreshes expired access tokens automatically using encrypted refresh token', async () => {
      // Seed an expired connection
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, encrypted_refresh_token, expires_at, connected, display_name)
        VALUES('google', 'client-id-1', 'ENC:old-access-token', 'ENC:valid-refresh-token', ?, 1, 'user@example.com')
      `).run(new Date(Date.now() - 60000).toISOString());

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
        const urlStr = url.toString();
        if (urlStr === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({
            access_token: 'new-fresh-access-token',
            expires_in: 7200
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Not found', { status: 404 });
      });

      const token = await (p2 as any).accessToken('google');
      expect(token).toBe('new-fresh-access-token');

      // DB should now store updated encrypted access token
      const updated = storage!.raw.prepare('SELECT encrypted_access_token FROM p2_calendar_connections WHERE provider=?').get('google') as { encrypted_access_token: string };
      expect(updated.encrypted_access_token).toBe('ENC:new-fresh-access-token');
    });

    it('records last_error when refresh token is revoked by provider', async () => {
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, encrypted_refresh_token, expires_at, connected)
        VALUES('google', 'client-id-1', 'ENC:old-token', 'ENC:revoked-token', ?, 1)
      `).run(new Date(Date.now() - 60000).toISOString());

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
        const urlStr = url.toString();
        if (urlStr === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Token has been expired or revoked.'
          }), { status: 400, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Not found', { status: 404 });
      });

      await expect((p2 as any).accessToken('google')).rejects.toThrow('Token has been expired or revoked.');
      const conns = p2.getState().calendarConnections as Array<Record<string, unknown>>;
      const conn = conns.find(c => c.provider === 'google');
      expect(conn?.last_error).toBe('Token has been expired or revoked.');
    });

    it('disconnects calendar and purges encrypted tokens, events, and sources', () => {
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, encrypted_refresh_token, connected, display_name)
        VALUES('google', 'cid', 'ENC:token', 'ENC:rtoken', 1, 'user@example.com')
      `).run();
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_events(id, provider, provider_event_id, title, start_at, end_at, status, updated_at)
        VALUES('google:1', 'google', '1', 'Team Sync', '2026-11-21T10:00:00Z', '2026-11-21T11:00:00Z', 'confirmed', '2026-11-21T00:00:00Z')
      `).run();
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_sources(id, provider, calendar_id, name, is_primary, selected, updated_at)
        VALUES('google:primary', 'google', 'primary', 'Primary Calendar', 1, 1, '2026-11-21T00:00:00Z')
      `).run();

      p2.disconnectCalendar('google');

      const state = p2.getState();
      const conns = state.calendarConnections as Array<Record<string, unknown>>;
      const conn = conns.find(c => c.provider === 'google');
      expect(Boolean(conn?.connected)).toBe(false);
      expect(conn?.display_name).toBe('');

      const events = storage!.raw.prepare('SELECT count(*) as count FROM p2_calendar_events WHERE provider=?').get('google') as { count: number };
      expect(events.count).toBe(0);

      const sources = storage!.raw.prepare('SELECT count(*) as count FROM p2_calendar_sources WHERE provider=?').get('google') as { count: number };
      expect(sources.count).toBe(0);
    });
  });

  describe('Multi-Calendar Sources & Synchronization', () => {
    it('lists and selects multi-calendar sources for Google and Microsoft', async () => {
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, expires_at, connected)
        VALUES('google', 'cid', 'ENC:token-123', ?, 1)
      `).run(new Date(Date.now() + 3600000).toISOString());

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
        const urlStr = url.toString();
        if (urlStr === 'https://www.googleapis.com/calendar/v3/users/me/calendarList') {
          return new Response(JSON.stringify({
            items: [
              { id: 'primary', summary: 'Personal Calendar', primary: true },
              { id: 'work@example.com', summary: 'Work Calendar', primary: false }
            ]
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Not found', { status: 404 });
      });

      const sources = await p2.listCalendarSources('google');
      expect(sources.length).toBe(2);
      expect(sources[0]!.is_primary).toBe(1);
      expect(sources[0]!.name).toBe('Personal Calendar');
      expect(sources[0]!.selected).toBe(1);

      // Toggle work calendar off
      const updated = p2.toggleCalendarSource('google', 'work@example.com', false);
      const work = updated.find(s => s.calendar_id === 'work@example.com');
      expect(work?.selected).toBe(0);
    });

    it('synchronizes events with pagination (pageToken / nextPageToken)', async () => {
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, expires_at, connected)
        VALUES('google', 'cid', 'ENC:token-123', ?, 1)
      `).run(new Date(Date.now() + 3600000).toISOString());

      let pageCount = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
        const urlStr = url.toString();
        if (urlStr.includes('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
          pageCount++;
          if (pageCount === 1) {
            return new Response(JSON.stringify({
              items: [
                {
                  id: 'evt-1',
                  summary: 'Architecture Planning',
                  start: { dateTime: '2026-11-21T14:00:00Z' },
                  end: { dateTime: '2026-11-21T15:00:00Z' },
                  status: 'confirmed'
                }
              ],
              nextPageToken: 'page-token-2'
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
          } else {
            return new Response(JSON.stringify({
              items: [
                {
                  id: 'evt-2',
                  summary: 'Product Demo',
                  start: { dateTime: '2026-11-21T16:00:00Z' },
                  end: { dateTime: '2026-11-21T17:00:00Z' },
                  status: 'confirmed'
                }
              ],
              nextSyncToken: 'delta-sync-token-999'
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
          }
        }
        return new Response('Not found', { status: 404 });
      });

      const res = await p2.syncCalendar('google');
      expect(res.synced).toBe(2);
      expect(pageCount).toBe(2);

      const events = storage!.raw.prepare('SELECT * FROM p2_calendar_events ORDER BY start_at').all() as CalendarEventItem[];
      expect(events.length).toBe(2);
      expect(events[0]!.title).toBe('Architecture Planning');
      expect(events[1]!.title).toBe('Product Demo');

      // Verify sync token stored for delta sync
      const conn = storage!.raw.prepare('SELECT sync_token FROM p2_calendar_connections WHERE provider=?').get('google') as { sync_token: string };
      expect(conn.sync_token).toBe('delta-sync-token-999');
    });

    it('recovers gracefully from 410 Gone when Google syncToken has expired', async () => {
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, expires_at, connected, sync_token)
        VALUES('google', 'cid', 'ENC:token-123', ?, 1, 'expired-sync-token')
      `).run(new Date(Date.now() + 3600000).toISOString());

      let callCount = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
        const urlStr = url.toString();
        if (urlStr.includes('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
          callCount++;
          if (callCount === 1) {
            // First call with expired syncToken returns 410 Gone
            return new Response('Sync token expired', { status: 410 });
          } else {
            // Fallback call with timeMin/timeMax
            return new Response(JSON.stringify({
              items: [
                {
                  id: 'evt-recovered',
                  summary: 'Sprint Retro',
                  start: { dateTime: '2026-11-22T10:00:00Z' },
                  end: { dateTime: '2026-11-22T11:00:00Z' },
                  status: 'confirmed'
                }
              ],
              nextSyncToken: 'fresh-sync-token'
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
          }
        }
        return new Response('Not found', { status: 404 });
      });

      const res = await p2.syncCalendar('google');
      expect(res.synced).toBe(1);
      expect(callCount).toBe(2);

      const events = storage!.raw.prepare('SELECT title FROM p2_calendar_events').all() as Array<{ title: string }>;
      expect(events[0]!.title).toBe('Sprint Retro');
    });

    it('deduplicates events by stable providerEventId on repeat syncs', async () => {
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, expires_at, connected)
        VALUES('microsoft', 'cid', 'ENC:token-123', ?, 1)
      `).run(new Date(Date.now() + 3600000).toISOString());

      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response(JSON.stringify({
          value: [
            {
              id: 'ms-event-1',
              subject: 'Initial Title',
              start: { dateTime: '2026-11-21T11:00:00Z', timeZone: 'UTC' },
              end: { dateTime: '2026-11-21T12:00:00Z', timeZone: 'UTC' },
              isAllDay: false,
              isCancelled: false
            }
          ]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });

      await p2.syncCalendar('microsoft');
      expect((storage!.raw.prepare('SELECT count(*) as count FROM p2_calendar_events').get() as any).count).toBe(1);

      // Repeat sync with updated title
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response(JSON.stringify({
          value: [
            {
              id: 'ms-event-1',
              subject: 'Updated Title',
              start: { dateTime: '2026-11-21T11:00:00Z', timeZone: 'UTC' },
              end: { dateTime: '2026-11-21T12:00:00Z', timeZone: 'UTC' },
              isAllDay: false,
              isCancelled: false
            }
          ]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });

      await p2.syncCalendar('microsoft');
      const events = storage!.raw.prepare('SELECT * FROM p2_calendar_events').all() as CalendarEventItem[];
      expect(events.length).toBe(1);
      expect(events[0]!.title).toBe('Updated Title');
    });
  });

  describe('Calendar Engine: Timezone, Recurrence, and Buffer Calculation', () => {
    it('correctly parses all-day events and sets allDay = 1', () => {
      const parsedGoogle = parseGoogleEvent({
        id: 'holiday-1',
        summary: 'Company Holiday',
        start: { date: '2026-12-25' },
        end: { date: '2026-12-26' }
      });
      expect(parsedGoogle).toBeDefined();
      expect(parsedGoogle?.allDay).toBe(true);
      expect(parsedGoogle?.startAt).toContain('2026-12-25T00:00:00');

      const parsedMs = parseMicrosoftEvent({
        id: 'holiday-2',
        subject: 'Offsite Day',
        start: { dateTime: '2026-12-25T00:00:00' },
        end: { dateTime: '2026-12-26T00:00:00' },
        isAllDay: true
      });
      expect(parsedMs).toBeDefined();
      expect(parsedMs?.allDay).toBe(true);
    });

    it('computes busy windows and merges adjacent/overlapping meetings with prep buffers', () => {
      const rangeStart = new Date('2026-11-21T09:00:00Z');
      const rangeEnd = new Date('2026-11-21T18:00:00Z');

      const mockEvents: CalendarEventItem[] = [
        {
          id: '1', provider: 'google', provider_event_id: '1', calendar_id: 'primary',
          title: 'Morning Meeting',
          start_at: '2026-11-21T10:00:00Z',
          end_at: '2026-11-21T11:00:00Z',
          all_day: 0, status: 'confirmed', is_focus_block: 0, task_id: null,
          prep_minutes: 10, cleanup_minutes: 5, updated_at: '2026-11-21T00:00:00Z'
        },
        {
          id: '2', provider: 'google', provider_event_id: '2', calendar_id: 'primary',
          title: 'Back-to-Back Sync',
          start_at: '2026-11-21T11:05:00Z',
          end_at: '2026-11-21T11:35:00Z',
          all_day: 0, status: 'confirmed', is_focus_block: 0, task_id: null,
          prep_minutes: 5, cleanup_minutes: 0, updated_at: '2026-11-21T00:00:00Z'
        }
      ];

      const busy = computeBusyWindows(mockEvents, rangeStart, rangeEnd, 10);
      // Because meeting 1 ends at 11:00 (+10 min buffer = 11:10) and meeting 2 starts at 11:05 (-10 min prep = 10:55),
      // they overlap in buffer time and are merged into a single busy block ending at 11:35 + 10 min cleanup buffer = 11:45!
      expect(busy.length).toBe(1);
      expect(busy[0]!.start.toISOString()).toBe('2026-11-21T09:50:00.000Z'); // 10 min prep before 10:00
      expect(busy[0]!.end.toISOString()).toBe('2026-11-21T11:45:00.000Z');
    });

    it('computes open available slots between busy windows', () => {
      const rangeStart = new Date('2026-11-21T09:00:00Z');
      const rangeEnd = new Date('2026-11-21T13:00:00Z');

      const busyWindows: BusyWindow[] = [
        {
          start: new Date('2026-11-21T10:00:00Z'),
          end: new Date('2026-11-21T11:00:00Z'),
          title: 'Meeting',
          isAllDay: false,
          providerEventId: 'p1'
        }
      ];

      const slots = computeAvailableSlots(busyWindows, rangeStart, rangeEnd, 30);
      expect(slots.length).toBe(2);
      expect(slots[0]!.durationMinutes).toBe(60); // 09:00 to 10:00
      expect(slots[1]!.durationMinutes).toBe(120); // 11:00 to 13:00
    });
  });

  describe('Preflight Meeting Collision Detection & Safe Focus Buffer', () => {
    it('detects upcoming meeting overlap taking into account prep buffer', () => {
      const now = new Date('2026-11-21T09:30:00Z');
      const events: CalendarEventItem[] = [
        {
          id: 'meet-1', provider: 'google', provider_event_id: 'm1', calendar_id: 'primary',
          title: 'Daily Standup',
          start_at: '2026-11-21T10:00:00Z',
          end_at: '2026-11-21T10:30:00Z',
          all_day: 0, status: 'confirmed', is_focus_block: 0, task_id: null,
          prep_minutes: 10, cleanup_minutes: 0, updated_at: '2026-11-21T00:00:00Z'
        }
      ];

      // Starting a 50-minute session at 09:30 would run until 10:20, colliding with standup (which needs prep by 09:50)
      const warning = checkMeetingOverlap(events, now, 50, 10);
      expect(warning.hasOverlap).toBe(true);
      expect(warning.conflictingMeeting?.title).toBe('Daily Standup');
      expect(warning.conflictingMeeting?.safeFocusMinutes).toBe(20); // 09:30 to 09:50 = 20 mins!
      expect(warning.message).toContain('Daily Standup');
    });

    it('reports no overlap if session finishes before meeting prep buffer', () => {
      const now = new Date('2026-11-21T09:00:00Z');
      const events: CalendarEventItem[] = [
        {
          id: 'meet-1', provider: 'google', provider_event_id: 'm1', calendar_id: 'primary',
          title: 'Client Review',
          start_at: '2026-11-21T11:00:00Z',
          end_at: '2026-11-21T12:00:00Z',
          all_day: 0, status: 'confirmed', is_focus_block: 0, task_id: null,
          prep_minutes: 15, cleanup_minutes: 0, updated_at: '2026-11-21T00:00:00Z'
        }
      ];

      // 50-minute session from 09:00 ends at 09:50, well before 10:45 (11:00 - 15m buffer)
      const warning = checkMeetingOverlap(events, now, 50, 15);
      expect(warning.hasOverlap).toBe(false);
      expect(warning.conflictingMeeting).toBeUndefined();
    });

    it('generates intelligent focus block suggestions aligned with working hours and open tasks', () => {
      const fromDate = new Date('2026-11-23T08:00:00Z'); // Monday
      const events: CalendarEventItem[] = [
        {
          id: 'meet-1', provider: 'google', provider_event_id: 'm1', calendar_id: 'primary',
          title: 'Team Sync',
          start_at: '2026-11-23T10:00:00Z',
          end_at: '2026-11-23T11:00:00Z',
          all_day: 0, status: 'confirmed', is_focus_block: 0, task_id: null,
          prep_minutes: 10, cleanup_minutes: 0, updated_at: '2026-11-23T00:00:00Z'
        }
      ];
      const tasks = [
        { id: 't1', title: 'Implement Auth0 SSO', priority: 'high' as const, status: 'todo' as const, created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-20T00:00:00Z' }
      ];

      const suggestions = generateFocusSuggestions({
        events,
        tasks: tasks as any,
        workingDays: [1, 2, 3, 4, 5],
        workStartTime: '09:00',
        workEndTime: '17:00',
        defaultFocusMinutes: 50,
        bufferMinutes: 10,
        daysAhead: 1,
        fromDate
      });

      expect(suggestions.length).toBeGreaterThan(0);
      expect(suggestions[0]!.durationMinutes).toBe(50);
      expect(suggestions[0]!.suggestedTaskId).toBe('t1');
      expect(suggestions[0]!.reason).toContain('Implement Auth0 SSO');
    });
  });

  describe('Focus Block Scheduling, Deletion, and Task Integration', () => {
    beforeEach(() => {
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_connections(provider, client_id, encrypted_access_token, expires_at, connected)
        VALUES('google', 'cid', 'ENC:token-123', ?, 1)
      `).run(new Date(Date.now() + 3600000).toISOString());
    });

    it('rejects focus block creation if it collides with a scheduled meeting', async () => {
      const meetingStart = new Date(Date.now() + 1800000); // in 30 mins
      const meetingEnd = new Date(meetingStart.getTime() + 1800000);
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_events(id, provider, provider_event_id, title, start_at, end_at, status, updated_at)
        VALUES('google:conflict', 'google', 'conflict', 'Sprint Review', ?, ?, 'confirmed', '2026-11-21T00:00:00Z')
      `).run(meetingStart.toISOString(), meetingEnd.toISOString());

      // Attempt to schedule a 50-minute block starting in 10 minutes (which would overlap)
      const blockStart = new Date(Date.now() + 600000);
      await expect(p2.createFocusBlock('google', blockStart.toISOString(), 50, 'My Focus Session', null, 10))
        .rejects.toThrow(/overlaps upcoming meeting/i);
    });

    it('creates focus block on provider calendar, saves locally, and links task', async () => {
      // Create a task
      const taskId = 'task-focus-999';
      storage!.raw.prepare(`
        INSERT INTO tasks(id, title, priority, status, created_at, updated_at)
        VALUES(?, 'Write Documentation', 'high', 'todo', ?, ?)
      `).run(taskId, new Date().toISOString(), new Date().toISOString());

      const blockStart = new Date(Date.now() + 7200000); // 2 hours in future

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
        const urlStr = url.toString();
        if (urlStr === 'https://www.googleapis.com/calendar/v3/calendars/primary/events') {
          return new Response(JSON.stringify({
            id: 'remote-focus-event-id'
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Not found', { status: 404 });
      });

      const result = await p2.createFocusBlock('google', blockStart.toISOString(), 50, 'Documentation Block', taskId, 10);
      expect(result.id).toBe('google:remote-focus-event-id');

      // Verify in local database
      const row = storage!.raw.prepare('SELECT * FROM p2_calendar_events WHERE id=?').get('google:remote-focus-event-id') as CalendarEventItem;
      expect(row).toBeDefined();
      expect(row.is_focus_block).toBe(1);
      expect(row.task_id).toBe(taskId);
      expect(row.title).toBe('Documentation Block');

      // Verify task due_at updated
      const updatedTask = storage!.raw.prepare('SELECT due_at FROM tasks WHERE id=?').get(taskId) as { due_at: string };
      expect(updatedTask.due_at).toBe(blockStart.toISOString());
    });

    it('deletes focus block from remote provider and local database', async () => {
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_events(id, provider, provider_event_id, title, start_at, end_at, is_focus_block, status, updated_at)
        VALUES('google:to-delete', 'google', 'to-delete', 'Old Focus Block', '2026-11-21T10:00:00Z', '2026-11-21T11:00:00Z', 1, 'confirmed', '2026-11-21T00:00:00Z')
      `).run();

      let deleteRequested = false;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'DELETE') {
          deleteRequested = true;
          return new Response('', { status: 204 });
        }
        return new Response('Not found', { status: 404 });
      });

      await p2.deleteCalendarFocusBlock('google', 'to-delete');
      expect(deleteRequested).toBe(true);

      const remaining = storage!.raw.prepare('SELECT * FROM p2_calendar_events WHERE id=?').get('google:to-delete');
      expect(remaining).toBeUndefined();
    });

    it('imports calendar events as CaughtYouSlacking tasks', () => {
      const evtId = 'google:workshop-123';
      storage!.raw.prepare(`
        INSERT INTO p2_calendar_events(id, provider, provider_event_id, title, start_at, end_at, status, updated_at)
        VALUES(?, 'google', 'workshop-123', 'API Design Workshop', '2026-11-22T14:00:00Z', '2026-11-22T15:30:00Z', 'confirmed', '2026-11-21T00:00:00Z')
      `).run(evtId);

      const tasks = p2.importTasksFromCalendar([evtId]);
      expect(tasks.length).toBe(1);
      expect(tasks[0]!.title).toBe('API Design Workshop');
      expect(tasks[0]!.estimatedMinutes).toBe(90); // 1.5 hours
      expect(tasks[0]!.status).toBe('todo');

      // Event is now linked to the newly created task
      const updatedEvt = storage!.raw.prepare('SELECT task_id FROM p2_calendar_events WHERE id=?').get(evtId) as { task_id: string };
      expect(updatedEvt.task_id).toBe(tasks[0]!.id);
    });

    it('detects two-way synchronization drift between task and calendar event', () => {
      const taskId = 'task-drift-1';
      const eventId = 'google:event-drift-1';

      // Task is due at 14:00, but calendar event was rescheduled to 15:00
      storage!.raw.prepare(`
        INSERT INTO tasks(id, title, due_at, status, created_at, updated_at)
        VALUES(?, 'Draft Project Proposal', '2026-11-21T14:00:00Z', 'todo', '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z')
      `).run(taskId);

      storage!.raw.prepare(`
        INSERT INTO p2_calendar_events(id, provider, provider_event_id, title, start_at, end_at, task_id, status, updated_at)
        VALUES(?, 'google', 'event-drift-1', 'Draft Project Proposal', '2026-11-21T15:00:00Z', '2026-11-21T16:00:00Z', ?, 'confirmed', '2026-11-21T00:00:00Z')
      `).run(eventId, taskId);

      const preview = p2.getTaskCalendarSyncPreview();
      expect(preview.length).toBe(1);
      expect(preview[0]!.hasTimeDrift).toBe(true);
      expect(preview[0]!.driftMinutes).toBe(60);
      expect(preview[0]!.eventTitle).toBe('Draft Project Proposal');
    });
  });
});
