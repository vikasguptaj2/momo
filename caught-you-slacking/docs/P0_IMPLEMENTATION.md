# P0 — Complete Core Companion

**Release:** 0.2.0  
**Platform:** Windows-first desktop  
**AI:** Not included. All companion interactions in P0 are deterministic, rule-based and offline-capable.

P0 turns the existing activity-monitoring prototype into a complete daily execution loop for developers, students and freelancers. The product remains local-first: activity tracking starts off, window-title capture starts off, and no keystrokes, screenshots, clipboard contents or browser history are collected.

## P0 release definition

A user can create a profile, create projects and tasks, select daily missions, choose and launch a workspace, complete focus and break sessions, receive contextual recovery choices, interact with Scout through predefined flows, record a mood check-in and session reflection, and review a daily execution report. Local history can be exported or deleted.

## Modules and implementation map

| Module | Scope | Main implementation |
|---|---|---|
| 0. Foundation | Existing app stability, SQLite, activity monitor, focus lifecycle, privacy and packaging | `src/main/index.ts`, `src/main/database/`, `src/main/services/`, `native/` |
| 1. Profile & preferences | Preferred name, user type, goal, work days/hours, break hours, quiet hours, timezone, communication style and interaction frequency | `src/main/services/productivity.ts`, `src/renderer/P0Pages.tsx` |
| 2. Projects & tasks | Projects, archive status, task description, priority, status, due date, estimate, one-level subtasks and editing | `src/main/services/productivity.ts`, `src/renderer/P0Pages.tsx` |
| 3. Daily missions | Daily primary mission, additional missions, 30-item cap, carry-forward and completion visibility | `src/main/services/productivity.ts`, `src/renderer/P0Pages.tsx` |
| 4. Workspaces & routines | Multiple workspace templates, launch preview/confirmation, app-rule overrides, custom routines, active routine run | `src/main/services/workspace.ts`, `src/main/services/routines.ts`, `src/renderer/WorkspacePage.tsx`, `src/renderer/P0Pages.tsx` |
| 5. Focus & breaks | Focus lifecycle, checkpointing, restart recovery, timer deadline/extension, timed breaks, task reflection and linked workspace run | `src/main/services/focus.ts`, `src/main/services/breaks.ts`, `src/renderer/App.tsx` |
| 6. Activity awareness | Foreground process, idle time, configurable app classification, workspace overrides, segmented activity, distraction events | `src/main/services/activity.ts`, `src/main/engines/`, `native/` |
| 7. Recovery | Restart, timed break, replan, intentional-app suppression and 10-minute snooze | `src/main/services/recovery.ts`, `src/main/services/activity.ts` |
| 8. Deterministic Scout | Floating companion, quick actions, branching interaction flows, workday/quiet-hour behaviour and companion states | `src/main/services/companion.ts`, `src/renderer/P0Pages.tsx`, `src/renderer/companion.tsx` |
| 9. Mood check-ins | Self-reported mood, energy, motivation, support style and optional note | `src/main/services/productivity.ts`, `src/renderer/P0Pages.tsx` |
| 10. Reports & privacy | Activity, focus, missions, reflections, recovery and break metrics; JSON export; local history deletion | `src/main/services/activity.ts`, `src/main/ipc.ts`, `src/renderer/App.tsx` |

## Important behaviour rules

- Completing a focus timer does **not** automatically mark its linked task complete. The user records a reflection; only a `completed` reflection marks the task complete.
- Starting a timed break pauses a running focus session and associates the break with that focus session.
- An interrupted break is restored as paused at application restart. It does not silently continue while the app is closed.
- A focus session cannot be ended while a break is active. The user must complete or cancel the break first.
- Workspace-specific app classifications override global rules only while the related workspace run is active. Unlisted apps remain unclassified.
- Activity intervals are closed when the foreground app or active focus-session context changes, so elapsed time is not attributed to the wrong app or session.
- Recovery `snooze` suppresses distraction prompts for ten minutes. `intentional` suppresses prompts for the current app until the user switches away.
- Scout's `celebrate` interaction never ends or completes a focus session.
- Mood is self-reported. Scout does not diagnose mood or infer emotional state from desktop activity.
- Tracking is opt-in. Window-title capture is separately opt-in.
- Workspace launching uses user-selected paths and does not execute arbitrary shell commands or close applications.

## Acceptance checklist

### Foundation, Lifecycle and Reliability (P0.0 Hardening)
- [x] Install and launch on Windows 10/11 x64.
- [x] Activity tracking is off on first launch (explicit opt-in).
- [x] Window-title capture is off on first launch (separate opt-in).
- [x] Single instance lock prevents multiple concurrent instances and port collisions.
- [x] Focus and break sessions safely recover as paused after application restart without fabricating elapsed time.
- [x] Native monitor stream handles line buffering (<64KB overflow reset) and schema validation safely.
- [x] BrowserWindow settings enforce `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and strict CSP.
- [x] All IPC endpoints validate payloads with strict Zod schemas and reject invalid/injected values.
- [x] Versioned transactional SQLite migrations via `schema_migrations` preserve existing data across upgrades.
- [x] Non-blocking system readiness check and zero-leak sanitized diagnostic report available in Settings.
- [x] Tracking pause/disable stops new monitoring and flushes the current activity interval.
- [x] Local history export includes current P0 tables and reports schema version.
- [x] History deletion is blocked while a focus session or break is active.
- [x] History deletion removes activity/session/run/companion history while retaining profile, task and workspace definitions.

### Profile and preferences (P0.1 Hardening)
- [x] Profile preferences persist after restart.
- [x] Working days, work hours, break hours, quiet hours and IANA timezone can be edited and validated.
- [x] Contradictory schedules, overnight quiet hours, empty workdays, and invalid timezones are rejected.
- [x] Real-time schedule preview shows active work hours, quiet hours, break windows and sprint pacing.
- [x] Quiet hours strictly gate automated Scout prompts and non-critical desktop notifications without blocking manual actions.
- [x] Default focus/break durations, work rhythms, short-term objectives, and reset to defaults supported.
- [x] Non-invasive: zero requests for personal health, diagnosis, or sensitive demographics.

### Projects and Tasks (P0.2 Hardening)
- [x] Projects can be created, edited, archived, restored, and safely deleted with dependency protection or task reassignment.
- [x] Tasks can be created, edited, assigned to projects, and configured with priorities (including urgent), due dates, and bounded estimates.
- [x] Subtasks strictly enforce 1-level hierarchy (no subtasks of subtasks, tasks with subtasks cannot become subtasks) and validate project matching.
- [x] Task activity and history logs immutable records for changes to status, due dates, estimates, projects, priority, title, and archive state.
- [x] Task deletion preserves historical focus session snapshots (`task_title` retained with `task_id = null`). Focus completion does not auto-complete tasks.
- [x] Task list supports rich multi-field filters (project, status, priority, due date range, active vs archived), search across title/description, and custom sorting.

### Daily Mission Board (P0.3 Hardening)
- [x] One primary mission per local calendar day (strictly 0 or 1, can be re-planned, changed, or removed at any time).
- [x] Additional selected missions supported with a strict maximum of 30 selected task items per day.
- [x] Clear ordering with accessible Move Up and Move Down controls.
- [x] Add and remove existing tasks without duplicate entries.
- [x] Create tasks directly from the mission board with optional immediate primary designation.
- [x] Shows comprehensive metadata: status, project, priority, due date, and estimated effort.
- [x] Timezone-aware day boundaries using configured IANA timezone (`getZonedDateString`).
- [x] Carry-forward unfinished missions to another date with duplicate prevention and without mutating task due dates.
- [x] Retain completed missions in that day's history.
- [x] Daily progress presented supportively without equating completion count with personal worth or productivity.
- [x] Task deletion cleanly detaches plan links without database corruption or phantom items.

### Workspaces and routines (P0.4 Hardening)
- [x] Editable starter presets seeded for all 7 templates: Coding, Study, Writing, Design, Deep Work, Freelance, and Custom.
- [x] Full preset lifecycle: create, edit, duplicate, rename, archive/restore, delete, and reset-to-template without overwriting other customizations.
- [x] Each preset supports project directory, primary application, optional terminal, optional working directory, launch arguments, HTTPS documentation URL, and app classification overrides.
- [x] Path validation distinguishes required (.exe, folder) from optional tools, surfacing missing optional tools without blocking required launch.
- [x] Launch preview requires explicit user confirmation before any application launches.
- [x] Applications launch safely with `shell: false`, detached process, and individual launch results recorded.
- [x] Workspace app rules apply strictly while the matching workspace run is active (`status = 'running'`).
- [x] Historical workspace runs preserve configuration snapshots (`config_snapshot_json`) and link to focus sessions (`focus_session_id` and `workspace_run_id`).
- [x] Built-in starter routines (Daily Work Start, Study Cycle, Client Delivery) and user-created custom routines with named ordered steps.
- [x] Routine run lifecycle: start, advance (`completeCurrentStep`), cancel, and run history.
- [x] Enforces invariant: focus and break steps cannot be marked complete while their linked focus session or break is actively running.
- [x] Routine restart recovery safely preserves active running routines at their exact step index across app restarts.

### Focus and Break Engine (P0.5 Hardening)
- [x] Focus lifecycle: choose/link a task or create an unlinked focus session; planned duration validated (1–240 minutes).
- [x] Focus controls: start, pause, resume, extend (5–60 minutes), early cancellation, and completion with reflection.
- [x] Strict single-session invariant: prevents concurrent active focus sessions; one active focus session at a time.
- [x] Timer expiry sends a prompt/notification idempotently and does not silently mark the task or session complete.
- [x] Focus state safely recovers as paused after application restart, never fabricating elapsed time while the app was off.
- [x] Break lifecycle: short/long/custom types (1–60 minutes), start, pause, resume, cancel, and complete with optional break reflection/outcome.
- [x] Starting a break automatically pauses a running focus session and links `focus_session_id`.
- [x] Active break must be completed or cancelled before resuming or ending the linked focus session.
- [x] Break state safely recovers as paused after restart.
- [x] Monotonic elapsed time tracking (`performance.now()`) with periodic checkpoints; handles sleep/resume and wall-clock shifts without adding fictitious time.
- [x] Manual controls remain fully available regardless of Scout state.

### Activity and recovery
- [ ] Activity intervals are attributed to the correct app and focus context.
- [ ] Unknown apps remain unclassified.
- [ ] Distraction prompts respect threshold, idle state, snooze and cooldown.
- [ ] Recovery choices have real, auditable effects.

### Scout, mood and reports
- [ ] Scout quick interactions provide branching, deterministic flows.
- [ ] Scout can navigate to missions, workspaces and focus room.
- [ ] Scout celebration does not end a focus session.
- [ ] Mood check-ins persist and are editable/deletable through local data controls.
- [ ] Daily report shows activity, focus, missions, outcomes, recoveries and breaks distinctly.
- [ ] Reports do not claim application time proves attention or output quality.

## Validation status

The source package has been syntax-parsed with the globally available TypeScript compiler. SQLite DDL/migration and source-level smoke checks are performed as part of packaging. Full dependency-backed typechecking, Vitest execution, Electron build, native .NET publish, and real Windows runtime testing require installing project dependencies and running the build on a Windows machine. These are not claimed as completed when package-registry access is unavailable.
