import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { capture } from './voice_capture.js';
import { PCM_LIMIT } from '../shared/scout.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('the packaged worklet transfers once, clips to PCM16 and stops exactly at 20 s even with uneven blocks', () => {
  let make!: new (opts: unknown) => { process: (buffers: Float32Array[][]) => boolean };
  const postMessage = vi.fn();
  const port = { postMessage, onmessage: (_msg: unknown) => {} };
  runInNewContext(readFileSync('src/renderer/scout-pcm.worklet.js', 'utf8'), {
    AudioWorkletProcessor: class { port = port; },
    registerProcessor: (_: string, cls: typeof make) => { make = cls; }
  });
  const processor = new make({ processorOptions: { maxSamples: PCM_LIMIT / 2 } });
  expect(processor.process([])).toBe(true);
  expect(processor.process([[new Float32Array([-2, 0, 0.5, 1.5])]])).toBe(true);
  const block = [[new Float32Array(128)]];
  for (let i = 0; i < 2499; ++i) expect(processor.process(block)).toBe(true);
  expect(postMessage).not.toHaveBeenCalled();
  expect(processor.process(block)).toBe(false);
  port.onmessage({ data: 'finish' });
  expect(postMessage).toHaveBeenCalledTimes(1);
  const [buffer, transfer] = postMessage.mock.calls[0]!;
  expect(buffer.byteLength).toBe(640000);
  expect(transfer[0]).toBe(buffer);
  expect(Array.from(new Int16Array(buffer, 0, 4))).toEqual([-32768, 0, 16384, 32767]);
});

function device() {
  vi.useFakeTimers();
  const track = Object.assign(new EventTarget(), { stop: vi.fn(), readyState: 'live' });
  const stream = { getAudioTracks: () => [track] };
  const getUserMedia = vi.fn(async (_: MediaStreamConstraints) => stream);
  const port = { postMessage: vi.fn(), close: vi.fn(), onmessage: (_: { data: ArrayBuffer }) => {} };
  const close = vi.fn(async () => {});
  const fail = vi.fn();
  const finish = vi.fn();
  const abort = new AbortController();
  const addModule = vi.fn(async () => {});
  vi.stubGlobal('window', { cys: { scoutPreferences: async () => ({ microphone: 'external' }) }, setTimeout });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('AudioContext', class {
    audioWorklet = { addModule };
    createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    resume = async () => {};
    close = close;
  });
  vi.stubGlobal('AudioWorkletNode', class {
    port = port;
    connect = vi.fn();
    disconnect = vi.fn();
  });
  return { track, port, getUserMedia, close, abort, addModule, finish, fail, stream,
    start: () => capture(abort.signal, finish, fail) };
}

it('does not open hardware after cancellation and stops a late device grant', async () => {
  const d = device();
  const pending = d.start();
  d.abort.abort();
  await expect(pending).rejects.toThrow();
  expect(d.getUserMedia).not.toHaveBeenCalled();
  const next = device();
  const late = next.start();
  await Promise.resolve();
  next.abort.abort();
  await expect(late).rejects.toThrow();
  expect(next.track.stop).toHaveBeenCalledOnce();
});

it('releases devices on permission failure, missing processor and physical disconnect', async () => {
  const d = device();
  d.getUserMedia.mockRejectedValueOnce(new Error('denied'));
  await expect(d.start()).rejects.toThrow('denied');
  expect(d.addModule).not.toHaveBeenCalled();
  d.addModule.mockRejectedValueOnce(new Error('missing'));
  await expect(d.start()).rejects.toThrow('missing');
  expect(d.close).toHaveBeenCalledOnce();
  expect(d.track.stop).toHaveBeenCalledOnce();
  await d.start();
  d.track.dispatchEvent(new Event('ended'));
  expect(d.fail).toHaveBeenCalledOnce();
  expect(d.close).toHaveBeenCalledTimes(2);
  expect(d.port.close).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(21000);
  expect(d.finish).not.toHaveBeenCalled();
});

it('uses the chosen audio input, releases on stop, and rejects a zero-sample tap', async () => {
  const d = device();
  const read = await d.start();
  expect(d.getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: 'external' }, channelCount: 1 }, video: false });
  const result = read();
  expect(d.track.stop).toHaveBeenCalled();
  expect(d.port.postMessage).toHaveBeenCalledWith('finish');
  d.port.onmessage({ data: new ArrayBuffer(0) });
  await expect(result).rejects.toThrow(/No audio/);
  expect(d.close).toHaveBeenCalledOnce();
});

it('emits at most one timed submission of audio and closes the graph', async () => {
  const d = device();
  const read = await d.start();
  await vi.advanceTimersByTimeAsync(20000);
  expect(d.finish).toHaveBeenCalledOnce();
  const result = read();
  d.port.onmessage({ data: new ArrayBuffer(PCM_LIMIT) });
  expect((await result).byteLength).toBe(PCM_LIMIT);
  d.abort.abort();
  expect(d.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
