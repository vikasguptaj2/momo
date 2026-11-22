import type {
  CompanionEvent,
  FriendshipExplainer,
  P1RelationshipMilestone,
  P1RelationshipStatus,
  QueuedCelebration,
  ScoutPersonality
} from '../../shared/types.js';

export const DAILY_POINT_CAP = 100;

export const ACTION_POINTS: Record<string, number> = {
  focus_complete: 15,
  task_complete: 10,
  ritual_complete: 10,
  reflection_saved: 10,
  recovery_complete: 5,
  break_complete: 5,
  weekly_review_complete: 25,
  active_day: 10
} as const;

export interface RelationshipLevelMeta {
  level: number;
  title: string;
  description: string;
  minPoints: number;
  nextPointsThreshold: number | null;
}

export const RELATIONSHIP_LEVELS: Record<number, RelationshipLevelMeta> = {
  1: {
    level: 1,
    title: 'New Friend',
    description: 'Scout is observing your rhythm and getting to know how you like to work.',
    minPoints: 0,
    nextPointsThreshold: 100
  },
  2: {
    level: 2,
    title: 'Trail Buddy',
    description: 'Scout understands your preferred pace and roots for your quiet focus.',
    minPoints: 100,
    nextPointsThreshold: 300
  },
  3: {
    level: 3,
    title: 'Campmate',
    description: 'A dependable presence on your desktop, celebrating every honest step.',
    minPoints: 300,
    nextPointsThreshold: 600
  },
  4: {
    level: 4,
    title: 'Trusted Partner',
    description: 'A deep mutual bond built from dozens of honest work blocks and restorative breaks.',
    minPoints: 600,
    nextPointsThreshold: 1000
  },
  5: {
    level: 5,
    title: 'Basecamp Legend',
    description: 'An enduring bond of mutual trust, compassion, and sustainable dedication.',
    minPoints: 1000,
    nextPointsThreshold: null
  }
};

export const SCOUT_IDENTITY = {
  name: 'Scout',
  species: 'Red Fox',
  role: 'Compassionate accountability sidekick',
  nature: 'Local-first, deterministic, zero-AI, offline companion',
  coreTone: 'Supportive, encouraging, non-coercive, completely judgment-free'
} as const;

export const TONE_BOUNDARIES = {
  neverGuiltTrip: true,
  neverTrackStreaks: true,
  neverPenalizeRest: true,
  neverRewardScreenTimeAlone: true,
  neverJudgeUnfinishedWork: true,
  alwaysCelebrateSmallSteps: true,
  alwaysRespectQuietHours: true
} as const;

export interface MilestoneDefinition {
  code: string;
  tier: number;
  title: string;
  description: string;
  triggerEvent: string;
  condition: (counts: {
    focusSessions: number;
    tasks: number;
    rituals: number;
    reflections: number;
    recoveries: number;
    breaks: number;
    weeklyReviews?: number;
  }) => boolean;
}

export const AUTHORED_RELATIONSHIP_MILESTONES: MilestoneDefinition[] = [
  // Tier 1: Curious Acquaintance (0 - 2 milestones)
  {
    code: 'first_focus',
    tier: 1,
    title: 'First Footstep',
    description: 'Completed your very first focus block with Scout by your side.',
    triggerEvent: 'focus_complete',
    condition: c => c.focusSessions >= 1
  },
  {
    code: 'first_task',
    tier: 1,
    title: 'First Finish',
    description: 'Checked off your first intentional task.',
    triggerEvent: 'task_complete',
    condition: c => c.tasks >= 1
  },
  {
    code: 'first_break',
    tier: 1,
    title: 'Permission to Rest',
    description: 'Took a planned, restorative break to protect your energy.',
    triggerEvent: 'break_complete',
    condition: c => c.breaks >= 1
  },

  // Tier 2: Gentle Ally (3 - 6 milestones)
  {
    code: 'first_reflection',
    tier: 2,
    title: 'Pause & Notice',
    description: 'Recorded your first post-session reflection in your own words.',
    triggerEvent: 'reflection_saved',
    condition: c => c.reflections >= 1
  },
  {
    code: 'first_ritual',
    tier: 2,
    title: 'Morning Spark',
    description: 'Completed your first daily ritual to ground your day.',
    triggerEvent: 'ritual_complete',
    condition: c => c.rituals >= 1
  },
  {
    code: 'first_recovery',
    tier: 2,
    title: 'Gentle Return',
    description: 'Gently returned to focus after a distraction reminder without self-criticism.',
    triggerEvent: 'recovery_complete',
    condition: c => c.recoveries >= 1
  },
  {
    code: 'focus_5',
    tier: 2,
    title: 'Finding the Groove',
    description: 'Completed 5 intentional focus blocks.',
    triggerEvent: 'focus_complete',
    condition: c => c.focusSessions >= 5
  },

  // Tier 3: Trusted Partner (7 - 11 milestones)
  {
    code: 'tasks_5',
    tier: 3,
    title: 'Real Momentum',
    description: 'Finished 5 meaningful tasks.',
    triggerEvent: 'task_complete',
    condition: c => c.tasks >= 5
  },
  {
    code: 'rituals_5',
    tier: 3,
    title: 'Daily Anchor',
    description: 'Completed 5 daily rituals.',
    triggerEvent: 'ritual_complete',
    condition: c => c.rituals >= 5
  },
  {
    code: 'reflections_5',
    tier: 3,
    title: 'Honest Observer',
    description: 'Captured 5 thoughtful session reflections.',
    triggerEvent: 'reflection_saved',
    condition: c => c.reflections >= 5
  },
  {
    code: 'recoveries_5',
    tier: 3,
    title: 'Patience With Self',
    description: 'Navigated 5 gentle focus restarts with patience.',
    triggerEvent: 'recovery_complete',
    condition: c => c.recoveries >= 5
  },
  {
    code: 'breaks_5',
    tier: 3,
    title: 'Rhythm of Renewal',
    description: 'Took 5 healthy breaks to sustain focus without burning out.',
    triggerEvent: 'break_complete',
    condition: c => c.breaks >= 5
  },
  {
    code: 'first_weekly_review',
    tier: 3,
    title: 'Weekly Horizon',
    description: 'Completed your first 7-day weekly reflection with honesty and kindness.',
    triggerEvent: 'weekly_review_complete',
    condition: c => (c.weeklyReviews ?? 0) >= 1
  },

  // Tier 4: Steadfast Companion (12 - 19 milestones)
  {
    code: 'focus_15',
    tier: 4,
    title: 'Trail Veteran',
    description: 'Completed 15 focus blocks alongside Scout.',
    triggerEvent: 'focus_complete',
    condition: c => c.focusSessions >= 15
  },
  {
    code: 'tasks_15',
    tier: 4,
    title: 'Mission Champion',
    description: 'Finished 15 intentional tasks.',
    triggerEvent: 'task_complete',
    condition: c => c.tasks >= 15
  },
  {
    code: 'rituals_15',
    tier: 4,
    title: 'Steadfast Routine',
    description: 'Completed 15 grounding daily rituals.',
    triggerEvent: 'ritual_complete',
    condition: c => c.rituals >= 15
  },
  {
    code: 'reflections_15',
    tier: 4,
    title: 'Trail Wisdom',
    description: 'Recorded 15 reflections to learn from your focus patterns.',
    triggerEvent: 'reflection_saved',
    condition: c => c.reflections >= 15
  },
  {
    code: 'recoveries_15',
    tier: 4,
    title: 'Unshakable Grace',
    description: 'Restarted focus 15 times with kindness towards yourself.',
    triggerEvent: 'recovery_complete',
    condition: c => c.recoveries >= 15
  },

  // Tier 5: Lifelong Confidant (20+ milestones)
  {
    code: 'focus_30',
    tier: 5,
    title: 'Deep Work Master',
    description: 'Completed 30 focus sessions. Deep work is a trusted craft.',
    triggerEvent: 'focus_complete',
    condition: c => c.focusSessions >= 30
  },
  {
    code: 'tasks_30',
    tier: 5,
    title: 'Trailblazer',
    description: 'Completed 30 tasks with clarity and determination.',
    triggerEvent: 'task_complete',
    condition: c => c.tasks >= 30
  },
  {
    code: 'breaks_15',
    tier: 5,
    title: 'Master of Balance',
    description: 'Completed 15 restful breaks. True focus requires honoring rest.',
    triggerEvent: 'break_complete',
    condition: c => c.breaks >= 15
  }
];

export const RELATIONSHIP_TIER_META: Record<
  number,
  { title: string; description: string; minMilestones: number; nextThreshold: number | null }
> = {
  1: {
    title: 'Curious Acquaintance',
    description: 'Scout is observing your rhythm and getting to know how you like to work.',
    minMilestones: 0,
    nextThreshold: 3
  },
  2: {
    title: 'Gentle Ally',
    description: 'Scout understands your preferred pace and roots for your quiet focus.',
    minMilestones: 3,
    nextThreshold: 7
  },
  3: {
    title: 'Trusted Partner',
    description: 'A dependable presence on your desktop, celebrating every honest step.',
    minMilestones: 7,
    nextThreshold: 12
  },
  4: {
    title: 'Steadfast Companion',
    description: 'A deep mutual bond built from dozens of honest work blocks and restorative breaks.',
    minMilestones: 12,
    nextThreshold: 20
  },
  5: {
    title: 'Lifelong Confidant',
    description: 'An enduring bond of mutual trust, compassion, and sustainable dedication.',
    minMilestones: 20,
    nextThreshold: null
  }
};

export function calculateLevelFromPoints(points: number): number {
  const safe = Math.max(0, Math.floor(points));
  if (safe >= 1000) return 5;
  if (safe >= 600) return 4;
  if (safe >= 300) return 3;
  if (safe >= 100) return 2;
  return 1;
}

/**
 * Calculates current relationship status deterministically based on points and milestones.
 * Missing days, pauses, and breaks NEVER decrease relationship level or points.
 */
export function calculateRelationshipTier(
  earnedCount: number,
  progressionEnabled = true,
  points = 0,
  dailyPointsToday = 0,
  queuedCelebration: QueuedCelebration | null = null
): P1RelationshipStatus {
  const total = AUTHORED_RELATIONSHIP_MILESTONES.length;
  const count = Math.max(0, Math.min(total, earnedCount));

  // Determine tier: points take precedence when present, falling back to milestone tiers
  const tierFromPoints = calculateLevelFromPoints(points);
  const tierFromMilestones = count >= 20 ? 5 : count >= 12 ? 4 : count >= 7 ? 3 : count >= 3 ? 2 : 1;
  const tier = Math.max(tierFromPoints, tierFromMilestones);

  const levelMeta = RELATIONSHIP_LEVELS[tier] ?? RELATIONSHIP_LEVELS[1]!;
  const nextPointsTarget = levelMeta.nextPointsThreshold;
  const prevPointsTarget = levelMeta.minPoints;

  let progressPercent = 100;
  let nextTierPointsNeeded = 0;

  if (nextPointsTarget !== null) {
    const range = nextPointsTarget - prevPointsTarget;
    const currentInRange = Math.max(0, points - prevPointsTarget);
    progressPercent = Math.min(100, Math.round((currentInRange / range) * 100));
    nextTierPointsNeeded = Math.max(0, nextPointsTarget - points);
  }

  const legacyMeta = RELATIONSHIP_TIER_META[tier] ?? RELATIONSHIP_TIER_META[1]!;
  const nextMilestoneTarget = legacyMeta.nextThreshold;
  const nextTierMilestonesNeeded = nextMilestoneTarget !== null ? Math.max(0, nextMilestoneTarget - count) : 0;

  return {
    tier,
    tierTitle: levelMeta.title,
    tierDescription: levelMeta.description,
    points: Math.max(0, points),
    dailyPointsToday: Math.max(0, dailyPointsToday),
    dailyPointCap: DAILY_POINT_CAP,
    milestonesEarned: count,
    totalMilestones: total,
    nextTierMilestonesNeeded,
    nextTierPointsNeeded,
    progressPercent,
    progressionEnabled,
    queuedCelebration
  };
}

export function getStylePreview(style: ScoutPersonality): { sampleGreeting: string; sampleReaction: string } {
  switch (style) {
    case 'curious':
      return {
        sampleGreeting: 'Scout is here with curious ears. What interesting problem are we exploring today?',
        sampleReaction: 'Focus sprint conquered! What was the most fascinating part of that step?'
      };
    case 'playful':
      return {
        sampleGreeting: 'Scout reporting for duty! What little mission are we tackling first? 🐾',
        sampleReaction: 'High paws! Focus sprint conquered! That effort was magnificent! 🐾'
      };
    case 'cheeky':
      return {
        sampleGreeting: 'Look who showed up! Ready to make some progress and prove the distractions wrong? 😉',
        sampleReaction: 'Look at you, making deep work look easy! Smooth execution! 😉'
      };
    case 'concise':
      return {
        sampleGreeting: 'Scout ready. What is next?',
        sampleReaction: 'Focus complete. Solid execution.'
      };
    case 'supportive':
    default:
      return {
        sampleGreeting: 'I am here by your side. We can take today one calm, manageable step at a time.',
        sampleReaction: 'Your planned focus block is complete. Showing up and staying with it is what counts.'
      };
  }
}

export function getFriendshipExplainer(): FriendshipExplainer {
  return {
    title: "How Scout's Friendship Grows",
    principles: [
      "Points come only from real, positive actions: completed focus sessions, honest reflections, finished tasks, and restorative breaks.",
      "Points never decrease. Scout never loses affection, guilts you, or monitors streaks.",
      "Missed days never penalize you. When you return after time away, Scout simply welcomes you back warmly.",
      "A daily cap of 100 points ensures you can never grind friendship. Sustainable pacing is what matters.",
      "Level-ups unlock Basecamp decorations, new dialogue branches, and companion expressions."
    ],
    dailyCap: DAILY_POINT_CAP,
    levelThresholds: Object.values(RELATIONSHIP_LEVELS).map(l => ({
      level: l.level,
      title: l.title,
      minPoints: l.minPoints,
      description: l.description
    }))
  };
}

/**
 * Deterministically applies Scout's authored personality modifier to companion messages.
 * Pure response-style modifier — never an inference or emotion-guessing engine.
 */
export function applyScoutPersonality(
  personality: ScoutPersonality = 'supportive',
  kind: CompanionEvent['kind'],
  baseMessage: string
): string {
  if (!baseMessage) return baseMessage;

  switch (personality) {
    case 'concise':
      return baseMessage;
    case 'curious':
      if (['focus', 'complete', 'task_complete'].includes(kind)) {
        if (!baseMessage.includes('?')) return `${baseMessage} What did you discover during this step?`;
      }
      if (kind === 'distraction') {
        return `${baseMessage} Curious: does this connect with your primary goal, or shall we reset?`;
      }
      if (kind === 'recovery') {
        return `${baseMessage} Ready to see what the next stretch brings?`;
      }
      return baseMessage;

    case 'playful':
      if (['complete', 'task_complete', 'milestone'].includes(kind)) {
        if (!baseMessage.includes('🐾')) return `${baseMessage} High paws! 🐾`;
      }
      if (kind === 'focus') {
        if (!baseMessage.includes('🐾')) return `${baseMessage} Expedition time! 🐾`;
      }
      if (kind === 'recovery') {
        if (!baseMessage.includes('🐾')) return `${baseMessage} Welcome back to the trail! 🐾`;
      }
      if (kind === 'break') {
        if (!baseMessage.includes('🐾')) return `${baseMessage} Stretch your paws and recharge! 🐾`;
      }
      return baseMessage;

    case 'cheeky':
      if (['complete', 'task_complete'].includes(kind)) {
        return `${baseMessage} Look at you, making it look effortless! 😉`;
      }
      if (kind === 'distraction') {
        return `${baseMessage} Caught you wandering! Let's get back before notifications take over.`;
      }
      if (kind === 'recovery') {
        return `${baseMessage} Look who is back on track. Let's finish what we started.`;
      }
      if (kind === 'welcome') {
        return `${baseMessage} Ready when you are. Let's do some good work today.`;
      }
      return baseMessage;

    case 'supportive':
    default:
      if (kind === 'recovery' && !baseMessage.includes('begin again')) {
        return `${baseMessage} You can begin again without making up for lost time.`;
      }
      if (kind === 'distraction' && !baseMessage.includes('One breath')) {
        return `${baseMessage} One breath at a time. No rush.`;
      }
      return baseMessage;
  }
}
