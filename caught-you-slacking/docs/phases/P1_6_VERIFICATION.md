# P1.6 Verification Report — Weekly Review and Next-Week Plan

**Phase:** Phase 2 (P1) Scout Relationship & Companionship  
**Module:** P1.6 — Weekly Review and Next-Week Plan  
**Status:** Complete & Ready for Verification  
**Date:** 2026-11-21  

---

## 1. Scope and Implementation Summary

Module P1.6 provides a gentle, 5-minute weekly reflection that turns into next week's plan — without moral grading, toxic productivity scores, or streak anxiety:

### 1. Fixed Sunday vs Monday Calendar Week Start
- Added `getCalendarWeekRange(referenceDate, timeZone, weekStart)` in `src/main/engines/weekly_review_engine.ts`:
  - **Monday Start (`monday`):** Accurately calculates Monday through Sunday boundary interval.
  - **Sunday Start (`sunday`):** Accurately calculates Sunday through Saturday boundary interval.
  - **Trailing 7 Days (`trailing`):** Preserved for rolling 7-day lookbacks.
  - Handles timezone boundaries, Daylight Saving Time (DST) transitions, and leap years (e.g. Feb 29).
- Persistent preference stored in `scout_preferences` under key `week_start` with interactive UI toggles on `P1Page.tsx`.

### 2. One-Click Markdown Export
- Added `exportWeeklyReviewMarkdown(review: WeeklyReviewRecord): string` formatting saved reviews into clean, readable GitHub-Flavored Markdown.
- Markdown sections include:
  1. Header with date range, timezone, and generation timestamp.
  2. Summary overview: Focus minutes/hours, focus sessions completed/total, daily missions completed/planned, rest breaks, and grounding rituals.
  3. Daily mission breakdown table with completion rates.
  4. Completed tasks list with project associations.
  5. Active projects progress summary.
  6. Next-week priorities and intentions (numbered list).
  7. Carried and rescheduled commitments with target dates.
  8. Reflection notes and takeaways.
  9. Journal and session highlights (when opted in).
  10. Voluntary mood & energy distributions (when opted in).
  11. Scout closing quote: *"One small step at a time. Scout is by your side."* 🐾
- Exposed via Electron IPC `p1:export-weekly-review-markdown` and preload `window.cys.p1ExportWeeklyReviewMarkdown(id)` with 1-click copy-to-clipboard button in UI.

### 3. Direct Mission Pre-Allocation to `daily_plan_items`
- Bridged Next-Week Planning directly into upcoming daily mission plans:
  - Users can assign an optional target date (`YYYY-MM-DD`) to any next-week priority intention.
  - On saving the review, `SaveWeeklyReviewInput.priorityMissions` automatically:
    - Creates corresponding tasks in the SQLite `tasks` table with status `todo` and priority.
    - Pre-allocates entries directly into `daily_plan_items` (`date, task_id, kind: 'task'`).
    - Records an audit trail in `task_history`.
    - Retains the priorities in the weekly review record.

### 4. Guided 5-Step Reflection & Next-Week Plan Flow (`P1Page.tsx`)
- Structured step-by-step wizard matching P1.6 specifications:
  - **Step 1: Wins & Celebrations:**
    - Quick-pick achievements (tasks completed, focus sessions logged, rituals maintained, breaks taken).
    - Custom win input with tags.
    - Optional Scout memory proposal flow (connects to P1.2 approval workflow in Journal).
  - **Step 2: What Got In The Way (Obstacles):**
    - One-click presets (`Energy dip`, `Context switching`, `Ambiguous next step`, `Unexpected interruption`, `Overcommitted scope`, `Tooling friction`, `Rest deficit`).
    - Custom friction description and reflection notes.
  - **Step 3: One Focused Change:**
    - Actionable suggestion chips (`Morning focus block`, `10m screen-free break`, `Pick top mission evening before`, `Clear shutdown boundary`, `15m sub-steps`).
    - Custom note input.
  - **Step 4: Choose Up to 3 Weekly Goals:**
    - Strict guidance focusing on 1 to 3 primary goals rather than endless lists.
    - Unfinished commitments carry-forward with optional new due dates.
  - **Step 5: Pre-Pick Primary Missions & Finalize:**
    - Direct daily plan mission scheduler with target date.
    - Optional reflective summary in Scout's Journal.
- **Full Skippability & Flexibility:**
  - Step navigation pill bar allowing users to jump between steps freely.
  - "Skip" button on every step.
  - "View All Steps" toggle to display the full form on a single page if preferred.
- **Export & Download Options:**
  - "Copy MD" copies exported Markdown to clipboard.
  - "Download .md" downloads the exported review as a standalone Markdown file.

---

## 2. Test Verification Coverage

Test suite authored and extended in `src/main/services/p1_weekly_review.test.ts`:
1. **Calendar Week Start Preference:**
   - Validates Monday-to-Sunday boundaries from any day of the week (Wednesday, Sunday, Monday).
   - Validates Sunday-to-Saturday boundaries from any day of the week (Wednesday, Sunday, Saturday).
   - Validates leap year transitions spanning Feb 29 (e.g. 2024-02-28).
   - Verifies fallback to stored `week_start` preference in `scout_preferences`.
2. **One-Click Markdown Export & Rich Sections:**
   - Formats complete weekly reviews into valid GitHub-Flavored Markdown.
   - Verifies inclusion of Wins (`### Key Wins & Celebrations`), Obstacles (`### What Got In The Way`), and One Change (`### One Focused Change For Next Week`).
   - Asserts error handling on non-existent review IDs.
3. **Direct Mission Pre-Allocation & Duplicate Prevention:**
   - Verifies creation of tasks in `tasks` table with title, priority, and due date.
   - Verifies pre-allocation into `daily_plan_items` table.
   - Verifies audit logging in `task_history`.
   - Verifies idempotency: re-saving identical missions produces zero duplicate rows in `daily_plan_items`.
4. **Deterministic Summary Fixtures:**
   - Verifies that exact fixture values across tasks, focus sessions, breaks, and rituals compute identical metrics.
5. **Skippable Steps / Partial Saves:**
   - Verifies saving reviews with only wins, only obstacles/oneChange, or empty inputs.
6. **P1.2 Memory Proposal Flow:**
   - Verifies that opting into memory proposal stores records in `scout_journal` as `kind: 'memory'` with `proposal_status = 'proposed'`, requiring explicit user approval before Scout may mention it.
