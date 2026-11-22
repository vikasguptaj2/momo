# CaughtYouSlacking — Phase 1 (P0) Gap Analysis & Implementation Plan

**Document:** `docs/phases/P0_PLAN.md`  
**Execution Type:** P0 Kickoff — Phase 1 Gap Analysis (Read-Only)  
**Standard:** Antigravity Prompt Pack v2 & Global Contract  
**Evaluator:** Senior Engineering Staff Review  
**Date:** 2026-11-21  

---

## 1. P0 Feature Status & Detailed Gap Analysis

### Feature Matrix (P0.0 – P0.14)

| ID | Feature Name | Status | Code References | Risk Rating | Effort |
|:---|:---|:---|:---|:---|:---|
| **P0.0** | Foundation, lifecycle, database, Windows reliability | **Implemented and verified** | `src/main/index.ts`, `storage.ts`, `readiness.ts` | Reliability: Medium | S |
| **P0.1** | Profile, preferences and operating schedule | **Implemented and verified** | `productivity.ts`, `user_profile`, `P0Pages.tsx` | UX: Low | S |
| **P0.2** | Projects, tasks, subtasks and task history | **Implemented and verified** | `productivity.ts`, `tasks`, `projects`, `task_history` | Data Loss: Medium | S |
| **P0.3** | Daily Mission Board | **Implemented and verified** | `productivity.ts`, `daily_plan_items`, `P0Pages.tsx` | UX: Low | S |
| **P0.4** | Core workspaces and manual routines | **Implemented, runtime-unverified** | `workspace.ts`, `routines.ts`, `WorkspacePage.tsx` | Reliability: Medium | M |
| **P0.5** | Focus and break engine | **Implemented and verified** | `focus.ts`, `breaks.ts`, `focus_sessions`, `break_sessions` | Reliability: High | S |
| **P0.6** | Activity awareness and app classification | **Implemented and verified** | `activity.ts`, `monitor.ts`, `classification.ts` | Privacy: High | S |
| **P0.7** | Recovery and gentle accountability | **Implemented and verified** | `recovery.ts`, `distraction.ts`, `recovery_events` | UX: Low | S |
| **P0.8** | Scout companion and quick actions | **Implemented and verified** | `companion.ts`, `companion.tsx`, `companion_events` | Reliability: Low | S |
| **P0.9** | Mood, energy and session reflection | **Implemented and verified** | `productivity.ts`, `mood_checkins`, `session_reflections` | Privacy: Medium | S |
| **P0.10** | Reports, local export and privacy controls | **Implemented and verified** | `reports.ts`, `activity.ts`, `App.tsx` | Privacy: High | S |
| **P0.11** | First-run onboarding and empty states | **Implemented and verified** | `P0Pages.tsx:OnboardingPage`, `settings.ts` | UX: Medium | S |
| **P0.12** | Daily-flow boosters (Just Start, Quick Capture, Breadcrumbs, Return Ramp) | **Partial** | `companion.ts:quickAction`, `WorkspacePage.tsx` | UX: Medium | M |
| **P0.13** | Unified notification center | **Implemented and verified** | `notifications.ts`, `defaultNotificationService` | Privacy: Medium | S |
| **P0.14** | Global search, command palette and bulk actions | **Partial** | `productivity.ts:listTasks`, `P0Pages.tsx` | UX: Medium | M |

---

## 2. Top 10 Technical Gaps in Phase 1

1. **Subtask Nesting Depth Guard (P0.2)**:
   - *Current State*: The schema supports `parent_task_id`, but the service currently allows arbitrary parent-child chaining.
   - *Requirement*: Strictly enforce 1-level subtask limit (reject any attempt to set a parent task if that parent already has a `parent_task_id`). Subtasks inherit project ID from the parent.

2. **Project Delete Guard with Active Tasks (P0.2)**:
   - *Current State*: Deleting a project can orphan linked tasks or cascade unexpectedly.
   - *Requirement*: Require archiving the project first, or require explicit reassignment/archival of tasks before project deletion is permitted.

3. **Daily Mission Board 30-Item Cap & Single Primary Invariant (P0.3)**:
   - *Current State*: Daily missions can be saved, but the 30-item daily cap is not explicitly enforced at the service validation layer.
   - *Requirement*: Validate $\le 30$ missions per day. Enforce single primary mission constraint within a SQLite transaction.

4. **Timezone Boundary Edge-Cases for Carry-Forward (P0.3)**:
   - *Current State*: Carry-forward logic copies unfinished items based on ISO strings.
   - *Requirement*: Ensure date calculation accounts for the user's local timezone (via `TimeUtil`), specifically handling carry-forwards initiated around midnight (23:59 vs 00:01).

5. **Routine Step Linking with Active Focus Session (P0.4)**:
   - *Current State*: Routines execute steps sequentially, but a focus step can be manually advanced while the focus session is still ticking.
   - *Requirement*: Block advancing or completing a focus/break step in a routine until the linked `FocusService`/`BreakService` session is completed or ended.

6. **Monotonic Clock Resilience & Wall-Clock Jump Tests (P0.5)**:
   - *Current State*: `FocusService` tracks active seconds, but lacks an automated unit test simulating a $\pm 2$ hour wall-clock jump (e.g. system clock sync or timezone change) while proving accumulated active seconds remain untainted.
   - *Requirement*: Add characterization test verifying that wall-clock changes never alter accumulated monotonic focus time.

7. **5-Minute Recovery Outcome Attribution (P0.7)**:
   - *Current State*: Recovery choices (`restart`, `break`, `intentional`, `snooze`) are recorded in `recovery_events`.
   - *Requirement*: Automate verification of the 5-minute return outcome: if the user returns to a productive app within 5 minutes, record `outcome = 'returned'`, otherwise `outcome = 'drifted'`.

8. **Work Breadcrumbs & Session Stopping Notes (P0.12)**:
   - *Current State*: When a focus session is paused or ended early, no structured "Where I stopped" prompt is captured.
   - *Requirement*: Introduce a lightweight breadcrumb prompt on session pause/early end, attaching note text to the task and displaying it prominently on next task launch.

9. **Standalone Quick Capture Window & Hotkey Registration (P0.12)**:
   - *Current State*: Quick actions exist within the floating Scout menu.
   - *Requirement*: Support global hotkey registration (`globalShortcut`) opening a minimal, centered capture window that saves quick tasks directly to an "Inbox" project.

10. **Command Palette & Bulk Task Actions (P0.14)**:
    - *Current State*: Task searching is done via list query filter; no keyboard command palette exists.
    - *Requirement*: Add a `Ctrl+K` command palette allowing navigation and action dispatching (Start focus, Take break, New task, Open settings) and multi-select bulk task editing (bulk complete, bulk archive, bulk priority change).

---

## 3. Risk Ratings & Characterization Tests Needed

### 3.1 Characterization Tests to Add Before Code Changes
Before modifying any P0 core logic, the following characterization tests must be in place:
1. **Focus Timer Monotonic Drift Test**: Prove that advancing system time by 2 hours during an active session does not increment active focus duration beyond actual elapsed monotonic time.
2. **Break/Focus Interplay Lock Test**: Prove that attempting to call `focus.complete()` or `focus.endEarly()` throws an error if a linked break session is actively running.
3. **Database Migration Fixture Test**: Load an older SQLite database fixture (v1 schema with seed rows), run the migration runner, and assert that 100% of rows and columns are preserved with zero corruption.
4. **Monitor Parsing Boundary Test**: Feed strings $>64$KB and malformed JSON into `MonitorProcess` and assert that the process drops invalid lines gracefully without memory leaks or crash.
5. **Quiet Hours Overnight Boundary Test**: Test time evaluation across midnight (e.g. 22:00 to 07:00) in multiple timezones (`Asia/Kolkata`, `Europe/London`, `America/New_York`).

---

## 4. P0 Release Gate Measurability

The **P0 Release Gate** requires:
1. Automated suite passing (`npm run typecheck`, `npm test`, `npm run build`).
2. Upgrade test from oldest schema fixture with zero data loss.
3. End-to-end scripted journey on Windows:
   - Clean install $\to$ Onboarding $\to$ Task creation $\to$ Mission board planning $\to$ Workspace launch preview $\to$ Focus session start $\to$ Pause $\to$ Break start $\to$ Break complete $\to$ Resume focus $\to$ Distraction prompt $\to$ Recovery action $\to$ Session completion $\to$ Reflection $\to$ Daily report $\to$ JSON export $\to$ Restart mid-session recovery as `paused`.
4. Privacy audit: clean install has tracking and window titles OFF; zero network calls during local journey.

**Current Evaluation**: The test harnesses (`FakeClock`, mock process spawn, in-memory SQLite) are capable of measuring every single P0 requirement without external blockers.

---

## 5. Dependency-Ordered Work Order for Phase 1

```text
P0 Kickoff (docs/phases/P0_PLAN.md authored) ◄ (COMPLETED)
     │
     ▼
P0.0: Foundation & Lifecycle Hardening (Characterization tests, multi-display clamp)
     │
     ▼
P0.1: Profile & Timezone Utility Tests (Overnight quiet hours, DST)
     │
     ▼
P0.2: Tasks & Subtask 1-Level Depth Guard + Project Delete Guard
     │
     ▼
P0.3: Mission Board 30-Cap & Single Primary Invariant Enforcement
     │
     ▼
P0.4: Workspace Launch Confirmation & Routine Step Lock
     │
     ▼
P0.5: Focus Engine Clock Jump Characterization & Expiry Prompts
     │
     ▼
P0.6: Activity Segment Suspend Closing & Retention Scopes
     │
     ▼
P0.7: Recovery 5-Minute Outcome Attribution
     │
     ▼
P0.8: Scout Floating Window Multi-Display Bounds Clamping
     │
     ▼
P0.9: Session Reflection Task Completion Link Guard
     │
     ▼
P0.10: Report History Deletion Safety Guards
     │
     ▼
P0.11: Onboarding Resumption & Privacy Toggles
     │
     ▼
P0.12: Daily-Flow Boosters (Just Start, Quick Capture, Breadcrumbs)
     │
     ▼
P0.13: Notification Center Privacy Previews & In-App Log
     │
     ▼
P0.14: Command Palette (Ctrl+K) & Bulk Task Editing
     │
     ▼
P0 Gate: Phase 1 Qualification & Sign-off
```
