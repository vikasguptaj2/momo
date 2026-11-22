# P0.3 Daily Mission Board Verification

**Document:** `docs/phases/P0_3_VERIFICATION.md`  
**Standard:** Phase 1 (P0) Contract & Prompt Pack v2  
**Implementation Date:** 2026-11-21  
**Status:** Implemented & Verified  

---

## 1. Scope & Verification Summary

| Area | Requirement | Implementation Reference | Verification State |
|:---|:---|:---|:---|
| **Daily Item Cap** | Strictly enforce a maximum of 30 tasks per local calendar day | `src/main/services/productivity.ts:saveDailyPlan` | Verified by `daily_mission_board.test.ts` |
| **Single Primary Invariant** | Exactly one primary mission per day, managed inside an atomic transaction; cleanly clearable | `src/main/services/productivity.ts:saveDailyPlan` | Verified by `daily_mission_board.test.ts` |
| **Mission Ordering** | Persist manual ordering via `sort_order` and sort priority | `src/main/services/productivity.ts` | Verified by `daily_mission_board.test.ts` |
| **Timezone-Aware Carry-Forward** | Carry unfinished items to target date; never mutate original task due dates; prevent duplicate inclusion | `src/main/services/productivity.ts:carryForwardDailyPlan` | Verified by `daily_mission_board.test.ts` |
| **Historical Plan Retention** | Completed missions remain visible in historical daily plans across past and future dates | `src/main/services/productivity.ts:getDailyPlan` | Verified by `daily_mission_board.test.ts` |
| **Task Deletion Handling** | Deleting a task safely removes its link from daily plan items without foreign-key corruption | `src/main/services/productivity.ts:deleteTask` | Verified by `daily_mission_board.test.ts` |
| **Non-Punitive Progress** | Neutral progress statements ("X of Y missions completed") with zero judgment or streak shame | `src/renderer/P0Pages.tsx:MissionsPage` | Verified |

---

## 2. Characterization Test Results

The test suite in `src/main/services/daily_mission_board.test.ts` covers:
1. **30-Task Ceiling**: Attempting to save 31 tasks throws `A daily plan can contain at most 30 tasks`, while saving 30 tasks succeeds.
2. **Single Primary Guarantee**: Designating a new primary mission updates previous primary items back to `mission` status, maintaining exactly one primary item.
3. **Carry-Forward Invariants**: Carrying forward skips completed/cancelled tasks, appends unfinished tasks without duplicating items already present on the target date, and leaves `due_at` untouched.
4. **Historical Day View**: Loading past dates preserves completed task items and their completion timestamps.
5. **Task Deletion Resilience**: Deleting a task clears its entry from `daily_plan_items` cleanly.
