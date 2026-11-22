import { isSoundEligible, type ScoutSoundCategory, type SoundEligibilityOptions } from '../shared/scout_animation.js';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;

    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioContextClass();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Synthesizes a gentle, low-frequency sound effect using Web Audio API.
 * Guaranteed to be non-startling, zero-dependency, and strictly gated by user preferences.
 */
export function playScoutSoundEffect(
  category: ScoutSoundCategory,
  options: SoundEligibilityOptions
): boolean {
  const check = isSoundEligible(options);
  if (!check.eligible) {
    return false;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    return false;
  }

  try {
    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(check.effectiveGain, now);
    masterGain.connect(ctx.destination);

    switch (category) {
      case 'focus': {
        // Two gentle ascending harmonic chimes (C5 = 523Hz, E5 = 659Hz)
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const g1 = ctx.createGain();
        const g2 = ctx.createGain();

        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(523.25, now);
        g1.gain.setValueAtTime(0, now);
        g1.gain.linearRampToValueAtTime(0.7, now + 0.04);
        g1.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(659.25, now + 0.08);
        g2.gain.setValueAtTime(0, now + 0.08);
        g2.gain.linearRampToValueAtTime(0.6, now + 0.12);
        g2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

        osc1.connect(g1);
        g1.connect(masterGain);
        osc2.connect(g2);
        g2.connect(masterGain);

        osc1.start(now);
        osc1.stop(now + 0.6);
        osc2.start(now + 0.08);
        osc2.stop(now + 0.7);
        break;
      }

      case 'break': {
        // Warm descending wooden chime (A4 = 440Hz -> E4 = 330Hz)
        const osc = ctx.createOscillator();
        const g = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(329.63, now + 0.5);

        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(0.6, now + 0.05);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

        osc.connect(g);
        g.connect(masterGain);

        osc.start(now);
        osc.stop(now + 0.7);
        break;
      }

      case 'milestone': {
        // Joyful 3-tone arpeggio (C5 = 523Hz, E5 = 659Hz, G5 = 784Hz)
        const freqs = [523.25, 659.25, 783.99];
        freqs.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          const noteStart = now + idx * 0.1;

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, noteStart);

          g.gain.setValueAtTime(0, noteStart);
          g.gain.linearRampToValueAtTime(0.6, noteStart + 0.04);
          g.gain.exponentialRampToValueAtTime(0.001, noteStart + 0.5);

          osc.connect(g);
          g.connect(masterGain);

          osc.start(noteStart);
          osc.stop(noteStart + 0.55);
        });
        break;
      }

      case 'interaction': {
        // Soft bubble pop chirp (350Hz -> 520Hz)
        const osc = ctx.createOscillator();
        const g = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(350, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.15);

        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(0.5, now + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

        osc.connect(g);
        g.connect(masterGain);

        osc.start(now);
        osc.stop(now + 0.25);
        break;
      }

      case 'nudge': {
        // Warm low marimba knock (240Hz -> 180Hz)
        const osc = ctx.createOscillator();
        const g = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(180, now + 0.2);

        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(0.5, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

        osc.connect(g);
        g.connect(masterGain);

        osc.start(now);
        osc.stop(now + 0.35);
        break;
      }
    }

    return true;
  } catch {
    return false;
  }
}
