import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import {
  resolveScoutAnimationState,
  getGestureReaction,
  isSoundEligible,
  evaluateVoiceCapability,
  cleanSpeechText,
  isVoiceEligible,
  SCOUT_ANIMATION_STATES,
  type ScoutGesture,
  type ScoutAnimationState,
  type ScoutSoundCategory,
  type VoiceSpeechOptions
} from '../../shared/scout_animation.js';
import type { CompanionEvent, ScoutMood, ScoutPersonality } from '../../shared/types.js';

describe('P1.15 Companion Interaction and Animation', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);
    return { storage, p1 };
  }

  describe('Core Animation & Expression State Mapping', () => {
    it('defines the 8 core animation states as specified', () => {
      expect(SCOUT_ANIMATION_STATES).toEqual([
        'idle',
        'focused',
        'curious',
        'happy',
        'concerned',
        'resting',
        'encouraging',
        'celebration'
      ]);
    });

    it('maps event kinds to the appropriate base animation state', () => {
      expect(resolveScoutAnimationState('distraction')).toBe('concerned');
      expect(resolveScoutAnimationState('complete')).toBe('celebration');
      expect(resolveScoutAnimationState('milestone')).toBe('celebration');
      expect(resolveScoutAnimationState('task_complete')).toBe('celebration');
      expect(resolveScoutAnimationState('focus')).toBe('focused');
      expect(resolveScoutAnimationState('timer')).toBe('focused');
      expect(resolveScoutAnimationState('break')).toBe('resting');
      expect(resolveScoutAnimationState('idle')).toBe('idle');
      expect(resolveScoutAnimationState('productive')).toBe('encouraging');
      expect(resolveScoutAnimationState('recovery')).toBe('encouraging');
      expect(resolveScoutAnimationState('checkin')).toBe('curious');
      expect(resolveScoutAnimationState('planning')).toBe('curious');
      expect(resolveScoutAnimationState('welcome')).toBe('happy');
      expect(resolveScoutAnimationState('wrapup')).toBe('happy');
    });

    it('prioritizes explicit event mood when provided', () => {
      expect(resolveScoutAnimationState('welcome', 'focused')).toBe('focused');
      expect(resolveScoutAnimationState('focus', 'concerned')).toBe('concerned');
      expect(resolveScoutAnimationState('idle', 'celebration')).toBe('celebration');
      expect(resolveScoutAnimationState('idle', 'celebrating')).toBe('celebration');
      expect(resolveScoutAnimationState('productive', 'thoughtful')).toBe('curious');
      expect(resolveScoutAnimationState('checkin', 'resting')).toBe('resting');
      expect(resolveScoutAnimationState('welcome', 'happy')).toBe('happy');
      expect(resolveScoutAnimationState('welcome', 'idle')).toBe('idle');
    });

    it('adapts states according to expressionStyle preference', () => {
      // 1. Expressive style: full range
      expect(resolveScoutAnimationState('complete', undefined, 'expressive')).toBe('celebration');
      expect(resolveScoutAnimationState('distraction', undefined, 'expressive')).toBe('concerned');

      // 2. Calm style: softens extreme excitement and concern
      expect(resolveScoutAnimationState('complete', undefined, 'calm')).toBe('happy');
      expect(resolveScoutAnimationState('distraction', undefined, 'calm')).toBe('curious');
      expect(resolveScoutAnimationState('focus', undefined, 'calm')).toBe('focused');
      expect(resolveScoutAnimationState('break', undefined, 'calm')).toBe('resting');

      // 3. Minimal style: simplifies active states to happy and idle/rest states to resting
      expect(resolveScoutAnimationState('complete', undefined, 'minimal')).toBe('happy');
      expect(resolveScoutAnimationState('distraction', undefined, 'minimal')).toBe('happy');
      expect(resolveScoutAnimationState('focus', undefined, 'minimal')).toBe('happy');
      expect(resolveScoutAnimationState('break', undefined, 'minimal')).toBe('resting');
      expect(resolveScoutAnimationState('idle', undefined, 'minimal')).toBe('resting');
    });
  });

  describe('Interactive Gestures & Tactile Reactions', () => {
    const gestures: ScoutGesture[] = ['pet', 'highfive', 'stretch', 'listen'];
    const personalities: ScoutPersonality[] = ['supportive', 'curious', 'playful', 'cheeky'];

    it('maps pet gesture to happy state and interaction sound', () => {
      for (const p of personalities) {
        const reaction = getGestureReaction('pet', p);
        expect(reaction.animation).toBe('happy');
        expect(reaction.soundCategory).toBe('interaction');
        expect(reaction.message.length).toBeGreaterThan(10);
      }
    });

    it('maps highfive gesture to celebration state and milestone sound', () => {
      for (const p of personalities) {
        const reaction = getGestureReaction('highfive', p);
        expect(reaction.animation).toBe('celebration');
        expect(reaction.soundCategory).toBe('milestone');
        expect(reaction.message.length).toBeGreaterThan(10);
      }
    });

    it('maps stretch gesture to resting state and break sound', () => {
      for (const p of personalities) {
        const reaction = getGestureReaction('stretch', p);
        expect(reaction.animation).toBe('resting');
        expect(reaction.soundCategory).toBe('break');
        expect(reaction.message.length).toBeGreaterThan(10);
      }
    });

    it('maps listen gesture to curious state and interaction sound', () => {
      for (const p of personalities) {
        const reaction = getGestureReaction('listen', p);
        expect(reaction.animation).toBe('curious');
        expect(reaction.soundCategory).toBe('interaction');
        expect(reaction.message.length).toBeGreaterThan(10);
      }
    });

    it('adapts gesture response text across all 4 authored Scout personalities', () => {
      const petSupportive = getGestureReaction('pet', 'supportive').message;
      const petPlayful = getGestureReaction('pet', 'playful').message;
      const petCheeky = getGestureReaction('pet', 'cheeky').message;
      const petCurious = getGestureReaction('pet', 'curious').message;

      expect(petSupportive).not.toEqual(petPlayful);
      expect(petPlayful).not.toEqual(petCheeky);
      expect(petCheeky).not.toEqual(petCurious);
    });
  });

  describe('Sound Gating, Categories & Volume Control', () => {
    const defaultOptions = {
      soundEnabled: true,
      isMuted: false,
      isQuietHours: false,
      volume: 80,
      category: 'focus' as ScoutSoundCategory,
      categoryPreferences: {
        focus: true,
        break: true,
        milestone: true,
        interaction: true,
        nudge: true
      }
    };

    it('allows playback when all conditions are satisfied', () => {
      const result = isSoundEligible(defaultOptions);
      expect(result.eligible).toBe(true);
      expect(result.reason).toBeUndefined();
      // Gain is 80% of max 0.15 = 0.12
      expect(result.effectiveGain).toBeCloseTo(0.12, 3);
    });

    it('suppresses sound when master soundEnabled is false', () => {
      const result = isSoundEligible({ ...defaultOptions, soundEnabled: false });
      expect(result.eligible).toBe(false);
      expect(result.reason).toBe('sound_disabled');
      expect(result.effectiveGain).toBe(0);
    });

    it('strictly suppresses sound when companion is muted', () => {
      const result = isSoundEligible({ ...defaultOptions, isMuted: true });
      expect(result.eligible).toBe(false);
      expect(result.reason).toBe('companion_muted');
      expect(result.effectiveGain).toBe(0);
    });

    it('strictly suppresses sound during quiet hours', () => {
      const result = isSoundEligible({ ...defaultOptions, isQuietHours: true });
      expect(result.eligible).toBe(false);
      expect(result.reason).toBe('quiet_hours');
      expect(result.effectiveGain).toBe(0);
    });

    it('suppresses sound when master volume is 0', () => {
      const result = isSoundEligible({ ...defaultOptions, volume: 0 });
      expect(result.eligible).toBe(false);
      expect(result.reason).toBe('volume_zero');
      expect(result.effectiveGain).toBe(0);
    });

    it('honors per-category sound toggles', () => {
      const categories: ScoutSoundCategory[] = ['focus', 'break', 'milestone', 'interaction', 'nudge'];

      for (const cat of categories) {
        // Disabled for this category
        const disabledResult = isSoundEligible({
          ...defaultOptions,
          category: cat,
          categoryPreferences: { ...defaultOptions.categoryPreferences, [cat]: false }
        });
        expect(disabledResult.eligible).toBe(false);
        expect(disabledResult.reason).toBe('category_disabled');

        // Enabled for this category
        const enabledResult = isSoundEligible({
          ...defaultOptions,
          category: cat,
          categoryPreferences: { ...defaultOptions.categoryPreferences, [cat]: true }
        });
        expect(enabledResult.eligible).toBe(true);
      }
    });

    it('clamps volume safely between 0 and 100 with comfortable ceiling', () => {
      const maxVolResult = isSoundEligible({ ...defaultOptions, volume: 100 });
      expect(maxVolResult.effectiveGain).toBe(0.15);

      const midVolResult = isSoundEligible({ ...defaultOptions, volume: 50 });
      expect(midVolResult.effectiveGain).toBe(0.075);
    });
  });

  describe('Truthful Voice Capability Evaluation', () => {
    it('evaluates false when synthesis engine is absent in runtime', () => {
      const cap = evaluateVoiceCapability(false, 0);
      expect(cap.available).toBe(false);
      expect(cap.engineName).toBe('None');
      expect(cap.isLocalOnly).toBe(true);
      expect(cap.reason).toContain('No speech synthesis engine detected');
    });

    it('evaluates false when 0 local offline voices are present (refusing cloud fallback)', () => {
      const cap = evaluateVoiceCapability(true, 0);
      expect(cap.available).toBe(false);
      expect(cap.engineName).toBe('None');
      expect(cap.isLocalOnly).toBe(true);
      expect(cap.reason).toContain('prohibits cloud speech');
    });

    it('evaluates true only when local offline voices are present', () => {
      const cap = evaluateVoiceCapability(true, 3);
      expect(cap.available).toBe(true);
      expect(cap.engineName).toContain('Local System Speech');
      expect(cap.isLocalOnly).toBe(true);
      expect(cap.reason).toContain('entirely on this device');
    });
  });

  describe('P1 Service Preference Persistence & Validation', () => {
    it('initializes default companion sensory and animation preferences', () => {
      const { p1 } = createHarness();
      const state = p1.getState();

      expect(state.preferences.soundEnabled).toBe(false);
      expect(state.preferences.voiceEnabled).toBe(false);
      expect(state.preferences.soundVolume).toBe(70);
      expect(state.preferences.soundCategoryFocus).toBe(true);
      expect(state.preferences.soundCategoryBreak).toBe(true);
      expect(state.preferences.soundCategoryMilestone).toBe(true);
      expect(state.preferences.soundCategoryInteraction).toBe(true);
      expect(state.preferences.soundCategoryNudge).toBe(true);
      expect(state.preferences.idleAnimation).toBe('subtle');
      expect(state.preferences.expressionStyle).toBe('expressive');
    });

    it('persists updated volume, animation, and category toggles', () => {
      const { p1 } = createHarness();

      p1.savePreference('soundVolume', 45);
      p1.savePreference('soundCategoryNudge', false);
      p1.savePreference('idleAnimation', 'playful');
      p1.savePreference('expressionStyle', 'calm');
      p1.savePreference('reducedMotion', true);

      const state = p1.getState();
      expect(state.preferences.soundVolume).toBe(45);
      expect(state.preferences.soundCategoryNudge).toBe(false);
      expect(state.preferences.idleAnimation).toBe('playful');
      expect(state.preferences.expressionStyle).toBe('calm');
      expect(state.preferences.reducedMotion).toBe(true);
    });

    it('rejects invalid soundVolume numbers', () => {
      const { p1 } = createHarness();
      expect(() => p1.savePreference('soundVolume', -5)).toThrow('Sound volume must be between 0 and 100.');
      expect(() => p1.savePreference('soundVolume', 120)).toThrow('Sound volume must be between 0 and 100.');
      expect(() => p1.savePreference('soundVolume', 'loud')).toThrow('Sound volume must be between 0 and 100.');
    });

    it('rejects invalid idleAnimation options', () => {
      const { p1 } = createHarness();
      expect(() => p1.savePreference('idleAnimation', 'hectic')).toThrow('Invalid idle animation preference.');
    });

    it('rejects invalid expressionStyle options', () => {
      const { p1 } = createHarness();
      expect(() => p1.savePreference('expressionStyle', 'hyperactive')).toThrow('Invalid expression style preference.');
    });

    it('rejects non-boolean values for sound and category flags', () => {
      const { p1 } = createHarness();
      expect(() => p1.savePreference('soundEnabled', 'yes')).toThrow('soundEnabled preference must be a boolean.');
      expect(() => p1.savePreference('soundCategoryFocus', 1)).toThrow('soundCategoryFocus preference must be a boolean.');
      expect(() => p1.savePreference('reducedMotion', 'true')).toThrow('reducedMotion preference must be a boolean.');
    });
  });

  describe('Truthful Local Voice & Speech Gating', () => {
    const validVoiceOptions: VoiceSpeechOptions = {
      voiceEnabled: true,
      isMuted: false,
      isQuietHours: false,
      volume: 75
    };

    it('strictly suppresses speech when voiceEnabled is false by default', () => {
      const res = isVoiceEligible('Hello from Scout', { ...validVoiceOptions, voiceEnabled: false }, true);
      expect(res.canSpeak).toBe(false);
      expect(res.reason).toBe('voice_disabled');
      expect(res.effectiveVolume).toBe(0);
    });

    it('strictly suppresses speech when companion is muted', () => {
      const res = isVoiceEligible('Hello from Scout', { ...validVoiceOptions, isMuted: true }, true);
      expect(res.canSpeak).toBe(false);
      expect(res.reason).toBe('companion_muted');
    });

    it('strictly suppresses speech during quiet hours', () => {
      const res = isVoiceEligible('Hello from Scout', { ...validVoiceOptions, isQuietHours: true }, true);
      expect(res.canSpeak).toBe(false);
      expect(res.reason).toBe('quiet_hours');
    });

    it('strictly suppresses speech when master volume is zero', () => {
      const res = isVoiceEligible('Hello from Scout', { ...validVoiceOptions, volume: 0 }, true);
      expect(res.canSpeak).toBe(false);
      expect(res.reason).toBe('volume_zero');
    });

    it('strictly suppresses speech when browser synthesis engine is missing', () => {
      const res = isVoiceEligible('Hello from Scout', validVoiceOptions, false);
      expect(res.canSpeak).toBe(false);
      expect(res.reason).toBe('speech_unavailable');
    });

    it('allows clean speech reproduction when all conditions are fulfilled', () => {
      const res = isVoiceEligible('Scout is ready! 🐾', validVoiceOptions, true);
      expect(res.canSpeak).toBe(true);
      expect(res.effectiveVolume).toBe(0.75);
      expect(res.textToSpeak).toBe('Scout is ready!');
    });

    it('truthfully matches displayed text without alterations or hallucinations', () => {
      const onScreenText = 'Focus block starting now. 25 minutes on the clock.';
      const res = isVoiceEligible(onScreenText, validVoiceOptions, true);
      expect(res.textToSpeak).toBe(onScreenText);
    });

    it('strips cosmetic emojis while preserving words and punctuation', () => {
      expect(cleanSpeechText('Scout leans in gently with a content tail wag. 🐾')).toBe('Scout leans in gently with a content tail wag.');
      expect(cleanSpeechText('Up high! That was a solid win. ✋ ✨')).toBe('Up high! That was a solid win.');
      expect(cleanSpeechText('Deep breath in, slow exhale. 🧘 💤')).toBe('Deep breath in, slow exhale.');
      expect(cleanSpeechText('Ears perked and ready! 👂 ✦')).toBe('Ears perked and ready!');
    });
  });

  describe('Comprehensive 8-State Expression Transitions', () => {
    it('seamlessly transitions through all 8 expression states without invalid states', () => {
      const allStates: ScoutAnimationState[] = [
        'idle',
        'focused',
        'curious',
        'happy',
        'concerned',
        'resting',
        'encouraging',
        'celebration'
      ];

      for (const st of allStates) {
        expect(SCOUT_ANIMATION_STATES).toContain(st);
        // Explicit mood mapping test
        const resolved = resolveScoutAnimationState('welcome', st === 'curious' ? 'thoughtful' : (st as ScoutMood));
        expect(SCOUT_ANIMATION_STATES).toContain(resolved);
      }
    });
  });
});
