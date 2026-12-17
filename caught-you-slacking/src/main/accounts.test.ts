import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccountService, publicConfig, replicaId } from './accounts.js';

const config = { url: 'https://example.supabase.co', key: 'sb_publishable_test_public_value' };
const first = { id: '07371763-5087-4eed-99e5-aa13debd78eb', email: 'first@example.org', email_confirmed_at: '2026-12-17T04:00:00Z' };
const second = { ...first, id: '07371763-5087-4eed-99e5-aa13debd78ea', email: 'second@example.org' };
const login = { action: 'signIn', email: first.email, password: 'do-not-persist' };
const tokens = (user = first, expires = 3600) => ({
  access_token: 'access-token-fixture', refresh_token: 'refresh-token-fixture', expires_in: expires, user
});
const ready = { mailer_autoconfirm: false };
const os = {
  isEncryptionAvailable: () => true,
  encryptString: vi.fn((value: string) => Buffer.from(value, 'utf8').reverse()),
  decryptString: vi.fn((bytes: Buffer) => Buffer.from(bytes).reverse().toString('utf8'))
};

describe('verified account lifecycle', () => {
  let root: string;
  const send = vi.fn<typeof fetch>();
  const restart = vi.fn();
  const start = (legacy = false, project = config) => new AccountService(root, project, os, legacy, restart, send);
  const queue = (...values: unknown[]) => values.forEach(value => send.mockResolvedValueOnce(Response.json(value)));
  const unlock = async (expires = 3600) => {
    queue(ready, tokens(first, expires), first);
    expect((await start().handle(login)).mode).toBe('switching');
    return start();
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'cys-accounts-'));
    vi.clearAllMocks();
    send.mockReset();
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('never enables arbitrary endpoints or privileged keys', () => {
    expect(publicConfig(config.url, config.key)).toEqual(config);
    for (const bad of ['http://example.supabase.co', 'https://example.supabase.co.evil', 'https://other.test', 'https://example.supabase.co?foo']) {
      expect(publicConfig(bad, config.key)).toBeNull();
    }
    expect(publicConfig(config.url, 'sb_secret_private')).toBeNull();
    expect(publicConfig(config.url, '')).toBeNull();
  });

  it('locks new installations, rejects untyped requests and never stores a password on sign-up', async () => {
    const auth = start();
    expect(auth.status().mode).toBe('locked');
    expect((await auth.handle({ action: 'openLocal' })).mode).toBe('locked');
    expect((await auth.handle({ ...login, password: ['invalid'] })).error).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
    queue(ready, { id: first.id });
    expect(await auth.handle({ ...login, action: 'signUp' })).toMatchObject({ mode: 'locked', notice: expect.any(String) });
    expect(send.mock.calls[1]?.[0]).toBe(config.url + '/auth/v1/signup');
    expect(existsSync(join(root, 'account.bin'))).toBe(false);
  });

  it('requires email verification, a verified issuer response and an identity match', async () => {
    const auth = start();
    queue({ mailer_autoconfirm: true });
    expect((await auth.handle(login)).error).toContain('require email confirmation');
    for (const bad of [second, { ...first, email_confirmed_at: null }, { ...first, is_anonymous: true }]) {
      queue(ready, tokens(), bad);
      expect((await auth.handle(login)).mode).toBe('locked');
    }
    expect(os.encryptString).not.toHaveBeenCalled();
    expect(restart).not.toHaveBeenCalled();
  });

  it('refuses an unprotected credential cache and redacts raw service errors', async () => {
    const unsafe = new AccountService(root, config, { ...os, isEncryptionAvailable: () => false }, false, restart, send);
    expect((await unsafe.handle(login)).mode).toBe('locked');
    expect(send).not.toHaveBeenCalled();
    send.mockRejectedValueOnce(new Error(login.password));
    expect(JSON.stringify(await start().handle(login))).not.toContain(login.password);
  });

  it('seals session credentials, resumes offline, and cannot inherit a session from another project', async () => {
    const auth = await unlock(5);
    const snapshot = auth.status();
    expect(snapshot).toMatchObject({ mode: 'verified', email: first.email });
    expect(JSON.stringify(snapshot)).not.toContain('token');
    expect(os.encryptString.mock.calls[0]?.[0]).not.toContain(login.password);
    expect(readFileSync(join(root, 'account.bin'), 'utf8')).not.toContain(first.email);
    expect(start(false, { ...config, url: 'https://other.supabase.co' }).status().mode).toBe('locked');
    send.mockRejectedValueOnce(new Error('offline'));
    expect(await auth.accessToken()).toBeNull();
    expect(start().status().mode).toBe('verified');
    writeFileSync(join(root, 'account.bin'), 'damaged');
    expect(start(true).status().mode).toBe('locked');
  });

  it('coalesces token rotation and rejects cross-account refresh responses', async () => {
    const auth = await unlock(5);
    queue({ ...tokens(first, 10), access_token: 'new-access' });
    const results = await Promise.all([auth.accessToken(), auth.accessToken()]);
    expect(results).toEqual(['new-access', 'new-access']);
    expect(send.mock.calls.filter(([url]) => String(url).includes('grant_type=refresh_token'))).toHaveLength(1);
    queue(tokens(second));
    expect(await auth.accessToken()).toBeNull();
    expect(start().status().mode).toBe('locked');
  });

  it('locks revoked accounts even if a legacy profile exists', async () => {
    const auth = await unlock(5);
    send.mockResolvedValueOnce(Response.json({ error_code: 'refresh_token_not_found' }, { status: 400 }));
    expect(await auth.accessToken()).toBeNull();
    expect(start(true).status().mode).toBe('locked');
    expect(await start(true).handle({ action: 'openLocal' })).toMatchObject({ mode: 'switching' });
    expect(start(true).status().mode).toBe('local');
  });

  it('does not resurrect an old session after logout, even with a pending refresh and unavailable network', async () => {
    const auth = await unlock(5);
    let release!: (response: Response) => void;
    send.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const waiting = auth.accessToken();
    send.mockRejectedValueOnce(new Error('offline'));
    expect((await auth.handle({ action: 'signOut' })).mode).toBe('switching');
    release(Response.json(tokens()));
    expect(await waiting).toBeNull();
    expect(auth.account).toBeNull();
    expect(start().status().mode).toBe('locked');
    queue(ready, tokens(second), second);
    expect((await start().handle({ ...login, email: second.email })).mode).toBe('switching');
    expect(start().account?.replica).toBe(replicaId(config.url, second.id));
    expect(start().account?.replica).not.toBe(replicaId(config.url, first.id));
  });
});
