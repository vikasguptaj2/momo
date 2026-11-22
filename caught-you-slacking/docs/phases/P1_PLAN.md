# Phase 2 (P1) Implementation Plan: Scout Relationship, Memory and Motivation

**Document:** `docs/phases/P1_PLAN.md`  
**Phase:** Phase 2 (P1) Scout Relationship, Memory & Motivation  
**Parent Blueprint:** Antigravity Prompt Pack v2 (`06_Prompts_Phase2_P1_Scout_Relationship.md`)  
**Standard:** Global Contract & Windows Application Architecture  
**Status:** DRAFTED & READY FOR REVIEW  
**Date:** 2026-11-21  

---

## 1. P0 Gate Confirmation

- **Document:** `docs/phases/P0_GATE.md`
- **Result:** **PASSED & FULLY QUALIFIED**
- **Test Baseline:** 528 automated tests passing across 39 suites (`npm test`), 0 TypeScript compiler errors (`npm run typecheck`), production builds successful across main, preload, and dual renderer targets.
- **Blockers for P1:** **ZERO**. All 15 core daily loop modules (P0.0 – P0.14) are in place, offline, deterministic, and privacy-hardened.

---

## 2. Module Gap Analysis & Implementation Roadmap (P1.1 – P1.9)

### P1.1 — Personality and Relationship Progression
- **Goal:** Scout feels like it knows the user a little better over time — without manipulation, guilt, affection loss, or streak anxiety.
- **Current Status:** **Substantial Baseline**
- **Code References:**
  - `src/main/services/p1.ts` (`savePreference`, `evaluateRelationshipMilestones`, `getMilestones`)
  - `src/main/engines/scout_relationship.ts` (`AUTHORED_RELATIONSHIP_MILESTONES`, `calculateRelationshipTier`, `applyScoutPersonality`, `TONE_BOUNDARIES`)
  - `src/renderer/P1Page.tsx` (Relationship status card, milestone timeline, personality switcher)
- **Gaps:**
  1. Points engine currently calculates tier from earned milestone count rather than an idempotent event log (`relationship_events` table with `(source, points, ref, at)`).
  2. Missing daily point cap mechanism to discourage unnatural grinding.
  3. Milestone celebration moments trigger immediately during focus sessions; needs a queue that holds celebrations until focus completes or pauses.
  4. Missing dedicated UI explainer modal: "How Scout's friendship grows" detailing the transparent math and absence of streak penalties.
- **Risks:** Gamification creep or grinding behavior. Mitigated by daily point caps and transparent milestone conditions.
- **Effort:** Medium (1.5 days).
- **Execution Order:** 1.
- **Characterization Tests Needed:**
  - Property test: Relationship points never decrease under any circumstance.
  - Event idempotency test: Submitting duplicate action events does not award duplicate points.
  - Daily cap test: Actions past daily cap contribute 0 points but record history.
  - Celebration deferral test: Milestone unlocked during `running` focus session queues celebration until session end.
  - Recompute test: Sum of events equals stored relationship points.

---

### P1.2 — Journal and User-Approved Memory
- **Goal:** A private journal and Scout memories that Scout can mention only because the user explicitly approved them.
- **Current Status:** **Substantial Baseline**
- **Code References:**
  - `src/main/services/p1.ts` (`scout_journal` table, `addJournal`, `updateJournal`, `listJournal`, `getApprovedMemories`, `toggleApprovedMemory`, `deleteJournal`, `pinJournal`)
  - `src/renderer/P1Page.tsx` (`JournalSection`, memory filters, approval toggles)
- **Gaps:**
  1. Search currently uses SQL `LIKE %term%` rather than SQLite FTS5 full-text search indexing.
  2. Propose Memory Flow: Scout lacks a structured proposal interface where Scout suggests saving a reflection/goal as a memory with an explicit three-way user choice: **Approve**, **Edit**, or **Reject** (unapproved proposals never persist).
  3. Memory mention toggle: Entries have `is_approved_memory`, but need explicit "Scout may mention this" granular flag and templated recall generator (`"Last week you wanted to finish {goal}..."`).
  4. Privacy redaction: Need automated test asserting journal/memory text is absent from logs, diagnostics, and notifications (when previews are disabled).
- **Risks:** High privacy risk. Journal entries contain unfiltered personal thoughts. Must guarantee zero leakage to P3 cloud or sanitized diagnostics.
- **Effort:** Medium (1.5 days).
- **Execution Order:** 2.
- **Characterization Tests Needed:**
  - CRUD & pagination test with $\ge 2,000$ mock entries.
  - FTS5 synchronization and deletion cleanup test.
  - Memory proposal workflow test (Approve, Edit, Reject).
  - Mention toggle verification in dialogue selector.
  - Diagnostic export redaction test (verifies 0 journal records leak into diagnostics).

---

### P1.3 — Rituals and Simple Scheduling
- **Goal:** Gentle, repeatable rituals (morning intention, workday check-in, break reset, shutdown reflection) that make starting and stopping work easy.
- **Current Status:** **Substantial Baseline**
- **Code References:**
  - `src/main/services/p1.ts` (`scout_rituals`, `scout_ritual_completions`, `saveRitual`, `snoozeRitual`, `skipRitual`, `completeRitual`, `getDueRituals`, `getRitualHistory`)
  - `src/renderer/P1Page.tsx` (`RitualsSection`, interactive check-in steps)
- **Gaps:**
  1. Missing background polling loop in Electron main: `getDueRituals()` evaluates correctly, but needs a 60s background timer dispatching OS notifications via `NotificationService`.
  2. App-closed catchup: When launched after a scheduled time, rituals must appear as "available" on first launch, never labeled as "missed" or "overdue".
  3. Routine integration: Custom rituals should optionally reference reusable routine steps from P0.4 (`routine_templates`).
- **Risks:** Notification spam and disruption during quiet hours or sleep. Mitigated by `isWithinQuietHours()` checks and sliding-window notification deduplication.
- **Effort:** Medium (1 day).
- **Execution Order:** 3.
- **Characterization Tests Needed:**
  - Timezone and daylight saving time (DST) transition test.
  - Quiet hours reminder suppression test.
  - App-closed restart behavior (marks as available, never missed).
  - Snooze and skip idempotency tests.
  - Duplicate reminder suppression after app restart.

---

### P1.4 — Scout Motion, Interaction, Sound and Optional Voice
- **Goal:** Scout feels alive while staying calm, lightweight, battery-efficient, and accessible.
- **Current Status:** **Substantial Baseline**
- **Code References:**
  - `src/main/services/companion.ts` (BrowserWindow lifecycle, position clamping, mute)
  - `src/renderer/companion.tsx` (state machine, gestures, speech balloon)
  - `src/shared/scout_animation.ts` (animation states, sound eligibility, quiet hours sound mute)
  - `src/renderer/scout_audio.ts` (synthesized Web Audio effects)
  - `src/renderer/ScoutFallbackAvatar.tsx` (vector avatar expressing all 8 emotional states)
- **Gaps:**
  1. Voice TTS: Speech synthesis using local OS voice (`window.speechSynthesis`) is stubbed; needs full implementation that reads strictly the on-screen text with truthful 1:1 fidelity.
  2. Battery saver & window occlusion: Companion animation loop does not pause when companion window is hidden or OS enters battery saver mode.
  3. Idle CPU budget verification: Need formal benchmark documenting floating window idle CPU $< 1\%$ and memory usage.
  4. Keyboard gestures: Floating window gestures (pet, highfive, stretch, listen) must have direct keyboard shortcuts operable from both companion and main window.
- **Risks:** Jarring sound effects or speech during meetings. Mitigated by default-off sound/voice, OS mute compliance, and strict quiet hours silencing.
- **Effort:** Medium (1.5 days).
- **Execution Order:** 4.
- **Characterization Tests Needed:**
  - State transition completeness test across all 8 animation states.
  - Reduced motion disabling non-essential CSS transitions.
  - Quiet hours and mute enforcement for audio and TTS.
  - Idle CPU measurement in test harness.
  - Keyboard gesture equivalence test.

---

### P1.5 — Adventure Path, Basecamp and Earned Unlocks
- **Goal:** A cosy, visible reward for showing up — earned, never bought, never random.
- **Current Status:** **Substantial Baseline**
- **Code References:**
  - `src/main/engines/scout_basecamp.ts` (`AUTHORED_BASECAMP_ITEMS`, `BasecampUserCounts`)
  - `src/main/services/p1.ts` (`scout_unlocks`, `evaluateUnlocks`, `equip`, `resetBasecamp`, `getBasecampState`)
  - `src/renderer/P1Page.tsx` (`BasecampSection`, equipment slots, location viewer)
- **Gaps:**
  1. Basecamp 2D Layout: Currently supports equipping items by category (`environment`, `accessory`, `decoration`). Spec requires `basecamp_layout` (`item_id, x, y, z, hidden`) allowing users to place, move, and hide decorations in a campsite scene.
  2. Celebration queuing: Unlocks currently broadcast immediately. Must queue celebration dialogues if focus is running.
  3. Catalogue schema: Need Zod schema validation for all authored Basecamp items to guarantee compatibility with P3 co-op Basecamp.
- **Risks:** Predatory mechanics risk (avoided completely: zero microtransactions, zero loot boxes, zero streak dependencies, permanent unlocks).
- **Effort:** Medium-High (2 days).
- **Execution Order:** 5.
- **Characterization Tests Needed:**
  - Deterministic unlock rules from user counts.
  - Layout persistence and position bounding test.
  - Catalogue Zod validation.
  - Focus session celebration deferral test.

---

### P1.6 — Weekly Review and Next-Week Plan
- **Goal:** A 5-minute weekly reflection that turns into next week's plan.
- **Current Status:** **Substantial Baseline**
- **Code References:**
  - `src/main/engines/weekly_review_engine.ts` (`computeWeeklyReviewMetrics`, `getTrailingWeekRange`, `validateWeeklyReviewInput`, `WEEKLY_REFLECTION_PROMPTS`)
  - `src/main/services/p1.ts` (`weekly_reviews` table, `saveWeeklyReview`, `updateWeeklyReview`, `listWeeklyReviews`, `getWeeklyReviewRecord`)
  - `src/renderer/P1Page.tsx` (`WeeklyReviewSection`, 4-step guided review)
- **Gaps:**
  1. Week-start preference: Currently computes a rolling 7-day trailing range (`toDate - 6 days`). Must support fixed Sunday vs Monday calendar week start based on profile preference.
  2. Markdown Export: One-click export of the completed weekly review to a formatted Markdown file.
  3. Direct Mission Pre-allocation: Step 4 allows setting up to 3 priorities, but needs a direct bridge to schedule primary missions into `daily_plan_items` for the upcoming week.
- **Risks:** Toxic productivity framing or negative self-judgment. Mitigated by neutral language, comparing only against user's own past weeks, and zero moral grading.
- **Effort:** Medium (1 day).
- **Execution Order:** 6.
- **Characterization Tests Needed:**
  - Week boundary calculation test (Sunday vs Monday start across leap years and DST).
  - Summary metrics matching fixture data.
  - Guided step skippability and partial save test.
  - Markdown export formatting snapshot test.

---

### P1.7 — App-Wide Accessibility (WCAG 2.2 AA Target)
- **Goal:** Everyone can use every feature with keyboard, screen reader, zoom, and reduced motion.
- **Current Status:** **Partial Implementation**
- **Code References:**
  - `src/renderer/accessibility.tsx` (`AriaLiveRegion`, `announce`, `useKeyboardShortcuts`, `useFocusTrap`, `KeyboardShortcutsModal`)
  - `src/renderer/App.tsx` (skip-link, Alt+1..9 shortcuts, high-contrast & reduced-motion dataset hooks)
- **Gaps:**
  1. Basecamp and Mission Board drag-and-drop reordering lacks full keyboard alternatives (Move Up / Move Down buttons with ARIA announcements).
  2. Focus management on modal open/close across P0 and P1 dialogs needs consistent `useFocusTrap` integration.
  3. Live region timer updates: Active focus timer must throttle screen reader updates to milestone intervals (e.g., halfway, 5 min remaining, 1 min remaining) rather than ticking every second.
  4. Automated a11y testing: Missing axe-core automated regression test suite for all primary routes.
- **Risks:** Barrier to users relying on assistive technology.
- **Effort:** High (2 days).
- **Execution Order:** 7.
- **Characterization Tests Needed:**
  - Axe-core scan with 0 critical or serious violations on all routes.
  - Keyboard-only navigation test completing a full daily loop.
  - Screen-reader announcement throttling verification.
  - High contrast mode and 200% text scaling visual layout tests.

---

### P1.8 — Profile and Adaptation Centre
- **Goal:** Show the user exactly what the app knows and why Scout behaves as it does.
- **Current Status:** **Partial Implementation**
- **Code References:**
  - `src/renderer/P1Page.tsx` (`AdaptationSection`)
  - `src/renderer/P0Pages.tsx` (`ProfilePage`)
  - `src/main/services/productivity.ts` (`user_profile`, `DEFAULT_PROFILE`)
- **Gaps:**
  1. Derived insights are currently static UI examples; need a backend `AdaptationService` that evaluates local SQLite data against transparent arithmetic rules with strict minimum sample sizes (e.g. $\ge 10$ sessions before suggesting optimal focus duration).
  2. Insight controls: "Why am I seeing this?" explainer modal, "Not useful" (hide), and "Turn off this type" persistence in `scout_preferences`.
  3. Adaptation suggestions require explicit user confirmation before applying; changes must be logged and reversible.
  4. Master "Adaptation Off" kill-switch that disables all suggestions across the app.
- **Risks:** AI hallucination or psychological profiling. Mitigated by 100% deterministic arithmetic rules, explicit evidence display, and complete ban on medical or psychological inferences.
- **Effort:** Medium (1.5 days).
- **Execution Order:** 8.
- **Characterization Tests Needed:**
  - Minimum sample size threshold tests.
  - Insight dismissal and category mute persistence test.
  - Suggestion application reversibility test.
  - Global adaptation off master-switch test.

---

### P1.9 — Scout Content System and Dialogue Tooling
- **Goal:** Move Scout text into a validated, testable content system that writers can extend safely.
- **Current Status:** **Hardcoded In Source**
- **Code References:**
  - `src/main/engines/scout_dialogue.ts` (`SCOUT_DIALOGUE_CATALOGUE`)
  - `src/main/engines/scout_relationship.ts` (`applyScoutPersonality`, `AUTHORED_RELATIONSHIP_MILESTONES`)
  - `src/main/engines/scout_basecamp.ts` (`AUTHORED_BASECAMP_ITEMS`)
  - `src/renderer/companion.tsx` (`titleFor`, gesture reactions)
- **Gaps:**
  1. Scout text is hard-coded in TypeScript dictionaries; needs migration to structured JSON/YAML files under `content/scout/`.
  2. Missing build-time Zod schema validator verifying: unique IDs, valid expressions, placeholder safety (`{name}`, `{goal}`), and banned-phrase checker (shame, guilt, streaks, medical claims).
  3. Missing deterministic selector with a configurable "no-repeat" window to prevent Scout from repeating lines.
  4. Missing dev-only dialogue preview tool to simulate and audit dialogues by trigger.
- **Risks:** Content drift, emotional guilt leakage, or template placeholder runtime crashes.
- **Effort:** High (2 days).
- **Execution Order:** 9.
- **Characterization Tests Needed:**
  - Build-time content validation script.
  - Banned-phrase automated scanner test.
  - Dialogue selector no-repeat window test.
  - Style fallback test (falls back to supportive/neutral if variant missing).

---

## 3. Inventory: Hard-Coded Scout Text (Needed for P1.9)

Every location where Scout user-facing copy is hard-coded in the source code:

| File | Structure / Variable | Content Description | Approximate Line Count |
|:---|:---|:---|:---|
| `src/main/engines/scout_dialogue.ts` | `SCOUT_DIALOGUE_CATALOGUE` | 15 event keys $\times$ 6 communication styles (`supportive`, `gentle`, `direct`, `concise`, `playful`, `quiet`) | ~180 lines |
| `src/main/engines/scout_relationship.ts` | `applyScoutPersonality()` | Hardcoded prefixes and suffixes (`"Hey there! "`, `"Paws up! "`, `"Scout says: "`, `"🐾"`) | ~35 lines |
| `src/main/engines/scout_relationship.ts` | `AUTHORED_RELATIONSHIP_MILESTONES` | 20 relationship milestones (titles, descriptions, triggers) | ~160 lines |
| `src/main/engines/scout_basecamp.ts` | `AUTHORED_BASECAMP_ITEMS` | 18 Basecamp items & environments (titles, descriptions, unlock condition copy) | ~200 lines |
| `src/main/services/companion.ts` | `emit()`, `emitAuthored()` | Default greeting (`"Scout is by your side."`, `"I am here. One small step at a time."`), milestone announcements | ~25 lines |
| `src/renderer/companion.tsx` | `titleFor()` | Event title mapping switch statement (14 cases) | ~35 lines |
| `src/renderer/companion.tsx` | Gesture reactions | 4 gesture responses (pet, highfive, stretch, listen) | ~20 lines |
| `src/renderer/companion.tsx` | Action feedback toasts | Quick action toasts (`"Starting a 25m sprint…"`, `"Muted Scout for 1 hour"`) | ~15 lines |
| `src/main/engines/weekly_review_engine.ts` | `WEEKLY_REFLECTION_PROMPTS` | 4 weekly review reflection prompt questions | ~10 lines |
| `src/renderer/P1Page.tsx` | Preset Rituals | Morning, workday, break reset, and evening ritual titles, descriptions, and step strings | ~45 lines |
| `src/renderer/P1Page.tsx` | Adaptation Insights | Example insight descriptions and explanation texts | ~30 lines |

---

## 4. Inventory: UI Surfaces Lacking Full Keyboard / Screen-Reader Support (Needed for P1.7)

1. **Floating Companion Mascot Gestures (`src/renderer/companion.tsx`)**:
   - Mascot avatar click gestures (`pet`, `highfive`, `stretch`, `listen`) are only triggerable via pointer events; lacks keyboard triggers inside the companion window.
2. **Floating Companion Window Movement (`src/renderer/companion.tsx`)**:
   - Window drag-and-drop movement requires a pointer; lacks keyboard nudge controls (e.g., arrow keys with Alt/Ctrl) to reposition Scout across displays.
3. **Basecamp Item Equipment & Decoration Selection (`src/renderer/P1Page.tsx`)**:
   - Basecamp equipment cards lack `role="radio"` or `aria-selected` status and dedicated keyboard toggle commands.
4. **Daily Mission Board Task Reordering (`src/renderer/P0Pages.tsx`)**:
   - Reordering tasks on the Daily Mission Board is mouse-centric; lacks dedicated keyboard reordering buttons (`Move Up` / `Move Down`) with live region announcements.
5. **Interactive Focus Timer Ticker (`src/renderer/App.tsx`)**:
   - Live elapsed seconds ticker lacks a polite, throttled live region update (screen readers currently hear either nothing or continuous chatter if live region is unthrottled).
6. **Weekly Review Multi-Step Wizard (`src/renderer/P1Page.tsx`)**:
   - Step indicator pills lack `role="tab"` or `aria-current="step"`; advancing steps does not programmatically shift focus to the step header.
7. **Journal Entry Tag Pills & Filters (`src/renderer/P1Page.tsx`)**:
   - Tag filtering chips and kind buttons lack explicit `aria-pressed` toggle indicators.
8. **Custom Ritual Step Reordering (`src/renderer/P1Page.tsx`)**:
   - Ritual step list lacks accessible keyboard reordering handles.
9. **Accessible Charts in Reports & Weekly Review (`src/renderer/App.tsx`, `P1Page.tsx`)**:
   - Visual bar graphs and focus distribution charts lack an accessible data table fallback (`aria-label` / `<table>` view) for screen readers.

---

## 5. Top 10 Gaps Summary

1. **Scout Content Externalization (P1.9)**: Scout dialogues and lines are hardcoded across 6 TypeScript files. Must move to `content/scout/` with a Zod schema validator and banned-word scanner (shame, guilt, streaks).
2. **FTS5 Full-Text Search on Journal (P1.2)**: `scout_journal` currently queries with `LIKE %term%`. Must be upgraded to SQLite FTS5 virtual tables with tokenized indexing and snippet generation.
3. **Propose-Memory Approval Cycle (P1.2)**: Missing explicit memory proposal flow where Scout suggests remembering an item and waits for user approval, edit, or rejection before saving.
4. **Active Focus Celebration Deferral (P1.1, P1.5)**: Milestone and Basecamp unlocks celebrate immediately. Must queue celebrations during running focus sessions until focus finishes or pauses.
5. **Continuous Points Engine & Daily Cap (P1.1)**: Relationship tiers derive directly from milestone count rather than an idempotent event log (`relationship_events`) with daily point caps to prevent grinding.
6. **Basecamp 2D Campsite Layout (P1.5)**: Currently limited to equipping single items per category. Must support `basecamp_layout` (`item_id, x, y, z, hidden`) for arranging a visual campsite.
7. **Automated Ritual Reminders Background Loop (P1.3)**: `getDueRituals()` exists, but there is no 60s background tick in Electron main dispatching native OS notifications via `NotificationService`.
8. **Configurable Calendar Week Boundary in Weekly Review (P1.6)**: Weekly review uses a rolling 7-day trailing window. Must support Sunday vs Monday week start preferences and Markdown export.
9. **Deterministic Adaptation Centre Engine (P1.8)**: Adaptation insights are hardcoded UI cards. Must be driven by a backend service enforcing minimum sample sizes ($\ge 10$ sessions) and full reversibility.
10. **A11y Drag-and-Drop & Focus Management (P1.7)**: Reordering on Mission Board, Rituals, and Basecamp lacks keyboard alternatives; missing automated axe-core accessibility tests in CI.

---

## 6. Verification and Phase Gate Strategy

- **Phase Gate Document:** `docs/phases/P1_GATE.md`
- **Gate Criteria:**
  1. Full automated test suite passes (`npm test`), including new characterization suites for P1.1 through P1.9.
  2. Zero critical or serious axe accessibility violations on all application routes.
  3. Content validator runs clean with zero banned words (guilt, shame, streak loss, clinical claims).
  4. Privacy check: Private journal and memory records are completely absent from logs, diagnostics bundles, and notifications.
  5. End-to-end user journey verification: Style selection $\to$ Morning ritual $\to$ Focus $\to$ Level progression $\to$ Reflection $\to$ Approved memory proposal $\to$ Journal search $\to$ Basecamp unlock $\to$ Weekly review $\to$ Adaptation Centre insight.
