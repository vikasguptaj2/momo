# P0.2 Projects, Tasks, Subtasks & History Verification

**Document:** `docs/phases/P0_2_VERIFICATION.md`  
**Standard:** Phase 1 (P0) Contract & Prompt Pack v2  
**Implementation Date:** 2026-11-21  
**Status:** Implemented & Verified  

---

## 1. Scope & Verification Summary

| Area | Requirement | Implementation Reference | Verification State |
|:---|:---|:---|:---|
| **Project CRUD & Archival** | Create, edit, archive, restore, and delete with color, name, description, and status | `src/main/services/productivity.ts` | Verified by `tasks_projects.test.ts` |
| **Project Delete Guard** | Block accidental deletion of projects containing tasks; require archive or explicit reassignment | `src/main/services/productivity.ts:deleteProject` | Verified by `tasks_projects.test.ts` |
| **1-Level Subtask Depth Rule** | Strictly reject subtask-of-subtask; enforce parent project inheritance; prevent parents with children becoming subtasks | `src/main/services/productivity.ts:createTask/updateTask` | Verified by `tasks_projects.test.ts` |
| **Task History Tracking** | Detailed audit log for status, due date, estimate, project, priority, and archival changes | `src/main/services/productivity.ts:recordTaskHistory` | Verified by `tasks_projects.test.ts` |
| **Session Snapshot Integrity** | Deleting a task keeps historical focus sessions intact via persisted `task_title` snapshot | `src/main/services/focus.ts`, `focus_sessions` table | Verified by `tasks_projects.test.ts` |
| **Search, Filter & Sort** | Filter by project, status, priority, due date (today/overdue/upcoming), and archive; sort by manual/priority/due/updated | `src/main/services/productivity.ts:listTasks` | Verified by `tasks_projects.test.ts` |
| **Non-Automated Completion** | Focus session completion never auto-completes the linked task | `src/main/services/focus.ts:checkDeadline` | Verified by `focus_breaks.test.ts` |

---

## 2. Characterization Test Results

The test suite in `src/main/services/tasks_projects.test.ts` covers:
1. **Project Lifecycle & Safe Dependency Handling**: Proves that attempting to delete a project containing active tasks throws an error requiring archive or reassignment, and reassigning tasks to another project or `null` permits safe deletion.
2. **1-Level Subtask Invariant**: Asserts that creating a subtask under another subtask throws `Subtasks can only be one level deep`, and making a parent task into a subtask throws `A task with subtasks cannot become a subtask`.
3. **Project Association Enforcement**: Asserts that subtasks cannot be associated with a different project than their parent.
4. **Task History Diffs**: Verifies that every edit generates a timestamped `task_history` entry with `change_type`, `old_value`, and `new_value`.
5. **Reopening & Archive Flows**: Confirms that completing sets `completed_at`, reopening resets `completed_at` to `null` and status to `todo`, and archiving/restoring toggles visibility cleanly.
6. **Focus Session Preservation**: Confirms that deleting a task leaves its historical `focus_sessions` rows and `task_title` completely intact.
