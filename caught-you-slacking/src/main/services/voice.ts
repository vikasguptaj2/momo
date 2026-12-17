import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join } from 'node:path';
import { app } from 'electron';
import { z } from 'zod';
import { isWithinQuietHours } from '../../shared/schedule.js';
import type { IpcServices } from '../ipc.js';

export function voicePath() {
  return join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'windows-monitor', 'ScoutVoice.exe');
}

const input = z.union([
  z.object({ action: z.enum(['cancel', 'speak', 'voices']) }).strict(),
  z.object({ action: z.literal('listen'), pcm: z.instanceof(Uint8Array).refine(bytes =>
    bytes.length >= 2 && bytes.length <= 640000 && bytes.length % 2 === 0) }).strict()
]);

// Recognition and synthesis use the same local provider and never take an executable or arguments from the UI.
export class WindowsVoice {
  private child?: ChildProcessWithoutNullStreams;
  private next?: { owner: number; message: string; expires: number };
  constructor(private services: Pick<IpcServices, 'productivity' | 'p1' | 'companion'>) {}

  offer(owner: number, message: string) {
    this.cancel();
    this.next = { owner, message, expires: Date.now() + 5000 };
  }
  cancel() {
    this.next = undefined;
    this.child?.kill();
    this.child = undefined;
  }
  async handle(owner: number, request: unknown): Promise<string> {
    const parsed = input.safeParse(request);
    if (!parsed.success) throw new Error('Invalid voice request.');
    const req = parsed.data;
    if (req.action === 'cancel') { this.cancel(); return ''; }
    let data: string | Uint8Array = '';
    if (req.action === 'speak') {
      const reply = this.next;
      if (!reply || reply.owner !== owner || reply.expires <= Date.now()) return '';
      const { quietStartTime, quietEndTime, timezone } = this.services.productivity.getProfile();
      const prefs = this.services.p1.getPreferences();
      if (!prefs.voiceEnabled || !prefs.soundVolume || this.services.companion.isMuted() ||
        isWithinQuietHours(new Date(), quietStartTime, quietEndTime, timezone)) return '';
      data = [String(prefs.voiceName || '').replace(/[\r\n]/g, ''), prefs.voiceRate ?? 0, prefs.soundVolume, reply.message].join('\n');
    }
    if (req.action === 'listen') data = req.pcm;
    this.cancel();
    return new Promise<string>((resolve, reject) => {
      const child = spawn(voicePath(), [req.action], { windowsHide: true, timeout: req.action === 'speak' ? 60000 : 20000 });
      this.child = child;
      let output = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { if (output.length < 16000) output += chunk; });
      child.stdin.on('error', () => { /* process exit handles broken pipes */ });
      child.on('error', () => reject(new Error('Windows speech is unavailable. You can still type to Scout.')));
      child.on('close', code => {
        if (this.child !== child) return resolve('');
        this.child = undefined;
        if (code !== 0) return reject(new Error(code === 3 ? 'Install English speech recognition in Windows language settings.' : 'Windows speech could not finish. Try again or type instead.'));
        resolve(output.trim());
      });
      child.stdin.end(data);
    });
  }
}
