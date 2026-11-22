import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import {
  AUTHORED_BASECAMP_ITEMS,
  DEFAULT_BASECAMP_EQUIPMENT,
  type BasecampUserCounts
} from '../engines/scout_basecamp.js';

describe('P1.16 Scout Adventure and Basecamp Service', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);
    return { storage, p1 };
  }

  describe('Seeding & Initial Basecamp State', () => {
    it('seeds the starter default environments, accessories, and decorations on install', () => {
      const { p1 } = createHarness();
      const state = p1.getState();

      expect(state.basecamp).toBeDefined();
      expect(state.basecamp?.currentEnvironment).toBe(DEFAULT_BASECAMP_EQUIPMENT.environment);
      expect(state.basecamp?.currentAccessory).toBe(DEFAULT_BASECAMP_EQUIPMENT.accessory);
      expect(state.basecamp?.currentDecoration).toBe(DEFAULT_BASECAMP_EQUIPMENT.decoration);

      // Default items must be unlocked
      const defaultItems = AUTHORED_BASECAMP_ITEMS.filter(i => i.isDefault);
      for (const def of defaultItems) {
        const item = state.basecamp?.items.find(i => i.code === def.code);
        expect(item).toBeDefined();
        expect(item?.isUnlocked).toBe(true);
      }
    });

    it('populates expedition locations list with current selection', () => {
      const { p1 } = createHarness();
      const state = p1.getState();

      const locs = state.basecamp?.locations;
      expect(locs).toBeDefined();
      expect(locs?.length).toBe(5);

      const cozyDesk = locs?.find(l => l.id === 'cozy-desk');
      expect(cozyDesk?.isCurrent).toBe(true);
      expect(cozyDesk?.isUnlocked).toBe(true);

      const mountain = locs?.find(l => l.id === 'mountain-outlook');
      expect(mountain?.isCurrent).toBe(false);
      expect(mountain?.isUnlocked).toBe(false);
      expect(mountain?.unlockCondition).toContain('Complete 5 tasks');
    });
  });

  describe('Deterministic Unlock Conditions (Meaningful Actions Only)', () => {
    it('does not unlock items based on raw application time', () => {
      // Inspect all authored items and verify none mention screen time or duration thresholds
      for (const item of AUTHORED_BASECAMP_ITEMS) {
        expect(item.unlockConditionDescription.toLowerCase()).not.toContain('screen time');
        expect(item.unlockConditionDescription.toLowerCase()).not.toContain('idle');
        expect(item.unlockConditionDescription.toLowerCase()).not.toContain('consecutive');
        expect(item.unlockConditionDescription.toLowerCase()).not.toContain('streak');
      }
    });

    it('unlocks Mountain Outlook when user completes 5 tasks', () => {
      const { storage, p1 } = createHarness();

      // Initially locked
      let state = p1.getState();
      let mountain = state.basecamp?.items.find(i => i.code === 'mountain-outlook');
      expect(mountain?.isUnlocked).toBe(false);

      // Insert 5 completed tasks
      const now = new Date().toISOString();
      const insertTask = storage!.raw.prepare(`
        INSERT INTO tasks (id, title, status, priority, completed_at, created_at, updated_at)
        VALUES (?, ?, 'completed', 'medium', ?, ?, ?)
      `);
      for (let i = 1; i <= 5; i++) {
        insertTask.run(`task-${i}`, `Task ${i}`, now, now, now);
      }

      // Evaluate unlocks
      const newlyEarned = p1.evaluateUnlocks('task_completed');
      expect(newlyEarned.some(u => u.code === 'mountain-outlook')).toBe(true);

      state = p1.getState();
      mountain = state.basecamp?.items.find(i => i.code === 'mountain-outlook');
      expect(mountain?.isUnlocked).toBe(true);
      expect(mountain?.unlockedAt).toBeDefined();
      expect(mountain?.earnedReason).toContain('Complete 5 tasks');
    });

    it('unlocks Fireside Library when user completes 3 session reflections', () => {
      const { storage, p1 } = createHarness();

      const insertReflection = storage!.raw.prepare(`
        INSERT INTO session_reflections (id, session_id, outcome, note, created_at)
        VALUES (?, ?, 'completed', 'Good session', ?)
      `);
      const now = new Date().toISOString();
      for (let i = 1; i <= 3; i++) {
        insertReflection.run(`refl-${i}`, `session-${i}`, now);
      }

      const newlyEarned = p1.evaluateUnlocks('reflection_saved');
      expect(newlyEarned.some(u => u.code === 'fireside-library')).toBe(true);

      const state = p1.getState();
      const library = state.basecamp?.items.find(i => i.code === 'fireside-library');
      expect(library?.isUnlocked).toBe(true);
    });

    it('unlocks Compass Badge after first ritual completion', () => {
      const { p1 } = createHarness();

      // Seed and complete morning ritual
      const rituals = p1.getState().rituals;
      expect(rituals.length).toBeGreaterThan(0);
      const morning = rituals[0]!;

      p1.completeRitual(morning.id, 'First intention');

      const state = p1.getState();
      const badge = state.basecamp?.items.find(i => i.code === 'compass-badge');
      expect(badge?.isUnlocked).toBe(true);
    });

    it('unlocks First Summit Memento after first completed focus sprint', () => {
      const { storage, p1 } = createHarness();

      const now = new Date().toISOString();
      storage!.raw.prepare(`
        INSERT INTO focus_sessions (id, task_title, planned_minutes, accumulated_seconds, status, started_at, ended_at)
        VALUES ('fs-1', 'Deep Work', 25, 1500, 'completed', ?, ?)
      `).run(now, now);

      p1.evaluateUnlocks('focus_completed');

      const state = p1.getState();
      const summit = state.basecamp?.items.find(i => i.code === 'first-summit');
      expect(summit?.isUnlocked).toBe(true);
      expect(summit?.category).toBe('memento');
    });
  });

  describe('Duplicate Reward Prevention & Progression History', () => {
    it('prevents duplicate unlock records on subsequent evaluations', () => {
      const { storage, p1 } = createHarness();

      const now = new Date().toISOString();
      const insertTask = storage!.raw.prepare(`
        INSERT INTO tasks (id, title, status, priority, completed_at, created_at, updated_at)
        VALUES (?, ?, 'completed', 'medium', ?, ?, ?)
      `);
      for (let i = 1; i <= 5; i++) {
        insertTask.run(`task-${i}`, `Task ${i}`, now, now, now);
      }

      // First evaluation unlocks Mountain Outlook
      const firstRun = p1.evaluateUnlocks();
      expect(firstRun.some(u => u.code === 'mountain-outlook')).toBe(true);

      // Second evaluation must NOT duplicate
      const secondRun = p1.evaluateUnlocks();
      expect(secondRun.some(u => u.code === 'mountain-outlook')).toBe(false);

      // Verify database row count for mountain-outlook is exactly 1
      const count = storage!.raw.prepare('SELECT COUNT(*) n FROM scout_unlocks WHERE code = ?').get('mountain-outlook') as { n: number };
      expect(count.n).toBe(1);
    });

    it('creates an achievement journal entry when a cosmetic item is unlocked', () => {
      const { storage, p1 } = createHarness();

      const now = new Date().toISOString();
      for (let i = 1; i <= 5; i++) {
        storage!.raw.prepare(`
          INSERT INTO tasks (id, title, status, priority, completed_at, created_at, updated_at)
          VALUES (?, ?, 'completed', 'medium', ?, ?, ?)
        `).run(`task-${i}`, `Task ${i}`, now, now, now);
      }

      p1.evaluateUnlocks();

      const state = p1.getState();
      const journalEntry = state.journal.find(j => j.title.includes('Mountain Outlook'));
      expect(journalEntry).toBeDefined();
      expect(journalEntry?.kind).toBe('achievement');
    });

    it('returns progression history ordered chronologically newest first', () => {
      const { p1 } = createHarness();
      const unlocks = p1.getUnlocks();

      expect(unlocks.length).toBeGreaterThanOrEqual(4);
      for (let i = 0; i < unlocks.length - 1; i++) {
        const d1 = new Date(unlocks[i]!.unlocked_at).getTime();
        const d2 = new Date(unlocks[i + 1]!.unlocked_at).getTime();
        expect(d1).toBeGreaterThanOrEqual(d2);
      }
    });
  });

  describe('Equip, Unequip and Ownership Persistence', () => {
    it('allows equipping unlocked environments, accessories and decorations', () => {
      const { p1 } = createHarness();

      // Equip trail-camp (starter unlocked)
      p1.equip('environment', 'trail-camp');
      // Equip star-pin
      p1.equip('accessory', 'star-pin');

      let state = p1.getState();
      expect(state.basecamp?.currentEnvironment).toBe('trail-camp');
      expect(state.basecamp?.currentAccessory).toBe('star-pin');

      // Verify isEquipped flag on items
      const trailCamp = state.basecamp?.items.find(i => i.code === 'trail-camp');
      expect(trailCamp?.isEquipped).toBe(true);
      const cozyDesk = state.basecamp?.items.find(i => i.code === 'cozy-desk');
      expect(cozyDesk?.isEquipped).toBe(false);
    });

    it('allows unequipping accessories and decorations (setting to null)', () => {
      const { p1 } = createHarness();

      p1.equip('accessory', null);
      p1.equip('decoration', null);

      const state = p1.getState();
      expect(state.basecamp?.currentAccessory).toBeNull();
      expect(state.basecamp?.currentDecoration).toBeNull();
    });

    it('prevents unequipping environment by falling back to cozy-desk', () => {
      const { p1 } = createHarness();

      p1.equip('environment', 'trail-camp');
      expect(p1.getState().basecamp?.currentEnvironment).toBe('trail-camp');

      // Attempt to set environment to null
      p1.equip('environment', null);
      expect(p1.getState().basecamp?.currentEnvironment).toBe('cozy-desk');
    });

    it('throws error when attempting to equip locked or unearned items', () => {
      const { p1 } = createHarness();

      expect(() => p1.equip('environment', 'starlit-observatory')).toThrow(
        "Cannot equip 'starlit-observatory': item is locked or unearned."
      );
      expect(() => p1.equip('accessory', 'explorer-cap')).toThrow(
        "Cannot equip 'explorer-cap': item is locked or unearned."
      );
    });

    it('throws error when equipping an item to the wrong category slot', () => {
      const { p1 } = createHarness();

      // 'default-scarf' is an accessory, not an environment
      expect(() => p1.equip('environment', 'default-scarf')).toThrow(
        "Item 'default-scarf' is not a valid environment."
      );
    });
  });

  describe('Restore Defaults Behaviour', () => {
    it('restores default equipped slots without deleting earned items from collection', () => {
      const { storage, p1 } = createHarness();

      // 1. Unlock Mountain Outlook
      const now = new Date().toISOString();
      for (let i = 1; i <= 5; i++) {
        storage!.raw.prepare(`
          INSERT INTO tasks (id, title, status, priority, completed_at, created_at, updated_at)
          VALUES (?, ?, 'completed', 'medium', ?, ?, ?)
        `).run(`task-${i}`, `Task ${i}`, now, now, now);
      }
      p1.evaluateUnlocks();

      // 2. Equip custom items
      p1.equip('environment', 'mountain-outlook');
      p1.equip('accessory', 'star-pin');
      p1.equip('decoration', null);

      let state = p1.getState();
      expect(state.basecamp?.currentEnvironment).toBe('mountain-outlook');
      expect(state.basecamp?.currentAccessory).toBe('star-pin');
      expect(state.basecamp?.currentDecoration).toBeNull();

      // 3. Reset basecamp equipment
      p1.resetBasecamp();

      state = p1.getState();
      // Equipped restored to default
      expect(state.basecamp?.currentEnvironment).toBe('cozy-desk');
      expect(state.basecamp?.currentAccessory).toBe('default-scarf');
      expect(state.basecamp?.currentDecoration).toBe('potted-succulent');

      // Crucial: Mountain Outlook MUST remain unlocked in the user's collection!
      const mountain = state.basecamp?.items.find(i => i.code === 'mountain-outlook');
      expect(mountain?.isUnlocked).toBe(true);
      const unlockRecord = p1.getUnlocks().find(u => u.code === 'mountain-outlook');
      expect(unlockRecord).toBeDefined();
    });
  });

  describe('Backward Compatibility for p1Unlock API', () => {
    it('equips unlocked items when called through legacy p1Unlock(code)', () => {
      const { p1 } = createHarness();

      p1.unlock('trail-camp');
      expect(p1.getState().basecamp?.currentEnvironment).toBe('trail-camp');

      p1.unlock('star-pin');
      expect(p1.getState().basecamp?.currentAccessory).toBe('star-pin');
    });

    it('rejects legacy unlock calls on locked items whose conditions are unmet', () => {
      const { p1 } = createHarness();
      expect(() => p1.unlock('explorer-cap')).toThrow('Cannot equip locked item');
    });
  });
});
