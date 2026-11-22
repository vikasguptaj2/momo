/**
 * Build-time and CI content validation script (P1.9).
 * Exits with status 1 if any dialogue node contains:
 * - Duplicate IDs
 * - Dead branches (missing nextDialogueId)
 * - Invalid expressions or actions
 * - Unrecognized placeholders
 * - Banned shame/guilt/medical phrases
 */
import { SCOUT_FULL_CATALOGUE } from '../src/shared/content_catalogue.js';
import { validateScoutContent } from '../src/shared/content_schema.js';

console.log('🐾 Running Scout Content Catalogue Build-time Validator...');

const result = validateScoutContent(SCOUT_FULL_CATALOGUE);

if (!result.valid) {
  console.error(`\n❌ Content validation FAILED with ${result.errors.length} error(s):`);
  for (const error of result.errors) {
    console.error(`  - ${error}`);
  }
  process.exit(1);
}

console.log(`\n✅ Content validation PASSED: ${result.itemCount} items validated with 0 errors.`);
process.exit(0);
