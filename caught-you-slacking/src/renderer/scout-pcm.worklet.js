// Packaged with the renderer. Accumulate on the audio thread and transfer one
// signed PCM buffer. The silent output keeps the graph active without monitoring.
class ScoutPCM extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.samples = new Int16Array(options.processorOptions.maxSamples);
    this.used = 0;
    this.port.onmessage = ({ data }) => { if (data === 'finish') this.finish(); };
  }
  finish() {
    if (!this.samples) return;
    const pcm = this.samples.length === this.used ? this.samples : this.samples.slice(0, this.used);
    this.samples = null;
    this.port.postMessage(pcm.buffer, [pcm.buffer]);
  }
  process(inputs) {
    const samples = this.samples;
    if (!samples) return false;
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    const count = Math.min(samples.length - this.used, channel.length);
    for (let i = 0; i < count; ++i) {
      const value = Math.max(-1, Math.min(1, channel[i]));
      samples[this.used++] = Math.round(value * (value < 0 ? 32768 : 32767));
    }
    if (this.used === samples.length) this.finish();
    return !!this.samples;
  }
}
registerProcessor('scout-pcm', ScoutPCM);
