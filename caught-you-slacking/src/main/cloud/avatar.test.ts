import { randomUUID, createHash } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { handleAvatar } from '../../../supabase/functions/scout-avatar/handler.js';

const owner = randomUUID();
const config = { supabaseUrl: 'https://project.example', publicKey: 'public', cloudName: 'test', apiKey: 'api', apiSecret: 'server-secret' };
const user = { id: owner, email_confirmed_at: '2026-12-17T00:00:00Z', is_anonymous: false };
const url = 'https://project.example/functions/v1/scout-avatar?public_id=not-mine';
const headers = { authorization: 'Bearer session' };
const jpeg = Uint8Array.from([255,216,255,220,255,217]);

describe('Private photo service', () => {
  it('rejects missing auth, unverified users and oversized uploads before connecting to Cloudinary', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({...user, email_confirmed_at:null})).mockResolvedValueOnce(Response.json(user));
    expect((await handleAvatar(new Request(url),config,request)).status).toBe(401);
    expect((await handleAvatar(new Request(url,{headers}),config,request)).status).toBe(403);
    expect((await handleAvatar(new Request(url,{method:'POST', headers:{...headers,'content-length':'9999999', 'content-type':'image/jpeg'}}),config,request)).status).toBe(413);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('signs uploads on the server and limits both upload and deletion to the verified account', async () => {
    for (const method of ['POST','DELETE']) {
      const request = vi.fn().mockResolvedValueOnce(Response.json(user))
        .mockResolvedValueOnce(Response.json({public_id:'scout/avatars/' + owner, type:'authenticated', result:'ok'}));
      const response = await handleAvatar(new Request(url,{
        method, headers:{...headers,'content-type':'image/jpeg','content-length':String(jpeg.length)},
        body: method === 'POST' ? jpeg : undefined
      }),config,request);
      expect(response.status).toBe(method === 'POST' ? 200 : 204);
      expect(await response.text()).not.toContain(config.apiSecret);
      const [endpoint,init] = request.mock.calls[1]!;
      const body = init.body as FormData;
      expect(endpoint).toBe('https://api.cloudinary.com/v1_1/test/image/' + (method === 'POST' ? 'upload' : 'destroy'));
      expect(body.get('public_id')).toBe('scout/avatars/' + owner);
      expect(body.get('type')).toBe('authenticated');
      const signed = [...body.keys()].filter(k => !['api_key','signature','file'].includes(k))
        .sort().map(k => k + '=' + body.get(k)).join('&');
      expect(body.get('signature')).toBe(createHash('sha256').update(signed + config.apiSecret).digest('hex'));
    }
  });

  it('proxies short-lived authenticated reads without sharing a signed URL', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(new Response(jpeg));
    const response = await handleAvatar(new Request(url, {headers}),config,request);
    const params = new URL(request.mock.calls[1]![0]).searchParams;
    expect(params.get('public_id')).toBe('scout/avatars/' + owner);
    expect(Number(params.get('expires_at')) - Number(params.get('timestamp'))).toBeLessThanOrEqual(60);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(jpeg);
  });
});
