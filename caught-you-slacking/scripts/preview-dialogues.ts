/**
 * CLI Dev Tool for Previewing and Simulating Scout Dialogues (P1.9).
 * Usage:
 *   npx tsx scripts/preview-dialogues.ts [trigger] [style] [level]
 * Example:
 *   npx tsx scripts/preview-dialogues.ts welcome gentle 2
 */
import { SCOUT_FULL_CATALOGUE } from '../src/shared/content_catalogue.js';
import { validateScoutContent } from '../src/shared/content_schema.js';
import { selectScoutDialogue } from '../src/main/engines/scout_selector.js';

const args = process.argv.slice(2);
const trigger = args[0] || 'welcome';
const style = args[1] || 'supportive';
const level = parseInt(args[2] || '1', 10);

console.log('====================================================');
console.log('🐾 SCOUT DIALOGUE PREVIEW TOOL (DEV CLI)');
console.log('====================================================');

// 1. Validation check
const validation = validateScoutContent(SCOUT_FULL_CATALOGUE);
if (!validation.valid) {
  console.error(`❌ Content Catalogue has ${validation.errors.length} validation errors:`);
  for (const err of validation.errors) {
    console.error(`  - ${err}`);
  }
} else {
  console.log(`✅ Catalogue Valid: ${validation.itemCount} dialogue nodes loaded with 0 errors.\n`);
}

// 2. Simulation
const selected = selectScoutDialogue({
  catalogue: SCOUT_FULL_CATALOGUE,
  trigger,
  style,
  level,
  timeOfDay: 'morning',
  vars: {
    name: 'Friend',
    taskTitle: 'Refactor Core Architecture',
    goal: 'Ship P1 Release'
  },
  includeFeatureFlags: ['p3_social']
});

console.log(`[Query] Trigger: "${trigger}" | Style: "${style}" | Level: ${level}`);
console.log('----------------------------------------------------');
console.log(`Dialogue ID : ${selected.dialogueId}`);
console.log(`Expression  : ${selected.expression}`);
console.log(`i18n Key    : ${selected.i18nKey}`);
console.log(`Title       : "${selected.title}"`);
console.log(`Message     : "${selected.message}"`);

if (selected.choices && selected.choices.length > 0) {
  console.log('\nChoices / Actions:');
  for (const c of selected.choices) {
    const branchInfo = c.nextDialogueId ? ` -> [Branch to: ${c.nextDialogueId}]` : '';
    console.log(`  - [${c.action}] "${c.title}"${branchInfo}${c.detail ? ` (${c.detail})` : ''}`);
  }
}

console.log('====================================================\n');
