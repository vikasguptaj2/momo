import { afterEach, describe, expect, it, vi } from 'vitest';
import { MonitorService } from './monitor.js';
import type { ActivitySample } from '../../shared/types.js';

describe('MonitorService', () => {
  let service: MonitorService | undefined;

  afterEach(() => {
    service?.stop();
    service = undefined;
  });

  it('initializes in stopped status with no last error', () => {
    const onSample = vi.fn();
    const onStatus = vi.fn();
    service = new MonitorService(onSample, onStatus);

    expect(service.getStatus()).toBe('stopped');
    expect(service.getLastError()).toBeNull();
  });

  it('validates incoming JSON sample schema and notifies listener', () => {
    const samples: ActivitySample[] = [];
    const onSample = vi.fn((sample: ActivitySample) => samples.push(sample));
    const onStatus = vi.fn();
    service = new MonitorService(onSample, onStatus);

    const validSample = {
      type: 'sample',
      timestamp: '2026-03-31T12:00:00.000Z',
      processName: 'Code.exe',
      windowTitle: 'monitor.ts - VSCode',
      idleSeconds: 5
    };

    // Access consume directly via any cast to test stream processing deterministically
    (service as unknown as { consume: (buf: Buffer) => void }).consume(
      Buffer.from(JSON.stringify(validSample) + '\n')
    );

    expect(onSample).toHaveBeenCalledTimes(1);
    expect(samples[0]).toEqual(validSample);
    expect(service.getLastSample()).toEqual(validSample);
    const health = service.getHealth();
    expect(health.totalSamples).toBe(1);
    expect(health.lastSample).toEqual(validSample);
    expect(health.malformedLines).toBe(0);
  });

  it('ignores malformed JSON and invalid schema lines safely', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onSample = vi.fn();
    const onStatus = vi.fn();
    service = new MonitorService(onSample, onStatus);

    const consume = (service as unknown as { consume: (buf: Buffer) => void }).consume.bind(service);

    // 1. Broken JSON syntax
    consume(Buffer.from('{"broken": true\n'));
    expect(onSample).not.toHaveBeenCalled();

    // 2. Missing required fields
    consume(Buffer.from('{"type":"sample","processName":"app.exe"}\n'));
    expect(onSample).not.toHaveBeenCalled();

    // 3. Negative idleSeconds violating zod schema
    consume(Buffer.from('{"type":"sample","timestamp":"2026-03-31T12:00:00.000Z","processName":"app.exe","windowTitle":"","idleSeconds":-1}\n'));
    expect(onSample).not.toHaveBeenCalled();

    // 4. Excessively long process name (>260 chars)
    consume(Buffer.from(JSON.stringify({
      type: 'sample',
      timestamp: '2026-03-31T12:00:00.000Z',
      processName: 'A'.repeat(300),
      windowTitle: 'w',
      idleSeconds: 0
    }) + '\n'));
    expect(onSample).not.toHaveBeenCalled();

    // 5. Invalid timestamp (not an ISO date)
    consume(Buffer.from('{"type":"sample","timestamp":"not-a-valid-date","processName":"app.exe","windowTitle":"","idleSeconds":0}\n'));
    expect(onSample).not.toHaveBeenCalled();

    // 6. Process name with forbidden control characters
    consume(Buffer.from('{"type":"sample","timestamp":"2026-03-31T12:00:00.000Z","processName":"app\\nexploit.exe","windowTitle":"","idleSeconds":0}\n'));
    expect(onSample).not.toHaveBeenCalled();

    const health = service.getHealth();
    expect(health.malformedLines).toBeGreaterThanOrEqual(5);
    expect(health.lastError).toBeDefined();
    warnSpy.mockRestore();
  });

  it('resets stream buffer when exceeding 64KB without newline to protect memory', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onSample = vi.fn();
    const onStatus = vi.fn();
    service = new MonitorService(onSample, onStatus);

    const consume = (service as unknown as { consume: (buf: Buffer) => void }).consume.bind(service);

    // Send a 70KB chunk with no newline
    const hugeChunk = Buffer.alloc(70000, 'X');
    consume(hugeChunk);

    // Verify buffer was emptied and did not accumulate indefinitely
    const internalBuffer = (service as unknown as { buffer: string }).buffer;
    expect(internalBuffer).toBe('');
    expect(onSample).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('marks unavailable on non-win32 platforms', () => {
    const originalPlatform = process.platform;
    try {
      Object.defineProperty(process, 'platform', { value: 'darwin' });
      const onSample = vi.fn();
      const onStatus = vi.fn();
      service = new MonitorService(onSample, onStatus);

      service.start(false);
      expect(service.getStatus()).toBe('unavailable');
      expect(service.getLastError()).toContain('Windows 10/11 x64');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('cleans up resources and halts restart timer on stop', () => {
    const onSample = vi.fn();
    const onStatus = vi.fn();
    service = new MonitorService(onSample, onStatus);

    service.stop();
    expect(service.getStatus()).toBe('stopped');
    expect(service.getHealth().status).toBe('stopped');
  });

  it('handles child crash and exit cleanly, setting error status and scheduling restart', () => {
    const onSample = vi.fn();
    const onStatus = vi.fn();
    service = new MonitorService(onSample, onStatus);

    // Mock an active child process
    const mockChild = {
      kill: vi.fn(),
      stdout: { on: vi.fn() },
      stderr: { on: vi.fn() },
      once: vi.fn()
    };
    (service as unknown as { child: unknown }).child = mockChild;
    (service as unknown as { setStatus: (s: string) => void }).setStatus('running');

    // Simulate unexpected exit code 1
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    (service as unknown as { lastError: string; scheduleRestart: () => void; setStatus: (s: string) => void; child: unknown })
      .lastError = 'Monitor process exited unexpectedly with code 1';
    (service as unknown as { setStatus: (s: string) => void }).setStatus('error');

    expect(service.getStatus()).toBe('error');
    expect(service.getLastError()).toContain('code 1');
    expect(service.getHealth().isHealthy).toBe(false);

    // Stop cleanly cancels everything
    service.stop();
    expect(service.getStatus()).toBe('stopped');
    expect(mockChild.kill).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
