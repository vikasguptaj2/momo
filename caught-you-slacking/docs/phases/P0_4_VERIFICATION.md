# P0.4 Workspaces & Manual Routines Verification

**Document:** `docs/phases/P0_4_VERIFICATION.md`  
**Standard:** Phase 1 (P0) Contract & Prompt Pack v2  
**Implementation Date:** 2026-11-21  
**Status:** Implemented & Verified  

---

## 1. Scope & Verification Summary

| Area | Requirement | Implementation Reference | Verification State |
|:---|:---|:---|:---|
| **Starter Presets** | Built-in presets for Coding, Study, Writing, Design, Deep Work, Freelance, Custom | `src/main/services/workspace.ts:ensureStarterPresets` | Verified by `p0_workspaces_routines.test.ts` |
| **Workspace Preset CRUD** | Create, edit, rename, duplicate, archive, restore, delete with validation | `src/main/services/workspace.ts` | Verified by `p0_workspaces_routines.test.ts` |
| **Default Preset Protection** | `coding-workspace-default` cannot be archived or deleted | `src/main/services/workspace.ts:archivePreset`, `deletePreset` | Verified by `p0_workspaces_routines.test.ts` |
| **Delete Guard & Run Retention** | Blocks deleting presets with active running sessions; detaches `preset_id = NULL` to retain run history | `src/main/services/workspace.ts:deletePreset` | Verified by `p0_workspaces_routines.test.ts` |
| **Clone Independence** | Duplicating a preset deep-copies app rules and apps with unique IDs without mutating original | `src/main/services/workspace.ts:duplicatePreset` | Verified by `p0_workspaces_routines.test.ts` |
| **Reset to Template** | Resets duration/intention/scoutMode to template while preserving custom configured paths | `src/main/services/workspace.ts:resetPresetToTemplate` | Verified by `p0_workspaces_routines.test.ts` |
| **Path & URL Validation** | Executables must exist as `.exe`, directories must exist, documentation links must be HTTPS | `src/main/services/workspace.ts:preview`, `isFile`, `isHttpsUrl` | Verified by `p0_workspaces_routines.test.ts` |
| **Pre-launch Session Guard** | Cannot start workspace if another focus session or break is currently active | `src/main/services/workspace.ts:preview` | Verified by `p0_workspaces_routines.test.ts` |
| **Launch Safety & Snapshots** | No arbitrary shell commands (`shell: false`); results recorded in `workspace_runs` with snapshot | `src/main/services/workspace.ts:start`, `orchestrateWorkspaceLaunch` | Verified by `p0_workspaces_routines.test.ts` |
| **Rules Scoped to Active Run** | Workspace app rules apply in `ActivityService` only during active workspace run of that preset | `src/main/services/activity.ts:sample` | Verified by `p0_workspaces_routines.test.ts` |
| **Interrupted Run Recovery** | Workspace runs stuck in `preparing` recover to `failed` upon application restart | `src/main/services/workspace.ts:recoverInterruptedRuns` | Verified by `p0_workspaces_routines.test.ts` |
| **Starter Routines** | Built-in starter routines (Daily Work Start, Study Cycle, Client Delivery) seeded automatically | `src/main/services/routines.ts:seedStarters` | Verified by `p0_workspaces_routines.test.ts` |
| **Routine CRUD & Validation** | 1 to 12 steps, bounded step durations (1–240 min), non-empty names | `src/main/services/routines.ts:create`, `normalizeSteps` | Verified by `p0_workspaces_routines.test.ts` |
| **Step Lock Protection** | Focus/break step cannot complete while its corresponding session is still active (running/paused) | `src/main/services/routines.ts:completeCurrentStep` | Verified by `p0_workspaces_routines.test.ts` |
| **Routine Concurrency Guard** | Cannot start a routine while another routine is running or while a focus/break is active | `src/main/services/routines.ts:start` | Verified by `p0_workspaces_routines.test.ts` |
| **Restart Recovery for Routines** | Interrupted running routines safely preserve step index and status on restart | `src/main/services/routines.ts:recoverInterruptedRuns` | Verified by `p0_workspaces_routines.test.ts` |
| **Run History** | Routine runs and workspace runs persisted with full snapshots and step execution history | `src/main/services/routines.ts:history`, `workspace.ts:listRuns` | Verified by `p0_workspaces_routines.test.ts` |

---

## 2. Characterization Test Results

The test suite `src/main/services/p0_workspaces_routines.test.ts` covers:
1. **Starter Presets Seeding**: Ensures coding, study, writing, design, deep-work, freelance, and custom presets exist on first launch.
2. **Preset CRUD & Rename**: Exercises create, rename, duplicate, archive, and restore flows with strict input validation.
3. **Guard Against Deleting Active Preset**: Confirms active running workspace runs prevent preset deletion until completed or cancelled.
4. **Historical Preservation on Deletion**: Verifies deleting a preset detaches `preset_id` to NULL in `workspace_runs` rather than cascading row deletion.
5. **App Rules Isolation**: Confirms modifying cloned preset rules does not mutate the source preset rules.
6. **Reset to Template**: Verifies reset restores default rhythm and mode while leaving configured file/folder paths untouched.
7. **Preview Path Validation**: Verifies detection of non-existent files/directories and rejection of insecure HTTP links.
8. **Active Focus/Break Concurrency Block**: Ensures preview blocks launching when a focus session or break is running.
9. **Interrupted Preparing Run Recovery**: Verifies `recoverInterruptedRuns()` transitions any aborted `preparing` runs to `failed`.
10. **Activity Awareness Rule Scoping**: Proves that workspace app rules apply in `ActivityService` only while a focus session with `workspaceRunId` is running and revert to global rules upon session completion.
11. **Routines Step Lock**: Validates that advancing a `focus` or `break` routine step throws an error if the focus or break session is active (either running or paused), and only succeeds after the session ends.
12. **Routine Concurrency & Recovery**: Validates single active routine invariant and proves restart recovery maintains exact step index without corruption.
