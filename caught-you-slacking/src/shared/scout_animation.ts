import type { CompanionEvent, ScoutMood, ScoutPersonality } from './types.js';

export type ScoutAnimationState =
  | 'idle'
  | 'focused'
  | 'curious'
  | 'happy'
  | 'concerned'
  | 'resting'
  | 'encouraging'
  | 'celebration';

export const SCOUT_ANIMATION_STATES: readonly ScoutAnimationState[] = [
  'idle',
  'focused',
  'curious',
  'happy',
  'concerned',
  'resting',
  'encouraging',
  'celebration'
] as const;

export type ScoutGesture = 'pet' | 'highfive' | 'stretch' | 'listen';

export type ScoutSoundCategory = 'focus' | 'break' | 'milestone' | 'interaction' | 'nudge';

export type ScoutIdleAnimation = 'subtle' | 'playful' | 'none';

export type ScoutExpressionStyle = 'expressive' | 'calm' | 'minimal';

export interface SoundEligibilityOptions {
  soundEnabled: boolean;
  isMuted: boolean;
  isQuietHours: boolean;
  volume: number; // 0 - 100
  category: ScoutSoundCategory;
  categoryPreferences?: {
    focus?: boolean;
    break?: boolean;
    milestone?: boolean;
    interaction?: boolean;
    nudge?: boolean;
  };
}

export interface SoundEligibilityResult {
  eligible: boolean;
  reason?: 'sound_disabled' | 'companion_muted' | 'quiet_hours' | 'volume_zero' | 'category_disabled';
  effectiveGain: number; // 0.0 to 0.15 max
}

export function isSoundEligible(opts: SoundEligibilityOptions): SoundEligibilityResult {
  if (!opts.soundEnabled) {
    return { eligible: false, reason: 'sound_disabled', effectiveGain: 0 };
  }
  if (opts.isMuted) {
    return { eligible: false, reason: 'companion_muted', effectiveGain: 0 };
  }
  if (opts.isQuietHours) {
    return { eligible: false, reason: 'quiet_hours', effectiveGain: 0 };
  }
  if (opts.volume <= 0) {
    return { eligible: false, reason: 'volume_zero', effectiveGain: 0 };
  }

  const catPrefs = opts.categoryPreferences ?? {};
  const isCatEnabled = catPrefs[opts.category] !== false;
  if (!isCatEnabled) {
    return { eligible: false, reason: 'category_disabled', effectiveGain: 0 };
  }

  // Max comfortable gain is 0.15 (gentle background sound, never jarring or startling)
  const clampedVol = Math.max(0, Math.min(100, Math.floor(opts.volume)));
  const effectiveGain = (clampedVol / 100) * 0.15;

  return { eligible: true, effectiveGain };
}

export function resolveScoutAnimationState(
  kind: CompanionEvent['kind'],
  explicitMood?: ScoutMood,
  expressionStyle: ScoutExpressionStyle = 'expressive'
): ScoutAnimationState {
  let baseState: ScoutAnimationState;

  if (explicitMood) {
    switch (explicitMood) {
      case 'celebration':
      case 'celebrating':
        baseState = 'celebration';
        break;
      case 'thoughtful':
        baseState = 'curious';
        break;
      case 'idle':
        baseState = 'idle';
        break;
      case 'focused':
        baseState = 'focused';
        break;
      case 'curious':
        baseState = 'curious';
        break;
      case 'happy':
        baseState = 'happy';
        break;
      case 'concerned':
        baseState = 'concerned';
        break;
      case 'resting':
        baseState = 'resting';
        break;
      case 'encouraging':
        baseState = 'encouraging';
        break;
      default:
        baseState = 'happy';
    }
  } else {
    switch (kind) {
      case 'distraction':
        baseState = 'concerned';
        break;
      case 'complete':
      case 'milestone':
      case 'task_complete':
        baseState = 'celebration';
        break;
      case 'focus':
      case 'timer':
        baseState = 'focused';
        break;
      case 'break':
        baseState = 'resting';
        break;
      case 'idle':
        baseState = 'idle';
        break;
      case 'productive':
      case 'recovery':
        baseState = 'encouraging';
        break;
      case 'checkin':
      case 'planning':
        baseState = 'curious';
        break;
      case 'wrapup':
      case 'welcome':
      default:
        baseState = 'happy';
    }
  }

  // Expression style modifiers
  if (expressionStyle === 'minimal') {
    if (baseState === 'resting' || baseState === 'idle') return 'resting';
    return 'happy';
  }

  if (expressionStyle === 'calm') {
    if (baseState === 'celebration') return 'happy';
    if (baseState === 'concerned') return 'curious';
  }

  return baseState;
}

export interface GestureReaction {
  message: string;
  animation: ScoutAnimationState;
  soundCategory: ScoutSoundCategory;
}

export function getGestureReaction(
  gesture: ScoutGesture,
  personality: ScoutPersonality = 'supportive'
): GestureReaction {
  switch (gesture) {
    case 'pet': {
      const messages: Record<ScoutPersonality, string> = {
        supportive: 'Scout leans in gently with a content tail wag. 🐾',
        concise: 'Content tail wag. 🐾',
        curious: 'Scout tilts his head, eyes bright and appreciative. 🐾',
        playful: 'Scout does a happy little wiggle! 🐾',
        cheeky: 'Scout accepts your tribute and demands another! 🐾'
      };
      return {
        message: messages[personality] || messages.supportive,
        animation: 'happy',
        soundCategory: 'interaction'
      };
    }
    case 'highfive': {
      const messages: Record<ScoutPersonality, string> = {
        supportive: 'High-five! We are doing this together. ✋',
        concise: 'High-five. Solid step. ✋',
        curious: 'Paw bump! Onward to the next small insight. ✋',
        playful: 'Up high! That was a solid win. ✋',
        cheeky: 'Paws up! Don’t leave Scout hanging. ✋'
      };
      return {
        message: messages[personality] || messages.supportive,
        animation: 'celebration',
        soundCategory: 'milestone'
      };
    }
    case 'stretch': {
      const messages: Record<ScoutPersonality, string> = {
        supportive: 'Scout stretches his front paws and takes a slow, grounding breath with you. 🧘',
        concise: 'Deep breath in, slow exhale. 🧘',
        curious: 'Scout rolls onto his side and relaxes his shoulders. Deep breath in, slow breath out. 🧘',
        playful: 'A big downward dog stretch! Shake off the tension. 🧘',
        cheeky: 'Even champions need to stretch. Unhunch those shoulders! 🧘'
      };
      return {
        message: messages[personality] || messages.supportive,
        animation: 'resting',
        soundCategory: 'break'
      };
    }
    case 'listen': {
      const messages: Record<ScoutPersonality, string> = {
        supportive: 'Scout perks up an ear and listens attentively. Take your time. 👂',
        concise: 'Listening. 👂',
        curious: 'Scout leans in with interest. What is on your mind? 👂',
        playful: 'Ears perked and ready! What is the scoop? 👂',
        cheeky: 'All ears! What is the latest update, partner? 👂'
      };
      return {
        message: messages[personality] || messages.supportive,
        animation: 'curious',
        soundCategory: 'interaction'
      };
    }
  }
}

export interface VoiceEngineCapability {
  available: boolean;
  engineName: string;
  isLocalOnly: boolean;
  reason: string;
}

export interface VoiceSpeechOptions {
  voiceEnabled: boolean;
  isMuted: boolean;
  isQuietHours: boolean;
  volume: number; // 0 - 100
  rate?: number;
  pitch?: number;
}

export interface VoiceSpeechResult {
  canSpeak: boolean;
  reason?: 'voice_disabled' | 'companion_muted' | 'quiet_hours' | 'volume_zero' | 'speech_unavailable' | 'empty_text';
  effectiveVolume: number; // 0.0 - 1.0
  textToSpeak: string;
}

/**
 * Strips cosmetic emojis from text for clean, natural speech pronunciation
 * while preserving truthful 1:1 textual meaning.
 */
export function cleanSpeechText(text: string): string {
  if (!text) return '';
  return text
    .replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{1F1E0}-\u{1F1FF}]|🐾|✋|🧘|👂|✦|✨|💭|💤/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Evaluates whether Scout voice line speech is permitted.
 * Strictly gated: voice must be explicitly enabled, not muted, not in quiet hours, volume > 0,
 * and synthesis engine available. Spoken line is strictly identical to on-screen text.
 */
export function isVoiceEligible(
  text: string,
  options: VoiceSpeechOptions,
  hasSynthesis: boolean
): VoiceSpeechResult {
  if (!text || !text.trim()) {
    return { canSpeak: false, reason: 'empty_text', effectiveVolume: 0, textToSpeak: '' };
  }
  if (!options.voiceEnabled) {
    return { canSpeak: false, reason: 'voice_disabled', effectiveVolume: 0, textToSpeak: '' };
  }
  if (options.isMuted) {
    return { canSpeak: false, reason: 'companion_muted', effectiveVolume: 0, textToSpeak: '' };
  }
  if (options.isQuietHours) {
    return { canSpeak: false, reason: 'quiet_hours', effectiveVolume: 0, textToSpeak: '' };
  }
  if (options.volume <= 0) {
    return { canSpeak: false, reason: 'volume_zero', effectiveVolume: 0, textToSpeak: '' };
  }
  if (!hasSynthesis) {
    return { canSpeak: false, reason: 'speech_unavailable', effectiveVolume: 0, textToSpeak: '' };
  }

  const clampedVol = Math.max(0, Math.min(100, Math.floor(options.volume)));
  const clean = cleanSpeechText(text);

  return {
    canSpeak: Boolean(clean),
    reason: clean ? undefined : 'empty_text',
    effectiveVolume: clampedVol / 100,
    textToSpeak: clean
  };
}

export function evaluateVoiceCapability(synthAvailable: boolean, localVoicesCount: number): VoiceEngineCapability {
  if (!synthAvailable) {
    return {
      available: false,
      engineName: 'None',
      isLocalOnly: true,
      reason: 'No speech synthesis engine detected in this browser/runtime environment.'
    };
  }
  if (localVoicesCount === 0) {
    return {
      available: false,
      engineName: 'None',
      isLocalOnly: true,
      reason: 'No local offline voices detected. CaughtYouSlacking strictly prohibits cloud speech services.'
    };
  }
  return {
    available: true,
    engineName: 'Local System Speech Synthesizer',
    isLocalOnly: true,
    reason: 'Offline local voice synthesizer available. All speech stays entirely on this device.'
  };
}
