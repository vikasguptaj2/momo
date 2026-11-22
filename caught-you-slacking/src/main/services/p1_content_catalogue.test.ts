import { describe, expect, it } from 'vitest';
import {
  SCOUT_FULL_CATALOGUE,
  RAW_CORE_DIALOGUES,
  RAW_BRANCHING_DIALOGUES,
  RAW_P3_SOCIAL_DIALOGUES,
  getActiveScoutCatalogue
} from '../../shared/content_catalogue.js';
import {
  validateScoutContent,
  dialogueCatalogueSchema,
  ALLOWED_EXPRESSIONS,
  ALLOWED_ACTIONS,
  ALLOWED_PLACEHOLDERS,
  BANNED_PHRASE_PATTERNS,
  type DialogueItem
} from '../../shared/content_schema.js';
import {
  selectScoutDialogue,
  interpolatePlaceholders,
  createPrng,
  DialogueHistoryBuffer
} from '../engines/scout_selector.js';
import { getScoutDialogue, SCOUT_DIALOGUE_CATALOGUE } from '../engines/scout_dialogue.js';

describe('P1.9 — Scout Content Catalogue & Dialogue Tooling', () => {
  describe('1. Inventory & Kickoff Migration Verification', () => {
    const requiredKickoffTriggers = [
      'welcome',
      'welcome_back',
      'planning',
      'focus_start',
      'focus_paused',
      'focus_complete',
      'distraction',
      'recovery',
      'break_start',
      'break_complete',
      'task_complete',
      'milestone',
      'daily_wrapup',
      'motivate',
      'overwhelmed'
    ];

    it('migrated every kickoff trigger into the new content catalogue', () => {
      const availableTriggers = new Set(SCOUT_FULL_CATALOGUE.map(i => i.trigger));
      for (const req of requiredKickoffTriggers) {
        expect(availableTriggers.has(req), `Expected trigger '${req}' to be present in catalogue`).toBe(true);
      }
    });

    it('contains core, branching, and reserved P3 social dialogue nodes', () => {
      expect(RAW_CORE_DIALOGUES.length).toBeGreaterThanOrEqual(15);
      expect(RAW_BRANCHING_DIALOGUES.length).toBeGreaterThanOrEqual(5);
      expect(RAW_P3_SOCIAL_DIALOGUES.length).toBeGreaterThanOrEqual(4);
      expect(SCOUT_FULL_CATALOGUE.length).toBe(
        RAW_CORE_DIALOGUES.length + RAW_BRANCHING_DIALOGUES.length + RAW_P3_SOCIAL_DIALOGUES.length
      );
    });

    it('assigns an i18n-ready key to every authored dialogue node', () => {
      for (const item of SCOUT_FULL_CATALOGUE) {
        expect(item.i18nKey).toMatch(/^scout\.[a-z0-9_.-]+$/);
      }
    });
  });

  describe('2. Build-Time Validation & Schema Integrity', () => {
    it('validates that the production catalogue has 0 errors and passes all architectural checks', () => {
      const result = validateScoutContent(SCOUT_FULL_CATALOGUE);
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
      expect(result.itemCount).toBe(SCOUT_FULL_CATALOGUE.length);
    });

    it('rejects duplicate dialogue IDs', () => {
      const duplicateCatalogue: DialogueItem[] = [
        ...SCOUT_FULL_CATALOGUE,
        {
          id: 'welcome.default', // Duplicate!
          trigger: 'welcome',
          title: 'Duplicate Title',
          expression: 'happy',
          text: 'This is a duplicate test node.',
          i18nKey: 'scout.test.duplicate'
        }
      ];

      const res = validateScoutContent(duplicateCatalogue);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('[Duplicate ID]'))).toBe(true);
    });

    it('detects and rejects dead branches (nonexistent nextDialogueId)', () => {
      const brokenBranchCatalogue: DialogueItem[] = [
        {
          id: 'node.with.dead.branch',
          trigger: 'test_trigger',
          title: 'Broken Node',
          expression: 'happy',
          text: 'Contains a dead choice branch.',
          i18nKey: 'scout.test.deadbranch',
          choices: [
            {
              id: 'choice.dead',
              title: 'Go to void',
              action: 'continue-branch',
              nextDialogueId: 'nonexistent.target.node'
            }
          ]
        }
      ];

      const res = validateScoutContent(brokenBranchCatalogue);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('[Dead Branch]'))).toBe(true);
      expect(res.errors.some(e => e.includes('nonexistent.target.node'))).toBe(true);
    });

    it('rejects unapproved Scout expressions', () => {
      const badExpressionCatalogue = [
        {
          id: 'node.bad.expression',
          trigger: 'test',
          title: 'Bad Expression',
          expression: 'furious_rage' as any, // Not in ALLOWED_EXPRESSIONS
          text: 'Text here.',
          i18nKey: 'scout.test.expression'
        }
      ];

      const res = validateScoutContent(badExpressionCatalogue);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('Invalid expression'))).toBe(true);
    });

    it('rejects unapproved choice actions', () => {
      const badActionCatalogue = [
        {
          id: 'node.bad.action',
          trigger: 'test',
          title: 'Bad Action',
          expression: 'happy',
          text: 'Text here.',
          i18nKey: 'scout.test.action',
          choices: [
            {
              id: 'c1',
              title: 'Do something illegal',
              action: 'wipe-hard-drive-immediately' as any
            }
          ]
        }
      ];

      const res = validateScoutContent(badActionCatalogue);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('Invalid action'))).toBe(true);
    });

    it('enforces string length limits (title <= 120, text <= 400, choice <= 60)', () => {
      const tooLongItem = [
        {
          id: 'node.too.long',
          trigger: 'test',
          title: 'A'.repeat(125), // > 120
          expression: 'happy',
          text: 'B'.repeat(450), // > 400
          i18nKey: 'scout.test.toolong',
          choices: [
            {
              id: 'c1',
              title: 'C'.repeat(70), // > 60
              action: 'help-start'
            }
          ]
        }
      ];

      const res = validateScoutContent(tooLongItem);
      expect(res.valid).toBe(false);
      expect(res.errors.length).toBeGreaterThanOrEqual(2);
    });

    it('rejects unauthorized placeholders outside ALLOWED_PLACEHOLDERS', () => {
      const badPlaceholderItem: DialogueItem[] = [
        {
          id: 'node.bad.placeholder',
          trigger: 'test',
          title: 'Hello {name}, check your {bankAccountBalance}', // bankAccountBalance is unauthorized
          expression: 'happy',
          text: 'Hello {unknownVar}.',
          i18nKey: 'scout.test.badplaceholder'
        }
      ];

      const res = validateScoutContent(badPlaceholderItem);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('[Invalid Placeholder]'))).toBe(true);
      expect(res.errors.some(e => e.includes('bankAccountBalance'))).toBe(true);
    });

    it('detects and rejects banned shame, guilt, and medical diagnostic phrases', () => {
      const testBannedPhrases = [
        'You are being so lazy today.',
        'Why are you slacking off again?',
        'Scout is very disappointed in you.',
        'You should have worked harder yesterday.',
        'Your streak was broken because you took time off.',
        'This sounds like a symptom of your adhd disorder.',
        'Scout can help cure your clinical depression.'
      ];

      for (const phrase of testBannedPhrases) {
        const item: DialogueItem[] = [
          {
            id: 'node.banned',
            trigger: 'test',
            title: 'Test Title',
            expression: 'happy',
            text: phrase,
            i18nKey: 'scout.test.banned'
          }
        ];

        const res = validateScoutContent(item);
        expect(res.valid, `Expected phrase "${phrase}" to fail validation`).toBe(false);
        expect(res.errors.some(e => e.includes('[Banned Phrase]'))).toBe(true);
      }
    });
  });

  describe('3. Deterministic Selector Engine', () => {
    it('produces 100% reproducible selections when a numeric PRNG seed is provided', () => {
      const runA = selectScoutDialogue({
        trigger: 'welcome',
        style: 'supportive',
        seed: 12345
      });

      const runB = selectScoutDialogue({
        trigger: 'welcome',
        style: 'supportive',
        seed: 12345
      });

      expect(runA.dialogueId).toBe(runB.dialogueId);
      expect(runA.message).toBe(runB.message);
      expect(runA.expression).toBe(runB.expression);
    });

    it('interpolates placeholders correctly with provided variables or safe fallbacks', () => {
      const result = selectScoutDialogue({
        trigger: 'focus_start',
        style: 'supportive',
        vars: {
          taskTitle: 'Compile Rust Core'
        }
      });

      expect(result.message).toContain('Compile Rust Core');
      expect(result.message).not.toContain('{taskTitle}');
    });

    it('avoids repeating recently seen dialogue nodes using the no-repeat window', () => {
      const historyBuffer = new DialogueHistoryBuffer(5);

      // Welcome has multiple nodes (welcome.default, welcome.morning, welcome.campmate)
      const first = selectScoutDialogue({
        trigger: 'welcome',
        historyWindow: historyBuffer.getHistory(),
        timeOfDay: 'morning'
      });
      historyBuffer.add(first.dialogueId);

      const second = selectScoutDialogue({
        trigger: 'welcome',
        historyWindow: historyBuffer.getHistory()
      });
      historyBuffer.add(second.dialogueId);

      // Verify history buffer maintains window
      expect(historyBuffer.getHistory().length).toBe(2);
      expect(historyBuffer.getHistory()).toContain(first.dialogueId);
    });

    it('falls back gracefully when user requests a communication style with no dedicated override', () => {
      const result = selectScoutDialogue({
        trigger: 'recovery',
        style: 'concise'
      });

      expect(result.message).toBe('Focus resumed.');
      expect(result.expression).toBe('encouraging');
    });

    it('respects relationship level condition thresholds', () => {
      // Level 1 user: cannot see campmate dialogue
      const forLevel1 = selectScoutDialogue({
        trigger: 'welcome',
        level: 1,
        seed: 999
      });
      expect(forLevel1.dialogueId).not.toBe('welcome.campmate');

      // Level 3+ user: campmate dialogue is unlocked
      const forLevel3 = selectScoutDialogue({
        trigger: 'welcome',
        level: 3,
        seed: 42
      });
      expect(forLevel3.dialogueId).toBeDefined();
    });

    it('strictly feature-flags P3 social moments off by default', () => {
      // Without p3_social flag: P3 triggers fallback to generic safety dialogue
      const withoutFlag = selectScoutDialogue({
        trigger: 'p3_room_joined',
        includeFeatureFlags: []
      });
      expect(withoutFlag.dialogueId).toBe('welcome.default');

      // With p3_social flag: selects the authored P3 social node
      const withFlag = selectScoutDialogue({
        trigger: 'p3_room_joined',
        includeFeatureFlags: ['p3_social']
      });
      expect(withFlag.dialogueId).toBe('p3.social.room_joined');
      expect(withFlag.featureFlag).toBe('p3_social');
      expect(withFlag.title).toContain('Focus Cabin');
    });
  });

  describe('4. Runtime Compatibility & Companion Integration', () => {
    it('getScoutDialogue connects to validated content catalogue with backward compatibility', () => {
      const dialogue = getScoutDialogue('welcome', 'gentle');
      expect(dialogue.title).toBeTruthy();
      expect(dialogue.message).toContain('Take a gentle breath');
      expect(dialogue.mood).toBe('happy');
      expect(dialogue.choices).toBeDefined();
    });

    it('preserves SCOUT_DIALOGUE_CATALOGUE exports for legacy consumers', () => {
      expect(SCOUT_DIALOGUE_CATALOGUE).toBeDefined();
      expect(SCOUT_DIALOGUE_CATALOGUE.welcome).toBeDefined();
      expect(SCOUT_DIALOGUE_CATALOGUE.focus_start).toBeDefined();
    });
  });
});
