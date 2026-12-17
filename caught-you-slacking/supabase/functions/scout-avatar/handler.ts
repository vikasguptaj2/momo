interface Config {
  supabaseUrl: string;
  publicKey: string;
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

async function signed(fields: Record<string,string>, { apiKey, apiSecret }: Config) {
  const params = { ...fields, timestamp: String(Math.floor(Date.now() / 1000)) } as Record<string,string>;
  const canonical = Object.keys(params).sort().map(key => key + '=' + params[key]).join('&');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical + apiSecret));
  const signature = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
  return { ...params, api_key: apiKey, signature };
}

function response(status: number, bytes?: ArrayBuffer) {
  return new Response(bytes ?? null, { status, headers: {
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(bytes && { 'content-type': 'image/jpeg' })
  } });
}

const maxBytes = 512_000;
async function readImage(input: Request | Response) {
  const size = Number(input.headers.get('content-length') ?? 0);
  if (!Number.isInteger(size) || size < 0 || size > maxBytes || !input.body) return;
  // Edge gateways can use chunked requests. Enforce the limit independently
  // of Content-Length and never buffer a whole oversized upload.
  const reader = input.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let count = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (count + value.length > maxBytes) {
      await reader.cancel();
      return;
    }
    bytes.set(value, count);
    count += value.length;
  }
  if (size && size !== count) return;
  return bytes.buffer.slice(0, count);
}

function jpeg(bytes: ArrayBuffer) {
  const data = new Uint8Array(bytes);
  return data.length >= 4 && data.length <= maxBytes && data[0] === 255 && data[1] === 216 && data[2] === 255;
}

// Only the verified Auth identity selects the asset. No client-supplied public IDs,
// transformation strings, source URLs, or Cloudinary credentials are accepted.
export async function handleAvatar(req: Request, config: Config, request = fetch) {
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) return response(405);
  const authorization = req.headers.get('authorization');
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return response(401);
  if (Object.values(config).some(value => !value)) return response(503);
  const options = { redirect: 'error', signal: AbortSignal.timeout(12_000) } as const;
  try {
    const verify = await request(config.supabaseUrl + '/auth/v1/user', {
      ...options, headers: { authorization, apikey: config.publicKey }
    });
    if (!verify.ok) return response(401);
    const user = await verify.json();
    if (!user.email_confirmed_at || user.is_anonymous || !/^[0-9a-f-]{36}$/.test(user.id)) return response(403);
    const base = 'https://api.cloudinary.com/v1_1/' + encodeURIComponent(config.cloudName) + '/image/';
    const asset = { public_id: 'scout/avatars/' + user.id, type: 'authenticated' };
    if (req.method === 'GET') {
      const query = await signed({ ...asset, format: 'jpg', expires_at: String(Math.floor(Date.now() / 1000) + 60) }, config);
      const result = await request(base + 'download?' + new URLSearchParams(query), options);
      if (result.status === 404) return response(204);
      if (!result.ok) return response(502);
      const image = await readImage(result);
      return image && jpeg(image) ? response(200, image) : response(502);
    }
    let image: ArrayBuffer | undefined;
    let parameters: Record<string,string> = { ...asset, invalidate: 'true' };
    if (req.method === 'POST') {
      if (req.headers.get('content-type') !== 'image/jpeg') return response(415);
      image = await readImage(req);
      if (!image) return response(413);
      if (!jpeg(image)) return response(415);
      parameters = { ...parameters, overwrite: 'true', allowed_formats: 'jpg', format: 'jpg', transformation: 'c_limit,h_384,w_384' };
    }
    const form = new FormData();
    for (const [name, value] of Object.entries(await signed(parameters, config))) form.set(name, value);
    if (image) form.set('file', new Blob([image], { type: 'image/jpeg' }), 'avatar.jpg');
    const result = await request(base + (image ? 'upload' : 'destroy'), { ...options, method: 'POST', body: form });
    if (!result.ok) return response(502);
    const outcome = await result.json();
    if (image) return outcome.public_id === asset.public_id && outcome.type === asset.type ? response(200, image) : response(502);
    return ['ok', 'not found'].includes(outcome.result) ? response(204) : response(502);
  } catch {
    return response(502);
  }
}
