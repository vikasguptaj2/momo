import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { app } from 'electron';
import { z } from 'zod';
import { PCM_LIMIT, type Recognizer } from '../../shared/scout.js';
import { isWithinQuietHours } from '../../shared/schedule.js';
import type { IpcServices } from '../ipc.js';

export function voicePath() {
  return join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'windows-monitor', 'ScoutVoice.exe');
}

const id = z.string().uuid();
const input = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('voices') }),
  z.strictObject({ action: z.literal('recognizers') }),
  z.strictObject({ action: z.enum(['reserve','cancel','speak']), id }),
  z.strictObject({ action: z.literal('listen'), id, pcm: z.instanceof(Uint8Array).refine(bytes =>
    bytes.length >= 2 && bytes.length <= PCM_LIMIT && bytes.length % 2 === 0) })
]);
const installed = z.array(z.object({
  id: z.string().min(1).max(200).regex(/^[^\r\n\0]+$/), name: z.string().max(300), locale: z.string().max(50)
})).max(100);

interface Job {
  owner: number;
  id: string;
  control: AbortController;
}
interface Capture extends Job {
  phase: 'checking' | 'ready' | 'transcribing';
  recognizer?: Recognizer;
  expiry?: NodeJS.Timeout;
}

const unavailable = 'Windows speech is unavailable. You can still type to Scout.';
const missing = 'No compatible recognizer. Install English speech recognition in Windows or type to Scout.';

// Child stdout is data, never an executable, a file or a command line from a renderer.
function run(action: 'recognizers' | 'voices' | 'listen' | 'speak', signal: AbortSignal, data: string | Uint8Array = '', engine?: string) {
  return new Promise<string>((resolve, reject) => {
    if (signal.aborted) return resolve('');
    const child = spawn(voicePath(), engine ? [action, engine] : [action], {
      windowsHide: true, timeout: action === 'speak' ? 60000 : action === 'listen' ? 25000 : 10000
    });
    const cancel = () => { child.kill(); resolve(''); };
    signal.addEventListener('abort', cancel, { once: true });
    const detach = () => signal.removeEventListener('abort', cancel);
    let output = '';
    child.stdout.setEncoding('utf8').on('data', chunk => {
      if (output.length + chunk.length > 65536) {
        detach();
        reject(new Error('Speech result is too long. Try a shorter recording.'));
        child.kill();
      } else output += chunk;
    });
    child.stderr.resume();
    child.stdin.on('error', () => { /* The close event reports helper failure. */ });
    child.once('error', () => { detach(); reject(new Error(unavailable)); });
    child.once('close', code => {
      detach();
      if (signal.aborted) return resolve('');
      if (code === 0) return resolve(output.trim());
      reject(new Error(code === 3 ? missing : code === 4 || code === null
        ? 'Windows speech timed out. Try a shorter recording or type instead.' : unavailable));
    });
    child.stdin.end(data);
  });
}

export class WindowsVoice {
  private mic?: Capture;
  private playback?: Job;
  private offers = new Map<number, { message: string; expires: number }>();
  private discovery = new Map<'recognizers' | 'voices', { result: Promise<string>; control: AbortController; expires: number }>();

  constructor(private services: Pick<IpcServices, 'productivity' | 'p1' | 'companion'>,
    private notify: (owner: number, id: string) => void = () => {}) {}

  private discover(kind: 'voices' | 'recognizers') {
    const existing = this.discovery.get(kind);
    if (existing && existing.expires > Date.now()) return existing.result;
    const control = new AbortController();
    const result = run(kind, control.signal);
    this.discovery.set(kind, { control, result, expires: Date.now() + 60000 });
    const clear = () => { if (this.discovery.get(kind)?.result === result) this.discovery.delete(kind); };
    void result.then(value => { if (!value || value === '[]') clear(); }, clear);
    return result;
  }

  private async recognizers(): Promise<Recognizer[]> {
    const raw = await this.discover('recognizers');
    if (!raw) return [];
    try { return installed.parse(JSON.parse(raw)); }
    catch { throw new Error(unavailable); }
  }

  canCapture(owner: number) { return this.mic?.owner === owner && this.mic.phase === 'ready'; }

  busyInOtherWindow(owner: number) { return !!this.mic && this.mic.owner !== owner; }

  private release(job: Capture) {
    clearTimeout(job.expiry);
    if (this.mic === job) this.mic = undefined;
    job.control.abort();
  }

  stopPlayback(owner?: number) {
    if (owner == null) this.offers.clear();
    else this.offers.delete(owner);
    const job = this.playback;
    if (job && (owner == null || owner === job.owner)) {
      this.playback = undefined;
      job.control.abort();
      this.notify(job.owner, job.id);
    }
  }

  // A closing window only owns its own operations. Suspend/profile exit invalidates everything.
  reset(owner?: number) {
    const job = this.mic;
    if (job && (owner == null || owner === job.owner)) {
      this.release(job);
      this.notify(job.owner, job.id);
    }
    this.stopPlayback(owner);
    if (owner == null) {
      for (const item of this.discovery.values()) item.control.abort();
      this.discovery.clear();
    }
  }

  private speechOptions() {
    const prefs = this.services.p1.getPreferences();
    if (this.mic || prefs.voiceEnabled !== true || !prefs.soundVolume || this.services.companion.isMuted()) return;
    const { quietStartTime, quietEndTime, timezone } = this.services.productivity.getProfile();
    if (!isWithinQuietHours(new Date(), quietStartTime, quietEndTime, timezone)) return prefs;
  }

  offer(owner: number, message: string) {
    this.stopPlayback(owner);
    if (!this.speechOptions()) return false;
    const expires = Date.now() + 5000;
    this.offers.set(owner, { message, expires });
    setTimeout(() => {
      if (this.offers.get(owner)?.expires === expires) this.offers.delete(owner);
    }, 5000).unref?.();
    return true;
  }

  private async reserve(owner: number, requestId: string) {
    if (this.mic) throw new Error('Microphone busy. Finish dictation in the other Scout window first.');
    const job: Capture = { owner, id: requestId, control: new AbortController(), phase: 'checking' };
    this.mic = job; // Claim before awaiting capability discovery or asking Windows for a device.
    this.stopPlayback();
    try {
      const selected = this.services.p1.getPreferences().recognizerId;
      const engines = (await this.recognizers()).filter(r => /^en(?:-|$)/i.test(r.locale));
      if (this.mic !== job) return '';
      if (!engines.length) throw new Error(missing);
      const engine = selected ? engines.find(r => r.id === selected) :
        engines.find(r => r.locale === Intl.DateTimeFormat().resolvedOptions().locale) ?? engines[0];
      if (!engine) throw new Error('The selected recognizer is unavailable. Choose another in Scout → Chat & voice.');
      job.recognizer = engine;
      job.phase = 'ready';
      job.expiry = setTimeout(() => { if (this.mic === job) this.reset(owner); }, 40000);
      job.expiry.unref?.();
      return engine.locale;
    } catch (err) {
      this.release(job);
      throw err;
    }
  }

  async handle(owner: number, request: unknown): Promise<string | Recognizer[]> {
    const parsed = input.safeParse(request);
    if (!parsed.success) throw new Error('Invalid voice request.');
    const req = parsed.data;
    if (req.action === 'recognizers') return this.recognizers();
    if (req.action === 'voices') return this.discover('voices');
    if (req.action === 'reserve') return this.reserve(owner, req.id);
    const mic = this.mic;
    if (req.action === 'cancel') {
      if (mic?.owner === owner && mic.id === req.id) this.release(mic);
      if (this.playback?.owner === owner && this.playback.id === req.id) this.stopPlayback(owner);
      return '';
    }
    if (req.action === 'listen') {
      if (!mic || mic.owner !== owner || req.id !== mic.id || mic.phase !== 'ready' || !mic.recognizer) {
        throw new Error('Recording expired. Try again.');
      }
      clearTimeout(mic.expiry);
      mic.phase = 'transcribing';
      try {
        const result = await run('listen', mic.control.signal, req.pcm, mic.recognizer.id);
        return this.mic === mic ? result : '';
      } finally { this.release(mic); }
    }
    const reply = this.offers.get(owner);
    this.offers.delete(owner);
    if (!reply || reply.expires <= Date.now() || this.playback) return '';
    const prefs = this.speechOptions();
    if (!prefs) return '';
    const data = [String(prefs.voiceName || '').replace(/[\r\n]/g, ''), prefs.voiceRate ?? 0, prefs.soundVolume, reply.message].join('\n');
    const job = { owner, id: req.id, control: new AbortController() };
    this.playback = job;
    try { return await run('speak', job.control.signal, data); }
    finally { if (this.playback === job) this.playback = undefined; }
  }
}
