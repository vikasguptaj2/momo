import {
  type DialogueChoice,
  type DialogueItem,
  type ScoutContentExpression
} from '../../shared/content_schema.js';
import { SCOUT_FULL_CATALOGUE } from '../../shared/content_catalogue.js';

export interface DialogueSelectorContext {
  trigger: string;
  style?: string;
  level?: number;
  timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'night' | 'work_hours' | 'quiet_hours';
  vars?: Record<string, string | number | undefined | null>;
  seed?: number;
  historyWindow?: string[];
  includeFeatureFlags?: string[];
  catalogue?: DialogueItem[];
}

export interface SelectedDialogueResult {
  dialogueId: string;
  trigger: string;
  title: string;
  message: string;
  expression: ScoutContentExpression;
  choices?: DialogueChoice[];
  i18nKey: string;
  featureFlag?: string;
}

/**
 * Creates a deterministic PRNG using the Mulberry32 algorithm when a seed is provided,
 * or defaults to Math.random.
 */
export function createPrng(seed?: number): () => number {
  if (typeof seed !== 'number' || isNaN(seed)) {
    return Math.random;
  }
  let s = seed >>> 0;
  return function () {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Interpolates recognized placeholders safely into text templates.
 */
export function interpolatePlaceholders(
  template: string,
  vars: Record<string, string | number | undefined | null> = {}
): string {
  const safeVars: Record<string, string> = {
    name: String(vars.name || 'Friend'),
    goal: String(vars.goal || 'your goal'),
    taskTitle: String(vars.taskTitle || 'your task'),
    minutes: String(vars.minutes || '25'),
    milestoneTitle: String(vars.milestoneTitle || 'a milestone'),
    workspaceName: String(vars.workspaceName || 'your workspace')
  };

  return template.replace(/\{(\w+)\}/g, (fullMatch, key: string) => {
    return key in safeVars ? safeVars[key]! : fullMatch;
  });
}

/**
 * Deterministically selects a dialogue item from the validated catalogue
 * matching triggers, style preferences, relationship levels, time-of-day,
 * and no-repeat history windows.
 */
export function selectScoutDialogue(context: DialogueSelectorContext): SelectedDialogueResult {
  const catalogue = context.catalogue || SCOUT_FULL_CATALOGUE;
  const trigger = context.trigger;
  const style = context.style || 'supportive';
  const level = typeof context.level === 'number' ? context.level : 1;
  const timeOfDay = context.timeOfDay;
  const historyWindow = context.historyWindow || [];
  const activeFlags = context.includeFeatureFlags || [];
  const random = createPrng(context.seed);

  // 1. Filter by trigger and feature flags
  let candidates = catalogue.filter(item => {
    if (item.trigger !== trigger) return false;
    if (item.featureFlag && !activeFlags.includes(item.featureFlag)) return false;
    return true;
  });

  // If no candidates exist for trigger, fall back to welcome.default or generic
  if (candidates.length === 0) {
    const fallbackItem = catalogue.find(i => i.id === 'welcome.default') || catalogue[0];
    if (!fallbackItem) {
      return {
        dialogueId: 'fallback.safety',
        trigger,
        title: 'Scout is here.',
        message: 'I am by your side.',
        expression: 'happy',
        i18nKey: 'scout.fallback.safety'
      };
    }
    candidates = [fallbackItem];
  }

  // 2. Filter by relationship level constraints
  const levelMatched = candidates.filter(item => {
    if (item.conditions?.minLevel !== undefined && level < item.conditions.minLevel) return false;
    if (item.conditions?.maxLevel !== undefined && level > item.conditions.maxLevel) return false;
    return true;
  });
  if (levelMatched.length > 0) {
    candidates = levelMatched;
  }

  // 3. Filter by time of day if specified
  if (timeOfDay) {
    const timeMatched = candidates.filter(item => item.conditions?.timeOfDay === timeOfDay);
    if (timeMatched.length > 0) {
      candidates = timeMatched;
    }
  } else {
    const noTimeConstraint = candidates.filter(item => !item.conditions?.timeOfDay);
    if (noTimeConstraint.length > 0) {
      candidates = noTimeConstraint;
    }
  }

  // 4. Style-specific candidate prioritization
  const styleMatched = candidates.filter(item => {
    if (!item.conditions?.style) return false;
    if (Array.isArray(item.conditions.style)) return item.conditions.style.includes(style);
    return item.conditions.style === style;
  });
  if (styleMatched.length > 0) {
    candidates = styleMatched;
  }

  // 5. No-Repeat Window Filtering
  let availableCandidates = candidates;
  if (candidates.length > 1 && historyWindow.length > 0) {
    const unrepeated = candidates.filter(item => !historyWindow.includes(item.id));
    if (unrepeated.length > 0) {
      availableCandidates = unrepeated;
    }
  }

  // 6. Select candidate using PRNG
  const pickIndex = Math.floor(random() * availableCandidates.length);
  const pickedItem = availableCandidates[pickIndex] || availableCandidates[0]!;

  // 7. Resolve text with style fallback hierarchy:
  // messages[style] -> messages.supportive -> variants[picked] -> text
  let rawMessage = '';
  if (pickedItem.messages && style in pickedItem.messages && pickedItem.messages[style]) {
    rawMessage = pickedItem.messages[style]!;
  } else if (pickedItem.messages && 'supportive' in pickedItem.messages && pickedItem.messages.supportive) {
    rawMessage = pickedItem.messages.supportive;
  } else if (pickedItem.variants && pickedItem.variants.length > 0) {
    const variantIndex = Math.floor(random() * pickedItem.variants.length);
    rawMessage = pickedItem.variants[variantIndex] || pickedItem.text;
  } else {
    rawMessage = pickedItem.text;
  }

  // 8. Interpolate placeholders
  const title = interpolatePlaceholders(pickedItem.title, context.vars);
  const message = interpolatePlaceholders(rawMessage, context.vars);

  // Interpolate choice titles/details if present
  const choices = pickedItem.choices?.map(c => ({
    ...c,
    title: interpolatePlaceholders(c.title, context.vars),
    detail: c.detail ? interpolatePlaceholders(c.detail, context.vars) : undefined
  }));

  return {
    dialogueId: pickedItem.id,
    trigger: pickedItem.trigger,
    title,
    message,
    expression: pickedItem.expression as ScoutContentExpression,
    choices,
    i18nKey: pickedItem.i18nKey,
    featureFlag: pickedItem.featureFlag
  };
}

/**
 * Ring buffer helper to maintain no-repeat history.
 */
export class DialogueHistoryBuffer {
  private buffer: string[] = [];

  constructor(private readonly maxSize = 10) {}

  add(id: string): void {
    if (!id) return;
    this.buffer.push(id);
    if (this.buffer.length > this.maxSize) {
      this.buffer.shift();
    }
  }

  getHistory(): string[] {
    return [...this.buffer];
  }

  clear(): void {
    this.buffer = [];
  }
}
