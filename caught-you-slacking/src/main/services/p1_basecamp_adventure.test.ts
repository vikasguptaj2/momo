import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import {
  AUTHORED_BASECAMP_ITEMS,
  ADVENTURE_PATH_CAMPS,
  validateBasecampCatalogue
} from '../engines/scout_basecamp.js';
import { basecampItemDefSchema, basecampLayoutItemSchema, basecampLayoutSaveSchema } from '../../shared/validation.js';
import type { FocusSession } from '../../shared/types.js';

describe('P1.5 Basecamp, Adventure Path and Earned Unlocks', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness(focusRunning = false) {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);

    let activeSession: FocusSession | null = focusRunning ? {
      id: 'active-focus-test',
      taskId: null,
      taskTitle: 'Deep Study Block',
      startedAt: new Date().toISOString(),
      resumedAt: null,
      endedAt: null,
      plannedMinutes: 25,
      accumulatedSeconds: 120,
      status: 'running'
    } : null;

    p1.setFocusProvider(() => activeSession);

    return {
      storage,
      p1,
      setFocusRunning: (running: boolean) => {
        if (running) {
          activeSession = {
            id: 'active-focus-test',
            taskId: null,
            taskTitle: 'Deep Study Block',
            startedAt: new Date().toISOString(),
            resumedAt: null,
            endedAt: null,
            plannedMinutes: 25,
            accumulatedSeconds: 120,
            status: 'running'
          };
        } else {
          activeSession = null;
        }
      }
    };
  }

  describe('1. Catalogue Data Integrity & Zod Validation', () => {
    it('validates every authored Basecamp item against the Zod schema for P3 co-op compatibility', () => {
      expect(validateBasecampCatalogue()).toBe(true);

      for (const item of AUTHORED_BASECAMP_ITEMS) {
        const parsed = basecampItemDefSchema.safeParse(item);
        expect(parsed.success).toBe(true);
      }
    });

    it('contains all required campsite decorations (tent, campfire, lantern, plants, seasonal decor)', () => {
      const codes = AUTHORED_BASECAMP_ITEMS.map(i => i.code);
      expect(codes).toContain('canvas-tent');
      expect(codes).toContain('stone-campfire');
      expect(codes).toContain('lantern');
      expect(codes).toContain('wildwood-fern');
      expect(codes).toContain('potted-succulent');
      expect(codes).toContain('autumn-wreath');
      expect(codes).toContain('winter-evergreen');
    });

    it('guarantees transparent, non-random unlock rules across the entire catalogue', () => {
      for (const item of AUTHORED_BASECAMP_ITEMS) {
        expect(item.unlockConditionDescription.length).toBeGreaterThan(5);
        // Zero loot boxes, zero microtransactions
        expect(item.unlockConditionDescription.toLowerCase()).not.toContain('buy');
        expect(item.unlockConditionDescription.toLowerCase()).not.toContain('random');
        expect(item.unlockConditionDescription.toLowerCase()).not.toContain('chance');
      }
    });
  });

  describe('2. Deterministic Unlock Rules & Idempotency', () => {
    it('seeds starter defaults automatically on initialization', () => {
      const { p1 } = createHarness();
      const state = p1.getBasecampState();

      const defaultCodes = AUTHORED_BASECAMP_ITEMS.filter(i => i.isDefault).map(i => i.code);
      const unlockedCodes = state.items.filter(i => i.isUnlocked).map(i => i.code);

      for (const code of defaultCodes) {
        expect(unlockedCodes).toContain(code);
      }
    });

    it('unlocks items deterministically based on real user actions', () => {
      const { storage, p1 } = createHarness();

      // Initially locked items
      const initialState = p1.getBasecampState();
      const tentBefore = initialState.items.find(i => i.code === 'canvas-tent');
      expect(tentBefore?.isUnlocked).toBe(false);

      // Complete 3 focus sessions in database
      const now = new Date().toISOString();
      for (let i = 0; i < 3; i++) {
        storage.raw.prepare(`
          INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
          VALUES (?, ?, ?, 25, 1500, 'completed')
        `).run(`session-${i}`, 'Sprint Task', now);
      }

      // Evaluate unlocks
      const newlyUnlocked = p1.evaluateUnlocks('focus_completed');
      expect(newlyUnlocked.some(u => u.code === 'canvas-tent')).toBe(true);

      const updatedState = p1.getBasecampState();
      const tentAfter = updatedState.items.find(i => i.code === 'canvas-tent');
      expect(tentAfter?.isUnlocked).toBe(true);
    });

    it('evaluates unlocks idempotently without duplicate insertions or journal spam', () => {
      const { storage, p1 } = createHarness();
      const now = new Date().toISOString();

      // Complete 5 tasks
      for (let i = 0; i < 5; i++) {
        storage.raw.prepare(`
          INSERT INTO tasks (id, title, status, created_at, updated_at)
          VALUES (?, ?, 'completed', ?, ?)
        `).run(`task-${i}`, `Task ${i}`, now, now);
      }

      const firstPass = p1.evaluateUnlocks('task_completed');
      expect(firstPass.some(u => u.code === 'mountain-outlook')).toBe(true);

      // Re-evaluating immediately returns empty newly unlocked array
      const secondPass = p1.evaluateUnlocks('task_completed');
      expect(secondPass.length).toBe(0);

      // Check scout_unlocks table has exactly 1 row for mountain-outlook
      const rows = storage.raw.prepare("SELECT COUNT(*) n FROM scout_unlocks WHERE code = 'mountain-outlook'").get() as { n: number };
      expect(rows.n).toBe(1);
    });
  });

  describe('3. Permanent Unlocks Guarantee (No Loss of Items)', () => {
    it('guarantees unlocked items are never removed even if counts decrease or reset', () => {
      const { storage, p1 } = createHarness();
      const now = new Date().toISOString();

      // Complete 3 reflections to unlock valley-archive fireside
      for (let i = 0; i < 3; i++) {
        storage.raw.prepare(`
          INSERT INTO session_reflections (id, session_id, outcome, note, created_at)
          VALUES (?, ?, 'completed', 'Good session reflection', ?)
        `).run(`refl-${i}`, `sess-${i}`, now);
      }

      p1.evaluateUnlocks('reflection_saved');
      expect(p1.getBasecampState().items.find(i => i.code === 'fireside-library')?.isUnlocked).toBe(true);

      // User clears or deletes past reflections
      storage.raw.prepare('DELETE FROM session_reflections').run();

      // Re-evaluate: unlocked item must remain strictly unlocked (permanent ownership)
      p1.evaluateUnlocks('reflection_cleared');
      expect(p1.getBasecampState().items.find(i => i.code === 'fireside-library')?.isUnlocked).toBe(true);
    });
  });

  describe('4. Basecamp 2D Layout Persistence & Coordinate Bounding', () => {
    it('provides default layout coordinates for all unlocked items', () => {
      const { p1 } = createHarness();
      const layout = p1.getBasecampLayout();

      expect(layout.length).toBeGreaterThanOrEqual(3);
      for (const item of layout) {
        expect(item.x).toBeGreaterThanOrEqual(0);
        expect(item.x).toBeLessThanOrEqual(100);
        expect(item.y).toBeGreaterThanOrEqual(0);
        expect(item.y).toBeLessThanOrEqual(100);
        expect(typeof item.hidden).toBe('boolean');
      }
    });

    it('persists item position and visibility updates across reloads', () => {
      const { storage, p1 } = createHarness();

      // Move potted-succulent to (30, 40) with z=2 and hide it
      p1.updateBasecampItemPosition('potted-succulent', 30, 40, 2, true);

      let layout = p1.getBasecampLayout();
      const succulent = layout.find(l => l.itemId === 'potted-succulent');
      expect(succulent?.x).toBe(30);
      expect(succulent?.y).toBe(40);
      expect(succulent?.z).toBe(2);
      expect(succulent?.hidden).toBe(true);

      // Verify persistence in a fresh service instance on the same SQLite database
      const freshP1 = new P1Service(storage.raw);
      const reloadedLayout = freshP1.getBasecampLayout();
      const reloadedSucculent = reloadedLayout.find(l => l.itemId === 'potted-succulent');
      expect(reloadedSucculent?.x).toBe(30);
      expect(reloadedSucculent?.y).toBe(40);
      expect(reloadedSucculent?.z).toBe(2);
      expect(reloadedSucculent?.hidden).toBe(true);
    });

    it('clamps coordinates safely within 0 and 100 percentage boundaries', () => {
      const { p1 } = createHarness();

      p1.updateBasecampItemPosition('potted-succulent', -15, 120, 5, false);
      const succulent = p1.getBasecampLayout().find(l => l.itemId === 'potted-succulent');
      expect(succulent?.x).toBe(0);
      expect(succulent?.y).toBe(100);
    });

    it('resets layout to default positions cleanly', () => {
      const { p1 } = createHarness();

      p1.updateBasecampItemPosition('potted-succulent', 10, 10, 0, true);
      expect(p1.getBasecampLayout().find(l => l.itemId === 'potted-succulent')?.hidden).toBe(true);

      p1.resetBasecampLayout();
      const resetSucculent = p1.getBasecampLayout().find(l => l.itemId === 'potted-succulent');
      expect(resetSucculent?.hidden).toBe(false);
      expect(resetSucculent?.x).toBe(AUTHORED_BASECAMP_ITEMS.find(i => i.code === 'potted-succulent')?.defaultX);
    });
  });

  describe('5. Celebration Queuing During Active Focus', () => {
    it('defers unlock celebration delivery while focus session is running', () => {
      const { storage, p1, setFocusRunning } = createHarness(true); // Active focus session running
      const now = new Date().toISOString();

      // Complete 1 focus session in db
      storage.raw.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES ('sess-1', 'Focus Sprint', ?, 25, 1500, 'completed')
      `).run(now);

      // Evaluate unlocks: first-summit should unlock
      const newlyUnlocked = p1.evaluateUnlocks('focus_completed');
      expect(newlyUnlocked.some(u => u.code === 'first-summit')).toBe(true);

      // Since focus is currently running, pollQueuedCelebration MUST NOT interrupt
      expect(p1.pollQueuedCelebration()).toBeNull();

      // Focus session ends / finishes
      setFocusRunning(false);

      // Now pollQueuedCelebration delivers the queued unlock celebration
      const celebration = p1.pollQueuedCelebration();
      expect(celebration).not.toBeNull();
      expect(celebration?.type).toBe('unlock');
      expect(celebration?.title).toContain('First Summit');

      // Subsequent poll returns null (cleared from queue)
      expect(p1.pollQueuedCelebration()).toBeNull();
    });
  });

  describe('6. Adventure Path Milestone Progression', () => {
    it('defines the 5 sequential expedition camps with clear thresholds', () => {
      expect(ADVENTURE_PATH_CAMPS.length).toBe(5);
      expect(ADVENTURE_PATH_CAMPS[0]!.minPoints).toBe(0);
      expect(ADVENTURE_PATH_CAMPS[1]!.minPoints).toBe(100);
      expect(ADVENTURE_PATH_CAMPS[2]!.minPoints).toBe(300);
      expect(ADVENTURE_PATH_CAMPS[3]!.minPoints).toBe(600);
      expect(ADVENTURE_PATH_CAMPS[4]!.minPoints).toBe(1000);
    });

    it('accurately reports isReached and isCurrent status along the adventure path', () => {
      const { p1 } = createHarness();

      // Initial state: Level 1 (0 points)
      let state = p1.getBasecampState();
      expect(state.adventurePath[0]!.isReached).toBe(true);
      expect(state.adventurePath[0]!.isCurrent).toBe(true);
      expect(state.adventurePath[1]!.isReached).toBe(false);

      // Award 100 points
      p1.recordRelationshipAction('focus_complete', 'sprint-1', 100);

      state = p1.getBasecampState();
      expect(state.adventurePath[1]!.isReached).toBe(true);
      expect(state.adventurePath[1]!.isCurrent).toBe(true);
      expect(state.adventurePath[2]!.isReached).toBe(false);
    });
  });
});
