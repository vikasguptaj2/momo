import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import http from 'node:http';
import { Storage } from '../database/storage.js';
import { SettingsService } from './settings.js';
import { P2Service } from './p2.js';
import { BrowserBridgeService } from './browser_bridge.js';

describe('P2.21 Browser Awareness & Local Loopback Bridge', () => {
  let storage: Storage | undefined;
  let p2: P2Service;
  let settings: SettingsService;
  let bridge: BrowserBridgeService;
  const vault = { encrypt: (s: string) => s, decrypt: (s: string) => s };
  let testPort = 47839;
  let nextTestPort = 47839;

  beforeEach(async () => {
    testPort = nextTestPort++;
    storage = new Storage(':memory:');
    settings = new SettingsService(storage);
    // Explicitly set tracking to true for tests that require event recording
    settings.update({ trackingEnabled: true });
    p2 = new P2Service(storage.raw, vault);
    bridge = new BrowserBridgeService(p2, settings, undefined, testPort);
    await bridge.start();
  });

  afterEach(async () => {
    if (bridge) {
      await bridge.stop();
    }
    storage?.close();
    storage = undefined;
  });

  describe('Bridge Security & Loopback Isolation', () => {
    it('binds strictly to loopback and returns valid bridge status', () => {
      const status = bridge.getStatus();
      expect(status.bound).toBe(true);
      expect(status.port).toBe(testPort);
      expect(status.host).toBe('127.0.0.1');
      expect(status.paired).toBe(true);
      expect(status.trackingEnabled).toBe(true);
      expect(status.portConflict).toBe(false);
    });

    it('rejects requests with malicious Host headers to prevent DNS rebinding', async () => {
      const token = p2.getPairingToken();
      const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port: testPort,
          path: '/api/rules',
          method: 'GET',
          headers: {
            host: 'evil-attacker-website.com',
            Authorization: `Bearer ${token}`
          }
        }, res => {
          let body = '';
          res.on('data', chunk => { body += chunk; });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        });
        req.on('error', reject);
        req.end();
      });

      expect(result.status).toBe(400);
      expect(result.body).toContain('Invalid Host header');
    });

    it('rejects cross-origin requests from arbitrary web pages (CORS origin defense)', async () => {
      const token = p2.getPairingToken();
      const res = await fetch(`http://127.0.0.1:${testPort}/api/rules`, {
        headers: {
          Origin: 'https://malicious-website.com',
          Authorization: `Bearer ${token}`
        }
      });

      expect(res.status).toBe(403);
      const data = await res.json() as { error: string };
      expect(data.error).toContain('Origin not allowed');
    });

    it('allows extension origins with proper CORS headers', async () => {
      const token = p2.getPairingToken();
      const extensionOrigin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
      const res = await fetch(`http://127.0.0.1:${testPort}/api/rules`, {
        headers: {
          Origin: extensionOrigin,
          Authorization: `Bearer ${token}`
        }
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(extensionOrigin);
    });

    it('rejects requests without or with invalid pairing token via timing-safe check', async () => {
      // Missing token
      const res1 = await fetch(`http://127.0.0.1:${testPort}/api/rules`);
      expect(res1.status).toBe(401);

      // Invalid token
      const res2 = await fetch(`http://127.0.0.1:${testPort}/api/rules`, {
        headers: { Authorization: 'Bearer totally-invalid-token-12345' }
      });
      expect(res2.status).toBe(401);
    });

    it('rejects oversized payloads (> 64 KB) with 413 Payload Too Large', async () => {
      const token = p2.getPairingToken();
      const hugeData = 'x'.repeat(70 * 1024); // 70 KB payload

      const res = await fetch(`http://127.0.0.1:${testPort}/api/browser-event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ domain: 'example.com', durationSeconds: 60, extra: hugeData })
      });

      expect(res.status).toBe(413);
      const data = await res.json() as { error: string };
      expect(data.error).toContain('limit');
    });

    it('limits chunked UTF-8 JSON by encoded bytes and closes oversized requests', async () => {
      const token = p2.getPairingToken();
      const body = JSON.stringify({
        domain: 'example.com',
        durationSeconds: 60,
        extra: '😀'.repeat(17_000)
      });
      expect(body.length).toBeLessThan(65_536);
      expect(Buffer.byteLength(body, 'utf8')).toBeGreaterThan(65_536);

      const result = await new Promise<{ status: number; connection: string | undefined; body: string }>((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port: testPort,
          path: '/api/browser-event',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Transfer-Encoding': 'chunked',
            Authorization: `Bearer ${token}`
          }
        }, res => {
          let responseBody = '';
          res.setEncoding('utf8');
          res.on('data', chunk => { responseBody += chunk; });
          res.on('end', () => resolve({
            status: res.statusCode ?? 0,
            connection: res.headers.connection,
            body: responseBody
          }));
        });
        req.on('error', reject);
        req.end(body);
      });

      expect(result.status).toBe(413);
      expect(result.connection).toBe('close');
      expect(result.body).toContain('limit');
    });

    it('gracefully detects and reports port conflict without crashing', async () => {
      // Start another bridge on the same port while current is running
      const conflictBridge = new BrowserBridgeService(p2, settings, undefined, testPort);
      await conflictBridge.start();

      const status = conflictBridge.getStatus();
      expect(status.bound).toBe(false);
      expect(status.portConflict).toBe(true);
      expect(status.lastError).toContain('in use');

      await conflictBridge.stop();
    });
  });

  describe('Pairing Management & Token Revocation', () => {
    it('rotates pairing token and immediately invalidates previous token', async () => {
      const oldToken = p2.getPairingToken();

      // Old token works
      const res1 = await fetch(`http://127.0.0.1:${testPort}/api/rules`, {
        headers: { Authorization: `Bearer ${oldToken}` }
      });
      expect(res1.status).toBe(200);

      // Rotate token
      const newToken = p2.rotatePairingToken();
      expect(newToken).not.toBe(oldToken);

      // Old token is immediately rejected
      const res2 = await fetch(`http://127.0.0.1:${testPort}/api/rules`, {
        headers: { Authorization: `Bearer ${oldToken}` }
      });
      expect(res2.status).toBe(401);

      // New token works
      const res3 = await fetch(`http://127.0.0.1:${testPort}/api/rules`, {
        headers: { Authorization: `Bearer ${newToken}` }
      });
      expect(res3.status).toBe(200);
    });

    it('unpairs browser via API endpoint and rotates token', async () => {
      const token = p2.getPairingToken();

      const unpairRes = await fetch(`http://127.0.0.1:${testPort}/api/unpair`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });

      expect(unpairRes.status).toBe(200);
      const data = await unpairRes.json() as { success: boolean; newToken: string };
      expect(data.success).toBe(true);
      expect(data.newToken).toBeDefined();

      // Prior token is rejected now
      const testRes = await fetch(`http://127.0.0.1:${testPort}/api/rules`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(testRes.status).toBe(401);
    });
  });

  describe('Privacy Invariants & Desktop Tracking Default OFF', () => {
    it('discards incoming events when desktop tracking is disabled', async () => {
      // Disable tracking in settings
      settings.update({ trackingEnabled: false });

      const token = p2.getPairingToken();
      const res = await fetch(`http://127.0.0.1:${testPort}/api/browser-event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          domain: 'youtube.com',
          durationSeconds: 120,
          startedAt: new Date().toISOString()
        })
      });

      expect(res.status).toBe(200);
      const data = await res.json() as { accepted: boolean; reason: string };
      expect(data.accepted).toBe(false);
      expect(data.reason).toContain('disabled');

      // Verify database contains zero browser events
      const state = p2.getState();
      expect(state.browserEvents.length).toBe(0);
    });

    it('only accepts domain and duration; strips/ignores any extra fields', async () => {
      const token = p2.getPairingToken();
      const started = new Date().toISOString();

      const res = await fetch(`http://127.0.0.1:${testPort}/api/browser-event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          domain: 'Sub.Example.COM', // should normalize to lowercase
          durationSeconds: 45,
          startedAt: started,
          browserName: 'chrome',
          browserProfileId: 'prof_test_123'
        })
      });

      expect(res.status).toBe(202);
      const result = await res.json() as { id: string; domain: string; category: string };
      expect(result.domain).toBe('sub.example.com');

      const state = p2.getState();
      expect(state.browserEvents.length).toBe(1);
      const event = state.browserEvents[0] as Record<string, unknown>;
      expect(event.domain).toBe('sub.example.com');
      expect(event.browser).toBe('chrome');
    });
  });

  describe('Durable Offline Queue & Deduplication', () => {
    it('processes batch offline events from /api/browser-events', async () => {
      const token = p2.getPairingToken();
      const now = Date.now();

      const events = [
        {
          domain: 'docs.google.com',
          durationSeconds: 180,
          startedAt: new Date(now - 400000).toISOString(),
          idempotencyKey: `docs.google.com:${now - 400000}:180:a`
        },
        {
          domain: 'github.com',
          durationSeconds: 240,
          startedAt: new Date(now - 200000).toISOString(),
          idempotencyKey: `github.com:${now - 200000}:240:b`
        }
      ];

      const res = await fetch(`http://127.0.0.1:${testPort}/api/browser-events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          events,
          browserName: 'edge',
          browserProfileId: 'prof_edge_001'
        })
      });

      expect(res.status).toBe(200);
      const data = await res.json() as { processed: number; accepted: number; duplicates: number };
      expect(data.processed).toBe(2);
      expect(data.accepted).toBe(2);
      expect(data.duplicates).toBe(0);

      const status = bridge.getStatus();
      expect(status.lastBrowser).toBe('edge');
      expect(status.totalEventsToday).toBe(2);
    });

    it('deduplicates events with identical idempotencyKey preventing replay duration inflation', async () => {
      const token = p2.getPairingToken();
      const key = `youtube.com:fixed_timestamp:60:unique_rand`;

      const singleEvent = {
        domain: 'youtube.com',
        durationSeconds: 60,
        startedAt: new Date().toISOString(),
        idempotencyKey: key
      };

      // First delivery
      const res1 = await fetch(`http://127.0.0.1:${testPort}/api/browser-event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(singleEvent)
      });
      expect(res1.status).toBe(202);
      const data1 = await res1.json() as { duplicate?: boolean };
      expect(data1.duplicate).toBe(false);

      // Replay of same event (e.g. after network drop / reconnect)
      const res2 = await fetch(`http://127.0.0.1:${testPort}/api/browser-event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(singleEvent)
      });
      expect(res2.status).toBe(202);
      const data2 = await res2.json() as { duplicate?: boolean };
      expect(data2.duplicate).toBe(true);

      // Verify only 1 event is recorded in database
      const state = p2.getState();
      expect(state.browserEvents.length).toBe(1);
    });
  });

  describe('Website Rules, Exceptions & Declarative Net Request Sync', () => {
    it('classifies websites and generates rules with workspace scoping', () => {
      p2.saveWebsiteRule({
        domain: 'reddit.com',
        category: 'distracting',
        action: 'block',
        workspaceId: null
      });

      p2.saveWebsiteRule({
        domain: 'github.com',
        category: 'productive',
        action: 'track',
        workspaceId: null
      });

      const rulesData = p2.getBrowserRules();
      expect(rulesData.rules.some(r => r.domain === 'reddit.com' && r.action === 'block')).toBe(true);
      expect(rulesData.rules.some(r => r.domain === 'github.com' && r.category === 'productive')).toBe(true);
    });

    it('creates temporary exceptions that override block rules and expire properly', async () => {
      const token = p2.getPairingToken();

      // Configure reddit.com as blocked
      p2.saveWebsiteRule({
        domain: 'reddit.com',
        category: 'distracting',
        action: 'block'
      });

      // Enable a blocking protection profile
      const profile = p2.saveProtectionProfile({
        name: 'Deep Focus',
        mode: 'block-websites',
        enabled: true
      }) as { id: string };
      p2.setProtectionEnabled(profile.id, true);
      storage!.raw.prepare("INSERT INTO focus_sessions(id,task_title,started_at,planned_minutes,status) VALUES('exception-focus','Focused work',?,25,'running')")
        .run(new Date().toISOString());

      // Before exception: reddit.com is in blockedDomains
      let rules = p2.getBrowserRules();
      expect(rules.blockedDomains).toContain('reddit.com');
      expect(rules.allowedDomains).not.toContain('reddit.com');

      // Create 15-minute temporary exception via HTTP endpoint
      const res = await fetch(`http://127.0.0.1:${testPort}/api/exceptions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ domain: 'reddit.com', minutes: 15 })
      });
      expect(res.status).toBe(200);

      // After exception: reddit.com moves to allowedDomains and appears in exceptions
      rules = p2.getBrowserRules();
      expect(rules.blockedDomains).not.toContain('reddit.com');
      expect(rules.allowedDomains).toContain('reddit.com');
      expect(rules.exceptions.some(e => e.domain === 'reddit.com')).toBe(true);
    });
  });

  describe('Browser Analytics Aggregation', () => {
    it('aggregates daily and weekly domain usage by category and browser', () => {
      const now = new Date().toISOString();

      p2.recordBrowserEvent({
        domain: 'stackoverflow.com',
        durationSeconds: 300,
        startedAt: now,
        browserName: 'chrome'
      });

      p2.recordBrowserEvent({
        domain: 'github.com',
        durationSeconds: 600,
        startedAt: now,
        browserName: 'edge'
      });

      const analytics = p2.getAnalytics(7);
      const websites = analytics.websites as Array<{ domain: string; category: string; seconds: number }>;
      expect(websites.length).toBeGreaterThanOrEqual(2);
      expect(websites.some(w => w.domain === 'stackoverflow.com' && w.seconds === 300)).toBe(true);
      expect(websites.some(w => w.domain === 'github.com' && w.seconds === 600)).toBe(true);
    });
  });
});
