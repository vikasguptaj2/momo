import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { app } from 'electron';
import { existsSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { z } from 'zod';
import type { ActivitySample } from '../../shared/types.js';

const sampleSchema = z.object({
  type: z.literal('sample'),
  timestamp: z.string().max(80).refine(val => {
    const t = Date.parse(val);
    return !Number.isNaN(t) && Number.isFinite(t);
  }, { message: 'Invalid ISO timestamp' }),
  processName: z.string().trim().min(1).max(260).refine(val => !/[\r\n\0]/.test(val), { message: 'Process name contains invalid control characters' }),
  windowTitle: z.string().max(2048),
  idleSeconds: z.number().nonnegative().max(864000)
});
export type MonitorStatus = 'stopped' | 'starting' | 'running' | 'unavailable' | 'error';

export interface MonitorHealth {
  status: MonitorStatus;
  isHealthy: boolean;
  lastSample: ActivitySample | null;
  lastSampleAt: string | null;
  lastError: string | null;
  totalSamples: number;
  malformedLines: number;
  crashCount: number;
  isCapturingTitles: boolean;
}

export class MonitorService {
  private child: ChildProcess | null = null;
  private status: MonitorStatus = 'stopped';
  private decoder = new StringDecoder('utf8');
  private buffer = '';
  private restartTimer: NodeJS.Timeout | null = null;
  private intentionalStop = false;
  private captureWindowTitles = false;
  private lastError: string | null = null;
  private lastSample: ActivitySample | null = null;
  private lastSampleAt: string | null = null;
  private totalSamples = 0;
  private malformedLines = 0;
  private crashCount = 0;

  constructor(private onSample: (sample: ActivitySample) => void, private onStatus: (status: MonitorStatus) => void) {}
  getStatus() { return this.status; }
  getLastError() { return this.lastError; }
  getLastSample() { return this.lastSample; }
  getHealth(): MonitorHealth {
    return {
      status: this.status,
      isHealthy: this.status === 'running',
      lastSample: this.lastSample,
      lastSampleAt: this.lastSampleAt,
      lastError: this.lastError,
      totalSamples: this.totalSamples,
      malformedLines: this.malformedLines,
      crashCount: this.crashCount,
      isCapturingTitles: this.captureWindowTitles
    };
  }

  start(captureWindowTitles = this.captureWindowTitles) {
    this.captureWindowTitles = captureWindowTitles;
    if (process.platform !== 'win32') {
      this.lastError = 'WindowsMonitor is designed for Windows 10/11 x64.';
      this.setStatus('unavailable');
      return;
    }
    if (this.child) return;
    this.intentionalStop = false;
    this.lastError = null;
    this.setStatus('starting');
    let command: string; let args: string[];
    const isPackaged = typeof app !== 'undefined' && Boolean(app?.isPackaged);
    if (isPackaged) {
      command = join(process.resourcesPath ?? process.cwd(), 'windows-monitor', 'WindowsMonitor.exe');
      if (!existsSync(command)) {
        this.lastError = `Monitor executable not found: ${command}`;
        this.setStatus('error');
        return;
      }
      args = ['--interval-ms=1000', `--capture-window-titles=${captureWindowTitles}`];
    } else {
      command = 'dotnet';
      const appPath = typeof app !== 'undefined' && typeof app?.getAppPath === 'function' ? app.getAppPath() : process.cwd();
      args = ['run', '--no-launch-profile', '--project', join(appPath, 'native', 'WindowsMonitor.csproj'), '--', '--interval-ms=1000', `--capture-window-titles=${captureWindowTitles}`];
    }
    try {
      const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.child = child;
      child.stdout?.on('data', chunk => { if (this.child === child) this.consume(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
      child.stderr?.on('data', chunk => {
        const message = String(chunk).trim();
        if (message) {
          console.warn('[monitor]', message);
          this.lastError = message.slice(0, 500);
        }
      });
      child.once('spawn', () => {
        if (this.child === child && !this.intentionalStop) {
          this.setStatus('running');
          this.crashCount = 0;
        }
      });
      child.once('error', error => {
        console.error('Monitor failed to start:', error);
        if (this.child !== child) return;
        this.lastError = error instanceof Error ? error.message : 'Spawn error';
        this.child = null;
        this.setStatus('error');
        this.scheduleRestart();
      });
      child.once('exit', (code, signal) => {
        if (this.child !== child) return;
        this.child = null;
        if (!this.intentionalStop) {
          this.lastError = `Monitor process exited unexpectedly with code ${code ?? 'null'} (signal: ${signal ?? 'none'})`;
          console.warn(this.lastError);
          this.setStatus('error');
          this.scheduleRestart();
        }
      });
    } catch (error) {
      console.error(error);
      this.lastError = error instanceof Error ? error.message : 'Unexpected monitor startup exception';
      this.setStatus('error');
    }
  }

  stop() {
    this.intentionalStop = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    if (this.child) {
      try {
        this.child.kill();
      } catch {
        /* ignore error if child already dead */
      }
      this.child = null;
    }
    this.buffer = '';
    this.crashCount = 0;
    this.setStatus('stopped');
  }

  private consume(chunk: Buffer) {
    this.buffer += this.decoder.write(chunk);
    if (this.buffer.length > 65536) {
      console.warn('Monitor stream buffer exceeded 64KB without newline. Resetting buffer.');
      this.buffer = '';
      this.malformedLines++;
      this.lastError = 'Monitor stream buffer exceeded 64KB without newline delimiter.';
      return;
    }
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      try {
        const json = JSON.parse(line);
        const parsed = sampleSchema.safeParse(json);
        if (parsed.success) {
          this.lastSample = parsed.data;
          this.lastSampleAt = new Date().toISOString();
          this.totalSamples++;
          this.onSample(parsed.data);
        } else {
          this.malformedLines++;
          const issue = parsed.error.issues[0]?.message || 'Schema validation failed';
          this.lastError = `Invalid monitor sample: ${issue}`;
          console.warn('Invalid monitor sample schema:', parsed.error.issues);
        }
      } catch (error) {
        this.malformedLines++;
        this.lastError = error instanceof Error ? `Malformed JSON: ${error.message}` : 'Malformed JSON line';
        console.warn('Ignoring malformed monitor line', error);
      }
    }
  }

  private scheduleRestart() {
    if (this.intentionalStop || this.restartTimer) return;
    this.crashCount++;
    const delay = Math.min(30000, 1000 * Math.pow(2, Math.min(this.crashCount - 1, 4)));
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.intentionalStop) {
        this.start(this.captureWindowTitles);
      }
    }, delay);
  }

  private setStatus(status: MonitorStatus) { this.status = status; this.onStatus(status); }
}
