# CaughtYouSlacking — Phase 1 (P0) Prompts

## Complete Core Daily Loop

**Phase goal:** a user can plan a day, choose a task, prepare a workspace, focus, take breaks, recover from interruptions, talk with Scout, reflect and review a local report — offline, with no account, with tracking off until they opt in.

**Order:** P0 Kickoff → P0.0 → P0.1 → … → P0.14 → P0 Gate. One prompt per Antigravity run. Commit after each.

| ID | Feature | Depends on |
| --- | --- | --- |
| P0 Kickoff | Phase gap analysis | Prompt 00 |
| P0.0 | Foundation, lifecycle, database, Windows reliability | Kickoff |
| P0.1 | Profile, preferences, schedule | P0.0 |
| P0.2 | Projects, tasks, subtasks, history | P0.0 |
| P0.3 | Daily Mission Board | P0.2 |
| P0.4 | Workspaces and P0 routines | P0.2 |
| P0.5 | Focus and break engine | P0.2 |
| P0.6 | Activity awareness and app classification | P0.5 |
| P0.7 | Recovery and gentle accountability | P0.6 |
| P0.8 | Scout companion and quick actions | P0.5, P0.7 |
| P0.9 | Mood, energy, session reflection | P0.5 |
| P0.10 | Reports, export, privacy controls | P0.5–P0.9 |
| P0.11 | First-run onboarding and empty states | P0.1–P0.10 |
| P0.12 | Daily-flow boosters: Just Start, Quick Capture, Breadcrumbs, Return Ramp | P0.3–P0.8 |
| P0.13 | Notification center | P0.5–P0.8 |
| P0.14 | Global search, command palette, bulk actions | P0.2–P0.4 |
| P0 Gate | Phase qualification | All |

---

## P0 Kickoff — Phase gap analysis (read-only)

```text
MODULE: P0 Kickoff — Phase 1 gap analysis. READ-ONLY.

Read docs/IMPLEMENTATION_AUDIT.md (from Prompt 00) and the code for every P0 feature (P0.0–P0.14).
For each feature produce, in docs/phases/P0_PLAN.md:
1. Current status (status vocabulary) with code references.
2. Gap list: exact missing behaviours, broken wiring, missing tests, privacy issues.
3. Risk rating (data loss / privacy / UX / reliability) and effort (S/M/L).
4. Order of work and any cross-feature dependency discovered in code.
5. Tests that must be added before changing risky code (characterization tests for timers, migrations,
   monitor parsing, recovery cooldown).

Also confirm the P0 release gate (end of this file) is measurable with the current test setup; propose
any missing test harness (e.g., fake clock, fake monitor process, temp SQLite fixture from an old schema).

Do not change code. Summarize the top 10 gaps and wait.
```

---

## P0.0 — Foundation, lifecycle, database and Windows reliability

```text
MODULE: P0.0 — Foundation, lifecycle, database and Windows reliability
CONTEXT: Electron main/renderer, floating Scout window, tray, native monitor, SQLite/Drizzle and IPC
already exist. Read docs/phases/P0_PLAN.md and ARCHITECTURE/DATABASE docs.
GOAL: a stable, secure, restart-safe base that every other feature can trust.

STEP 1 — VERIFY FIRST: list lifecycle, IPC, migration and window-security gaps with file refs.

SCOPE
Defaults on clean install
- Tracking OFF, window titles OFF, browser tracking OFF, no start-at-login, conservative notifications,
  no network calls except user-initiated calendar connect.
Lifecycle
- Single-instance lock; second instance focuses the existing window (and later receives deep links).
- Explicit handling for: quit, close-to-tray vs quit, minimize, renderer reload/crash
  (render-process-gone), floating Scout window crash, monitor exit/restart with bounded backoff,
  Windows sleep/resume (powerMonitor suspend/resume/lock-screen), display changes.
- Interrupted focus sessions and breaks recover PAUSED after restart; never invent elapsed time.
Window and IPC security
- contextIsolation true, nodeIntegration false, sandbox where compatible, webSecurity on,
  strict CSP, deny window.open and unexpected navigation, no remote content in privileged windows.
- Every IPC handler: Zod-validated input, size limits on strings/arrays, sanitized typed output,
  error mapping to safe codes (no stack traces to renderer). Reject unknown channels.
Native monitor
- Validate each JSON line (schema, bounds, timestamps); drop malformed lines with counters.
- Detect missing executable, crash, malformed output, duplicate process, unsupported OS.
- Health state exposed via IPC (running/stopped/error, last sample time, restart count).
Database
- Migration runner: versioned, transactional where possible, idempotent, records applied versions.
- Migration test from a copy of an older P0/P1/P2 database fixture, asserting row counts preserved.
- WAL mode, busy timeout, integrity check on startup (quick_check) with a clear recovery screen.
- Correct userData and backup paths in dev and packaged builds.
Resource hygiene
- No duplicate intervals, listeners, monitor processes or schedulers after reload; global handlers
  for unhandledRejection/uncaughtException that log sanitized errors.
Diagnostics (minimal, local)
- Bounded rotating local log without task/journal text or window titles; "Copy diagnostic report"
  with preview.
Readiness check
- First-run/settings check for Windows version, monitor binary, DB status, extension and calendar
  status. Optional integrations never block tasks/focus.

DATA: migration bookkeeping table if missing; no product schema changes unless required.
INTERFACES: app:health, app:diagnostics:preview/copy, monitor:status.
UX STATES: DB recovery screen; monitor unavailable banner; readiness checklist.

ACCEPTANCE
- Old DB fixture upgrades with zero data loss; running migrations twice is a no-op.
- Ten consecutive launches/reloads do not duplicate monitor, scheduler or listeners (assert counts).
- Simulated monitor crash restarts with backoff and shows status; renderer crash recovers the window.
- Fresh install: tracking stays off until explicit opt-in.
- Renderer cannot access require/process/fs/SQLite (test from devtools context).
- Malformed and oversized IPC payloads are rejected with safe errors.
- typecheck, test, build run; .NET publish run if on Windows (else listed as skipped).

OUT OF SCOPE: cloud, telemetry, AI, new product features.
```

---

## P0.1 — Profile, preferences and operating schedule

```text
MODULE: P0.1 — Profile, work preferences and schedule
CONTEXT: existing user_profile/settings services and settings UI.
GOAL: a small, useful profile whose preferences actually drive app behaviour.

STEP 1 — VERIFY FIRST: confirm each field persists AND is read by the services it should affect.

SCOPE
Fields
- Display name; audience (student, developer, freelancer, writer/designer, general/custom).
- Personal goal + optional short-term objective.
- Working days (individual weekdays), work start/end, preferred break window, quiet hours (supports
  overnight ranges), IANA timezone (default from OS), 12/24h and week-start preference.
- Scout communication style (supportive, concise, playful, cheeky — reuse existing enum) and
  interaction frequency (minimal, balanced, frequent).
- Default focus and break durations; long-break frequency; preferred rhythm (e.g., 25/5, 50/10, custom).
Behaviour
- Validation: contradictory ranges, empty workdays (allowed with warning), invalid timezone, break
  window outside work hours (warn), overnight quiet hours.
- Timezone/DST-safe calculations through ONE shared time utility (create if missing) used by all
  services: "is now in quiet hours", "is workday", "local day boundary".
- Quiet hours are authoritative for Scout prompts and non-critical notifications, never for manual use.
- Preference preview: "These settings affect: Scout prompts, reminders, daily boundary, reports".
- Reset to defaults; skip-able; editable later.
- Ask nothing sensitive (no health, diagnoses, exact birth date, demographics).

DATA: additive columns only if missing.
INTERFACES: profile:get/update/reset; shared time utility with unit tests.

ACCEPTANCE
- Create/edit/reset persists across restart.
- Unit tests for quiet hours at boundaries, overnight ranges, DST spring-forward/fall-back in at least
  two timezones (Asia/Kolkata, Europe/London, America/New_York).
- Companion and notification services read preferences at runtime (test: change quiet hours → prompt
  suppressed without restart).
```

---

## P0.2 — Projects, tasks, subtasks and task history

```text
MODULE: P0.2 — Projects, tasks, subtasks and history
CONTEXT: existing productivity service, task tables and task UI.
GOAL: reliable, fast task management that never corrupts history.

STEP 1 — VERIFY FIRST.

SCOPE
Projects
- Create, edit, archive, restore, delete. Name, description, colour, status, timestamps.
- Delete with tasks → require archive or explicit reassignment first.
Tasks
- Title (required, bounded), description (bounded), project or unassigned.
- Status: todo, in_progress, completed, cancelled (keep any existing statuses).
- Priority low/medium/high (+ urgent only if consistently supported).
- Due date/time, estimate (minutes), manual order, created/updated/completed timestamps.
- Edit, complete, reopen, archive, delete (confirm).
- One-level subtasks only: reject subtask-of-subtask; subtask inherits project.
- Task history: status, due date, estimate, project, priority changes (who=local user, when, from→to).
- Filters: project, status, priority, due (overdue/today/this week/none), archived. Search title +
  description. Sort: manual, priority, due, recently updated.
- Optional tags (lightweight) only if they already exist; otherwise leave for later.
Rules
- Focus completion never auto-completes a task.
- Deleting a task keeps historical focus sessions intact via a title snapshot.
- Use stable UUIDs for new rows if the schema allows (helps P3 later); do not rewrite existing IDs.
- Keep large lists responsive (virtualize only if measured >1,000 rows is slow).

ACCEPTANCE: CRUD, archive/restore, project delete guard, subtask depth rule, history entries for every
tracked change, search/filter/sort combinations, deletion keeps session history, migration from old DB.
```

---

## P0.3 — Daily Mission Board

```text
MODULE: P0.3 — Daily Mission Board
CONTEXT: daily_plan_items and task services.
GOAL: turn a backlog into a clear plan for today.

STEP 1 — VERIFY FIRST.

SCOPE
- Exactly one primary mission per local day + additional missions; total cap 30.
- Add existing task (no duplicates per day), create task inline, remove, reorder (drag AND keyboard
  move up/down), change primary at any time.
- Card shows status, project, priority, due, estimate, linked workspace (if any).
- Carry-forward: choose unfinished items → target date; never changes the task due date; prevents
  duplicates on the target day.
- Completed missions stay visible in that day's history; date navigator for past/future days.
- Progress indicator (e.g., "3 of 6 done") with neutral language — no worth/quality judgement.
- "Start" button on a mission → opens focus (P0.5) pre-linked; "Prepare" → workspace preview (P0.4).
Rules
- Day boundary uses the profile timezone utility (P0.1).
- Task deletion policy documented: plan item keeps a title snapshot marked "task deleted".
- Empty plan shows one clear first action (pick a primary mission), no fake sample tasks.

ACCEPTANCE: 30-item cap, single-primary invariant (DB constraint or transactional check), reorder
persistence, carry-forward without duplicates, history view, timezone boundary tests at 23:59/00:01,
task deletion case.
```

---

## P0.4 — Workspaces and P0 routines

```text
MODULE: P0.4 — Core workspaces and manual routines
CONTEXT: WorkspaceService, RoutineService, WorkspacePage, workspace tables.
GOAL: one click (plus confirmation) to a prepared work context.

STEP 1 — VERIFY FIRST.

SCOPE
Workspaces
- Editable starter presets: Coding, Study, Writing, Design, Deep Work, Freelance, Custom.
- Fields: project directory, primary app, optional terminal, HTTPS documentation links, launch
  arguments, working directory, per-workspace app classification overrides, linked project.
- Create, edit, duplicate, rename, archive/delete, reset-to-template (does not overwrite custom copies).
- Path validation and "missing optional tool" warnings.
- Launch preview listing every action with validation status → explicit confirm → shell:false launch →
  per-action result recorded in workspace_runs with a configuration snapshot.
- Workspace app rules apply only while that workspace run is active; runs link to focus sessions.
Routines (manual, P0)
- Built-in and custom routines with ordered steps: focus, break, open workspace, review missions,
  reflection, notification.
- Start, advance, pause/cancel, complete; current step persisted; restart-safe.
- A focus/break step cannot complete while its session is still active.
- Run history.
Rules: never execute arbitrary shell commands; never close user apps; HTTPS-only links.

ACCEPTANCE: CRUD, template independence, preview/confirm required, missing path handling, partial
launch failure reported per action, rules scoped to active run, routine restart recovery, run history.
OUT OF SCOPE: scheduling/conditions (P2.1), app groups/restore (P2.2).
```

---

## P0.5 — Focus and break engine

```text
MODULE: P0.5 — Focus engine, timed sessions and breaks
CONTEXT: focus and breaks services, Focus Room UI.
GOAL: a timer users can trust through pauses, sleep and restarts.

STEP 1 — VERIFY FIRST; add characterization tests before changing timer code.

SCOPE
Focus
- Link to a task/mission or unlinked; planned duration within validated range; presets from profile.
- Start, pause, resume, extend (bounded), complete, end early (with optional reason).
- Track planned vs accumulated active seconds separately; checkpoint to DB at a bounded interval.
- Expiry → notification + Scout prompt ("Done? Extend? Break?"), never auto-complete session or task.
- One active focus session at a time.
Breaks
- Short/long/custom; start pauses the active focus and links to it; pause/resume/complete/cancel.
- Focus cannot end while its linked break is active (offer "end break first").
- Optional break outcome (rested / stretched / got distracted / skip).
Reliability
- Monotonic clock (performance.now / process.hrtime) during runtime; persisted checkpoints across
  restarts; restart → session restored PAUSED with accurate accumulated time.
- powerMonitor suspend → auto-pause with note; resume → ask "Continue?".
- Idempotent timer callbacks; no duplicate expiry notifications or completions.
- Emit domain events: focus.started/paused/resumed/extended/completed/ended, break.* (used by Scout,
  recovery, reports, and later P3).
UX: compact focus pill/floating timer shares one state model with the main Focus Room.

ACCEPTANCE: every lifecycle transition (state machine tests), break/focus interplay, extension limits,
restart recovery, sleep simulation, wall-clock jump (+2h/−1h) does not change accumulated time,
duplicate tick idempotency, task never auto-completed.
```

---

## P0.6 — Activity awareness and app classification

```text
MODULE: P0.6 — Activity awareness and app classification
CONTEXT: .NET WindowsMonitor (foreground process + idle), activity service, app rules UI.
GOAL: optional, honest awareness of foreground apps that respects privacy.

STEP 1 — VERIFY FIRST.

SCOPE
- Tracking starts only after explicit opt-in with a plain-language explanation of what is and is not
  collected. Window-title capture is a second, separate opt-in.
- Validate each sample; health/last-sample/error exposed.
- Segmenting: open/close segments on process change, idle start/end, focus start/end, workspace
  change, consent change, pause; no overlapping segments; idle excluded from active totals using the
  configured idle threshold and recorded separately.
- Classification: productive / distracting / unclassified; unknown apps stay unclassified.
- Global rules + workspace-scoped overrides; rule editor with search; classify from the activity list.
- Visible tracking indicator (tray + header) and one-click pause/stop; pause closes the open segment.
- Retention setting for raw segments (default documented; user can change).
Rules: no keystrokes, screenshots, clipboard, page content; never infer attention; never auto-classify
by name without a transparent rule or user decision.

ACCEPTANCE: off by default; pause stops sampling and closes segment; titles gated separately and absent
from DB when off; idle exclusion; context-change splits; unknown app; malformed/duplicate samples;
monitor crash mid-segment closes cleanly; workspace override precedence.
```

---

## P0.7 — Recovery and gentle accountability

```text
MODULE: P0.7 — Recovery and gentle accountability
CONTEXT: distraction engine and RecoveryService.
GOAL: when focus drifts, offer one kind, useful way back — never nagging.

STEP 1 — VERIFY FIRST.

SCOPE
Trigger only when ALL: tracking on, focus session running, app classified distracting, sustained beyond
threshold, user not idle, not snoozed, not marked intentional, outside suppressed quiet hours, cooldown
elapsed. One continuous distraction → at most one prompt per cooldown.
Recovery actions (each must have a real effect)
- Back to task (resume current session — explain clearly).
- Take a timed break (starts P0.5 break).
- Replan (open mission board with current mission highlighted).
- This app is intentional for this session (suppresses for the session).
- Snooze (default 10 min, configurable).
- Dismiss (no penalty).
Record: event, reason category, chosen action, outcome (returned within N min?), session link.
Recovery history list + summary for reports. Scout copy neutral, supportive, never shaming.

ACCEPTANCE: threshold, cooldown, idle, quiet hours, intentional suppression, snooze expiry, dismissal,
no prompt after tracking stops or session ends, no double-counted events.
```

---

## P0.8 — Scout companion and quick actions

```text
MODULE: P0.8 — Deterministic Scout companion
CONTEXT: companion service, floating BrowserWindow, Scout artwork, companion renderer.
GOAL: a warm, consistent companion that reacts to real events and helps the user act.

STEP 1 — VERIFY FIRST.

SCOPE
- Authored, deterministic responses + expression states for: welcome / welcome back, planning,
  focus started/paused/completed, possible distraction & recovery, break start/end, task completed,
  daily wrap-up, milestones, quiet hours, low-interaction mode.
- Branching conversations (choices that lead to actions), not just random one-liners.
- Quick actions: Missions, Prepare workspace, Start focus, Take break, Check-in, Review.
- Floating window: show/hide, drag, remember position per display, always-on-top toggle, disable
  entirely; main dashboard and floating Scout stay in sync (single state source in main).
- Frequency setting and quiet hours gate proactive messages; user can mute for 1h/today.
- Never interrupts a running focus session with chit-chat; celebration never ends a session/task.
- Asset fallback if an expression image is missing.
Rules: no LLM, no remote dialogue, no inferred emotions, no affection penalty, no streak pressure.

ACCEPTANCE: event→expression/line mapping tests, branch navigation, quiet/work-hour gates, frequency,
mute, window recovery after crash/display change, dashboard–floating sync.
```

---

## P0.9 — Mood, energy and session reflection

```text
MODULE: P0.9 — Mood, energy and reflection
CONTEXT: mood_checkins and session_reflections.
GOAL: optional self-reports that give context to the user's own reflection.

STEP 1 — VERIFY FIRST.

SCOPE
Check-in: mood (neutral wording), energy and motivation (labelled scales), preferred support style
(encouragement, quiet, practical next step, break reminder), optional note, timestamp, optional link to
day/session. Scout uses support style to choose authored responses.
Reflection after focus: outcome (completed intended work / partial / changed plan / interrupted /
other), optional note, optional next action (can create a task), explicit "mark task complete" toggle.
History, edit, delete. Never forced after every session (respect frequency setting).
Rules: self-reported only; no inference; no diagnosis; note text never in logs or notifications.

ACCEPTANCE: validation, persistence, history, edit/delete, optional flow, task completion only via
explicit toggle, privacy copy present.
```

---

## P0.10 — Reports, local export and privacy controls

```text
MODULE: P0.10 — Daily report, export and privacy
CONTEXT: report/export/history services.
GOAL: an honest daily picture and full user control over local data.

STEP 1 — VERIFY FIRST.

SCOPE
Daily report (date picker, local timezone)
- Observed active app time; idle (excluded) time; productive/distracting/unclassified split.
- Focus planned vs accumulated; sessions started/completed/ended early.
- Missions selected/completed/carried forward; breaks planned/actual/completed.
- Recovery prompts and chosen actions; optional reflections/check-ins (user toggles inclusion).
- Top apps (only if tracking was on). Drill-down to underlying records.
- Labels: "observed foreground time — not a measure of attention or output". Empty = "no records".
Export: versioned JSON with schema version, generated_at, included/excluded category list.
Excludes all secrets (OAuth tokens, pairing tokens).
Deletion: by category and date range with preview of counts and consequences; blocked while a session,
break, restore or backup is active; profile, tasks, workspaces and rules preserved unless chosen.
Privacy panel: tracking consent, title consent, browser consent shown separately with change controls.

ACCEPTANCE: report numbers recomputed from fixtures match expected; day-boundary tests; export validates
against a JSON schema; deletion scopes correct; active-session guard; copy review checklist passes.
```

---

## P0.11 — First-run onboarding, permissions and empty states

```text
MODULE: P0.11 — Onboarding and empty states
GOAL: reach a first successful focus session in under 3 minutes, without enabling tracking by default.

STEP 1 — VERIFY FIRST.

SCOPE
Skippable, resumable flow (progress persisted):
1. What CaughtYouSlacking and Scout are (plain language).
2. Name + audience (student/developer/freelancer/general) → tailors starter templates only.
3. Goal (optional).
4. First task (or pick from a short audience-specific suggestion list, clearly editable).
5. Starter workspace (optional).
6. Activity awareness explained: what is collected, what never is, why optional. Separate toggles for
   tracking and window titles, both default OFF. No nagging if declined.
7. Optional integrations explained (browser extension, calendar) — later, never required.
8. Start first focus session (default from audience: student 25/5, developer 50/10, etc.) or go to
   dashboard.
Empty states for: projects, tasks, missions, workspaces, routines, focus history, reports, journal,
calendar, extension — each with one clear first action.
Rules: no dark patterns; demo content (if any) clearly labelled and removable, excluded from analytics.

ACCEPTANCE: clean install path, skip at each step, interrupted onboarding resumes, toggles default off,
first task + focus completed end-to-end, every empty state reachable and actionable.
```

---

## P0.12 — Daily-flow boosters

```text
MODULE: P0.12 — Just Start, Quick Capture, Work Breadcrumbs, Return Ramp
CONTEXT: builds on missions (P0.3), workspaces (P0.4), focus (P0.5), Scout (P0.8).
GOAL: remove the friction of starting and restarting work.

STEP 1 — VERIFY FIRST (some may partially exist).

SCOPE
Just Start
- One button (dashboard, tray, Scout): picks the primary mission (or asks to choose), shows a combined
  preview (workspace actions + 10-minute starter session), user confirms → launch + start focus.
- After the starter session: "Keep going (extend to planned length)?" — never automatic.
Quick Capture
- User-registered global hotkey (globalShortcut; configurable; conflict detection) opens a small
  capture window: text → task (inbox project) or note. Local only. No keylogging; hotkey only opens UI.
Work Breadcrumbs
- On pause/end/break of a focus session: optional "Where I stopped / next step" note linked to the
  task (and workspace). Shown on next start of that task and in the mission card.
Return Ramp
- After an absence of N days (configurable; default 3): gentle welcome-back flow — pick one small
  mission, optional shorter session, carry-forward helper. No guilt language, no lost progress.

DATA: inbox project flag; breadcrumbs table (task_id, session_id, text, created_at); last_active_at.
ACCEPTANCE: Just Start requires confirmation and works with/without a workspace; hotkey register/
unregister/conflict; breadcrumbs appear on next start; Return Ramp triggers once per absence and never
references "missed" days negatively.
```

---

## P0.13 — Notification center

```text
MODULE: P0.13 — Unified notification center and preferences
GOAL: one main-process notification service with history, preferences and no duplicates.

STEP 1 — VERIFY FIRST (find every place that calls Notification today).

SCOPE
- Single NotificationService in main; all modules publish events with a dedupe key.
- Per-event preferences: enabled, channel (in-app / Windows / sound), frequency/cooldown, snooze.
- Categories: Scout, focus/break, recovery, routines, workspace, calendar, browser/protection, system.
- Critical status messages (tracking paused, monitor stopped, extension disconnected) visually distinct
  and not suppressible by frequency settings (still respect OS Do Not Disturb).
- Quiet hours applied in the service, not the UI.
- Private previews off by default: notifications say "Focus session finished" not the task title,
  unless the user enables previews.
- In-app history (last 30 days, clearable).

ACCEPTANCE: quiet hours, cooldown, dedupe on duplicate event IDs, preview privacy, OS notifications
unavailable/denied fallback to in-app, every existing notification migrated to the service.
```

---

## P0.14 — Global search, command palette and bulk actions

```text
MODULE: P0.14 — Search, command palette, bulk actions
GOAL: reach anything in two keystrokes; fix repetitive edits safely.

STEP 1 — VERIFY FIRST.

SCOPE
- Command palette (Ctrl+K, configurable): search projects, tasks, missions, workspaces, routines,
  app rules (later: journal, domains, reports as those modules exist) + commands (Start focus, Take
  break, Just Start, New task, Open settings…). Recent items. Keyboard-only usable.
- Search runs in main via indexed SQL (FTS5 if available) — not by loading everything in the renderer.
- Bulk actions on task lists: change status/project/priority/due, archive, delete; app rules bulk
  classify. Preview count → confirm → transactional apply → undo (where practical, 10 s toast).
- Destructive commands from the palette always confirm.

ACCEPTANCE: search latency <100 ms on 5,000 tasks fixture; FTS index stays in sync on edit/delete;
bulk transaction rollback on partial failure; undo restores prior values; accessibility (screen reader
announces results count).
```

---

## P0 Gate — Phase qualification

```text
MODULE: P0 Gate — Phase 1 qualification. Fix only release-blocking issues found.

Run and record evidence in docs/phases/P0_GATE.md:
1. Full automated suite (typecheck, unit, integration, build) — results with counts.
2. Upgrade test from the oldest available DB fixture; integrity check; row-count comparison.
3. End-to-end scripted journey on Windows (manual checklist if automation unavailable):
   clean install → onboarding → task → mission → workspace preview/launch → focus → pause → break →
   resume → enable tracking → distraction prompt → recovery → complete → reflection → report → export
   → delete a category → restart mid-session (recovers paused) → sleep/resume.
4. Privacy checks: fresh install has tracking/titles/browser off; no network calls during the journey
   (verify with a network monitor or logging fetch/net modules); export has no secrets; logs contain no
   task/journal text or titles.
5. Status table for P0.0–P0.14 using the status vocabulary.

P0 RELEASE GATE (all must be true):
- The journey above completes without errors.
- No data loss on upgrade or restart.
- Tracking is opt-in; privacy checks pass.
- No critical/high security issue open.
Report skipped checks honestly. Do not mark the gate passed if any item fails.
```
