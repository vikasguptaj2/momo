import type { DialogueItem } from './content_schema.js';
import coreDialogues from '../../content/scout/core_dialogues.json';
import branchingDialogues from '../../content/scout/branching_dialogues.json';
import p3SocialDialogues from '../../content/scout/p3_social.json';

export const RAW_CORE_DIALOGUES: DialogueItem[] = coreDialogues as unknown as DialogueItem[];
export const RAW_BRANCHING_DIALOGUES: DialogueItem[] = branchingDialogues as unknown as DialogueItem[];
export const RAW_P3_SOCIAL_DIALOGUES: DialogueItem[] = p3SocialDialogues as unknown as DialogueItem[];

export const SCOUT_FULL_CATALOGUE: DialogueItem[] = [
  ...RAW_CORE_DIALOGUES,
  ...RAW_BRANCHING_DIALOGUES,
  ...RAW_P3_SOCIAL_DIALOGUES
];

/**
 * Returns an un-flagged production catalogue (feature flags excluded by default).
 */
export function getActiveScoutCatalogue(activeFeatureFlags: string[] = []): DialogueItem[] {
  return SCOUT_FULL_CATALOGUE.filter(item => {
    if (!item.featureFlag) return true;
    return activeFeatureFlags.includes(item.featureFlag);
  });
}
