import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import type { P2Service } from './p2.js';
import type { SettingsService } from './settings.js';
import type { BrowserBridgeStatus } from '../../shared/types.js';
import {
  browserEventSchema,
  browserEventBatchSchema,
  websiteExceptionInputSchema,
  protectionOverrideInputSchema,
  protectionPauseInputSchema
} from '../../shared/validation.js';

const MAX_PAYLOAD_BYTES = 65536; // 64 KB limit
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 120;

function safeCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export class BrowserBridgeService {
  private server: Server | null = null;
  private readonly ruleStreams = new Map<ServerResponse, NodeJS.Timeout>();
  private lastRulePayload = '';
  private isBound = false;
  private portConflict = false;
  private lastError: string | null = null;
  private lastReceivedAt: string | null = null;
  private lastBrowser: string | null = null;
  private totalEventsToday = 0;
  private rateLimitMap = new Map<string, { count: number; windowStart: number }>();

  constructor(
    private p2: P2Service,
    private settings: SettingsService,
    private onBroadcast?: (channel: string, payload?: unknown) => void,
    private port = 47831
  ) {}

  start(): Promise<boolean> {
    return new Promise(resolve => {
      this.server = createServer(async (req, res) => {
        try {
          await this.handleRequest(req, res);
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : 'Internal server error';
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: errorMsg }));
          }
        }
      });

      this.server.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          this.portConflict = true;
          this.isBound = false;
          this.lastError = `Port ${this.port} is already in use by another application.`;
          console.warn(`[BrowserBridge] Port conflict: ${this.lastError}`);
          resolve(false);
        } else {
          this.lastError = err.message;
          this.isBound = false;
          console.warn(`[BrowserBridge] Server error:`, err);
          resolve(false);
        }
      });

      // Bind strictly to loopback (127.0.0.1)
      this.server.listen(this.port, '127.0.0.1', () => {
        this.isBound = true;
        this.portConflict = false;
        this.lastError = null;
        console.info(`[BrowserBridge] Secure loopback bridge active on 127.0.0.1:${this.port}`);
        resolve(true);
      });
    });
  }

  stop(): Promise<void> {
    return new Promise(resolve => {
      for (const [response, heartbeat] of this.ruleStreams) {
        clearInterval(heartbeat);
        response.end();
      }
      this.ruleStreams.clear();
      if (this.server) {
        this.server.close(() => {
          this.isBound = false;
          this.server = null;
          resolve();
        });
      } else {
        resolve();
      }
    });
  }

  notifyRulesChanged(): void {
    try {
      const payload = JSON.stringify(this.p2.getBrowserRules());
      if (payload === this.lastRulePayload) return;
      this.lastRulePayload = payload;
      for (const [response] of this.ruleStreams) {
        if (response.destroyed || response.writableEnded) {
          const heartbeat = this.ruleStreams.get(response);
          if (heartbeat) clearInterval(heartbeat);
          this.ruleStreams.delete(response);
          continue;
        }
        try { response.write(`data: ${payload}\n\n`); } catch { /* connection close event removes the stream */ }
      }
    } catch (error) {
      console.warn('[BrowserBridge] Could not refresh streamed protection rules:', error);
    }
  }

  getStatus(): BrowserBridgeStatus {
    let token = '';
    try {
      token = this.p2.getPairingToken();
    } catch {}

    const tokenPreview = token.length >= 8
      ? `${token.slice(0, 4)}...${token.slice(-4)}`
      : (token ? 'configured' : 'none');

    return {
      bound: this.isBound,
      port: this.port,
      host: '127.0.0.1',
      paired: Boolean(token),
      tokenPreview,
      trackingEnabled: this.settings.get().trackingEnabled,
      lastReceivedAt: this.lastReceivedAt,
      lastBrowser: this.lastBrowser,
      totalEventsToday: this.totalEventsToday,
      portConflict: this.portConflict,
      lastError: this.lastError
    };
  }

  // Exposed for unit testing the request pipeline directly
  async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // 1. Host header validation (DNS Rebinding Defense)
    const hostHeader = (req.headers.host || '').toLowerCase();
    const allowedHosts = [
      `127.0.0.1:${this.port}`,
      `localhost:${this.port}`,
      '127.0.0.1',
      'localhost'
    ];
    if (hostHeader && !allowedHosts.includes(hostHeader)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid Host header. Cross-domain rebinding rejected.' }));
      return;
    }

    // 2. Restrictive CORS: validate Origin header
    const origin = req.headers.origin;
    let isAllowedOrigin = false;
    if (!origin) {
      // Direct same-machine non-browser calls (e.g. testing, curl)
      isAllowedOrigin = true;
    } else {
      const lowerOrigin = origin.toLowerCase();
      // Allow official extension origins only
      if (
        lowerOrigin.startsWith('chrome-extension://') ||
        lowerOrigin.startsWith('moz-extension://') ||
        lowerOrigin.startsWith('edge-extension://') ||
        lowerOrigin === `http://127.0.0.1:${this.port}` ||
        lowerOrigin === `http://localhost:${this.port}`
      ) {
        isAllowedOrigin = true;
      }
    }

    if (!isAllowedOrigin && origin) {
      // Reject cross-origin web requests from external websites
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Origin not allowed. Cross-origin access from web pages is prohibited.' }));
      return;
    }

    // Set restrictive security headers
    if (origin && isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Browser-Id');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // 3. Rate limiting per client IP
    const clientIp = req.socket.remoteAddress || '127.0.0.1';
    if (!this.checkRateLimit(clientIp)) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': '5'
      });
      res.end(JSON.stringify({ error: 'Rate limit exceeded. Please back off.' }));
      return;
    }

    const url = new URL(req.url ?? '/', `http://127.0.0.1:${this.port}`);

    // Public OAuth callback endpoints (no bearer token needed from external browser redirect)
    if (req.method === 'GET' && (url.pathname === '/oauth/google' || url.pathname === '/oauth/microsoft')) {
      const provider = url.pathname.endsWith('google') ? 'google' : 'microsoft';
      try {
        await this.p2.handleOAuthCallback(provider, url.toString());
        void this.p2.syncCalendar(provider).catch(e => console.warn('[BrowserBridge] Initial calendar sync warning:', e));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><body style="font:16px Segoe UI;padding:40px;background:#111329;color:#fff"><h2>Calendar connected</h2><p>You can close this tab and return to CaughtYouSlacking.</p></body></html>');
        this.onBroadcast?.('dashboard:updated');
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(error instanceof Error ? error.message : 'Calendar authorization failed.');
      }
      return;
    }

    // 4. Authentication Check for all API endpoints
    const authHeader = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    let currentToken = '';
    try {
      currentToken = this.p2.getPairingToken();
    } catch {}

    if (!currentToken || !safeCompare(authHeader, currentToken)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Pairing token is invalid or missing.' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/rules/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      const payload = JSON.stringify(this.p2.getBrowserRules());
      this.lastRulePayload = payload;
      res.write(`data: ${payload}\n\n`);
      const heartbeat = setInterval(() => {
        if (!res.destroyed && !res.writableEnded) res.write(': keepalive\n\n');
      }, 15000);
      heartbeat.unref();
      this.ruleStreams.set(res, heartbeat);
      res.on('close', () => {
        const activeHeartbeat = this.ruleStreams.get(res);
        if (activeHeartbeat) clearInterval(activeHeartbeat);
        this.ruleStreams.delete(res);
      });
      return;
    }

    // 5. Route: GET /api/status or /health
    if (req.method === 'GET' && (url.pathname === '/api/status' || url.pathname === '/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        version: '0.3.0',
        trackingEnabled: this.settings.get().trackingEnabled
      }));
      return;
    }

    // 6. Route: GET /api/rules
    if (req.method === 'GET' && url.pathname === '/api/rules') {
      const rulesData = this.p2.getBrowserRules();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ...rulesData,
        trackingEnabled: this.settings.get().trackingEnabled
      }));
      return;
    }

    // 7. Route: POST /api/browser-event
    if (req.method === 'POST' && url.pathname === '/api/browser-event') {
      const body = await this.readJsonBody(req, res);
      if (body === null) return; // Error already written

      try {
        const parsed = browserEventSchema.parse(body);

        // Fail-safe check: Desktop tracking must be enabled
        if (!this.settings.get().trackingEnabled) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            accepted: false,
            reason: 'Desktop activity tracking is currently disabled in CaughtYouSlacking settings.'
          }));
          return;
        }

        const result = this.p2.recordBrowserEvent(parsed);
        this.lastReceivedAt = new Date().toISOString();
        if (parsed.browserName) this.lastBrowser = parsed.browserName;
        this.totalEventsToday++;

        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
        this.onBroadcast?.('dashboard:updated');
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Invalid event schema.' }));
      }
      return;
    }

    // 8. Route: POST /api/browser-events (Durable offline batch ingestion)
    if (req.method === 'POST' && url.pathname === '/api/browser-events') {
      const body = await this.readJsonBody(req, res);
      if (body === null) return;

      try {
        const parsed = browserEventBatchSchema.parse(body);

        if (!this.settings.get().trackingEnabled) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            processed: 0,
            accepted: 0,
            duplicates: 0,
            reason: 'Desktop activity tracking is disabled.'
          }));
          return;
        }

        const batchResult = this.p2.recordBrowserEventsBatch(parsed.events);
        this.lastReceivedAt = new Date().toISOString();
        if (parsed.browserName) this.lastBrowser = parsed.browserName;
        this.totalEventsToday += batchResult.accepted;

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(batchResult));
        this.onBroadcast?.('dashboard:updated');
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Invalid batch event schema.' }));
      }
      return;
    }

    // 9. Route: POST /api/exceptions (Temporary unblock from block page / extension)
    if (req.method === 'POST' && url.pathname === '/api/exceptions') {
      const body = await this.readJsonBody(req, res);
      if (body === null) return;

      try {
        const parsed = websiteExceptionInputSchema.parse(body);
        const reason = (body as Record<string, unknown>)?.reason ? String((body as Record<string, unknown>).reason) : 'Temporary exception';
        const result = this.p2.saveWebsiteException(parsed.domain, parsed.minutes, reason);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, ...result }));
        this.onBroadcast?.('dashboard:updated');
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Invalid exception input.' }));
      }
      return;
    }

    // 10. Route: GET /api/protection-state (Live focus protection state and DNR rules)
    if (req.method === 'GET' && url.pathname === '/api/protection-state') {
      const state = this.p2.getProtectionState();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(state));
      return;
    }

    // 11. Route: POST /api/protection/override (Emergency or break override)
    if (req.method === 'POST' && url.pathname === '/api/protection/override') {
      const body = await this.readJsonBody(req, res);
      if (body === null) return;

      try {
        const parsed = protectionOverrideInputSchema.parse(body);
        const result = await this.p2.requestEmergencyOverride(parsed.reason, parsed.acknowledged, parsed.minutes);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, ...result }));
        this.onBroadcast?.('dashboard:updated');
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Invalid override input.' }));
      }
      return;
    }

    // 12. Route: POST /api/protection/pause (Pause focus protection)
    if (req.method === 'POST' && url.pathname === '/api/protection/pause') {
      const body = await this.readJsonBody(req, res);
      if (body === null) return;

      try {
        const parsed = protectionPauseInputSchema.parse(body);
        const result = this.p2.pauseProtection(parsed.minutes, parsed.reason);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, ...result }));
        this.onBroadcast?.('dashboard:updated');
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Invalid pause input.' }));
      }
      return;
    }

    // 13. Route: POST /api/protection/resume (Resume focus protection)
    if (req.method === 'POST' && url.pathname === '/api/protection/resume') {
      const result = this.p2.resumeProtection();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, ...result }));
      this.onBroadcast?.('dashboard:updated');
      return;
    }

    // 14. Route: POST /api/unpair (Forget and revoke pairing)
    if (req.method === 'POST' && url.pathname === '/api/unpair') {
      const result = this.p2.unpairBrowser();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
      this.onBroadcast?.('dashboard:updated');
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Endpoint not found.' }));
  }

  private checkRateLimit(clientIp: string): boolean {
    const now = Date.now();
    const entry = this.rateLimitMap.get(clientIp);

    if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
      this.rateLimitMap.set(clientIp, { count: 1, windowStart: now });
      return true;
    }

    entry.count++;
    if (entry.count > MAX_REQUESTS_PER_WINDOW) {
      return false;
    }
    return true;
  }

  private async readJsonBody(req: IncomingMessage, res: ServerResponse): Promise<unknown | null> {
    return new Promise(resolve => {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let oversized = Number(req.headers['content-length']) > MAX_PAYLOAD_BYTES;
      let oversizedDrainTimer: ReturnType<typeof setTimeout> | undefined;

      const boundOversizedDrain = () => {
        oversizedDrainTimer ??= setTimeout(() => req.destroy(), 5_000);
      };

      const reply = (status: number, error: string, closeConnection = false) => {
        if (closeConnection) res.shouldKeepAlive = false;
        res.writeHead(status, {
          'Content-Type': 'application/json',
          ...(closeConnection ? { Connection: 'close' } : {})
        });
        res.end(JSON.stringify({ error }));
      };

      if (oversized) {
        // Drain the declared body before sending the response; this avoids resetting
        // clients that are still writing. The deadline bounds oversized uploads.
        boundOversizedDrain();
      }

      req.on('data', (chunk: Buffer | string) => {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += data.byteLength;
        if (totalBytes > MAX_PAYLOAD_BYTES && !oversized) {
          oversized = true;
          chunks.length = 0;
          boundOversizedDrain();
        }
        if (!oversized) chunks.push(data);
      });

      req.once('end', () => {
        if (oversizedDrainTimer) clearTimeout(oversizedDrainTimer);
        if (oversized) {
          reply(413, 'Payload size exceeds the 64 KB limit.', true);
          resolve(null);
          return;
        }

        try {
          resolve(JSON.parse(Buffer.concat(chunks, totalBytes).toString('utf8')));
        } catch {
          reply(400, 'Malformed JSON payload.');
          resolve(null);
        }
      });

      req.once('error', () => {
        if (oversizedDrainTimer) clearTimeout(oversizedDrainTimer);
        if (!res.headersSent && !res.destroyed) reply(400, 'Request body could not be read.');
        resolve(null);
      });
    });
  }
}
