# P1.5 Verification Report — Adventure Path, Basecamp and Earned Unlocks

**Phase:** Phase 2 (P1) Scout Relationship & Companionship  
**Module:** P1.5 — Adventure, Basecamp and earned unlocks  
**Status:** Complete & Ready for Verification  
**Date:** 2026-11-21  

---

## 1. Scope and Implementation Summary

Module P1.5 provides a cosy, visible reward for showing up — earned deterministically through real user milestones, never bought, never random, and never lost.

### 1. Adventure Path (5 Landmark Expedition Camps)
- Structured progression map tracking the user and Scout's journey across 5 landmark camps:
  1. **Threshold Camp** (0 pts) — Where every great expedition begins.
  2. **Whispering Pines** (100 pts) — Sheltered valley under fragrant evergreen boughs.
  3. **Alpine Ridge** (300 pts) — Panoramic views above the tree line.
  4. **Sunstone Summit** (600 pts) — Golden crags reflecting morning light.
  5. **Cloud Haven** (1,000 pts) — Tranquil plateau above the clouds.
- Reached deterministically based on monotonically increasing relationship points.
- Status explicitly computed as `isReached` and `isCurrent` without streak dependencies or regressibility.

### 2. Basecamp 2D Layout Engine (`basecamp_layout` & `basecamp_items_unlocked`)
- Backed by SQLite table `basecamp_layout` (`item_id`, `x`, `y`, `z`, `hidden`, `updated_at`) and view `basecamp_items_unlocked`.
- Full 2D coordinate system with percentages $[0, 100]$:
  - Supports placing, repositioning, nudging, and hiding/showing items.
  - Multi-layer depth sorting (`background`, `ground`, `surface`, `foreground`).
  - Clamps all coordinates strictly within the $[0, 100]$ canvas to prevent off-screen clipping.
  - One-click `resetBasecampLayout()` restores all default positions.

### 3. Zod-Validated Catalogue Architecture (P3 Co-op Ready)
- Authored 7 core campsite items (`canvas-tent`, `stone-campfire`, `lantern`, `wildwood-fern`, `potted-succulent`, `autumn-wreath`, `winter-evergreen`).
- Every item defines `code`, `name`, `category`, `description`, `unlockConditionDescription`, `layer`, `defaultX`, `defaultY`, `defaultZ`, and `isDefault`.
- Schema strictly validated via Zod (`basecampItemDefSchema`, `basecampLayoutItemSchema`, `basecampLayoutSaveSchema`), ensuring zero runtime crashes and 100% data contract compatibility for P3 co-op Basecamp synchronization.

### 4. Zero Coercion & Permanent Unlocks Guarantee
- **No Loot Boxes / Random Drops:** Unlock conditions are fully transparent and documented (e.g., "Complete 3 focus sessions", "Reach Partner status").
- **No In-App Purchases / Timers:** Items cannot be bought and do not expire.
- **Permanent Ownership:** Once unlocked in `scout_unlocks`, items are permanently retained. Deleting past logs or completing fewer tasks does not revoke unlocked items.

### 5. Celebration Queuing During Active Focus
- When an unlock occurs while a focus session is actively running (`status === 'running'`), celebrations are held in `queued_celebrations` with `type: 'unlock'`.
- `pollQueuedCelebration()` strictly returns `null` during running focus to prevent distraction or attention hijacking.
- Delivers the celebration modal immediately once the focus session finishes.

### 6. Interactive Frontend Experience (`P1Page.tsx`)
- Overhauled `BasecampSection` with 3 dedicated sub-views:
  - **🏕️ Campsite View & Layout:** Visual canvas rendering active campsite items with interactive item inspector, percentage coordinate sliders ($X, Y$), directional nudge buttons, layer/depth selector, stow/deploy toggles, and layout reset.
  - **🗺️ Adventure Path Map:** Milestone progress tracker showing current expedition camp, distance to next camp, and unlocked landmark perks.
  - **🎒 Rewards Collection:** Comprehensive catalogue filterable by category, displaying unlock criteria and unlock status.

---

## 2. Test Verification Coverage

Test suite authored in `src/main/services/p1_basecamp_adventure.test.ts`:
1. **Catalogue Data Integrity & Zod Validation:**
   - Validates all catalogue items against `basecampItemDefSchema`.
   - Confirms presence of all mandatory campsite decorations (tent, campfire, lantern, plants, seasonal decor).
   - Verifies all unlock descriptions are explicit, non-random, and free from microtransaction terms.
2. **Deterministic Unlock Rules & Idempotency:**
   - Verifies automatic seeding of starter default items (`stone-campfire`, `lantern`, `potted-succulent`).
   - Verifies unlock evaluation deterministically detects completed focus sessions and tasks.
   - Asserts idempotent evaluation: repeated calls do not produce duplicate notifications or database entries.
3. **Permanent Unlocks Guarantee:**
   - Proves unlocked items remain unlocked even if triggering records (reflections) are subsequently purged.
4. **Basecamp 2D Layout Persistence & Coordinate Bounding:**
   - Verifies initial layout generation with valid percentages $[0, 100]$.
   - Verifies position and visibility persistence across service reloads.
   - Tests boundary clamping for out-of-bounds inputs ($< 0$ or $> 100$).
   - Verifies clean layout reset to default coordinates.
5. **Celebration Queuing During Active Focus:**
   - Proves unlock celebrations are deferred while focus session is running.
   - Asserts celebration is delivered cleanly once focus ends.
6. **Adventure Path Milestone Progression:**
   - Verifies the 5 expedition camps and their point thresholds (0, 100, 300, 600, 1000).
   - Verifies accurate computation of `isReached` and `isCurrent` along the adventure path.
