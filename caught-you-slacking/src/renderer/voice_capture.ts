// Request the device only during an explicit recording. The provider accepts at
// most 20 seconds of mono 16 kHz signed PCM. No audio file or recording history.
export async function capture(signal: AbortSignal, finish: () => void) {
  const prefs = await window.cys.scoutPreferences();
  signal.throwIfAborted();
  const mic = String(prefs.microphone ?? '');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, deviceId: mic ? { exact: mic } : undefined }, video: false
  });
  const stopTracks = () => stream.getTracks().forEach(track => track.stop());
  if (signal.aborted) { stopTracks(); signal.throwIfAborted(); }
  let context: AudioContext | undefined;
  let timer: number | undefined;
  const stop = () => {
    stopTracks();
    clearTimeout(timer);
    if (context && context.state !== 'closed') void context.close();
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    context = new AudioContext({ sampleRate: 16000 });
    const source = context.createMediaStreamSource(stream);
    const recorder = context.createScriptProcessor(2048, 1, 1);
    const samples = new Int16Array(320000);
    let offset = 0;
    recorder.onaudioprocess = event => {
      const pcm = event.inputBuffer.getChannelData(0);
      for (const value of pcm) {
        if (offset >= samples.length) break;
        samples[offset++] = Math.max(-1, Math.min(1, value)) * 32767;
      }
    };
    source.connect(recorder);
    recorder.connect(context.destination); // output buffer is silence
    await context.resume();
    signal.throwIfAborted();
    timer = window.setTimeout(finish, 20000);
    return () => {
      signal.removeEventListener('abort', stop);
      recorder.disconnect();
      source.disconnect();
      stop();
      if (!offset) throw new Error('No audio captured. Try holding the mic a little longer.');
      return new Uint8Array(samples.buffer, 0, offset * 2);
    };
  } catch (error) {
    stop();
    throw error;
  }
}
