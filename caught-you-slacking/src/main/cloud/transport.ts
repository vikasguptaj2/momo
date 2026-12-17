import type { Change } from './records.js';
import type { Transport } from './replica.js';

export interface CloudAccount {
  userId: string;
  url: string;
  key: string;
  accessToken: () => Promise<string | null>;
}

export class SupabaseTransport implements Transport {
  constructor(private account: CloudAccount, private signal: AbortSignal) {}

  private async request(path: string, init: RequestInit = {}) {
    const origin = new URL(this.account.url);
    if (origin.protocol !== 'https:' || origin.username || origin.password) throw new Error('Invalid cloud endpoint.');
    const token = await this.account.accessToken();
    this.signal.throwIfAborted();
    if (!token) throw new Error('Sign in to reconnect.');
    return fetch(new URL(path, origin), {
      ...init, signal: AbortSignal.any([this.signal, AbortSignal.timeout(15_000)]),
      headers: { ...init.headers, apikey: this.account.key, Authorization: 'Bearer ' + token },
      redirect: 'error', cache: 'no-store'
    });
  }

  async pull(cursor: number, limit: number) {
    const query = new URLSearchParams({
      owner: 'eq.' + this.account.userId, revision: 'gt.' + cursor,
      order: 'revision.asc', limit: String(limit), select: 'owner,kind,id,payload,revision,mutation'
    });
    const res = await this.request('/rest/v1/scout_records?' + query);
    if (!res.ok) throw new Error('Change feed unavailable.');
    return res.json();
  }

  async push({ kind, id, mutation, payload, revision }: Change) {
    const owner = this.account.userId;
    const query = revision ? '?' + new URLSearchParams({
      owner: 'eq.' + owner, kind: 'eq.' + kind, id: 'eq.' + id, revision: 'eq.' + revision
    }) : '';
    const res = await this.request('/rest/v1/scout_records' + query, {
      method: revision ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(revision ? { mutation, payload } : { owner, kind, id, mutation, payload })
    });
    if (res.status === 409 && !revision && (await res.json()).code === '23505') return [];
    if (!res.ok) throw new Error('Upload unavailable.');
    return res.json();
  }

  async avatar(action: 'load' | 'remove' | 'choose', jpeg?: Uint8Array<ArrayBuffer>) {
    const res = await this.request('/functions/v1/scout-avatar', {
      method: action === 'load' ? 'GET' : action === 'remove' ? 'DELETE' : 'POST',
      ...(jpeg && { body: jpeg, headers: { 'Content-Type': 'image/jpeg' } })
    });
    if (!res.ok) throw new Error('Avatar service unavailable.');
    if (res.status === 204) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > 512_000 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) {
      throw new Error('Invalid profile image.');
    }
    return 'data:image/jpeg;base64,' + Buffer.from(bytes).toString('base64');
  }
}
