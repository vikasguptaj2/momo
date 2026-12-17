import { PCM_LIMIT, PCM_RATE, RECORD_SECONDS } from '../shared/scout.js';
import processorUrl from './scout-pcm.worklet.js?url&no-inline';

// Open hardware only after the main process has reserved this operation and checked the recognizer.
export async function capture(signal: AbortSignal, finish: () => void, failed: (message: string) => void) {
  const prefs = await window.cys.scoutPreferences();
  signal.throwIfAborted();
  const mic = String(prefs.microphone ?? '');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, deviceId: mic ? { exact: mic } : undefined }, video: false
  });
  const tracks = stream.getAudioTracks();
  let context: AudioContext | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let recorder: AudioWorkletNode | undefined;
  let timer: number | undefined;
  let result: Uint8Array | undefined;
  let waiting: ((data: Uint8Array) => void) | undefined;
  let closed = false;
  const interrupted = () => {
    if (closed) return;
    close();
    failed('The microphone disconnected. Reconnect it or select another input in Scout.');
  };
  const releaseMic = () => {
    for (const track of tracks) {
      track.removeEventListener('ended', interrupted);
      track.stop();
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    clearTimeout(timer);
    releaseMic();
    source?.disconnect();
    recorder?.disconnect();
    recorder?.port.close();
    if (context && context.state !== 'closed') void context.close().catch(() => {});
    waiting?.(new Uint8Array());
  };
  try {
    signal.throwIfAborted();
    signal.addEventListener('abort', close, { once: true });
    if (!tracks.length || tracks.some(track => track.readyState === 'ended')) throw new Error('No live input');
    for (const track of tracks) track.addEventListener('ended', interrupted, { once: true });
    context = new AudioContext({ sampleRate: PCM_RATE });
    await context.audioWorklet.addModule(processorUrl);
    signal.throwIfAborted();
    source = context.createMediaStreamSource(stream);
    recorder = new AudioWorkletNode(context, 'scout-pcm', {
      channelCount: 1, channelCountMode: 'explicit', processorOptions: { maxSamples: PCM_LIMIT / 2 }
    });
    recorder.onprocessorerror = () => {
      if (closed) return;
      close();
      failed('Audio processing stopped. Please try again.');
    };
    recorder.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      if (closed) return;
      result = new Uint8Array(data);
      releaseMic();
      if (waiting) waiting(result);
      else finish();
    };
    source.connect(recorder);
    recorder.connect(context.destination);
    await context.resume();
    signal.throwIfAborted();
    timer = window.setTimeout(finish, RECORD_SECONDS * 1000);
    return async () => {
      clearTimeout(timer);
      try {
        const pcm = result ?? await new Promise<Uint8Array>(resolve => {
          waiting = resolve;
          recorder!.port.postMessage('finish');
          releaseMic();
          timer = window.setTimeout(() => resolve(new Uint8Array()), 2000);
        });
        signal.throwIfAborted();
        if (!pcm.byteLength) throw new Error('No audio captured. Try holding the mic a little longer.');
        return pcm;
      } finally { close(); }
    };
  } catch (error) {
    close();
    throw error;
  }
}
