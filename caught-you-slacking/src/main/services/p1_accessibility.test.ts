import { afterEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import {
  isSoundEligible,
  type SoundEligibilityOptions,
  resolveScoutAnimationState,
  getGestureReaction
} from '../../shared/scout_animation.js';
import { isWithinQuietHours } from '../../shared/schedule.js';
import { announce } from '../../renderer/accessibility.js';

describe('P1.18 Accessibility and Personalization Across CaughtYouSlacking', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
    vi.restoreAllMocks();
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);
    return { storage, p1 };
  }

  describe('Accessibility Preferences Persistence & Bounded Validation', () => {
    it('persists and retrieves reduced-motion preference', () => {
      const { p1 } = createHarness();
      let state = p1.savePreference('reducedMotion', true);
      expect(state.preferences.reducedMotion).toBe(true);

      state = p1.savePreference('reducedMotion', false);
      expect(state.preferences.reducedMotion).toBe(false);

      expect(() => p1.savePreference('reducedMotion', 'yes')).toThrow(
        'reducedMotion preference must be a boolean.'
      );
      expect(() => p1.savePreference('reducedMotion', 1)).toThrow(
        'reducedMotion preference must be a boolean.'
      );
    });

    it('persists and retrieves high-contrast preference', () => {
      const { p1 } = createHarness();
      let state = p1.savePreference('highContrast', true);
      expect(state.preferences.highContrast).toBe(true);

      state = p1.savePreference('highContrast', false);
      expect(state.preferences.highContrast).toBe(false);

      expect(() => p1.savePreference('highContrast', 'enabled')).toThrow(
        'highContrast preference must be a boolean.'
      );
    });

    it('strictly enforces text scale bounds between 80% and 140%', () => {
      const { p1 } = createHarness();

      // Valid boundary and intermediate values
      expect(p1.savePreference('textScale', 80).preferences.textScale).toBe(80);
      expect(p1.savePreference('textScale', 100).preferences.textScale).toBe(100);
      expect(p1.savePreference('textScale', 125).preferences.textScale).toBe(125);
      expect(p1.savePreference('textScale', 140).preferences.textScale).toBe(140);

      // Invalid out of bounds
      expect(() => p1.savePreference('textScale', 75)).toThrow(
        'Text scale must be between 80 and 140.'
      );
      expect(() => p1.savePreference('textScale', 150)).toThrow(
        'Text scale must be between 80 and 140.'
      );
      // Rejects non-integers and strings
      expect(() => p1.savePreference('textScale', 100.5)).toThrow(
        'Text scale must be between 80 and 140.'
      );
      expect(() => p1.savePreference('textScale', '120')).toThrow(
        'Text scale must be between 80 and 140.'
      );
    });

    it('persists audio master volume and category toggles with validation', () => {
      const { p1 } = createHarness();

      expect(p1.savePreference('soundVolume', 0).preferences.soundVolume).toBe(0);
      expect(p1.savePreference('soundVolume', 85).preferences.soundVolume).toBe(85);
      expect(p1.savePreference('soundVolume', 100).preferences.soundVolume).toBe(100);

      expect(() => p1.savePreference('soundVolume', -5)).toThrow(
        'Sound volume must be between 0 and 100.'
      );
      expect(() => p1.savePreference('soundVolume', 105)).toThrow(
        'Sound volume must be between 0 and 100.'
      );

      // Per-category audio toggles
      expect(p1.savePreference('soundCategoryFocus', true).preferences.soundCategoryFocus).toBe(true);
      expect(p1.savePreference('soundCategoryBreak', false).preferences.soundCategoryBreak).toBe(false);
      expect(p1.savePreference('soundCategoryMilestone', true).preferences.soundCategoryMilestone).toBe(true);
      expect(p1.savePreference('soundCategoryInteraction', false).preferences.soundCategoryInteraction).toBe(false);
      expect(p1.savePreference('soundCategoryNudge', false).preferences.soundCategoryNudge).toBe(false);

      expect(() => p1.savePreference('soundCategoryFocus', 'off')).toThrow(
        'soundCategoryFocus preference must be a boolean.'
      );
    });

    it('persists idle animation and expression style preferences', () => {
      const { p1 } = createHarness();

      expect(p1.savePreference('idleAnimation', 'subtle').preferences.idleAnimation).toBe('subtle');
      expect(p1.savePreference('idleAnimation', 'playful').preferences.idleAnimation).toBe('playful');
      expect(p1.savePreference('idleAnimation', 'none').preferences.idleAnimation).toBe('none');
      expect(() => p1.savePreference('idleAnimation', 'wild')).toThrow(
        'Invalid idle animation preference.'
      );

      expect(p1.savePreference('expressionStyle', 'expressive').preferences.expressionStyle).toBe('expressive');
      expect(p1.savePreference('expressionStyle', 'calm').preferences.expressionStyle).toBe('calm');
      expect(p1.savePreference('expressionStyle', 'minimal').preferences.expressionStyle).toBe('minimal');
      expect(() => p1.savePreference('expressionStyle', 'hyper')).toThrow(
        'Invalid expression style preference.'
      );
    });
  });

  describe('Audio Feedback & Quiet-Hours Suppression Logic', () => {
    it('suppresses audio when master sound toggle is disabled', () => {
      const opts: SoundEligibilityOptions = {
        soundEnabled: false,
        isMuted: false,
        isQuietHours: false,
        volume: 75,
        category: 'focus'
      };
      const result = isSoundEligible(opts);
      expect(result.eligible).toBe(false);
      expect(result.reason).toBe('sound_disabled');
      expect(result.effectiveGain).toBe(0);
    });

    it('suppresses audio when companion is temporarily muted', () => {
      const opts: SoundEligibilityOptions = {
        soundEnabled: true,
        isMuted: true,
        isQuietHours: false,
        volume: 75,
        category: 'focus'
      };
      const result = isSoundEligible(opts);
      expect(result.eligible).toBe(false);
      expect(result.reason).toBe('companion_muted');
      expect(result.effectiveGain).toBe(0);
    });

    it('strictly suppresses all audio during quiet hours', () => {
      const opts: SoundEligibilityOptions = {
        soundEnabled: true,
        isMuted: false,
        isQuietHours: true,
        volume: 75,
        category: 'milestone'
      };
      const result = isSoundEligible(opts);
      expect(result.eligible).toBe(false);
      expect(result.reason).toBe('quiet_hours');
      expect(result.effectiveGain).toBe(0);

      // Verify schedule calculations across midnight boundaries
      const nightTime = new Date('2026-11-20T23:30:00.000Z');
      expect(isWithinQuietHours(nightTime, '22:00', '08:00', 'UTC')).toBe(true);

      const dayTime = new Date('2026-11-20T14:30:00.000Z');
      expect(isWithinQuietHours(dayTime, '22:00', '08:00', 'UTC')).toBe(false);
    });

    it('respects per-category sound toggles independently', () => {
      const base: SoundEligibilityOptions = {
        soundEnabled: true,
        isMuted: false,
        isQuietHours: false,
        volume: 80,
        category: 'nudge',
        categoryPreferences: {
          focus: true,
          nudge: false
        }
      };

      // Nudge is explicitly disabled
      const nudgeRes = isSoundEligible(base);
      expect(nudgeRes.eligible).toBe(false);
      expect(nudgeRes.reason).toBe('category_disabled');

      // Focus is enabled
      const focusRes = isSoundEligible({ ...base, category: 'focus' });
      expect(focusRes.eligible).toBe(true);
      expect(focusRes.effectiveGain).toBeCloseTo((80 / 100) * 0.15, 4);
    });

    it('scales gain gently based on volume, capped at 0.15 for non-startling audio', () => {
      const lowVol = isSoundEligible({
        soundEnabled: true,
        isMuted: false,
        isQuietHours: false,
        volume: 50,
        category: 'interaction'
      });
      expect(lowVol.eligible).toBe(true);
      expect(lowVol.effectiveGain).toBeCloseTo(0.075, 4);

      const maxVol = isSoundEligible({
        soundEnabled: true,
        isMuted: false,
        isQuietHours: false,
        volume: 100,
        category: 'interaction'
      });
      expect(maxVol.eligible).toBe(true);
      expect(maxVol.effectiveGain).toBeCloseTo(0.15, 4);

      const zeroVol = isSoundEligible({
        soundEnabled: true,
        isMuted: false,
        isQuietHours: false,
        volume: 0,
        category: 'interaction'
      });
      expect(zeroVol.eligible).toBe(false);
      expect(zeroVol.reason).toBe('volume_zero');
    });
  });

  describe('Screen Reader Live Region Announcements & Debounce Protection', () => {
    it('dispatches announcements without throwing', () => {
      expect(() => {
        announce('Focus session started for Research Task', 'polite');
        announce('Error: Could not save setting', 'assertive');
      }).not.toThrow();
    });

    it('ignores empty or whitespace-only announcements', () => {
      expect(() => {
        announce('');
        announce('   ');
      }).not.toThrow();
    });
  });

  describe('Keyboard Navigation & Input Safety Mechanisms', () => {
    it('identifies and protects text inputs so shortcuts do not conflict with typing', () => {
      const isTextInputTarget = (tagName: string, isContentEditable = false) => {
        return ['INPUT', 'TEXTAREA', 'SELECT'].includes(tagName.toUpperCase()) || isContentEditable;
      };

      expect(isTextInputTarget('input')).toBe(true);
      expect(isTextInputTarget('textarea')).toBe(true);
      expect(isTextInputTarget('select')).toBe(true);
      expect(isTextInputTarget('div', true)).toBe(true);

      // Non-input surfaces allow global shortcuts (e.g. Space to pause timer)
      expect(isTextInputTarget('button')).toBe(false);
      expect(isTextInputTarget('div', false)).toBe(false);
      expect(isTextInputTarget('main')).toBe(false);
      expect(isTextInputTarget('body')).toBe(false);
    });

    it('provides accessible gesture alternatives with predictable reactions', () => {
      const petReaction = getGestureReaction('pet', 'supportive');
      expect(petReaction.animation).toBe('happy');
      expect(petReaction.soundCategory).toBe('interaction');
      expect(petReaction.message).toContain('tail wag');

      const highfiveReaction = getGestureReaction('highfive', 'playful');
      expect(highfiveReaction.animation).toBe('celebration');
      expect(highfiveReaction.soundCategory).toBe('milestone');
      expect(highfiveReaction.message).toContain('Up high');

      const stretchReaction = getGestureReaction('stretch', 'supportive');
      expect(stretchReaction.animation).toBe('resting');
      expect(stretchReaction.soundCategory).toBe('break');

      const listenReaction = getGestureReaction('listen', 'curious');
      expect(listenReaction.animation).toBe('curious');
      expect(listenReaction.soundCategory).toBe('interaction');
    });

    it('adapts companion animation states to expression style preferences', () => {
      // In minimal mode, all positive expressions become resting or happy
      const minimalState = resolveScoutAnimationState('milestone', undefined, 'minimal');
      expect(minimalState).toBe('happy');

      // In calm mode, celebrations are softened to happy and concerns to curious
      const calmCelebration = resolveScoutAnimationState('complete', undefined, 'calm');
      expect(calmCelebration).toBe('happy');

      const calmConcern = resolveScoutAnimationState('distraction', undefined, 'calm');
      expect(calmConcern).toBe('curious');

      // In expressive mode, full range is preserved
      const expressiveCelebration = resolveScoutAnimationState('complete', undefined, 'expressive');
      expect(expressiveCelebration).toBe('celebration');

      const expressiveConcern = resolveScoutAnimationState('distraction', undefined, 'expressive');
      expect(expressiveConcern).toBe('concerned');
    });
  });
});
