import { z } from 'zod';
import type { CommunicationStyle, ScoutPersonality } from './types.js';

export const ALLOWED_EXPRESSIONS = [
  'happy',
  'encouraging',
  'focused',
  'resting',
  'concerned',
  'celebrating',
  'thoughtful',
  'proud',
  'sleepy',
  'idle',
  'curious'
] as const;

export type ScoutContentExpression = (typeof ALLOWED_EXPRESSIONS)[number];

export const ALLOWED_ACTIONS = [
  'help-start',
  'open-missions',
  'open-workspaces',
  'start-short-focus',
  'take-break',
  'open-focus',
  'resume-focus',
  'open-reports',
  'open-journal',
  'motivate',
  'celebrate',
  'continue-branch',
  'dismiss',
  'p3-send-cheer',
  'p3-join-room'
] as const;

export const ALLOWED_PLACEHOLDERS = [
  'name',
  'goal',
  'taskTitle',
  'minutes',
  'milestoneTitle',
  'workspaceName'
] as const;

export const BANNED_PHRASE_PATTERNS = [
  // Shame, guilt, moralizing, demeaning language
  { name: 'lazy', pattern: /\blazy\b/i },
  { name: 'slack / slacking', pattern: /\bslack(ing)?\b/i },
  { name: 'ashamed', pattern: /\bashamed\b/i },
  { name: 'disappointed', pattern: /\bdisappointed\b/i },
  { name: 'guilt', pattern: /\bguilt(y)?\b/i },
  { name: 'should have', pattern: /\bshould\s+have\b/i },
  { name: 'failure / failed', pattern: /\bfail(ure|ed)?\b/i },
  { name: 'pathetic', pattern: /\bpathetic\b/i },
  { name: 'waste of time', pattern: /\bwaste\s+of\s+time\b/i },
  { name: 'punishment', pattern: /\bpunish(ment)?\b/i },
  { name: 'falling behind', pattern: /\bfalling\s+behind\b/i },
  { name: 'streak tracking / loss', pattern: /\bstreak(\s+\w+){0,3}\s*(lost|broken|reset|ended|loss)?\b/i },
  { name: 'bad work', pattern: /\bbad\s+work\b/i },
  { name: 'poor effort', pattern: /\bpoor\s+effort\b/i },
  { name: 'unacceptable', pattern: /\bunacceptable\b/i },
  // Medical, psychiatric, or clinical diagnostic claims
  { name: 'adhd', pattern: /\badhd\b/i },
  { name: 'depression / depressed', pattern: /\bdepress(ion|ed)?\b/i },
  { name: 'anxiety', pattern: /\banxiety\b/i },
  { name: 'disorder', pattern: /\bdisorder\b/i },
  { name: 'cure', pattern: /\bcure\b/i },
  { name: 'therapy', pattern: /\btherapy\b/i },
  { name: 'medication', pattern: /\bmedicat(ion|ed)\b/i },
  { name: 'diagnosis', pattern: /\bdiagnos(is|e|ed|ing)?\b/i },
  { name: 'mental illness', pattern: /\bmental\s+illness\b/i }
];

export const dialogueChoiceSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(60),
  action: z.string().refine(a => (ALLOWED_ACTIONS as readonly string[]).includes(a), {
    message: `Invalid action. Must be one of: ${ALLOWED_ACTIONS.join(', ')}`
  }),
  detail: z.string().max(120).optional(),
  targetPage: z.string().optional(),
  nextDialogueId: z.string().optional()
});

export type DialogueChoice = z.infer<typeof dialogueChoiceSchema>;

export const dialogueConditionsSchema = z.object({
  style: z.union([z.string(), z.array(z.string())]).optional(),
  minLevel: z.number().int().min(1).max(5).optional(),
  maxLevel: z.number().int().min(1).max(5).optional(),
  timeOfDay: z.enum(['morning', 'afternoon', 'evening', 'night', 'work_hours', 'quiet_hours']).optional(),
  event: z.string().optional()
});

export type DialogueConditions = z.infer<typeof dialogueConditionsSchema>;

export const dialogueItemSchema = z.object({
  id: z.string().min(1).max(80),
  trigger: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  expression: z.string().refine(e => (ALLOWED_EXPRESSIONS as readonly string[]).includes(e), {
    message: `Invalid expression. Must be one of: ${ALLOWED_EXPRESSIONS.join(', ')}`
  }),
  text: z.string().min(1).max(400),
  messages: z.record(z.string(), z.string()).optional(),
  variants: z.array(z.string().min(1).max(400)).optional(),
  choices: z.array(dialogueChoiceSchema).optional(),
  conditions: dialogueConditionsSchema.optional(),
  featureFlag: z.string().optional(),
  i18nKey: z.string().min(1)
});

export type DialogueItem = z.infer<typeof dialogueItemSchema>;

export const dialogueCatalogueSchema = z.array(dialogueItemSchema);

export interface ContentValidationResult {
  valid: boolean;
  itemCount: number;
  errors: string[];
  warnings: string[];
}

/**
 * Validates a Scout dialogue catalogue against all P1.9 architectural criteria:
 * - Structural schema conformity (Zod)
 * - Globally unique IDs
 * - Known expressions and actions
 * - Absence of dead branches (every nextDialogueId references an existing node)
 * - String length boundaries (title <= 120, text <= 400, choice <= 60)
 * - Allowed placeholders only ({name}, {goal}, {taskTitle}, {minutes}, {milestoneTitle}, {workspaceName})
 * - Zero banned phrases (shame, guilt, moralizing, medical claims)
 */
export function validateScoutContent(catalogue: unknown): ContentValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const parseResult = dialogueCatalogueSchema.safeParse(catalogue);
  if (!parseResult.success) {
    for (const issue of parseResult.error.issues) {
      errors.push(`[Schema] ${issue.path.join('.')}: ${issue.message}`);
    }
    return { valid: false, itemCount: Array.isArray(catalogue) ? catalogue.length : 0, errors, warnings };
  }

  const items: DialogueItem[] = parseResult.data;
  const ids = new Set<string>();

  // 1. Uniqueness check
  for (const item of items) {
    if (ids.has(item.id)) {
      errors.push(`[Duplicate ID] '${item.id}' is declared more than once in the content catalogue.`);
    }
    ids.add(item.id);
  }

  // 2. Dead branches, placeholders, and banned phrase checks
  const placeholderRegex = /\{([^}]+)\}/g;

  for (const item of items) {
    // Check dead branches in choices
    if (item.choices) {
      for (const choice of item.choices) {
        if (choice.nextDialogueId && !ids.has(choice.nextDialogueId)) {
          errors.push(
            `[Dead Branch] Item '${item.id}' choice '${choice.id}' references nonexistent nextDialogueId: '${choice.nextDialogueId}'.`
          );
        }
      }
    }

    // Collect all text strings in this dialogue entry
    const textPool: string[] = [item.title, item.text];
    if (item.variants) textPool.push(...item.variants);
    if (item.messages) textPool.push(...Object.values(item.messages));
    if (item.choices) {
      for (const c of item.choices) {
        textPool.push(c.title);
        if (c.detail) textPool.push(c.detail);
      }
    }

    for (const str of textPool) {
      // 3. Placeholder validation
      let match: RegExpExecArray | null;
      const re = new RegExp(placeholderRegex);
      while ((match = re.exec(str)) !== null) {
        const ph = match[1]!;
        if (!(ALLOWED_PLACEHOLDERS as readonly string[]).includes(ph)) {
          errors.push(
            `[Invalid Placeholder] Item '${item.id}' contains unrecognized placeholder '{${ph}}'. Allowed: ${ALLOWED_PLACEHOLDERS.join(', ')}`
          );
        }
      }

      // 4. Banned phrases validation
      for (const banned of BANNED_PHRASE_PATTERNS) {
        if (banned.pattern.test(str)) {
          errors.push(
            `[Banned Phrase] Item '${item.id}' contains prohibited term or concept matching '${banned.name}': "${str.trim()}"`
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    itemCount: items.length,
    errors,
    warnings
  };
}
