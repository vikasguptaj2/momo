# CaughtYouSlacking — Antigravity Prompt Pack v2

## 00 · Start Here: How to Use, Global Contract and Audit Prompt

**Prepared for:** Vikas Gupta · 20 November 2026
**Covers:** P0 (Phase 1), P1 (Phase 2), P2 (Phase 3), P3 (Phase 4)
**Replaces:** the P0–P3 prompts in the earlier Antigravity Master Prompt Pack. Feature IDs are renumbered per phase (P0.0–P0.14, P1.1–P1.9, P2.1–P2.11, P3.00–P3.18). A mapping to the old IDs is in Section 5.

---

## 1. Files in this pack

| File | Phase | What it contains |
| --- | --- | --- |
| `00_Start_Here_Global_Contract.md` | All | How to use, Global Contract, prompt template, Prompt 00 audit |
| `01_P0_Core_Daily_Loop_Prompts.md` | Phase 1 — P0 | Kickoff, 15 feature prompts, phase gate |
| `02_P1_Scout_Relationship_Prompts.md` | Phase 2 — P1 | Kickoff, 9 feature prompts, phase gate |
| `03_P2_Advanced_Productivity_Prompts.md` | Phase 3 — P2 | Kickoff, 11 feature prompts, phase gate |
| `04_P3_Accounts_Teams_Sync_Prompts.md` | Phase 4 — P3 | Kickoff, 19 feature prompts, release gates |

## 2. How to use this pack

1. Open the **existing** `caught-you-slacking` repository in Antigravity. Never start a new project.
2. Paste the **Global Contract** (Section 3) once as project instructions. If Antigravity does not retain it, paste it before every prompt.
3. Run **Prompt 00** (Section 6) once. It produces `docs/IMPLEMENTATION_AUDIT.md`, which every later prompt reads.
4. For each phase, run in this order:
   - the **Phase Kickoff** prompt (read-only gap analysis for that phase),
   - each **feature prompt**, one at a time, in numeric order,
   - the **Phase Gate** prompt (qualification and sign-off).
5. After each prompt: review the diff, run the tests yourself, then commit (`git commit -m "P0.5 focus engine hardening"`). Do not paste the next prompt until the current one is accepted.
6. Because your MVP already implements P0–P2, every feature prompt begins with **"Step 1 — Verify first."** If a feature is already complete, Antigravity must prove it with code references and tests, then only close real gaps. It must never rebuild a working feature.
7. If Antigravity reports "blocked by external setup" (OAuth app, certificate, Supabase project, Windows machine), do that setup yourself and re-run only the blocked checks.

## 3. Global Contract (paste as project instructions)

```text
You are extending the existing CaughtYouSlacking repository IN PLACE. This is not a greenfield rewrite.

PRODUCT
CaughtYouSlacking is a Windows-first, local-first personal productivity and accountability companion.
Scout is a supportive deterministic companion — never a supervisor, judge, therapist or surveillance agent.
Core loop: Plan a mission → Prepare a workspace → Work with Scout → Recover from interruptions →
Complete meaningful work → Reflect → Review progress. Audiences: students, developers, freelancers,
and general users. P3 adds OPTIONAL accounts, Spaces (teams/squads/buddies/client projects),
Focus Rooms and sync — "work alongside people, not under watch".

STACK TO PRESERVE
- Electron + electron-vite; React + TypeScript renderer; Electron main owns privileged work.
- Narrow typed contextBridge/preload API is the only renderer→main boundary. Never expose ipcRenderer.
- SQLite via better-sqlite3 + existing Drizzle schema; Zod validation at every IPC boundary.
- Existing C#/.NET Windows foreground/idle monitor (newline-delimited JSON).
- Existing Chrome/Edge MV3 extension + loopback-only bridge.
- Existing Google/Microsoft calendar OAuth (PKCE) with tokens in Electron safeStorage.
- Vitest for tests; electron-builder NSIS for Windows x64 packaging.

TARGET ARCHITECTURE
- x64 only (amd64 / x86_64) on Windows 10 22H2+ and Windows 11. No 32-bit x86, no native ARM64.
- Electron --arch=x64; native modules (better-sqlite3) rebuilt for win32-x64; .NET monitor published
  with -r win-x64 and <PlatformTarget>x64</PlatformTarget>; electron-builder win target nsis arch [x64].
- CI fails if any shipped .exe/.node is not x64 (PE machine 0x8664). Startup guard checks process.arch.
- P3 only: Supabase (Auth, Postgres+RLS, Realtime, Edge Functions, Storage) and Cloudinary for images.
  All cloud code lives in src/main/cloud/** and supabase/**. P0–P2 services never import Supabase.

DO NOT
- Replace Electron, SQLite, Drizzle, React or the .NET monitor.
- Rewrite pages, navigation, CSS or schema because you prefer another design.
- Remove routes, features, settings, migrations, Scout assets or user data.
- Drop, reset, recreate or destructively reseed any database.
- Build a duplicate of a capability an existing service already owns.
- Mass-rename tables, IPC channels or stored identifiers.

PRIVACY AND TRUST (NON-NEGOTIABLE)
- Activity tracking OFF by default; window-title capture is a separate opt-in, OFF by default.
- Browser awareness is domain-only and separately opt-in.
- Never collect keystrokes, screenshots, clipboard, camera, microphone, full URLs or page content.
- P0–P2 make no network calls except existing calendar provider APIs and the loopback bridge.
  No telemetry, no AI/LLM, no cloud upload in P0–P2.
- Mood is self-reported only. Foreground time is observed app time, never proof of attention or output.
- No punishment for missed days, breaks or inactivity. No streak shame. Never reward raw screen time.
- P3: accounts are optional; Local Mode stays complete. Sharing is off by default, per field, per
  person/Space, instantly revocable. App names, window titles, domains, journal and mood are NEVER
  shareable. No role (owner/admin/operator) can view a person's personal activity.
- Never silently enable startup, background monitoring, strict blocking, sync, telemetry or notifications.

ENGINEERING RULES
- Read existing code first; reuse services, types, validators, IPC patterns, components and styles.
- Business logic in main-process services, not React components.
- shell:false for every process launch; validate paths, args and working directories.
- Parameterized SQL; transactions for multi-table writes; indexes/constraints where justified.
- Migrations are forward-only, additive, idempotent and tested from an existing P0/P1/P2 database copy.
- Handle restart, crash, sleep/resume, DST, timezone changes, clock changes, duplicate ticks,
  partial failures and network outages where relevant. Make retried operations idempotent.
- Every UI control performs a real action. No dead buttons, fake data, demo metrics or hidden TODOs.
- Provide loading, empty, validation, permission-denied, offline, error, success and destructive-confirm states.
- Tests: unit + integration + UI-level for meaningful behaviour, including migration, privacy, failure
  and regression cases. P3 adds pgTAP RLS tests for every table and role.
- Update docs: feature status, module registry, architecture, database, privacy, release notes.
- Never claim a test, build, Windows check, OAuth flow, extension enforcement or installer passed
  unless you actually ran it and saw it pass. List skipped checks with reasons.

STATUS VOCABULARY (use exactly)
Implemented and verified · Implemented, runtime-unverified · Partial · Missing · Blocked by external setup

DEFINITION OF DONE
Data model/migration + validated service logic + IPC/preload contract + renderer UI + privacy/permission
behaviour + error handling + tests + docs + acceptance criteria are ALL connected. A screen or a table alone
is not completion.

WORK METHOD FOR EVERY PROMPT
1. Verify: inspect current implementation; list exact gaps with file/symbol references.
2. Plan: short plan + files likely to change. If a requirement conflicts with these rules or needs an
   unapproved external service, STOP and write an ADR in docs/decisions/ with options.
3. Implement the smallest coherent vertical slice.
4. Test: npm run typecheck, npm test, relevant suites, npm run build; native/Windows checks if available.
5. Fix regressions you introduced.
6. Report: changed files, behaviour, tests run + results, skipped checks, limitations, next dependency.
7. Stop. Do not start the next module.
```

## 4. Standard feature-prompt template

Every feature prompt in this pack follows this shape, so you can also write new ones yourself:

```text
MODULE: <ID> — <Name>
CONTEXT: what already exists and which docs/files to read.
GOAL: one sentence.
STEP 1 — VERIFY FIRST: inspect, write a gap list into docs/IMPLEMENTATION_AUDIT.md (section for this ID).
          If complete, prove it (code refs + passing tests) and stop after closing small gaps.
SCOPE: detailed feature bullets.
RULES: privacy, safety and product rules specific to this module.
DATA: migrations (local and/or Supabase).
INTERFACES: service, IPC, preload, renderer.
UX STATES: loading/empty/error/offline/permission states required.
ACCEPTANCE: testable criteria.
OUT OF SCOPE: what not to build now.
REPORT BACK: per Global Contract.
```

## 5. ID mapping (old pack → this pack)

| This pack | Old pack | Name |
| --- | --- | --- |
| P0.0–P0.11 | P0.0–P0.11 | Same names |
| P0.12 | (Complete Plan "Additional P0 improvements") | Just Start, Quick Capture, Breadcrumbs, Return Ramp |
| P0.13 | X.2 | Notification center |
| P0.14 | X.1 | Global search, command palette, bulk actions |
| P1.1–P1.7 | P1.12–P1.18 | Relationship, Journal, Rituals, Animation, Basecamp, Weekly review, Accessibility |
| P1.8 | (Complete Plan P1.8) | Profile & Adaptation Centre (local, deterministic) |
| P1.9 | — | Scout content system and dialogue tooling |
| P2.1–P2.7 | P2.18–P2.24 (roadmap 19–25) | Automation, Workspaces, Browser, Calendar, Protection, Analytics/backup, Customization |
| P2.8 | X.5 | Diagnostics, performance, supportability |
| P2.9 | X.3 + X.4 | Security hardening + privacy dashboard and data lifecycle |
| P2.10 | X.6 | Internationalization and time correctness |
| P2.11 | — | P3 readiness hooks (domain events, stable IDs, no network) |
| P2 Gate | X.7 | Release qualification |
| P3.00–P3.18 | P3.26–P3.31 (replaced) | See P3 Master Plan Section 19 |

## 6. Prompt 00 — Repository audit and baseline (run once, read-only)

```text
MODULE: 00 — Repository audit and baseline. READ-ONLY. Do not change source files.

Inspect the whole repository, not just README files. Read at minimum:
- package.json, electron-vite/electron-builder/tsconfig/vitest configs;
- every doc in docs/ (roadmap, P0/P1/P2 implementation notes, architecture, database, privacy, testing,
  module registry, delivery notes);
- src/main (index, ipc, every service), src/preload, src/shared (types, validation);
- Drizzle schema, storage layer and every migration;
- renderer App, every page, companion components and styles;
- native WindowsMonitor project; browser-extension manifest/background/popup/options; installer config;
- the attached product docs: Product Overview, Complete Implementation Plan, P3 Master Plan.

Produce docs/IMPLEMENTATION_AUDIT.md containing:
A. Architecture map: processes, windows, services, IPC channels, data flows (monitor → services → SQLite
   → IPC → UI → Scout), bridge and calendar flows.
B. Feature matrix for every ID in this pack (P0.0–P0.14, P1.1–P1.9, P2.1–P2.11, P3.00–P3.18). For each
   feature: status (status vocabulary), code references (file + symbol/table/IPC channel), end-to-end
   wiring check (schema → service → IPC → preload → renderer → test), privacy implications, existing
   tests and whether they ran, remaining gaps, external dependencies.
C. Build/test baseline: run npm ci (only if lockfile exists and no version edits needed), typecheck,
   test, build. Record exact commands, outputs and failures. Do not edit lockfiles to force success.
D. Migration and data-loss risks (list each migration, idempotency, tested-from-old-schema yes/no).
E. Security and privacy risks (Electron window settings, IPC validation, process launch, bridge,
   tokens, logs).
F. External setup list (OAuth apps, extension install, .NET publish, code signing, Supabase, Cloudinary).
G. Dependency-ordered backlog mapping each gap to a prompt ID in this pack.
H. "Do not rebuild" list: features complete and verified.

Finish with a 10-line summary and wait for the next prompt.
```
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
# CaughtYouSlacking — Phase 2 (P1) Prompts

## Scout Relationship, Memory and Motivation

**Phase goal:** Scout becomes a real companion: a personality that grows with the user, a private journal with memories the user approves, rituals, earned rewards, a weekly review, full accessibility, and a transparent adaptation centre. Everything is local and deterministic.

**Order:** P1 Kickoff → P1.1 → … → P1.9 → P1 Gate.

| ID | Feature | Depends on |
| --- | --- | --- |
| P1 Kickoff | Phase gap analysis | P0 Gate |
| P1.1 | Personality and relationship progression | P0.8 |
| P1.2 | Journal and user-approved memory | P0.9 |
| P1.3 | Rituals and scheduling | P0.4, P0.13 |
| P1.4 | Animation, gestures, sound, optional voice | P0.8 |
| P1.5 | Adventure, Basecamp and earned unlocks | P1.1 |
| P1.6 | Weekly review and next-week plan | P0.10 |
| P1.7 | App-wide accessibility | All UI |
| P1.8 | Profile and Adaptation Centre | P1.1–P1.6 |
| P1.9 | Scout content system and dialogue tooling | P1.1, P1.4 |
| P1 Gate | Phase qualification | All |

Phase-wide rules (add to every P1 prompt): no LLM or remote dialogue; no inferred emotions or diagnoses; no affection loss, guilt, streak pressure or loot boxes; all memory is user-approved; everything works offline.

---

## P1 Kickoff — Phase gap analysis (read-only)

```text
MODULE: P1 Kickoff — Phase 2 gap analysis. READ-ONLY.

Confirm docs/phases/P0_GATE.md shows P0 passed (if not, list blockers and stop).
For P1.1–P1.9 write docs/phases/P1_PLAN.md with: current status + code refs, gaps, risks (privacy of
journal/memory, accessibility, content quality), effort, order, characterization tests needed.
List every place Scout text is currently hard-coded (needed for P1.9) and every UI surface that lacks
keyboard/screen-reader support (needed for P1.7).
Do not change code. Summarize the top 10 gaps and wait.
```

---

## P1.1 — Personality and relationship progression

```text
MODULE: P1.1 — Scout personality and relationship progression
CONTEXT: companion service (P0.8), relationship/companion state tables if present.
GOAL: Scout feels like it knows the user a little better over time — without manipulation.

STEP 1 — VERIFY FIRST.

SCOPE
Personality
- Styles: supportive, concise, playful, cheeky (reuse enum); user can switch anytime; preview a sample.
- Line selection chooses from style-specific variants; fall back to neutral if missing.
Relationship
- Levels (e.g., New Friend → Trail Buddy → Campmate → Trusted Partner → Basecamp Legend; reuse
  existing names if present). Points come only from positive, real actions: completed focus sessions,
  reflections, finished missions, returning after a break, rituals completed.
- Points never decrease. No "Scout is sad you left". Missed days only change greeting tone to warm.
- Level-ups unlock content (dialogue branches, Basecamp items in P1.5) and show a one-time moment
  that never interrupts a running focus session (queued until session ends).
- Daily point caps to discourage grinding; transparent "How Scout's friendship grows" explainer.
- Milestones: first session, 10 sessions, first weekly review, 7 different days used (not streaks), etc.

DATA: relationship_state (level, points, updated_at), relationship_events (source, points, ref, at).
Points are derived from events (recomputable); idempotent per source event.
INTERFACES: companion:relationship:get, companion:style:set, domain-event subscribers.

ACCEPTANCE: points never decrease (property test), duplicate event idempotency, daily cap, level-up
queued during focus, style switch changes lines immediately, explainer reachable, recompute from events
equals stored totals.
```

---

## P1.2 — Journal and user-approved memory

```text
MODULE: P1.2 — Journal and Scout memory
CONTEXT: journal/memory tables if present; mood and reflections (P0.9).
GOAL: a private journal, and memories Scout can mention only because the user said yes.

STEP 1 — VERIFY FIRST.

SCOPE
Journal
- Entries: text (bounded), optional mood/energy link, tags, pinned flag, created/updated.
- Create, edit, delete (confirm), search (FTS), filter by tag/date/pinned, paginate (no full load).
- Prompts: optional daily/weekly journaling prompts from an authored list.
Memory
- Scout may PROPOSE a memory from explicit user input (e.g., goal set, reflection note, "remember
  this" action). The user approves, edits or rejects. Rejected proposals are not stored.
- Memory types: goal, preference, win, note. Each shows source and date.
- Memory centre: list, edit, delete, pin, "Scout may mention this" toggle.
- Scout uses only approved, mention-enabled memories in authored templates
  ("Last week you wanted to finish {goal}. One step today?").
Rules: journal/memory text never in logs, notifications (unless previews on), diagnostics or export
without explicit inclusion; never shared or synced (P3 contract: personal private tier).

ACCEPTANCE: CRUD, FTS sync, pagination with 2,000 entries, approval flow (approve/edit/reject),
mention toggle respected, deletion removes from search index, log redaction test.
```

---

## P1.3 — Rituals and scheduling

```text
MODULE: P1.3 — Rituals (start-of-day, shutdown, weekly) and simple scheduling
CONTEXT: routines (P0.4), notifications (P0.13), Scout (P0.8).
GOAL: gentle, repeatable rituals that make starting and stopping work easy.

STEP 1 — VERIFY FIRST.

SCOPE
- Built-in rituals: Morning plan (pick primary mission, check energy), Shutdown (breadcrumbs, carry
  forward, short reflection), Weekly review entry point (P1.6), Study warm-up, Code warm-up.
- Custom rituals reuse routine steps; ritual = routine + schedule + Scout script.
- Scheduling: time of day + weekdays (respect timezone and DST via shared time utility); reminder
  through NotificationService; skip/snooze/run now.
- Missed rituals (app closed): show once on next launch as "available", never as "missed".
- Ritual completion records history; contributes relationship points (P1.1).
Rules: the app only runs schedules while it is running; say so in UI ("Runs while CaughtYouSlacking is
open"). Quiet hours suppress reminders.

ACCEPTANCE: schedule tests incl. DST, quiet hours suppression, missed-while-closed behaviour, skip/
snooze, completion history, no duplicate reminder after restart.
```

---

## P1.4 — Animation, gestures, sound and optional voice

```text
MODULE: P1.4 — Scout motion, interaction, sound and optional voice
CONTEXT: floating Scout window and expression assets.
GOAL: Scout feels alive while staying calm, light and accessible.

STEP 1 — VERIFY FIRST.

SCOPE
- Expression state machine with smooth transitions (idle, happy, thinking, focused, sleepy, proud,
  concerned, celebrating); idle micro-animations at low frequency.
- Gestures: click (open menu), double-click (quick action), drag (move), hover (small reaction),
  right-click (context menu). All also keyboard-reachable from the main window.
- Sound: optional, off by default, volume control, per-category toggles, respects OS mute and quiet
  hours.
- Voice (optional): local OS text-to-speech for Scout lines, off by default; reads exactly the shown
  text (truthful — never says something different from the screen).
- Respect prefers-reduced-motion and an in-app "reduce motion" toggle; pause animation when window
  hidden or on battery saver.
- Performance budget: floating window idle CPU <1%, memory documented.

ACCEPTANCE: state transitions, reduced motion disables non-essential animation, sound/voice default
off, quiet hours mute, CPU budget measured, gestures have keyboard equivalents.
```

---

## P1.5 — Adventure, Basecamp and earned unlocks

```text
MODULE: P1.5 — Adventure path and Basecamp
CONTEXT: relationship progression (P1.1).
GOAL: a cosy, visible reward for showing up — earned, never bought, never random.

STEP 1 — VERIFY FIRST.

SCOPE
- Adventure path: a map of camps/landmarks reached through relationship levels and milestones.
- Basecamp: Scout's camp the user decorates with unlocked items (tent, lantern, campfire, plants,
  seasonal decor). Place, move, hide items; layout saved.
- Unlock rules are fully visible ("Unlocks at Campmate" / "after 5 weekly reviews").
- No loot boxes, no random drops, no paid items, no timers that pressure users, no loss of items.
- Celebration moment on unlock (queued until focus ends; reduced-motion friendly).
- Prepare the item catalogue as data (id, name, art, unlock rule, layer) so P3 co-op Basecamp can reuse it.

DATA: basecamp_items_unlocked, basecamp_layout (item_id, x, y, z, hidden).
ACCEPTANCE: unlock rules deterministic from events, no removal of unlocked items, layout persistence,
catalogue validation (Zod), celebration queued during focus.
```

---

## P1.6 — Weekly review and next-week plan

```text
MODULE: P1.6 — Weekly review
CONTEXT: reports (P0.10), missions (P0.3), reflections and journal.
GOAL: a 5-minute weekly reflection that turns into next week's plan.

STEP 1 — VERIFY FIRST.

SCOPE
- Week summary (week-start preference): focus totals, missions completed/carried, breaks, recovery
  outcomes, top projects, mood/energy trend (self-reported only, if the user includes it).
- Guided steps: wins (pick or write), what got in the way (choices + note), one change for next week,
  choose up to 3 weekly goals, pre-pick primary missions for upcoming days (optional).
- Saves a weekly_review record; optional journal entry and memory proposal (P1.2 approval flow).
- Comparisons only to the user's own past weeks; neutral language; no grades.
- Export the review as Markdown.

ACCEPTANCE: week boundary tests (Sunday/Monday start, timezone), summary matches fixtures, guided
flow skippable per step, plan items created without duplicates, Markdown export.
```

---

## P1.7 — App-wide accessibility

```text
MODULE: P1.7 — Accessibility (WCAG 2.2 AA target)
GOAL: everyone can use every feature with keyboard, screen reader, zoom and reduced motion.

STEP 1 — VERIFY FIRST: run axe (or equivalent) on every route; list failures.

SCOPE
- Full keyboard navigation, visible focus rings, logical tab order, skip links, no keyboard traps.
- Semantic roles and labels; live regions for timers (polite, throttled), notifications and toasts.
- Colour contrast ≥4.5:1 text, 3:1 UI; never colour-only meaning (productive/distracting also icons).
- Text scaling to 200% without loss; respects OS high contrast; reduced motion everywhere.
- Drag-and-drop always has keyboard alternatives (missions, Basecamp, board later).
- Accessible charts: table view or text summary.
- Add automated a11y checks to CI for key routes.

ACCEPTANCE: zero critical/serious axe violations on all routes; keyboard-only completion of the P0
journey; NVDA spot-check script documented; CI check passing.
```

---

## P1.8 — Profile and Adaptation Centre

```text
MODULE: P1.8 — Profile and Adaptation Centre
CONTEXT: profile (P0.1), reports, relationship, memory.
GOAL: show the user exactly what the app knows and why Scout behaves as it does.

STEP 1 — VERIFY FIRST.

SCOPE
Three clearly labelled sections:
- Entered: things the user typed (profile, goals, preferences).
- Measured: counts and totals from local records (e.g., average focus length, most-used workspace).
- Derived insights: simple deterministic rules over measured data (e.g., "You complete more sessions
  before noon" requires ≥10 sessions; shows the rule and the numbers).
Controls
- Each insight: "Why am I seeing this?", "Not useful" (hide), "Turn off this type".
- Adaptation suggestions (e.g., suggest 40-min default) require explicit accept; accepted changes are
  logged and reversible.
- Global "Adaptation off" switch.
Rules: local, deterministic, explainable; minimum sample sizes; no sensitive inferences (health,
mood disorders, productivity scores of a person).

ACCEPTANCE: every insight has rule + evidence; thresholds tested; hide/turn-off persistence; suggestions
never auto-applied; adaptation off disables all suggestions.
```

---

## P1.9 — Scout content system and dialogue tooling

```text
MODULE: P1.9 — Scout content catalogue and dialogue tooling
GOAL: move Scout text into a validated, testable content system that writers can extend safely.

STEP 1 — VERIFY FIRST: inventory hard-coded lines from P1 Kickoff.

SCOPE
- Content files (JSON/YAML) under content/scout/: lines and branching dialogues with ids, triggers,
  conditions (style, level, time of day, event), variants, expression, actions.
- Zod schema + build-time validation: unique ids, all referenced expressions/actions exist, no dead
  branches, length limits, placeholders valid ({name}, {goal}), banned-phrase list (shame, guilt,
  medical claims).
- Deterministic selector with no-repeat window and seedable randomness for tests.
- Dev-only preview tool (route or script) to browse and simulate dialogues by trigger.
- i18n-ready keys (strings separable for P2.10).
- Reserve line sets for P3 social moments (room joined, buddy check-in, team win) — authored but
  feature-flagged off.

ACCEPTANCE: all existing lines migrated; validator runs in CI and fails on bad content; selector tests
(no repeat, style fallback); preview tool works in dev only (absent in production build).
```

---

## P1 Gate — Phase qualification

```text
MODULE: P1 Gate — Phase 2 qualification. Fix only release-blocking issues.

Record evidence in docs/phases/P1_GATE.md:
1. Full automated suite + content validator + a11y checks.
2. Journey: style choice → morning ritual → focus → level progress → reflection → memory proposal
   approved → journal search → unlock Basecamp item → weekly review → Adaptation Centre explains an
   insight → restart (all persists).
3. Privacy: journal/memory text absent from logs, notifications (previews off), diagnostics; export
   includes them only when selected.
4. Ethics check: no line reduces affection, shames, references streak loss, or claims to know feelings.
5. Status table P1.1–P1.9.

P1 RELEASE GATE: journey passes; zero critical a11y issues; content validator green; no data loss;
privacy and ethics checks pass. Do not mark passed if any fail.
```
# CaughtYouSlacking — Phase 3 (P2) Prompts

## Advanced Productivity, Integrations and Release Quality

**Phase goal:** power-user automation, richer workspaces, browser and calendar awareness, focus protection, analytics, backup/restore, customization, diagnostics, security, i18n — and the internal hooks P3 (accounts, sync, teams) needs. Still local-first, no account.

**Order:** P2 Kickoff → P2.1 → … → P2.11 → P2 Gate (release qualification).

| ID | Feature | Depends on | Old pack ID |
| --- | --- | --- | --- |
| P2 Kickoff | Phase gap analysis | P1 Gate | — |
| P2.1 | Routine automation | P0.4, P1.3 | P2.18 |
| P2.2 | Advanced workspaces | P0.4 | P2.19 |
| P2.3 | Browser awareness and blocking | P0.6 | P2.20 |
| P2.4 | Calendar integration | P0.3 | P2.21 |
| P2.5 | Focus protection | P2.3 | P2.22 |
| P2.6 | Analytics, export, backup, restore | P0.10 | P2.23 |
| P2.7 | Customization profiles | All | P2.24 |
| P2.8 | Diagnostics and performance | All | X.5 |
| P2.9 | Security hardening, privacy dashboard, data lifecycle | All | X.3, X.4 |
| P2.10 | Internationalization and time correctness | All | X.6 |
| P2.11 | P3 readiness hooks | All | new |
| P2 Gate | Release qualification | All | X.7 |

---

## P2 Kickoff — Phase gap analysis (read-only)

```text
MODULE: P2 Kickoff — Phase 3 gap analysis. READ-ONLY.

Confirm P1 Gate passed. For P2.1–P2.11 write docs/phases/P2_PLAN.md: status + code refs, gaps, risks
(security of browser bridge and OAuth, data loss in restore, automation running twice), effort, order.
Specifically list: every network call in the codebase; every place secrets are stored; every scheduler
or interval; every timestamp stored as local time instead of UTC; every integer primary key that P3
sync would need to map. Do not change code. Summarize and wait.
```

---

## P2.1 — Routine automation

```text
MODULE: P2.1 — Scheduled and conditional routine automation
CONTEXT: routines (P0.4), rituals (P1.3), notifications.
GOAL: routines that start themselves at the right moment — safely and exactly once.

STEP 1 — VERIFY FIRST.

SCOPE
- Triggers: schedule (time + weekdays, timezone/DST-safe), app launch, workspace launch, focus start/
  end, calendar event start (P2.4), idle return, manual.
- Condition builder (AND/OR, max depth 2): weekday, time window, energy check-in value, active project,
  calendar busy/free, tracking on/off.
- Action policy: low-risk actions may auto-run (notification, open mission board, start break
  suggestion); workspace launch and focus start require a confirmation toast unless the user enables
  "run without asking" per routine.
- Durable job table: job_id, routine_id, scheduled_for, claimed_at, claim_token, status, attempts,
  result. Claim with a transactional compare-and-set; idempotency key = routine_id + scheduled_for.
- Missed runs while app closed: never back-run silently; show "missed while closed" summary with
  "run now" option (configurable: skip/ask).
- Dry-run/"test this routine" with a preview of what would happen now.
- Honest UI copy: "Automations run while CaughtYouSlacking is open."

ACCEPTANCE: no double execution under concurrent ticks or restart mid-run; DST tests; condition builder
validation; confirmation policy enforced; missed-run behaviour; history with per-action results.
```

---

## P2.2 — Advanced workspaces

```text
MODULE: P2.2 — Workspace profiles, app groups, dependencies, import/export, restore
CONTEXT: workspaces (P0.4).
GOAL: complex setups (multi-repo dev, study with references, client work) in one dependable launch.

STEP 1 — VERIFY FIRST.

SCOPE
- Profiles per workspace (e.g., "Frontend", "Backend", "Exam prep") sharing a base.
- App groups with ordering and dependencies (A before B; wait-for-process with timeout); parallel
  where independent.
- Variables (${projectDir}, ${date}) with validation; no shell expansion.
- Import/export workspace as versioned JSON; on import, paths are flagged for review; strip secrets.
  Machine paths stored separately so templates can be shared later (P3.12).
- "Restore" = relaunch the saved set; honest results — it cannot restore window layouts or unsaved state
  unless actually supported; say so.
- Health check: missing paths/apps flagged before launch.

ACCEPTANCE: dependency ordering and timeouts, cycle detection, variable validation, import of malicious
JSON rejected (schema + size + path traversal), export excludes secrets and absolute paths when
"shareable" chosen, restore reports per action.
```

---

## P2.3 — Browser awareness and blocking

```text
MODULE: P2.3 — MV3 extension + loopback bridge
CONTEXT: browser extension, local bridge server.
GOAL: optional domain-level awareness and blocking that is secure and fails open.

STEP 1 — VERIFY FIRST.

SCOPE
- Separate browser consent (off by default). Collect hostname only (eTLD+1 option), never full URL,
  path, query, page content or incognito activity.
- Bridge: bind 127.0.0.1 only, random port, pairing with one-time code shown in the app, per-install
  token stored with safeStorage, origin check (extension ID), rate limits, size limits, schema
  validation, rotate/revoke pairing.
- Durable queue in the extension (chrome.storage) for offline app; dedupe by event id; bounded size.
- Domain classification reuses P0.6 rules (domain rules + workspace overrides).
- Blocking via declarativeNetRequest dynamic rules during focus sessions only when enabled; friendly
  block page with "Allow 5 min" / "This is for work" overrides recorded.
- Fail-open: if the app is closed or the bridge is down, the extension stops blocking and shows a status.
- Status in app: connected/disconnected/version mismatch.

ACCEPTANCE: unpaired requests rejected; wrong origin rejected; token rotation; queue survives restart;
full URLs never stored (test); blocking only during focus; fail-open; incognito excluded.
```

---

## P2.4 — Calendar integration

```text
MODULE: P2.4 — Google and Microsoft calendar (read-first)
GOAL: plan the day around real meetings and suggest focus blocks — with consent.

STEP 1 — VERIFY FIRST.

SCOPE
- OAuth via system browser + PKCE + loopback or custom protocol; minimal read scopes; tokens in
  safeStorage; disconnect revokes and deletes local cache.
- Sync: incremental (Google syncToken / Microsoft delta), pagination, 410/expired token full resync,
  backoff on 429/5xx; store only start/end, busy status, optional title (separate toggle).
- Free/busy view on mission board; meeting-aware focus suggestions ("90 min free before 14:00").
- Focus block suggestions → user confirms → optional event creation only if write scope explicitly
  granted later (default off).
- Multiple calendars select/deselect; timezone correctness; all-day events.

ACCEPTANCE: token never in renderer/logs; delta sync with fixture responses; pagination; resync on 410;
disconnect wipes cache; titles absent when toggle off; suggestions never auto-create events.
```

---

## P2.5 — Focus protection

```text
MODULE: P2.5 — Focus protection (gentle by default, strict by choice)
CONTEXT: browser blocking (P2.3), recovery (P0.7), notifications.
GOAL: help users protect focus without trapping them.

STEP 1 — VERIFY FIRST.

SCOPE
- Modes: Gentle (prompts only, default), Guarded (block pages with easy override), Strict (opt-in;
  override needs a short delay + reason; still has an emergency exit).
- Protection lists per workspace/profile (apps and domains); schedule-based protection windows.
- Never closes, kills or hides user apps; never blocks system apps or the app itself.
- Override audit (local): time, target, reason; shown in reports neutrally.
- Ending a focus session always lifts protection immediately; crash/quit lifts it (fail-open).

ACCEPTANCE: each mode behaviour, strict delay, emergency exit, fail-open on crash, no app termination,
audit records, protection ends with session.
```

---

## P2.6 — Analytics, export, backup and restore

```text
MODULE: P2.6 — Analytics, export (CSV/PDF/JSON), backup and staged restore
GOAL: understand trends and never lose data.

STEP 1 — VERIFY FIRST.

SCOPE
Analytics
- Ranges: week/month/custom; focus by project/workspace/time of day; mission completion; recovery
  outcomes; break balance. Own-history comparisons only. Accessible charts with table view.
Export
- CSV per entity, PDF summary report, full JSON (versioned schema). Category selection; secrets never.
Backup
- Manual + scheduled local backups (SQLite online backup API, not file copy while open) with rotation
  and checksum; optional user-chosen folder.
Restore (staged)
- Validate checksum + schema version → restore into a staging DB → migrate → integrity check → show
  summary (counts per table) → user confirms → atomic swap with a pre-restore backup kept.
- Blocked while focus/break/routine is active. Rollback on any failure.

ACCEPTANCE: backup while app is writing; corrupted backup rejected; old-version backup restores via
migrations; atomic swap + rollback test; exports validate; analytics totals match fixtures.
```

---

## P2.7 — Customization profiles

```text
MODULE: P2.7 — Customization (themes, layout, presets, profiles)
GOAL: users shape the app to their role and taste.

STEP 1 — VERIFY FIRST.

SCOPE
- Themes: light, dark, system, high contrast; accent colours that keep contrast ratios.
- Dashboard layout: show/hide/reorder widgets.
- Role presets (Student, Developer, Freelancer, Writer/Designer, General) bundle defaults: durations,
  workspaces, rituals, Scout style. Applying a preset previews changes and never deletes data.
- Customization profiles: save/switch/export/import settings bundles (no personal data).
- Reset per section.

ACCEPTANCE: theme contrast checks, layout persistence, preset preview + apply + undo, profile import
validation, reset scopes.
```

---

## P2.8 — Diagnostics and performance

```text
MODULE: P2.8 — Diagnostics and performance budgets
GOAL: the app stays fast and problems are easy to report without leaking private data.

STEP 1 — VERIFY FIRST: measure current startup, memory, CPU and DB query times.

SCOPE
- Budgets: cold start <2.5 s to interactive on a mid-range PC; idle CPU <1%; main process memory
  documented; no query >50 ms on 1-year fixture data (add indexes where needed).
- Local diagnostics page: versions, monitor/extension/calendar status, DB size and integrity, last
  errors (sanitized), scheduler status.
- Diagnostic bundle export with preview and redaction (no titles, task/journal text, tokens, paths
  reduced to placeholders).
- Synthetic 1-year dataset generator for perf tests.

ACCEPTANCE: budgets measured and recorded in docs/PERFORMANCE.md; regressions fail a perf test; bundle
redaction test.
```

---

## P2.9 — Security hardening, privacy dashboard and data lifecycle

```text
MODULE: P2.9 — Security review and privacy/data lifecycle
GOAL: pass a serious security and privacy review before P3 adds a cloud.

STEP 1 — VERIFY FIRST: produce docs/security/THREAT_MODEL_LOCAL.md (STRIDE over main, renderer,
monitor, bridge, extension, OAuth, files).

SCOPE
Security
- Electron checklist (fuses: RunAsNode off, cookie encryption, ASAR integrity where possible;
  no remote module; safe openExternal allow-list https/mailto).
- Dependency audit + lockfile policy; secrets only in safeStorage; IPC fuzz tests.
- Signed native monitor verification of path before spawn.
Privacy dashboard
- One page: what is collected (by category), where it is stored, retention, toggles, "delete",
  "export". Shows every integration and its data.
Data lifecycle
- Retention policies per category with scheduled cleanup (respecting backups); "delete everything"
  with confirmation and post-delete verification.

ACCEPTANCE: threat model reviewed with mitigations; no critical/high audit findings; IPC fuzz passes;
retention jobs tested; delete-everything leaves only an empty DB and settings defaults.
```

---

## P2.10 — Internationalization and time correctness

```text
MODULE: P2.10 — i18n and time
GOAL: ready for multiple languages; all dates and durations correct everywhere.

STEP 1 — VERIFY FIRST: list hard-coded UI strings and local-time storage.

SCOPE
- i18n framework (e.g., i18next) with English base; extract strings incl. Scout content keys (P1.9);
  pseudo-locale for testing truncation; optional Hindi starter translation if feasible.
- Locale-aware number/date/duration formatting (Intl).
- Store instants in UTC (ISO or epoch ms) + IANA timezone where a local day matters; migrate any local
  timestamps with a tested migration.
- Local-day computations only through the shared time utility.

ACCEPTANCE: pseudo-locale run without clipped text on key screens; timezone change test (user flies
Kolkata → London) keeps history correct; migration test.
```

---

## P2.11 — P3 readiness hooks

```text
MODULE: P2.11 — Internal hooks for accounts, sync and teams (no network)
GOAL: make P3 cheap and safe without adding any cloud code yet.

STEP 1 — VERIFY FIRST.

SCOPE
- Domain event bus in main (typed events, sync subscribers, ordered per entity) used by Scout,
  notifications, reports — and later by the sync outbox.
- Stable IDs: add uuid (UUIDv7) column to syncable tables (projects, tasks, subtasks, plan items,
  workspaces templates, routines) with backfill; keep integer PKs internally.
- updated_at (UTC ms) and deleted_at (soft delete) on syncable tables; tombstones retained.
- Data classification registry in code: each table/column tagged local_only | personal_private |
  shareable, matching the P3 data-tier matrix. Activity, titles, domains, journal, mood are local_only.
- Feature-flag service (local) for future cloud features; all default off.
- Folder src/main/cloud/ created with README only (no code, no deps).

ACCEPTANCE: backfill migration tested; every syncable write updates updated_at; registry test fails if
a new column lacks a classification; zero network dependencies added (dependency diff).
```

---

## P2 Gate — Release qualification

```text
MODULE: P2 Gate — Local-first release qualification (old X.7). Fix only blockers.

Record evidence in docs/phases/P2_GATE.md:
1. Full suite, perf tests, a11y checks, content validator, IPC fuzz, dependency audit.
2. Packaged NSIS build installed on a clean Windows VM: P0 + P1 journeys, routine automation fires once,
   workspace with dependencies, extension pair + block + fail-open, calendar connect/disconnect, backup
   → restore from previous version, upgrade from P0-era DB.
3. Privacy dashboard matches actual collected data (spot-check DB).
4. Network audit: calls only to calendar providers after the user connects.
5. Status table P2.1–P2.11 and a release notes draft.

P2 RELEASE GATE: all journeys pass on the packaged build; no data loss; no critical/high security
issue; budgets met; privacy dashboard truthful. This is the baseline P3 builds on.
```
# CaughtYouSlacking — Phase 4 (P3) Prompts

## Accounts, Authentication, Teams and Synchronization

**Phase goal:** optional accounts, real-time focus together, shared Spaces with synced team tasks, role packs for students/developers/freelancers, a web companion, then personal multi-device sync, encryption, billing and release infrastructure. Local Mode stays complete forever. Source of truth: `CaughtYouSlacking_P3_Master_Plan.md`.

**Order and releases**

| Release | Prompts | Outcome |
| --- | --- | --- |
| Foundation | P3 Kickoff, P3.00, P3.01 | Decisions, backend, CI |
| R1 — Accounts and Focus Together | P3.02–P3.06, Gate R1 | Sign-in, MFA, connections, Focus Rooms, safety |
| R2 — Spaces and Team Sync | P3.07–P3.10, Gate R2 | Spaces, Sync Core, team board, buddies |
| R3 — Role Packs and Web | P3.11–P3.14, Gate R3 | Study, Dev, Freelancer packs, web/PWA |
| R4 — Personal Sync and Scale | P3.15–P3.18, Gate R4 | Multi-device, encryption, billing, auto-update |

### P3 Global Contract amendment (paste after the Global Contract in every P3 prompt)

```text
P3 AMENDMENT
- Accounts are OPTIONAL. Local Mode must keep every P0–P2 feature working with no sign-in and no network.
- All cloud code lives in src/main/cloud/** (and shared/contracts/** for schemas). The renderer never
  holds tokens, never calls Supabase directly, and receives only a SessionSummary over IPC.
- Every cloud IPC handler is wrapped by withSession() (valid session, required AAL, feature flag on).
- Never upload: activity segments, window titles, browser domains, journal, memories, mood/energy,
  reflections notes, secrets, absolute file paths — except where the approved data-tier matrix in the
  P3 Master Plan explicitly allows a user-chosen share.
- Postgres Row Level Security on every table; RLS tests (pgTAP) for every policy; service role only in
  Edge Functions.
- Accounts are 18+ at launch (DPDP verifiable parental consent not implemented). Show the age gate.
- Realtime: private channels with authorization; respect plan limits (connections, messages/s,
  presence rate). Throttle client presence updates.
- No free-text chat in rooms in v1. No AI. No ads. Never lock or hold local data hostage for billing.
- Every feature behind a feature flag; staged rollout; kill switch.
```

---

## P3 Kickoff — Readiness check (read-only)

```text
MODULE: P3 Kickoff — readiness. READ-ONLY.

Confirm P2 Gate passed and P2.11 hooks exist (event bus, UUIDv7 columns, updated_at/deleted_at, data
classification registry, feature flags, empty src/main/cloud). Read CaughtYouSlacking_P3_Master_Plan.md.
Write docs/phases/P3_PLAN.md: gaps vs hooks, decisions still open (from P3.00), risk register (auth
deep links on Windows, RLS mistakes, sync conflicts, realtime limits, abuse, minors), and the release
order above. Do not change code. Summarize and wait.
```

---

## P3.00 — Architecture decision records

```text
MODULE: P3.00 — ADRs and threat model (documents + a 3-day spike)
GOAL: lock the decisions before writing cloud code.

Write docs/adr/ (one file each, status Proposed → Accepted after my review):
ADR-001 Account policy: optional accounts, Local Mode complete, attach-local-data flow, 18+ at launch.
ADR-002 Backend: Supabase (Auth, Postgres, Realtime, Edge Functions, Storage) + Cloudinary for avatars;
        dev/staging/prod projects; region choice; cost guardrails.
ADR-003 Data tiers and sync matrix: local_only / personal_private / shareable per table+column, from the
        P2.11 registry. Include "who can see what" per Space role.
ADR-004 Space model: one Space primitive with presets (Buddy Pair 2, Circle 12, Study Squad 15,
        Dev Team 25, Client Project, Custom); roles owner/admin/member/guest.
ADR-005 Sync engine: SPIKE (≤3 days) PowerSync vs custom thin engine (outbox + sync_push/sync_pull RPC +
        per-Space change_seq). Measure: offline edits, conflict handling, RLS fit, bundle size, cost,
        lock-in. Recommend; default expectation is custom thin engine.
ADR-006 Conflicts: field-level LWW with server order; long text conflicts keep both versions; HLC for
        personal sync (R4).
ADR-007 Encryption: TLS + at-rest for team data; optional E2EE for personal private tier in R4
        (data key, Argon2id recovery key, AES-GCM/XChaCha20-Poly1305).
ADR-008 Realtime: channel naming (room:<id>, space:<id>), authorization policies, presence throttling,
        limits per plan, fallback polling.
ADR-009 Minors and compliance: 18+ gate, DPDP notes, deletion/export rights, data residency notes.
Threat model docs/security/THREAT_MODEL_CLOUD.md: STRIDE for auth, deep links, IPC, RLS, Edge
Functions, invites, Client Pulse links, realtime, storage.

ACCEPTANCE: all ADRs written with options/decision/consequences; spike report with numbers; I approve
before P3.01.
```

---

## P3.01 — Backend setup and cloud skeleton

```text
MODULE: P3.01 — Supabase projects, migrations, CI and cloud skeleton
GOAL: a reproducible backend and a dormant cloud module in the app.

STEP 1 — VERIFY FIRST: confirm ADRs accepted.

SCOPE
- supabase/ folder: CLI config, migrations (SQL), seed for dev, pgTAP tests, Edge Functions folder.
- Environments: dev (local Supabase via CLI), staging, prod; secrets only in CI secret store.
- Base schema: profiles (id = auth.users.id, display_name, avatar_url, created_at), devices,
  audit_log, feature_flags (server-side). RLS enabled on all; default deny.
- CI: lint SQL, run migrations on a fresh DB, run pgTAP, typecheck generated types.
- shared/contracts/: Zod schemas for every cloud payload; generated DB types.
- src/main/cloud/: CloudClient (supabase-js in main only), config per env, feature flag
  "cloud.enabled" default off, health check, no UI yet.
- Network policy: when the flag is off, zero cloud requests (test).

ACCEPTANCE: fresh CI run green; RLS default-deny tests; app with flag off makes no cloud calls; types
generated and used.
```

---

## P3.02 — Authentication part 1 (email, Google, GitHub)

```text
MODULE: P3.02 — Sign-up/sign-in, deep links and secure session
CONTEXT: Supabase Auth; Electron main.
GOAL: secure, optional sign-in that works on Windows.

STEP 1 — VERIFY FIRST.

SCOPE
- Entry: Settings → Account → "Create account / Sign in" + age confirmation (18+) + privacy summary.
- Email + password (strength meter, breached-password guidance) and email 6-digit code (OTP) sign-in;
  email verification; password reset.
- Google and GitHub via PKCE in the SYSTEM browser (shell.openExternal), never an embedded webview.
- Deep link caughtyouslacking://auth/callback: setAsDefaultProtocolClient; requestSingleInstanceLock;
  handle second-instance argv on Windows and open-url elsewhere; validate state + code_verifier;
  one-time use; timeout.
- Tokens: refresh token encrypted with safeStorage; access token in memory only; auto-refresh;
  sign-out clears all and revokes refresh token.
- IPC: auth:signUp/signIn/signInWithProvider/verifyOtp/signOut/getSession → returns SessionSummary
  {userId, email masked, displayName, aal, providers} only. withSession() guard implemented.
- Errors mapped to friendly messages; rate-limit feedback.

ACCEPTANCE: each method end-to-end on staging; forged/replayed state rejected; second-instance deep
link handled while app running and when cold-started; token never in renderer (test); sign-out wipes
safeStorage entry; Local Mode unaffected.
```

---

## P3.03 — Authentication part 2 (Microsoft, MFA, devices, profile, deletion, app lock)

```text
MODULE: P3.03 — Microsoft sign-in, TOTP MFA, devices, profile, account deletion, local app lock
GOAL: complete account security and control.

STEP 1 — VERIFY FIRST.

SCOPE
- Microsoft (Azure) provider via the same PKCE flow.
- TOTP MFA: enroll (QR + manual key), verify, recovery guidance, unenroll; step-up to aal2 for
  sensitive actions (delete account, change email, manage Space ownership, billing). Restrictive RLS
  policies requiring aal2 where configured.
- Devices: register device (name, platform, app version, last_seen); list; revoke (invalidates its
  refresh token via Edge Function); "sign out everywhere".
- Profile: display name, avatar via Cloudinary signed upload (Edge Function signs; size/type limits;
  moderation-safe defaults), pronouns optional, timezone.
- Account deletion: Edge Function (aal2) → deletes/anonymizes cloud data per ADR-009, transfers or
  deletes owned Spaces (owner must choose), keeps local data; confirmation email.
- Local profiles + app lock: optional PIN or Windows Hello to open the app; multiple local profiles on
  a shared PC keep separate databases.

ACCEPTANCE: MFA enroll/verify/step-up; aal2 RLS tests; revoke device ends its session; avatar upload
signed and validated; deletion leaves no cloud rows (pgTAP) and local data intact; app lock flows.
```

---

## P3.04 — Attach local data, connections, invites, blocks and Sharing Center

```text
MODULE: P3.04 — Linking local data, social graph and sharing transparency
GOAL: connect with people safely and always know who can see what.

STEP 1 — VERIFY FIRST.

SCOPE
- Attach local data: on first sign-in, choose "Keep this device's data local" (default) or "Link to
  account". Linking = backup first, then associate local owner id, verify counts. Nothing is uploaded
  until a feature needs it (per data-tier matrix).
- Connections: request/accept/decline/remove by invite link or code (not by search of all users).
- Invites: Edge Functions invite-create / invite-accept; store token HASH only; expiry; max uses;
  revoke; rate limited.
- Blocks: block/unblock; blocked users cannot invite, see presence or join your rooms.
- Sharing Center: one screen listing every share (connections, rooms, Spaces), per item "What can X
  see?" preview, and one-click stop sharing.

ACCEPTANCE: linking makes a verified backup and changes no data; invite token hash only (DB check);
expired/revoked/overused invites fail; block enforced in RLS; Sharing Center preview matches RLS.
```

---

## P3.05 — Focus Rooms

```text
MODULE: P3.05 — Focus Rooms (focus together in real time)
GOAL: body-doubling with friends or classmates — lightweight and safe.

STEP 1 — VERIFY FIRST.

SCOPE
- Room types: Sprint (shared timer), Open (drop-in), Silent (presence only). Cap 8 participants.
- Create/join via connections or invite link; host controls (start/pause sprint, remove, lock room).
- Server-authoritative timer: rooms table stores phase + started_at server time; clients compute from
  server time offset; no client-dictated time.
- Presence on private channel room:<id> with Realtime authorization; payload minimal (user id, status:
  focusing/break/away, optional task label the user chooses to share — default hidden). Throttle
  presence (≤1 update/10 s, respect 5 calls/30 s per client).
- Reactions: a fixed set (wave, cheer, coffee, fire), rate limited; no free-text chat in v1.
- Scout campfire scene showing participants' camps; Scout lines for join/leave/sprint end (P1.9 sets).
- Scheduled rooms with ICS export; reminders via NotificationService.
- Local focus session still recorded locally; cloud stores only room membership and phases.

ACCEPTANCE: cap enforced server-side; non-members cannot subscribe (authorization tests); timer
consistent across clients with skewed clocks; presence throttling; reaction rate limit; leaving cleans
presence; Local Mode users see a clear "sign in to join" path.
```

---

## P3.06 — Safety, reports, rate limits and audit — Release 1

```text
MODULE: P3.06 — Trust and safety baseline
GOAL: protect users before broader sharing.

STEP 1 — VERIFY FIRST.

SCOPE
- Report user/room/Space with categories; evidence = metadata only; admin review queue (internal tool
  or Supabase dashboard view with RLS for staff role).
- Rate limits (Edge Function or Postgres) for invites, connection requests, room creation, reactions,
  reports.
- Audit log (append-only) for security-relevant actions: sign-in, MFA changes, device revoke, invites,
  role changes, deletions. User can view their own security log.
- Privacy categories surfaced in the privacy dashboard (P2.9) for cloud data.
- Abuse responses: temporary restrictions, ban, room shutdown.

ACCEPTANCE: limits tested; audit append-only (no update/delete policy); user sees own log only.

GATE R1 (record in docs/phases/P3_R1_GATE.md): sign-up all providers on packaged Windows build; MFA
step-up; device revoke; invite + connection + block; Focus Room with 3 clients; Local Mode regression
(P0–P2 journeys) with no network; pgTAP + threat model mitigations; no critical/high issue.
```

---

## P3.07 — Spaces core

```text
MODULE: P3.07 — Spaces (one primitive, many presets)
GOAL: shared containers for buddies, circles, study squads, dev teams and client projects.

STEP 1 — VERIFY FIRST.

SCOPE
- Presets with caps: Buddy Pair 2, Circle 12, Study Squad 15, Dev Team 25, Client Project, Custom.
  Preset sets defaults (modules enabled, visibility profile), not separate code paths.
- Roles: owner, admin, member, guest (guest = limited read + assigned items). Permission matrix in
  shared/contracts and mirrored in RLS helper functions (is_space_member, has_space_role).
- Create/edit/archive/delete (aal2 for delete/transfer); invites (reuse P3.04); leave; remove member;
  transfer ownership.
- Visibility profile per member: what others see (focus status, room presence, task counts) — default
  minimal.
- Realtime channel space:<id> for membership/activity events (authorized).
- Space home: members, modules, recent activity; empty states per preset.

ACCEPTANCE: caps server-side; every permission cell tested in pgTAP; ownership transfer; guest limits;
visibility defaults minimal; removing a member revokes realtime access immediately.
```

---

## P3.08 — Sync Core

```text
MODULE: P3.08 — Sync Core (team data first)
GOAL: reliable offline-first sync for shared Space data.

STEP 1 — VERIFY FIRST: confirm ADR-005 decision; follow it (below assumes custom thin engine).

SCOPE
Client (src/main/cloud/sync)
- Outbox table: op_id (UUIDv7), entity, entity_uuid, space_id, field patch, base_version, created_at,
  attempts, status. Written in the same transaction as the local change.
- Cache tables for shared entities (separate from personal tables).
- Push loop: batch outbox → sync_push RPC → ack/reject per op; idempotent by op_id.
- Pull loop: sync_pull(space_id, since_seq) → apply changes in a transaction; store last_seq per Space.
- Realtime "space changed" hint triggers pull; polling fallback; exponential backoff with jitter;
  offline detection.
- Status chip: Synced / Syncing / Offline (n pending) / Needs attention; per-item error view.
Server
- change_log with per-Space change_seq assigned under a row lock on space_sync_state (no gaps for
  readers); RLS on RPCs (SECURITY DEFINER with explicit membership checks).
- Tombstones; retention; full resync path when since_seq too old.

ACCEPTANCE: offline edits on two clients converge; duplicate push idempotent; out-of-order delivery;
crash between local write and push keeps the op; removed member stops receiving changes; load test
10k ops; sync never touches local_only tables (registry test).
```

---

## P3.09 — Team tasks and board

```text
MODULE: P3.09 — Shared tasks, board and activity feed
GOAL: a simple, dependable shared task board per Space.

STEP 1 — VERIFY FIRST.

SCOPE
- Shared tasks: title, description, status column, assignees, due, priority, labels, checklist.
- Board (columns customizable per Space) + list view; drag + keyboard reorder using fractional
  sort_key strings (no renumbering storms).
- Conflict rules: field-level LWW by server order; description/long text conflict keeps both versions
  with a merge prompt; status/assignee changes shown in history.
- Soft delete with 30-day restore; owner/admin purge.
- Activity feed (space-scoped, paginated): created, moved, assigned, completed, commented-later.
- Permissions: guests only see assigned/visible items.

ACCEPTANCE: concurrent edits converge; text conflict keeps both; sort_key reorder across clients;
soft delete/restore; feed pagination; guest visibility RLS tests.
```

---

## P3.10 — Pull into my day, buddies, goals, check-ins, Focus Pact, cloud notifications — Release 2

```text
MODULE: P3.10 — Bridge shared work into the personal daily loop
GOAL: team work becomes part of "my day" without leaking personal data.

STEP 1 — VERIFY FIRST.

SCOPE
- "Pull into my day": add a shared task to today's Mission Board as a linked local plan item; status
  changes flow back only for the shared task fields.
- Buddies (Buddy Pair preset): shared goals, daily check-in (choose: planned / done / blocked + optional
  short note), gentle nudge (rate limited), no streak shame.
- Focus Pact: two or more members agree on a session time; both get reminders; outcome is self-reported.
- Cloud notifications: mentions/assignments/invites/check-ins → in-app (via NotificationService),
  respecting quiet hours and per-Space mute; email optional later (P3.14).

ACCEPTANCE: linked plan item round-trip; personal plan never synced; nudges rate limited; pact
reminders; notification preferences per Space.

GATE R2: Space of each preset; 3-client offline/online convergence; board conflicts; pull into my day;
buddy check-ins; RLS suite; Local Mode regression; realtime within plan limits under 25-member Space.
```

---

## P3.11 — Study Squad pack

```text
MODULE: P3.11 — Study Squad features
GOAL: make group study structured and encouraging for students.

STEP 1 — VERIFY FIRST.

SCOPE
- Syllabus plan: subjects → units → topics with target dates; members mark progress individually.
- Exam countdown with study plan suggestions (topics left vs days left; deterministic).
- Group study rooms (reuse Focus Rooms) scheduled from the plan.
- Cooperative challenges (team total focus minutes this week, all topics revised) — cooperative only,
  no individual leaderboards by default.
- Co-op Basecamp: shared decorations unlocked by squad milestones (reuses P1.5 catalogue).

ACCEPTANCE: plan CRUD with roles; countdown math tests; challenges sum only shared-consented metrics;
no per-person ranking shown unless Space owner enables and members opt in.
```

---

## P3.12 — Developer team pack

```text
MODULE: P3.12 — Dev Team features
GOAL: protect developers' deep work and reduce meetings.

STEP 1 — VERIFY FIRST.

SCOPE
- Heads-down status (auto from local focus session if the member allows) visible to the team.
- Team quiet hours: non-urgent team notifications held and delivered as a digest.
- Async daily digest: yesterday done / today planned / blockers (members choose what to post).
- Blocker flag on tasks with owner notification.
- Team workspace templates: share P2.2 workspace exports with absolute paths stripped; members map paths
  locally (device_path_map).
- GitHub linking (optional): connect repo; link PR/issue to task; read-only status via GitHub App or
  OAuth with minimal scopes; tokens server-side in Edge Function secrets or per-user encrypted.

ACCEPTANCE: heads-down only when member allows; quiet-hours digest; templates contain no absolute paths
(test); GitHub link status updates; token never in renderer.
```

---

## P3.13 — Freelancer pack

```text
MODULE: P3.13 — Client Project features for freelancers
GOAL: share progress with clients professionally without exposing private work data.

STEP 1 — VERIFY FIRST.

SCOPE
- Client Pulse: read-only share link for a Client Project — token stored as hash, expiry, optional
  passcode, revoke, view count; shows chosen milestones, task statuses, curated notes.
- Approvals: deliverable request → client approve/request changes via the link (rate limited).
- Curated hours: freelancer selects focus sessions to include; can edit labels/round; raw activity never
  shared.
- Invoice export: hours + rate → CSV/PDF (no payment processing).

ACCEPTANCE: link token hash only; expiry/revoke/passcode; link shows only curated data (test); approvals
recorded in audit; invoice totals.
```

---

## P3.14 — Web companion, PWA and email digests — Release 3

```text
MODULE: P3.14 — Web companion and digests
GOAL: check Spaces and join rooms from any device.

STEP 1 — VERIFY FIRST.

SCOPE
- Web app (same React components where practical) for: sign-in, Spaces, board, rooms, check-ins,
  notifications, account/security. No local tracking features on web.
- PWA installable; offline read cache for last-viewed Space; push notifications optional.
- Strict CSP, Supabase anon key only, RLS does all enforcement.
- Email digests (opt-in): daily/weekly Space summary; unsubscribe link; quiet hours respected.

ACCEPTANCE: parity checklist for listed features; Lighthouse PWA + a11y; RLS prevents cross-Space reads
from web; digest opt-in/unsubscribe.

GATE R3: each pack end-to-end; Client Pulse external view; web/PWA on Chrome and mobile Safari;
security review of share links; Local Mode regression.
```

---

## P3.15 — Personal multi-device sync

```text
MODULE: P3.15 — Personal sync across devices
GOAL: the same tasks, plans and workspaces on every PC — opt-in, private.

STEP 1 — VERIFY FIRST.

SCOPE
- Opt-in per category (tasks/projects, mission plans, workspaces, routines, settings). local_only data
  never syncs.
- Reuse Sync Core with a personal scope; hybrid logical clocks (HLC) for ordering personal edits.
- Device linking via signed-in account + confirmation on an existing device (code); device leases for
  single-writer resources (active focus session indicator).
- device_path_map: per-device paths for workspaces.
- Initial merge wizard when two devices already have data (preview duplicates, choose merge/keep).

ACCEPTANCE: two-device convergence; HLC ordering under clock skew; lease expiry; path mapping; merge
wizard never deletes without confirmation; opting out stops sync and keeps local data.
```

---

## P3.16 — Encryption, backup and sync health

```text
MODULE: P3.16 — E2EE for personal private tier, encrypted cloud backup, BYO storage, restore drills
GOAL: users can trust the cloud with their personal data.

STEP 1 — VERIFY FIRST.

SCOPE
- Data key per account; wrapped by device keys (safeStorage) and by a recovery key derived with Argon2id
  from a user-saved recovery phrase. Encrypt payloads with AES-256-GCM or XChaCha20-Poly1305 (libsodium).
- Server sees ciphertext + minimal metadata only for encrypted categories.
- Encrypted cloud backup (scheduled) + BYO storage target (local folder/OneDrive/Drive folder path).
- Sync health page: pending ops, last sync per device, errors, conflicts, storage used.
- Restore drill: guided restore to a staging profile with verification.
- Key loss warnings: clear explanation that lost recovery phrase = unrecoverable encrypted data.

ACCEPTANCE: crypto unit tests with known vectors; wrong key fails safely; recovery on a new device;
server rows contain no plaintext (DB check); restore drill passes.
```

---

## P3.17 — Entitlements and billing

```text
MODULE: P3.17 — Plans and billing (provider-agnostic)
GOAL: sustainable pricing that never punishes local users.

STEP 1 — VERIFY FIRST.

SCOPE
- Entitlements table + server checks (Edge Functions/RLS) for limits: Space count/size, room hours,
  storage, history retention, packs.
- Provider adapter interface (e.g., Stripe/Razorpay/Paddle) with webhooks verified by signature in Edge
  Functions; idempotent event processing.
- Plans: Free (Local Mode + basic cloud), Plus (personal sync + encryption), Team (Spaces beyond free
  caps); student discount flag.
- Downgrade: read-only over limits, never delete; local data never locked.
- Billing UI in desktop (opens system browser checkout) and web.

ACCEPTANCE: webhook signature + replay tests; entitlement checks server-side; downgrade keeps data
readable; Local Mode untouched by plan state.
```

---

## P3.18 — Signed installer, auto-update, rollback, crash reports — Release 4

```text
MODULE: P3.18 — Release infrastructure
GOAL: ship updates safely to many users.

STEP 1 — VERIFY FIRST.

SCOPE
- Code signing (Windows Authenticode, EV or Azure Trusted Signing); signed native monitor.
- electron-updater with staged rollout channels (beta/stable), signature verification, delta updates.
- Rollback: keep previous version; DB migrations forward-compatible for one version or guarded with
  pre-update backup.
- Crash reports: opt-in, symbolicated, redacted (no titles/text/tokens/paths); preview before send.
- Release checklist automation in CI.

ACCEPTANCE: update beta→stable on a VM; failed update rolls back; pre-update backup; crash report opt-in
and redaction tests; SmartScreen reputation plan documented.

GATE R4 (docs/phases/P3_R4_GATE.md): personal sync on 2 devices; encryption recovery on new device;
billing sandbox flows; update + rollback; full regression of P0–P3; external security review or
penetration test findings resolved (no critical/high).
```
