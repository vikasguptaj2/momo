import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import {
  applyScoutPersonality,
  DAILY_POINT_CAP,
  getFriendshipExplainer,
  getStylePreview,
  RELATIONSHIP_LEVELS
} from '../engines/scout_relationship.js';
import type { FocusSession } from '../../shared/types.js';

describe('P1.1 Scout Personality and Relationship Progression', () => {
  let storage: Storage;
  let db: Database.Database;
  let p1: P1Service;
  let currentFocusSession: FocusSession | null = null;

  beforeEach(() => {
    storage = new Storage(':memory:');
    db = storage.raw;
    p1 = new P1Service(db);
    currentFocusSession = null;
    p1.setFocusProvider(() => currentFocusSession);
  });

  afterEach(() => {
    storage.close();
  });

  describe('1. Points Never Decrease Property Test', () => {
    it('guarantees relationship points are strictly monotonically non-decreasing', () => {
      let previousPoints = p1.getRelationshipStatus().points;
      expect(previousPoints).toBe(0);

      // Perform a sequence of varied actions
      const actions = [
        { source: 'focus_complete', ref: 'f-1' },
        { source: 'reflection_saved', ref: 'r-1' },
        { source: 'task_complete', ref: 't-1' },
        { source: 'break_complete', ref: 'b-1' },
        { source: 'recovery_complete', ref: 'rec-1' },
        { source: 'ritual_complete', ref: 'rit-1' }
      ];

      for (const act of actions) {
        const res = p1.recordRelationshipAction(act.source, act.ref);
        expect(res.currentPoints).toBeGreaterThanOrEqual(previousPoints);
        previousPoints = res.currentPoints;
      }

      // Negative points or attempts to deduct points are clamped and never reduce points
      const negRes = p1.recordRelationshipAction('negative_test', 'neg-1', -50);
      expect(negRes.currentPoints).toBeGreaterThanOrEqual(previousPoints);

      // Multiple zero-point events do not decrease total
      const zeroRes = p1.recordRelationshipAction('zero_test', 'zero-1', 0);
      expect(zeroRes.currentPoints).toBe(previousPoints);
    });
  });

  describe('2. Duplicate Event Idempotency', () => {
    it('awards points only once for the same (source, ref) action event', () => {
      const first = p1.recordRelationshipAction('focus_complete', 'session-unique-123');
      expect(first.awarded).toBe(15);
      expect(first.currentPoints).toBe(15);
      expect(first.reason).toBeUndefined();

      // Duplicate submission with identical source and ref
      const second = p1.recordRelationshipAction('focus_complete', 'session-unique-123');
      expect(second.awarded).toBe(0);
      expect(second.currentPoints).toBe(15);
      expect(second.reason).toBe('duplicate_event');

      // Third duplicate submission
      const third = p1.recordRelationshipAction('focus_complete', 'session-unique-123');
      expect(third.awarded).toBe(0);
      expect(third.currentPoints).toBe(15);
      expect(third.reason).toBe('duplicate_event');

      // Different ref should succeed
      const differentRef = p1.recordRelationshipAction('focus_complete', 'session-unique-456');
      expect(differentRef.awarded).toBe(15);
      expect(differentRef.currentPoints).toBe(30);
    });
  });

  describe('3. Daily Point Cap Enforcement', () => {
    it(`caps point earnings at ${DAILY_POINT_CAP} per calendar day to prevent grinding`, () => {
      // Earn up to 90 points (6 focus blocks * 15 pts)
      for (let i = 1; i <= 6; i++) {
        const r = p1.recordRelationshipAction('focus_complete', `focus-${i}`);
        expect(r.awarded).toBe(15);
      }
      expect(p1.getRelationshipStatus().points).toBe(90);
      expect(p1.getRelationshipStatus().dailyPointsToday).toBe(90);

      // Next action (15 pts base) hits the 100 pt cap, awarding only remaining 10 pts
      const capReach = p1.recordRelationshipAction('focus_complete', 'focus-7');
      expect(capReach.awarded).toBe(10);
      expect(capReach.currentPoints).toBe(100);
      expect(p1.getRelationshipStatus().dailyPointsToday).toBe(100);

      // Any further actions on the same day award 0 points
      const overCap = p1.recordRelationshipAction('task_complete', 'task-over-1');
      expect(overCap.awarded).toBe(0);
      expect(overCap.currentPoints).toBe(100);
      expect(overCap.reason).toBe('daily_cap_reached');
      expect(p1.getRelationshipStatus().dailyPointsToday).toBe(100);
    });
  });

  describe('4. Level-Up Queued During Focus Session', () => {
    it('defers level-up celebrations while a focus session is running until session ends', () => {
      // Pre-fund 90 points
      for (let i = 1; i <= 6; i++) {
        p1.recordRelationshipAction('focus_complete', `pre-${i}`);
      }
      expect(p1.getRelationshipStatus().points).toBe(90);
      expect(p1.getRelationshipStatus().tier).toBe(1); // Level 1 (New Friend)

      // Start an active focus session
      currentFocusSession = {
        id: 'active-session-1',
        taskId: 't-1',
        taskTitle: 'Writing Code',
        startedAt: new Date().toISOString(),
        resumedAt: new Date().toISOString(),
        endedAt: null,
        plannedMinutes: 25,
        accumulatedSeconds: 100,
        status: 'running'
      };

      // Complete an action that crosses the 100-point threshold to Level 2 (Trail Buddy)
      const levelUpAction = p1.recordRelationshipAction('task_complete', 'focus-task-win');
      expect(levelUpAction.currentPoints).toBe(100);
      expect(levelUpAction.currentLevel).toBe(2);
      expect(levelUpAction.leveledUp).toBe(true);
      expect(levelUpAction.queued).toBe(true); // Must be queued!

      // Polling while focus is running must return null
      expect(p1.pollQueuedCelebration()).toBeNull();

      // Focus session ends / finishes
      currentFocusSession.status = 'completed';

      // Now polling must return the queued celebration
      const celebration = p1.pollQueuedCelebration();
      expect(celebration).not.toBeNull();
      expect(celebration?.type).toBe('level_up');
      expect(celebration?.tier).toBe(2);
      expect(celebration?.title).toContain('Trail Buddy');

      // Queue is now consumed
      expect(p1.pollQueuedCelebration()).toBeNull();
    });
  });

  describe('5. Personality Style Switching', () => {
    it('switches personality style immediately and modifies dialogues without restart', () => {
      // Default style is supportive
      expect(p1.getState().preferences.personality).toBe('supportive');
      expect(applyScoutPersonality('supportive', 'recovery', 'Welcome back.')).toContain('begin again');

      // Switch to playful
      const playfulRes = p1.setStyle('playful');
      expect(playfulRes.style).toBe('playful');
      expect(p1.getState().preferences.personality).toBe('playful');
      expect(playfulRes.preview.sampleGreeting).toContain('🐾');
      expect(applyScoutPersonality('playful', 'focus', 'Starting block.')).toContain('Expedition time! 🐾');

      // Switch to concise
      const conciseRes = p1.setStyle('concise');
      expect(conciseRes.style).toBe('concise');
      expect(p1.getState().preferences.personality).toBe('concise');
      expect(conciseRes.preview.sampleGreeting).toBe('Scout ready. What is next?');
      expect(applyScoutPersonality('concise', 'focus', 'Starting block.')).toBe('Starting block.');

      // Switch to cheeky
      const cheekyRes = p1.setStyle('cheeky');
      expect(cheekyRes.style).toBe('cheeky');
      expect(p1.getState().preferences.personality).toBe('cheeky');
      expect(cheekyRes.preview.sampleGreeting).toContain('😉');
      expect(applyScoutPersonality('cheeky', 'complete', 'Done.')).toContain('effortless! 😉');
    });

    it('returns valid sample previews for every style', () => {
      const styles = ['supportive', 'concise', 'playful', 'cheeky'] as const;
      for (const s of styles) {
        const preview = getStylePreview(s);
        expect(preview.sampleGreeting).toBeTruthy();
        expect(preview.sampleReaction).toBeTruthy();
      }
    });
  });

  describe('6. Friendship Explainer Reachability and Content', () => {
    it('returns complete non-manipulative principles and transparent level thresholds', () => {
      const explainer = p1.getFriendshipExplainer();
      expect(explainer.title).toBe("How Scout's Friendship Grows");
      expect(explainer.dailyCap).toBe(100);
      expect(explainer.principles.length).toBeGreaterThanOrEqual(4);

      // Verify tone boundaries in principles
      const combined = explainer.principles.join(' ');
      expect(combined).toMatch(/never decrease/i);
      expect(combined).toMatch(/never loses affection/i);
      expect(combined).toMatch(/missed days never penalize/i);

      // Verify all 5 relationship levels exist
      expect(explainer.levelThresholds).toHaveLength(5);
      expect(explainer.levelThresholds[0]?.title).toBe('New Friend');
      expect(explainer.levelThresholds[1]?.title).toBe('Trail Buddy');
      expect(explainer.levelThresholds[2]?.title).toBe('Campmate');
      expect(explainer.levelThresholds[3]?.title).toBe('Trusted Partner');
      expect(explainer.levelThresholds[4]?.title).toBe('Basecamp Legend');
    });
  });

  describe('7. Recompute Points From Events', () => {
    it('verifies recomputeFromEvents strictly matches stored total points', () => {
      p1.recordRelationshipAction('focus_complete', 'ev-1', 15);
      p1.recordRelationshipAction('task_complete', 'ev-2', 10);
      p1.recordRelationshipAction('reflection_saved', 'ev-3', 10);
      p1.recordRelationshipAction('ritual_complete', 'ev-4', 10);

      const statusBefore = p1.getRelationshipStatus();
      expect(statusBefore.points).toBe(45);

      const recompute = p1.recomputePointsFromEvents();
      expect(recompute.totalPoints).toBe(45);
      expect(recompute.eventCount).toBe(4);
      expect(recompute.level).toBe(1);

      // Check that status re-query equals recomputed
      expect(p1.getRelationshipStatus().points).toBe(recompute.totalPoints);
    });
  });
});
