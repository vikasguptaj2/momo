import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { WindowsVoice } from './voice.js';

vi.mock('electron', () => ({ app: { getAppPath: () => '/test' } }));
vi.mock('node:child_process', () => ({ spawn: (...args: unknown[]) => createChild(...args) }));
const installed = [
  { id: 'us', locale: 'en-US', name: 'US English' },
  { id: 'in', locale: 'en-IN', name: 'Indian English' }
];
function helper() {
  const job = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stdin: new PassThrough(), stderr: new PassThrough(),
    kill: vi.fn(() => true), end(text = '', code = 0) { job.stdout.write(text); job.emit('close', code); }
  });
  return job;
}
const createChild = vi.fn((...params: unknown[]) => {
  const job = helper();
  const [action] = params[1] as string[];
  if (action === 'recognizers') queueMicrotask(() => job.end(JSON.stringify(installed)));
  if (action === 'voices') queueMicrotask(() => job.end('Windows voice'));
  return job;
});
const id = randomUUID();
const other = randomUUID();
const pcm = Uint8Array.of(1, 0);
const options = { voiceEnabled: false, soundVolume: 50, recognizerId: 'in' };
let voice: WindowsVoice;
beforeEach(() => {
  createChild.mockClear();
  options.voiceEnabled = false;
  options.recognizerId = 'in';
  voice = new WindowsVoice({
    p1: { getPreferences: () => options }, companion: { isMuted: () => false },
    productivity: { getProfile: () => ({ quietStartTime: '00:00', quietEndTime: '00:00', timezone: 'UTC' }) }
  } as unknown as ConstructorParameters<typeof WindowsVoice>[0]);
});
const latest = () => createChild.mock.results.at(-1)!.value as ReturnType<typeof helper>;
const reserve = (owner = 1, requestId = id) => voice.handle(owner, { action: 'reserve', id: requestId });
const listen = (owner = 1, requestId = id) => voice.handle(owner, { action: 'listen', id: requestId, pcm });

it.each(['cancel', 'voices', 'reply'])('keeps recognition alive during another window’s %s', async action => {
  await reserve();
  const transcript = listen();
  const recording = latest();
  if (action === 'reply') voice.offer(2, 'Hello');
  else await voice.handle(2, action === 'cancel' ? { action, id } : { action });
  expect(recording.kill).not.toHaveBeenCalled();
  recording.end('Read chapter 3');
  await expect(transcript).resolves.toBe('Read chapter 3');
});

it('arbitrates before opening the microphone and pins the installed recognizer', async () => {
  const first = reserve();
  await expect(reserve(2)).rejects.toThrow(/busy|already/i);
  await expect(first).resolves.toBe('en-IN');
  await expect(listen(2)).rejects.toThrow();
  await expect(listen(1, other)).rejects.toThrow();
  options.recognizerId = 'us';
  const result = listen();
  const job = latest();
  expect(createChild.mock.calls.at(-1)?.[1]).toEqual(['listen', 'in']);
  await expect(listen()).rejects.toThrow();
  job.end('Try again');
  await expect(result).resolves.toBe('Try again');
});

it('does not let a late close clear a newer request', async () => {
  await reserve();
  const old = listen();
  const child = latest();
  await voice.handle(1, { action: 'cancel', id });
  expect(child.kill).toHaveBeenCalledOnce();
  await reserve(1, other);
  const next = listen(1, other);
  const current = latest();
  child.end('Ignore this');
  await expect(old).resolves.toBe('');
  await voice.handle(1, { action: 'cancel', id });
  expect(current.kill).not.toHaveBeenCalled();
  current.end('New text');
  await expect(next).resolves.toBe('New text');
});

it('rejects a missing or unlisted recognizer before granting microphone access', async () => {
  options.recognizerId = 'C:\\unexpected.exe';
  await expect(reserve()).rejects.toThrow(/selected recognizer/);
  expect(voice.canCapture(1)).toBe(false);
  voice.reset();
  createChild.mockImplementationOnce(() => {
    const job = helper();
    queueMicrotask(() => job.end('[]'));
    return job;
  });
  await expect(reserve()).rejects.toThrow(/install English/i);
  expect(voice.canCapture(1)).toBe(false);
  expect(createChild.mock.calls.map(call => call[1])).toEqual([['recognizers'], ['recognizers']]);
});

it('bounds discovery cost, cancels during discovery, and invalidates the cache on suspend', async () => {
  const discovery = helper();
  createChild.mockReturnValueOnce(discovery);
  const first = reserve();
  const second = voice.handle(2, { action: 'recognizers' });
  expect(voice.canCapture(1)).toBe(false);
  voice.reset(1);
  discovery.end(JSON.stringify(installed));
  await expect(first).resolves.toBe('');
  expect(await second).toEqual(installed);
  await reserve(2);
  expect(createChild).toHaveBeenCalledTimes(1);
  expect(voice.canCapture(2)).toBe(true);
  voice.reset();
  expect(voice.canCapture(2)).toBe(false);
  await reserve(1);
  expect(createChild).toHaveBeenCalledTimes(2);
  voice.reset();
});

it('releases stuck reservations and terminates recognition on destruction or sign-out', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await reserve();
    await vi.advanceTimersByTimeAsync(40001);
    expect(voice.canCapture(1)).toBe(false);
    await reserve(2, other);
    const result = listen(2, other);
    const job = latest();
    voice.reset(1);
    expect(job.kill).not.toHaveBeenCalled();
    voice.reset();
    expect(job.kill).toHaveBeenCalledOnce();
    await expect(result).resolves.toBe('');
  } finally { vi.useRealTimers(); }
});

it('never launches synthesis for disabled replies or while the mic is owned', async () => {
  expect(voice.offer(1, 'Only text')).toBe(false);
  await voice.handle(1, { action: 'speak', id });
  expect(createChild).not.toHaveBeenCalled();
  await reserve();
  options.voiceEnabled = true;
  expect(voice.offer(2, 'Quiet please')).toBe(false);
  await voice.handle(2, { action: 'speak', id });
  expect(createChild).toHaveBeenCalledTimes(1);
  voice.reset();
});

it('plays only a recent, opted-in reply for its owner and stops it before capture', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  try {
    options.voiceEnabled = true;
    expect(voice.offer(1, 'Old message')).toBe(true);
    await vi.advanceTimersByTimeAsync(5001);
    await voice.handle(1, { action: 'speak', id });
    expect(voice.offer(1, 'New message')).toBe(true);
    await voice.handle(2, { action: 'speak', id });
    expect(createChild).not.toHaveBeenCalled();
    const playing = voice.handle(1, { action: 'speak', id });
    const child = latest();
    expect(child.stdin.read().toString()).toContain('New message');
    await voice.handle(2, { action: 'cancel', id });
    expect(child.kill).not.toHaveBeenCalled();
    await reserve(2, other);
    await playing;
    expect(child.kill).toHaveBeenCalledOnce();
    voice.reset();
  } finally { vi.useRealTimers(); }
});

it('refuses malformed, unowned and unbounded PCM', async () => {
  await expect(listen()).rejects.toThrow();
  await reserve();
  for (const data of [new Uint8Array(), new Uint8Array(3), new Uint8Array(640002), [1, 0]]) {
    await expect(voice.handle(1, { action: 'listen', pcm: data, id })).rejects.toThrow();
  }
  expect(createChild).toHaveBeenCalledTimes(1);
});
