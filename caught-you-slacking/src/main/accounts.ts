import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AccountStatus } from '../shared/account.js';

const email = z.string().trim().email().max(254);
const credential = z.object({ email, password: z.string().min(1).max(1024) });
const request = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({ action: z.literal('signOut') }),
  z.object({ action: z.literal('openLocal') }),
  credential.extend({ action: z.literal('signIn') }),
  credential.extend({ action: z.literal('signUp'), password: z.string().min(8).max(1024) })
]);

const user = z.object({
  id: z.string().uuid(), email, email_confirmed_at: z.string().datetime({ offset: true }),
  is_anonymous: z.literal(false).optional()
});
const grant = z.object({
  access_token: z.string().min(1), refresh_token: z.string().min(1),
  expires_in: z.number().positive(), user: z.object({ id: z.string().uuid() }).passthrough()
});
const sessionSchema = z.object({
  project: z.string(), userId: z.string().uuid(), email,
  accessToken: z.string().min(1), refreshToken: z.string().min(1), expiresAt: z.number()
});
type Session = z.infer<typeof sessionSchema>;
export interface SupabaseConfig { url: string; key: string }
interface OsStorage {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

export function publicConfig(url?: string, key?: string): SupabaseConfig | null {
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)) return null;
  if (!key || !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key)) return null;
  return { url: url.replace(/\/$/, ''), key };
}

/** A project change, even for the same subject id, must not reuse a local replica. */
export function replicaId(project: string, subject: string) {
  return createHash('sha256').update(project + '\0' + subject).digest('hex');
}

class LoginFailure extends Error {
  constructor(message: string, readonly rejected = false) { super(message); }
}

export class AccountService {
  private readonly path: string;
  private current?: Session;
  private local = false;
  private busy = false;
  private switching = false;
  private renewal?: Promise<string | null>;

  constructor(
    root: string, private readonly config: SupabaseConfig | null,
    private readonly os: OsStorage, private readonly hasLocal: boolean,
    private readonly onSwitch: (revocation?: Promise<unknown>) => void,
    private readonly send: typeof fetch = fetch
  ) {
    this.path = join(root, 'account.bin');
    // An existing installation keeps its local data until the owner explicitly switches.
    // A signed-out marker prevents a cloud logout from falling through to a local profile.
    this.local = hasLocal && !existsSync(this.path);
    if (!this.local && this.config && this.os.isEncryptionAvailable() && existsSync(this.path)) {
      try {
        const value = this.os.decryptString(readFileSync(this.path));
        const parsed = sessionSchema.parse(JSON.parse(value));
        if (parsed.project === this.config.url) this.current = parsed;
      } catch { /* Signed out, different Windows account or damaged cache. Require sign-in. */ }
    }
  }

  status(): AccountStatus {
    const mode = this.switching ? 'switching' : this.current ? 'verified' : this.local ? 'local' : 'locked';
    return {
      mode, configured: Boolean(this.config), hasLocal: this.hasLocal,
      ...(mode === 'verified' && { email: this.current!.email }),
      ...(mode === 'locked' && this.config && !this.os.isEncryptionAvailable() &&
        { error: 'Windows credential protection is unavailable. Unlock your Windows profile and try again.' })
    };
  }

  get account() {
    if (!this.current || this.switching || !this.config) return null;
    return {
      ...this.config, userId: this.current.userId,
      replica: replicaId(this.config.url, this.current.userId),
      accessToken: () => this.accessToken()
    };
  }

  private write(bytes: Buffer) {
    const temp = this.path + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx', flush: true });
      renameSync(temp, this.path);
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
    }
  }

  private persist(next: Session) {
    if (!this.os.isEncryptionAvailable()) throw new LoginFailure('Windows credential protection is unavailable.');
    this.write(this.os.encryptString(JSON.stringify(next)));
    this.current = next;
  }

  private async call(route: string, body?: object, bearer?: string) {
    const config = this.config!;
    const response = await this.send(config.url + '/auth/v1/' + route, {
      method: body ? 'POST' : 'GET', redirect: 'error',
      headers: { apikey: config.key, 'Content-Type': 'application/json', ...(bearer && { Authorization: 'Bearer ' + bearer }) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(route.startsWith('logout') ? 2500 : 12000)
    });
    if (response.ok) return response.status === 204 ? null : response.json();
    // Never surface raw service errors, credentials or request payloads to diagnostics.
    if (response.status === 429) throw new LoginFailure('Too many attempts. Wait a few minutes and try again.');
    if (response.status >= 500) throw new LoginFailure('Sign-in is temporarily unavailable. Please try again later.');
    const code = (await response.json().catch(() => null))?.error_code;
    if (code === 'email_not_confirmed') throw new LoginFailure('Confirm your email before signing in.', true);
    if (code === 'weak_password') throw new LoginFailure('Choose a longer password with a mix of characters.');
    if (route === 'signup') throw new LoginFailure('Registration could not be completed. Check your details or try signing in.');
    throw new LoginFailure('Check your email and password, then try again.', [400, 401, 403, 422].includes(response.status));
  }

  private async authenticate(action: 'signUp' | 'signIn', emailAddress: string, password: string): Promise<AccountStatus> {
    if (!this.config || !this.os.isEncryptionAvailable()) throw new LoginFailure('Account access is unavailable on this installation.');
    const settings = await this.call('settings');
    if (settings?.mailer_autoconfirm !== false) throw new LoginFailure('The account server must require email confirmation before sign-in.');
    const body = { email: emailAddress, password };
    if (action === 'signUp') {
      await this.call('signup', body);
      return { ...this.status(), notice: 'Check your inbox for a confirmation link. After confirming your email, sign in here.' };
    }
    const tokens = grant.parse(await this.call('token?grant_type=password', body));
    const result = user.safeParse(await this.call('user', undefined, tokens.access_token));
    if (!result.success || result.data.id !== tokens.user.id || result.data.email.toLowerCase() !== emailAddress.toLowerCase()) {
      throw new LoginFailure('This account could not be verified. Confirm your email and try again.');
    }
    this.persist({
      project: this.config.url, userId: result.data.id, email: result.data.email,
      accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt: Date.now() + tokens.expires_in * 1000
    });
    this.switchProfile();
    return this.status();
  }

  private switchProfile(revocation?: Promise<unknown>) {
    this.switching = true;
    this.onSwitch(revocation);
  }

  private lock(revoke: boolean) {
    const token = this.current?.accessToken;
    this.write(Buffer.from('signed-out'));
    this.current = undefined;
    this.local = false;
    const revocation = revoke && token ? this.call('logout?scope=local', {}, token).catch(() => null) : undefined;
    this.switchProfile(revocation);
  }

  async handle(input: unknown): Promise<AccountStatus> {
    const decoded = request.safeParse(input);
    if (!decoded.success) return { ...this.status(), error: 'Enter a valid email and password. New passwords must contain at least 8 characters.' };
    const value = decoded.data;
    if (value.action === 'status' || this.switching) return this.status();
    if (this.busy) return { ...this.status(), error: 'An account change is already in progress.' };
    this.busy = true;
    try {
      if (this.current || this.local) {
        if (value.action !== 'signOut') throw new LoginFailure('Sign out before changing profiles.');
        this.lock(true);
      } else if (value.action === 'openLocal' && this.hasLocal) {
        if (existsSync(this.path)) unlinkSync(this.path);
        this.switchProfile();
      } else if (value.action === 'signIn' || value.action === 'signUp') {
        return await this.authenticate(value.action, value.email, value.password);
      } else throw new LoginFailure('That profile is unavailable.');
      return this.status();
    } catch (error) {
      return { ...this.status(), error: error instanceof LoginFailure ? error.message :
        (value.action === 'signOut' || value.action === 'openLocal') ? 'The profile could not be changed. Check disk permissions.' :
          'Could not complete sign-in. Check your connection and Windows credential protection.' };
    } finally { this.busy = false; }
  }

  /** One refresh per token rotation. A stale request cannot resurrect a signed-out session. */
  accessToken(): Promise<string | null> {
    const session = this.current;
    if (!session || this.switching) return Promise.resolve(null);
    if (this.renewal) return this.renewal;
    if (Date.now() + 60_000 < session.expiresAt) return Promise.resolve(session.accessToken);
    this.renewal = this.refresh(session).finally(() => { this.renewal = undefined; });
    return this.renewal;
  }

  private async refresh(session: Session) {
    try {
      const tokens = grant.parse(await this.call('token?grant_type=refresh_token', { refresh_token: session.refreshToken }));
      if (this.current !== session || this.switching) return null;
      const verified = user.safeParse(tokens.user);
      if (!verified.success || verified.data.id !== session.userId) throw new LoginFailure('Account verification failed.', true);
      this.persist({ ...session, email: verified.data.email, accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token, expiresAt: Date.now() + tokens.expires_in * 1000 });
      return tokens.access_token;
    } catch (error) {
      // Transport failures preserve offline use. A refused refresh ends this device session.
      if (error instanceof LoginFailure && error.rejected && this.current === session) this.lock(false);
      return null;
    }
  }
}
