import type { BasecampItemCategory, BasecampItemLayer, AdventurePathCamp } from '../../shared/types.js';
import { basecampItemDefSchema } from '../../shared/validation.js';

export interface BasecampUserCounts {
  focusSessions: number;
  tasks: number;
  rituals: number;
  morningRituals: number;
  reflections: number;
  recoveries: number;
  breaks: number;
  journalEntries: number;
  weeklyReviews: number;
}

export interface AuthoredBasecampItemDef {
  code: string;
  category: BasecampItemCategory;
  title: string;
  description: string;
  locationName: string;
  icon: string;
  layer?: BasecampItemLayer;
  defaultX?: number;
  defaultY?: number;
  defaultZ?: number;
  tierRequired?: number;
  isDefault: boolean;
  unlockConditionDescription: string;
  condition: (counts: BasecampUserCounts) => boolean;
}

export const AUTHORED_BASECAMP_ITEMS: readonly AuthoredBasecampItemDef[] = [
  // --- LOCATIONS & EXPEDITION ENVIRONMENTS ---
  {
    code: 'cozy-desk',
    category: 'environment',
    title: 'Cozy Desk Outpost',
    description: 'A warm, familiar wooden desk with soft amber lamplight, a notebook, and your warm drink. The grounded starting place for all focused work.',
    locationName: 'Basecamp Outpost',
    icon: '🏕️',
    layer: 'background',
    defaultX: 50,
    defaultY: 50,
    defaultZ: 0,
    tierRequired: 1,
    isDefault: true,
    unlockConditionDescription: 'Starter basecamp location available by default.',
    condition: () => true
  },
  {
    code: 'trail-camp',
    category: 'environment',
    title: 'Pine Ridge Trail Camp',
    description: 'A peaceful clearing sheltered by towering pine trees, featuring a stone campfire ring and crisp mountain air.',
    locationName: 'Pine Ridge Clearing',
    icon: '🌲',
    layer: 'background',
    defaultX: 50,
    defaultY: 50,
    defaultZ: 0,
    tierRequired: 2,
    isDefault: true,
    unlockConditionDescription: 'Starter expedition location available by default.',
    condition: () => true
  },
  {
    code: 'mountain-outlook',
    category: 'environment',
    title: 'Highland Mountain Outlook',
    description: 'A sweeping scenic overlook above mist-covered valleys. An expansive view that puts daily friction in perspective.',
    locationName: 'Highland Summit',
    icon: '🏔️',
    layer: 'background',
    defaultX: 50,
    defaultY: 50,
    defaultZ: 0,
    tierRequired: 3,
    isDefault: false,
    unlockConditionDescription: 'Complete 5 tasks on your mission board.',
    condition: c => c.tasks >= 5
  },
  {
    code: 'fireside-library',
    category: 'environment',
    title: 'Valley Archive Fireside',
    description: 'A quiet reading retreat lined with bookshelves, deep leather armchairs, and a crackling stone hearth.',
    locationName: 'Valley Archive',
    icon: '📚',
    layer: 'background',
    defaultX: 50,
    defaultY: 50,
    defaultZ: 0,
    tierRequired: 4,
    isDefault: false,
    unlockConditionDescription: 'Complete 3 session reflections.',
    condition: c => c.reflections >= 3
  },
  {
    code: 'starlit-observatory',
    category: 'environment',
    title: 'Astral Plateau Observatory',
    description: 'An open stone dome beneath quiet constellations. A peaceful sanctuary for reviewing how far you have journeyed.',
    locationName: 'Astral Plateau',
    icon: '🔭',
    layer: 'background',
    defaultX: 50,
    defaultY: 50,
    defaultZ: 0,
    tierRequired: 5,
    isDefault: false,
    unlockConditionDescription: 'Complete your first 7-day weekly review.',
    condition: c => c.weeklyReviews >= 1
  },

  // --- COMPANION ACCESSORIES ---
  {
    code: 'default-scarf',
    category: 'accessory',
    title: 'Golden Scarf',
    description: 'A hand-woven wool scarf in warm amber gold. Scout’s signature companion accessory for cool focus sessions.',
    locationName: 'Basecamp Outpost',
    icon: '🧣',
    layer: 'foreground',
    defaultX: 50,
    defaultY: 70,
    defaultZ: 5,
    isDefault: true,
    unlockConditionDescription: 'Equipped by default.',
    condition: () => true
  },
  {
    code: 'star-pin',
    category: 'accessory',
    title: 'Star Pin',
    description: 'A small brass pin that catches the light. A quiet reminder that showing up today is already enough.',
    locationName: 'Basecamp Outpost',
    icon: '⭐',
    layer: 'foreground',
    defaultX: 55,
    defaultY: 65,
    defaultZ: 6,
    isDefault: true,
    unlockConditionDescription: 'Equipped by default.',
    condition: () => true
  },
  {
    code: 'compass-badge',
    category: 'accessory',
    title: 'Compass Badge',
    description: 'A finely calibrated trail compass pinned to Scout’s lapel. Always points toward the next small step.',
    locationName: 'Pine Ridge Clearing',
    icon: '🧭',
    layer: 'foreground',
    defaultX: 45,
    defaultY: 65,
    defaultZ: 6,
    isDefault: false,
    unlockConditionDescription: 'Complete your first daily ritual check-in.',
    condition: c => c.rituals >= 1
  },
  {
    code: 'trail-goggles',
    category: 'accessory',
    title: 'Trail Goggles',
    description: 'Sturdy brass goggles with tinted lenses for shielding against distractions on rough terrain.',
    locationName: 'Highland Summit',
    icon: '🥽',
    layer: 'foreground',
    defaultX: 50,
    defaultY: 45,
    defaultZ: 7,
    isDefault: false,
    unlockConditionDescription: 'Complete 3 focus sprint sessions.',
    condition: c => c.focusSessions >= 3
  },
  {
    code: 'explorer-cap',
    category: 'accessory',
    title: 'Explorer Cap',
    description: 'A weathered canvas cap with a feather in the band, ready for all-weather persistence.',
    locationName: 'Valley Archive',
    icon: '🧢',
    layer: 'foreground',
    defaultX: 50,
    defaultY: 35,
    defaultZ: 8,
    isDefault: false,
    unlockConditionDescription: 'Complete 10 tasks on your mission board.',
    condition: c => c.tasks >= 10
  },

  // --- DESK & CAMPSITE DECORATIONS (Placeable, Moveable, Hideable) ---
  {
    code: 'canvas-tent',
    category: 'decoration',
    title: 'Sturdy Canvas Tent',
    description: 'A weather-proof expedition tent pitched securely on your campsite, providing a cozy shelter for rest between focus sessions.',
    locationName: 'Pine Ridge Clearing',
    icon: '⛺',
    layer: 'ground',
    defaultX: 20,
    defaultY: 35,
    defaultZ: 1,
    tierRequired: 2,
    isDefault: false,
    unlockConditionDescription: 'Unlocks at Campmate (Relationship Level 2) or complete 3 focus sessions.',
    condition: c => c.focusSessions >= 3
  },
  {
    code: 'stone-campfire',
    category: 'decoration',
    title: 'Crackling Campfire',
    description: 'A ring of river stones with glowing embers and a gentle flame, bringing warmth and cheer to your outdoor basecamp.',
    locationName: 'Pine Ridge Clearing',
    icon: '🔥',
    layer: 'ground',
    defaultX: 70,
    defaultY: 55,
    defaultZ: 2,
    tierRequired: 2,
    isDefault: false,
    unlockConditionDescription: 'Complete 2 focus sprints or 2 daily rituals.',
    condition: c => c.focusSessions >= 2 || c.rituals >= 2
  },
  {
    code: 'lantern',
    category: 'decoration',
    title: 'Lantern of Intent',
    description: 'A warm copper oil lamp that stays lit through early morning intentions and evening reviews.',
    locationName: 'Pine Ridge Clearing',
    icon: '🏮',
    layer: 'surface',
    defaultX: 45,
    defaultY: 65,
    defaultZ: 3,
    isDefault: false,
    unlockConditionDescription: 'Complete 3 daily rituals.',
    condition: c => c.rituals >= 3
  },
  {
    code: 'potted-succulent',
    category: 'decoration',
    title: 'Potted Succulent',
    description: 'A resilient jade plant in a ceramic mug on Scout’s desk. Requires little water and thrives on patient consistency.',
    locationName: 'Basecamp Outpost',
    icon: '🪴',
    layer: 'surface',
    defaultX: 30,
    defaultY: 65,
    defaultZ: 3,
    isDefault: true,
    unlockConditionDescription: 'Default desk companion.',
    condition: () => true
  },
  {
    code: 'wildwood-fern',
    category: 'decoration',
    title: 'Wildwood Fern',
    description: 'A lush potted fern collected from the forest edge, bringing fresh green vitality to your workspace.',
    locationName: 'Pine Ridge Clearing',
    icon: '🌿',
    layer: 'surface',
    defaultX: 85,
    defaultY: 45,
    defaultZ: 2,
    isDefault: false,
    unlockConditionDescription: 'Complete 3 session reflections.',
    condition: c => c.reflections >= 3
  },
  {
    code: 'autumn-wreath',
    category: 'decoration',
    title: 'Golden Autumn Wreath',
    description: 'A handcrafted seasonal wreath made from amber maple leaves, acorns, and dried pine twigs.',
    locationName: 'Basecamp Outpost',
    icon: '🍂',
    layer: 'background',
    defaultX: 18,
    defaultY: 18,
    defaultZ: 1,
    isDefault: false,
    unlockConditionDescription: 'Complete 2 daily rituals.',
    condition: c => c.rituals >= 2
  },
  {
    code: 'winter-evergreen',
    category: 'decoration',
    title: 'Frostpine Branch',
    description: 'A seasonal evergreen sprig with frosted needles and cedar aroma, placed gently by the campsite stones.',
    locationName: 'Highland Summit',
    icon: '🌲',
    layer: 'surface',
    defaultX: 75,
    defaultY: 25,
    defaultZ: 1,
    isDefault: false,
    unlockConditionDescription: 'Complete a weekly review.',
    condition: c => c.weeklyReviews >= 1
  },
  {
    code: 'field-notebook',
    category: 'decoration',
    title: 'Field Notebook',
    description: 'An embossed leather journal on Scout’s desk containing honest lessons learned and approved memories.',
    locationName: 'Valley Archive',
    icon: '📖',
    layer: 'surface',
    defaultX: 60,
    defaultY: 65,
    defaultZ: 3,
    isDefault: false,
    unlockConditionDescription: 'Write your first entry in the local journal or memory store.',
    condition: c => c.journalEntries >= 1
  },
  {
    code: 'golden-feather',
    category: 'decoration',
    title: 'Golden Feather',
    description: 'A rare gilded plumage found on the trail, awarded for returning with grace after a gentle nudge.',
    locationName: 'Highland Summit',
    icon: '🪶',
    layer: 'surface',
    defaultX: 50,
    defaultY: 75,
    defaultZ: 4,
    isDefault: false,
    unlockConditionDescription: 'Return to focus from 2 gentle distraction nudges.',
    condition: c => c.recoveries >= 2
  },

  // --- EXPEDITION MEMENTOS ---
  {
    code: 'first-summit',
    category: 'memento',
    title: 'First Summit Memento',
    description: 'A smooth river stone etched with a small mountain mark, commemorating your very first completed focus block.',
    locationName: 'Highland Summit',
    icon: '🪨',
    layer: 'surface',
    defaultX: 15,
    defaultY: 80,
    defaultZ: 2,
    isDefault: false,
    unlockConditionDescription: 'Complete your first focus sprint session.',
    condition: c => c.focusSessions >= 1
  },
  {
    code: 'morning-pioneer',
    category: 'memento',
    title: 'Morning Pioneer Token',
    description: 'A stamped bronze token celebrating mindful mornings and clarifying today’s main mission before starting.',
    locationName: 'Basecamp Outpost',
    icon: '☀️',
    layer: 'surface',
    defaultX: 25,
    defaultY: 80,
    defaultZ: 2,
    isDefault: false,
    unlockConditionDescription: 'Complete a Morning Intention ritual.',
    condition: c => c.morningRituals >= 1
  },
  {
    code: 'weekly-horizon',
    category: 'memento',
    title: 'Weekly Horizon Sundial',
    description: 'A polished miniature sundial marking the close of a 7-day review and looking ahead with zero pressure.',
    locationName: 'Astral Plateau',
    icon: '🧭',
    layer: 'surface',
    defaultX: 85,
    defaultY: 80,
    defaultZ: 2,
    isDefault: false,
    unlockConditionDescription: 'Complete a 7-day weekly review.',
    condition: c => c.weeklyReviews >= 1
  }
] as const;

export const DEFAULT_BASECAMP_EQUIPMENT = {
  environment: 'cozy-desk',
  accessory: 'default-scarf',
  decoration: 'potted-succulent'
} as const;

export const ADVENTURE_PATH_CAMPS: readonly {
  level: number;
  id: string;
  name: string;
  subtitle: string;
  description: string;
  icon: string;
  minPoints: number;
  unlockedItems: string[];
}[] = [
  {
    level: 1,
    id: 'cozy-desk',
    name: 'Basecamp Outpost',
    subtitle: 'Starting Ground · Level 1',
    description: 'The warm, grounded starting place where your journey with Scout begins.',
    icon: '🏕️',
    minPoints: 0,
    unlockedItems: ['cozy-desk', 'default-scarf', 'star-pin', 'potted-succulent']
  },
  {
    level: 2,
    id: 'pine-ridge',
    name: 'Pine Ridge Clearing',
    subtitle: 'Campmate Landmark · Level 2',
    description: 'A sheltered trail camp surrounded by whisper-pine trees, campfire embers, and crisp mountain air.',
    icon: '🌲',
    minPoints: 100,
    unlockedItems: ['trail-camp', 'compass-badge', 'stone-campfire', 'canvas-tent', 'lantern', 'wildwood-fern']
  },
  {
    level: 3,
    id: 'highland-summit',
    name: 'Highland Mountain Outlook',
    subtitle: 'Trusted Partner Landmark · Level 3',
    description: 'A soaring ridge above the valley mist that puts daily friction into healthy perspective.',
    icon: '🏔️',
    minPoints: 300,
    unlockedItems: ['mountain-outlook', 'trail-goggles', 'golden-feather', 'first-summit', 'winter-evergreen']
  },
  {
    level: 4,
    id: 'valley-archive',
    name: 'Valley Archive Sanctuary',
    subtitle: 'Deep Bond Sanctuary · Level 4',
    description: 'A quiet hearthside haven lined with memories, journal reflections, and honest growth.',
    icon: '📚',
    minPoints: 600,
    unlockedItems: ['fireside-library', 'explorer-cap', 'field-notebook']
  },
  {
    level: 5,
    id: 'astral-plateau',
    name: 'Astral Plateau Observatory',
    subtitle: 'Unshakable Alliance Summit · Level 5',
    description: 'An open stone dome beneath quiet constellations celebrating steady consistency.',
    icon: '🔭',
    minPoints: 1000,
    unlockedItems: ['starlit-observatory', 'weekly-horizon']
  }
] as const;

/**
 * Validates the entire authored Basecamp item catalogue against the Zod schema.
 * Throws a ZodError if any item definition is malformed, ensuring reliability
 * and compatibility with future P3 co-op Basecamp implementations.
 */
export function validateBasecampCatalogue(): boolean {
  for (const item of AUTHORED_BASECAMP_ITEMS) {
    basecampItemDefSchema.parse({
      code: item.code,
      category: item.category,
      title: item.title,
      description: item.description,
      locationName: item.locationName,
      icon: item.icon,
      layer: item.layer ?? 'surface',
      defaultX: item.defaultX ?? 50,
      defaultY: item.defaultY ?? 50,
      defaultZ: item.defaultZ ?? 0,
      tierRequired: item.tierRequired,
      isDefault: item.isDefault,
      unlockConditionDescription: item.unlockConditionDescription
    });
  }
  return true;
}
