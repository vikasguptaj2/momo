# CaughtYouSlacking — Antigravity Master Build Prompt Pack

**Purpose:** Complete the existing CaughtYouSlacking application in place, in controlled stages, from P0 through P3, plus the product-readiness work needed for a dependable Windows release.

**Source reviewed:** `CaughtYouSlacking-P2-Implementation.zip` (project package version `0.3.0`, as declared in its `package.json`). This prompt pack is based on the source tree and its own `MASTER_ROADMAP.md`, `P0_IMPLEMENTATION.md`, P1 requirements/implementation notes, `P2_IMPLEMENTATION_STATUS.md`, `ARCHITECTURE.md`, `PRIVACY.md`, and `DELIVERY_NOTES.md`.

**Numbering note:** the supplied `MASTER_ROADMAP.md` numbers the seven P2 roadmap entries 19–25, while `P2_IMPLEMENTATION_STATUS.md` labels the same seven P2 modules 18–24. The prompts below use P2.18–P2.24, matching the P2 implementation-status document and the existing implementation breakdown. Antigravity must identify modules by their names and must not mass-rename database tables, IPC channels or stored identifiers to resolve this documentation inconsistency. It should document a canonical mapping in the roadmap during the audit.

---

# How to use this pack

1. Open the existing `caught-you-slacking` project folder in Antigravity. Do **not** create a new project and do not replace the supplied source tree.
2. Paste **Prompt 00** first. Let Antigravity inspect the whole repository and produce a verified baseline and dependency plan.
3. Then paste the module prompts **one at a time and in numerical order**. Do not ask Antigravity to execute the entire pack in one run. Each prompt should result in a focused, testable change set.
4. After each prompt, inspect the changed files, run the requested tests, review the result, and create a Git commit before proceeding.
5. If a prompt's feature is already fully implemented, Antigravity must prove that with code references and tests, mark it complete, and move to the next gap. It must not build a duplicate implementation just to satisfy the prompt.
6. For P3, first complete P0–P2 release gates. P3 introduces cloud identity, shared data, external services and commercial obligations; do not mix it into the local-first P0–P2 architecture prematurely.

## Status vocabulary Antigravity must use

- **Implemented and verified:** real code path, persistence, UI wiring, error handling and relevant tests exist and pass.
- **Implemented, runtime-unverified:** code exists but requires a Windows device, real browser, OAuth registration, network service or other external environment to verify.
- **Partial:** only some required behaviour is implemented, or a UI/service exists without the full end-to-end workflow.
- **Missing:** no working implementation exists.
- **Blocked by external setup:** code is present but cannot operate until a user-owned credential, provider registration, certificate, store account or service is configured.

Never describe a screen, placeholder, mock response, type definition or database table as a completed feature on its own.

---

# Global product and engineering contract

**Paste this contract before every implementation prompt if Antigravity does not retain project instructions.** Every module prompt below also assumes it.

```text
You are extending the existing CaughtYouSlacking repository in place. This is not a greenfield rewrite.

PRODUCT IDENTITY
CaughtYouSlacking is a Windows-first personal productivity and digital accountability companion. Scout is a supportive companion, not a supervisor, surveillance agent, therapist or judge. It helps users translate intentions into tasks, focus sessions, recovery actions and meaningful reflection.

PRESERVE THE ACTUAL STACK
- Electron desktop application.
- electron-vite build pipeline.
- React + TypeScript renderer.
- Electron main process owns privileged operations and business services.
- A narrow typed contextBridge/preload API is the only renderer-to-main boundary.
- SQLite via better-sqlite3 and the existing Drizzle schema/storage approach.
- Existing C#/.NET Windows foreground-process and idle-time monitor.
- Existing Chrome/Edge Manifest V3 browser extension and loopback bridge.
- Existing P0/P1/P2 pages, services, Scout artwork, local data and user workflows.
- Follow the current project conventions and existing modules before introducing a new abstraction.

DO NOT REBUILD OR BREAK
- Do not replace Electron with another framework.
- Do not replace SQLite or migrate to a cloud database for P0–P2.
- Do not rewrite all pages, CSS, navigation, schema or services just because a different architecture is preferred.
- Do not remove existing routes, features, settings, user data, migrations, Scout assets or existing working behaviour.
- Do not reset, drop, recreate or destructively reseed the user's database.
- Do not make a duplicate feature when an existing service already owns that capability.

PRIVACY AND TRUST RULES
- Activity tracking is disabled by default and requires explicit user opt-in.
- Window-title capture is a separate opt-in and remains off by default.
- Never collect keystrokes, screenshots, clipboard contents, camera/microphone data or full browser URL/page content.
- Browser awareness is domain-only and separately opt-in. Do not turn it into browsing-history capture.
- No cloud upload in P0–P2. Do not introduce AI/LLM/model inference in P0–P2. Scout dialogue and personality remain deterministic and locally authored.
- Never infer mood, attention, mental state, work quality or productivity from application activity. Mood is self-reported. App time is observed foreground time, not proof of attention or output.
- Do not punish missed days, inactivity or breaks. Do not reduce Scout's affection or progress for missed sessions.
- Sharing in P3 must be granular, opt-in, revocable and off by default.
- Do not silently enable startup, background monitoring, strict blocking, cloud sync, telemetry or notifications. Explain each and require consent.

ENGINEERING RULES
- Read the existing code before changing it. Reuse current services, types, validators, IPC patterns, database helpers, components and styles.
- Business logic and privileged operations belong in the Electron main process or an appropriate existing service, not React components.
- Keep renderer code free of direct SQLite, Node.js, filesystem, process, shell or arbitrary IPC access.
- Expose only narrow, typed, explicit IPC methods through contextBridge. Validate every input at the IPC boundary (use the project's existing Zod validation approach). Do not expose ipcRenderer itself.
- Use shell:false for process launches. Validate executable paths, arguments, working directories and file imports. Never execute user text as shell commands.
- Use parameterized SQL. Use transactions for multi-table operations. Add indexes and constraints where justified.
- Add forward-only, additive, idempotent database migrations. Preserve existing rows and old database compatibility. Test migrations from the supplied schema, not only a fresh database.
- Handle app restart, crash, sleep/resume, daylight-saving changes, timezones, duplicate scheduler ticks, clock changes, partial failures and network outages where relevant.
- Make operations idempotent when retries or duplicate events are possible. Do not create duplicate reminders, runs, calendar events, achievements or charges.
- UI controls must perform real actions. No dead buttons, fake data, placeholder success messages, hard-coded demo metrics or hidden TODOs presented as finished features.
- Add useful loading, empty, validation, permission-denied, offline, error, success and destructive-confirmation states.
- Keep destructive actions reversible where practical and require explicit confirmation where not.
- Add unit, integration and UI-level tests for meaningful behaviour. Include migration, permission, privacy, failure and regression tests.
- Update the relevant docs, feature status, module registry, setup instructions and release notes.
- Do not claim a test, build, Windows runtime check, OAuth flow, browser enforcement or installer succeeds unless you actually ran it and saw it pass. List all skipped checks and why.

DEFINITION OF DONE
A feature is complete only when its data model/migration, validated service logic, IPC/preload contract, renderer UI, permissions/privacy behaviour, error handling, tests, documentation and acceptance criteria are all connected. A button or database table alone is not completion.

WORK METHOD
1. Inspect current implementation and identify exact gaps.
2. Write a short implementation plan and list files likely to change.
3. Implement the smallest coherent vertical slice.
4. Add/update migration, types, validation, service, IPC, preload, UI and tests as required.
5. Run npm run typecheck, npm test, npm run test:p2 where relevant, npm run build, and Windows/native checks when available.
6. Fix regressions introduced by your change.
7. Report changed files, implemented behaviour, tests actually run, test results, known limitations and next dependency.
8. Do not start the next module until this one is accepted.
```

---

# Prompt 00 — Repository audit, baseline and completion plan

**Use this first. Do not implement product features yet.**

```text
Perform a deep, read-only audit of the existing CaughtYouSlacking repository before changing any code.

Inspect the complete source tree, not only README files. Read at least:
- package.json and all build/configuration files;
- docs/MASTER_ROADMAP.md, docs/P0_IMPLEMENTATION.md, docs/FEATURES.md, docs/REQUIREMENTS.md;
- docs/modules/P1/REQUIREMENTS.md and IMPLEMENTATION.md;
- docs/P2_IMPLEMENTATION_STATUS.md, docs/ARCHITECTURE.md, docs/DATABASE.md, docs/PRIVACY.md, docs/TESTING.md and docs/MODULE_REGISTRY.md;
- src/main/index.ts, src/main/ipc.ts, src/preload/index.ts, src/shared/types.ts and validation.ts;
- database schema, storage and every migration;
- all main-process services and tests;
- renderer App.tsx, P0Pages.tsx, P1Page.tsx, P2Page.tsx, WorkspacePage.tsx, companion components and styles;
- native/WindowsMonitor.csproj and Program.cs;
- browser-extension manifest, background, popup and options files;
- installer, setup and resource configuration.

Create a traceable feature matrix covering every module P0 foundation through P0 reports/privacy, P1.12–P1.18, the seven P2 modules (routine automation, workspaces, browser awareness, calendar, focus protection, analytics/export and customization; note the numbering mismatch above), and P3.26–P3.31 in the repository's roadmap. For every individual feature, record:
1. status using the required status vocabulary;
2. exact code references (file and symbol/function/component/table/IPC channel);
3. whether it is wired end-to-end (schema -> service -> IPC -> preload -> renderer -> test);
4. privacy and permission implications;
5. tests that exist and whether they were run;
6. remaining implementation and external dependencies.

Important baseline from this supplied P2 package: it already contains P0 core modules, partial P1 companion modules, and partial P2 modules. Do not assume every roadmap item is missing. In particular, inspect the existing P0, P1 and P2 code before recommending a replacement. The P2 status document explicitly lists unfinished areas including conditional/event-trigger automations, richer routine execution, app dependency and OS workspace restore, browser offline queue, calendar task/free-busy integration, strong application protection, deeper analytics and customization. Verify these against code rather than copying the document blindly.

Run the checks that are currently possible without destructive setup. If dependencies are absent, do not edit lockfiles or alter package versions merely to force installation. Record the exact command and error. Do not pretend Windows-only checks can be validated on a non-Windows host.

Deliver:
A. architecture map and current execution/data flows;
B. feature-by-feature P0/P1/P2/P3 matrix;
C. current build/test baseline;
D. migration and data-loss risks;
E. security/privacy risk list;
F. external setup list (Google/Microsoft OAuth, Chrome/Edge extension installation, Windows .NET publish, code signing, future P3 backend/payment providers);
G. dependency-ordered implementation backlog, showing which prompts should run first;
H. a list of features that are already complete and must not be rebuilt.

Do not change source files in this task. Save the audit as docs/IMPLEMENTATION_AUDIT.md and update nothing else. At the end, provide a concise summary and wait for the next module prompt.
```

---

# P0 — Complete the core daily work loop

P0 is the product foundation. The supplied project already has most P0 concepts and implementation paths. These prompts mean **verify, close gaps and harden**, not rebuild everything.

## Prompt P0.0 — Foundation, lifecycle, database and Windows reliability

```text
Complete and harden P0.0 Foundation and Reliability in the existing application.

First compare the implementation with docs/P0_IMPLEMENTATION.md and the audit in docs/IMPLEMENTATION_AUDIT.md. Preserve existing working features. Focus on the reliability and acceptance gaps rather than replacing the architecture.

Required behaviour:
- A clean install starts with tracking OFF, window-title capture OFF, browser tracking OFF, no cloud connection, no background startup, and conservative notification defaults.
- Electron main, renderer, floating Scout window, system tray and native monitor have explicit lifecycle handling. Handle second-instance behaviour, app quit, window close/minimize, renderer reload/crash, monitor process exit/restart and Windows sleep/resume.
- Focus sessions and breaks recover safely after restart. An interrupted focus session should recover paused, not silently continue. An interrupted break should recover paused. Never fabricate elapsed time while the machine/app was off.
- Native monitor messages are schema-validated, bounded and safely handled. Detect missing executable, process crash, malformed output, duplicate process and unsupported platform. Show a useful diagnostics state instead of failing silently.
- Use restrictive BrowserWindow settings: contextIsolation on, nodeIntegration off, sandbox where compatible, safe navigation/window-open handling, strict content security policy, no remote module or arbitrary renderer access.
- Every privileged IPC handler validates its payload and returns typed, sanitized results. Reject unexpected channels, malformed values, oversized strings/arrays and invalid file paths.
- SQLite initialization and migration are idempotent, transactional where possible, versioned and preserve existing data. Add migration tests from an existing P0/P1/P2 database snapshot. Do not rely only on CREATE TABLE IF NOT EXISTS if a column or index change is required.
- Protect against duplicate timer intervals, leaked listeners, multiple monitor processes, overlapping writes and unhandled promise rejections.
- Ensure app data paths and backup paths are correct in development and packaged builds.
- Record diagnostics locally without collecting private window titles unless the separate option is enabled. Provide a clear way to copy a sanitized diagnostic report.

Add a first-run readiness check for Windows version, native monitor availability, database initialization and extension/calendar setup status. It must not block normal task/focus use when optional integrations are unavailable.

Acceptance tests:
- Existing user database upgrades without data loss.
- Repeated launches do not duplicate monitor, scheduler or event listeners.
- Close/reopen and simulated monitor crash restore a safe state.
- Tracking remains off until explicit opt-in after a fresh install.
- Renderer cannot access Node or SQLite directly.
- Invalid IPC requests are rejected.
- npm run typecheck, npm test, npm run build and Windows native publish are run when environment permits. Document every unavailable test.

Update architecture, migration and build validation docs. Do not add cloud services, AI, telemetry or new product scope in this task.
```

## Prompt P0.1 — Profile, work preferences and operating schedule

```text
Complete P0.1 Profile and Preferences using the existing user_profile/settings services and UI.

The profile should support:
- preferred display name;
- audience/work style: student, developer, freelancer, writer/designer or custom;
- current personal goal and optional short-term objective;
- working days (individual weekdays);
- work start/end times;
- preferred break window start/end times;
- quiet hours start/end times;
- IANA timezone;
- Scout communication style (supportive, concise, playful or other already-supported options);
- Scout interaction frequency (minimal, balanced, frequent);
- optional default focus/break durations and preferred work rhythm.

Behaviour:
- Validate time ranges, overnight quiet hours, empty workdays, invalid timezones and contradictory schedules.
- Make all schedule calculations timezone-aware and DST-safe. Store unambiguous instants for events and preserve the user's selected IANA timezone for recurrence interpretation.
- Quiet hours are authoritative for Scout prompts and non-critical notifications. They must not prevent the user from manually opening Scout or starting work.
- Users can skip onboarding and edit preferences later.
- Provide a clear preview of what preferences affect.
- Avoid asking for unnecessary personal information. Do not request health, diagnosis or sensitive demographic details.
- Ensure preferences persist and are read on app startup by relevant services, not only displayed in the settings page.

Acceptance: create/edit/delete/reset profile defaults; persistence after restart; timezone/DST tests; quiet-hour boundary tests; preference gates tested in companion and notification services. Reuse existing tables where possible and add an additive migration only when needed.
```

## Prompt P0.2 — Projects, tasks, subtasks and task history

```text
Complete P0.2 Projects and Tasks without replacing the existing productivity service or task UI.

Projects:
- create, edit, archive, restore, delete with safe dependency handling;
- name, description, color, status and created/updated timestamps;
- prevent accidental deletion of projects containing tasks; offer archive or explicit reassignment first;
- archived projects remain in history and can be restored.

Tasks:
- title and bounded description;
- project association or unassigned state;
- statuses: todo, in progress, completed, cancelled and any existing supported status;
- priority: low, medium, high and optional urgent only if consistently supported;
- due date/time, estimate in minutes, ordering and created/updated/completed timestamps;
- edit, complete, reopen, archive/delete with confirmation;
- one-level subtasks only. Prevent subtasks of subtasks and validate parent/project association;
- task activity/history showing status, due-date, estimate and project changes;
- filters for project, status, priority, due date and archived state; search by title/description;
- sort by manual order, priority, due date and recently updated.

Behaviour:
- Focus completion does not automatically complete a task. Only an explicit user task completion or the accepted reflection workflow may do so.
- Deleting a task must not corrupt focus history; historical sessions retain a task-title snapshot even if the task is deleted.
- Prevent duplicate/invalid task relationships and validate estimate and date ranges.
- Keep the UI usable for a large task list; add pagination/virtualization only if needed by actual scale.

Acceptance: CRUD, archive/restore, project association, one-level subtasks, search/filter/sort, task history, deletion safety, migration compatibility and tests. Do not create placeholder controls.
```

## Prompt P0.3 — Daily mission board and planning

```text
Complete P0.3 Daily Mission Board using the existing daily_plan_items and task services.

Required capabilities:
- one primary mission per local calendar day;
- additional selected missions/tasks;
- a maximum of 30 selected task items per day;
- clear ordering and drag/reorder or equivalent accessible move controls;
- add/remove an existing task without duplicating it;
- create a task from the mission board;
- show status, project, priority, due date and estimated effort;
- carry unfinished missions forward to another date with duplicate prevention;
- keep completed missions visible in that day's history;
- show today's plan progress without equating completion count with personal worth or quality;
- allow the user to re-plan, remove or change the primary mission at any time.

Rules:
- use the user's configured timezone for the day boundary;
- carry-forward should never silently change the original task due date;
- one task can only appear once per day, regardless of primary/additional designation;
- deleting a task must leave a safe historical record or remove the plan link according to a documented policy;
- empty plans should provide a useful first action, not fake sample tasks.

Acceptance: 30-item limit, exactly one primary mission, reordering, carry-forward without duplicates, completed-day history, timezone boundary tests, task deletion cases and persistence.
```

## Prompt P0.4 — Core workspaces and P0 routines

```text
Complete P0.4 Workspaces and Routines using the existing WorkspaceService, RoutineService, WorkspacePage and workspace tables.

Workspace presets:
- provide editable starter presets for Coding, Study, Writing, Design, Deep Work, Freelance and Custom;
- each preset may include project directory, primary application, optional terminal, documentation HTTPS URLs, launch arguments, working directory and app classification overrides;
- allow create, edit, duplicate, rename, archive/delete and reset-to-template without overwriting user customizations;
- validate executable and directory paths and surface missing optional tools;
- show a launch preview with every requested application/action and individual validation status;
- require explicit confirmation before launching applications;
- launch safely with shell:false and record each result;
- apply workspace app rules only while the matching workspace run is active;
- preserve a configuration snapshot for historical runs and link runs to focus sessions.

P0 routines:
- built-in and user-created routines with named ordered steps;
- supported steps should reuse existing focus, break, workspace and notification actions;
- start, advance, pause/cancel where supported, complete and view run history;
- do not mark a focus or break step complete while its linked session remains active;
- validate and persist the current step so app restart does not corrupt the run.

Do not implement the advanced P2 scheduler in this prompt. This is the P0 manually started workspace/routine workflow.

Acceptance: custom workspace CRUD, template independence, preview/confirm, missing-path behaviour, safe launch, per-workspace rules, routine run lifecycle, run history and restart recovery.
```

## Prompt P0.5 — Focus engine, timed sessions and breaks

```text
Complete P0.5 Focus and Break Engine using the existing focus and breaks services.

Focus lifecycle:
- choose/link a task or create an unlinked focus session;
- choose a planned duration within the supported validated range;
- start, pause, resume, complete or end early;
- track planned duration separately from accumulated active seconds;
- support extension within validated limits;
- timer expiry sends a prompt/notification but does not silently mark the task or session complete;
- persist timer state and checkpoint accumulated time safely;
- on app restart, restore interrupted sessions paused;
- prevent concurrent active focus sessions unless the product explicitly supports a documented multi-session mode (default: one active session).

Break lifecycle:
- short/long or user-configured break type and duration;
- start, pause, resume, complete and cancel;
- starting a timed break pauses the active focus session and links the break to it;
- an active break must be completed/cancelled before ending the linked focus session;
- interrupted break restores paused after restart;
- track planned and accumulated break time separately;
- show a brief optional break reflection/outcome.

Reliability:
- use monotonic elapsed-time logic during a running process where possible and safe persisted checkpoints across restart;
- handle system sleep/resume and wall-clock changes without adding fictitious work time;
- make timer callbacks idempotent;
- prevent duplicate notifications and duplicate session completion;
- keep manual controls available regardless of Scout state.

Acceptance: all lifecycle transitions, break/focus interactions, timer extension, restart recovery, duplicate tick, system sleep and task-linking rules covered by tests.
```

## Prompt P0.6 — Activity awareness and app classification

```text
Complete P0.6 Activity Awareness while preserving the user's privacy model and current .NET WindowsMonitor helper.

Windows monitor:
- sample foreground process identity and idle duration at the existing bounded cadence;
- communicate through the current newline-delimited JSON protocol;
- validate sample shape, process names, timestamps and bounds before use;
- expose monitor health/last sample/error state;
- handle helper startup failure, crash, restart and application shutdown cleanly.

Activity service:
- tracking begins only after explicit opt-in;
- window-title capture is a separate opt-in, off by default;
- segment activity by foreground application and correct focus/workspace context;
- split or exclude idle time using the configured idle threshold;
- handle unknown apps as unclassified rather than guessing;
- support productive, distracting and unclassified categories;
- allow user-defined global app rules and workspace-scoped overrides;
- close intervals when process, focus session, workspace context or tracking consent changes;
- avoid double-counting simultaneous foreground segments;
- show a visible tracking indicator and immediate pause/stop control.

Never collect keystrokes, screenshots, clipboard, browser page contents or full URLs. Do not infer that a foreground app means the user was attentive. Do not classify an application as distracting solely because of its name without a transparent rule or user decision.

Acceptance: tracking off by default; pause stops new sampling and safely closes the active interval; title capture separately gated; idle exclusion; context changes; unknown app; corrupt monitor messages; monitor crash; duplicate samples and category override tests.
```

## Prompt P0.7 — Recovery and gentle accountability

```text
Complete P0.7 Recovery and Accountability using the current distraction engine and RecoveryService.

Trigger rules:
- evaluate possible distraction only when tracking is enabled and a focus session is actively running;
- use the user's configured category, sustained-duration threshold, idle threshold and notification cooldown;
- do not trigger when idle, in quiet hours if the user has disabled such prompts, when snoozed, or when the app is unclassified;
- never repeatedly prompt for one continuous distraction beyond the cooldown policy;
- avoid notifications for intentionally allowed apps.

Recovery actions:
- restart focus (clearly explain whether this resumes or starts a new session);
- take a timed break;
- replan/change task;
- mark the current app as intentional/allowed for the current app session;
- snooze reminders for the configured duration (existing ten-minute behaviour may remain as a default);
- dismiss without penalty.

Record event/action/outcome with timestamp and related focus session. A recorded action must have a real effect. Provide a recovery history/summary. Scout language should be neutral and supportive, never shaming or coercive.

Acceptance: threshold, cooldown, idle, quiet hours, intentional suppression, snooze expiry, dismissal and history tests. Ensure events are not double-counted and no prompt is shown after tracking is stopped.
```

## Prompt P0.8 — Deterministic Scout companion and quick actions

```text
Complete P0.8 Deterministic Scout using the existing companion service, floating BrowserWindow, Scout artwork and companion renderer.

Scout should have authored, deterministic responses and expression/state selection for:
- welcome and welcome-back;
- planning and mission selection;
- focus started/paused/completed;
- sustained possible distraction and recovery;
- break started/completed;
- task completed;
- daily wrap-up and positive milestone events;
- quiet hours and user-selected low-interaction mode.

Required UX:
- floating companion can be shown/hidden, moved and disabled from settings;
- main dashboard interaction and floating companion remain synchronized;
- quick actions navigate to Missions, Workspace, Focus, Break, Journal/Review when those modules exist;
- interaction flows support choices/branches, not only random one-line messages;
- expressive states use existing Scout assets and have graceful fallbacks if an asset is missing;
- user controls interaction frequency and can dismiss/mute Scout at any time;
- Scout never interrupts a focus session with unnecessary conversation;
- celebration cannot end a task/session automatically;
- no affection penalty for missed days, no guilt/shame, no manipulative streak pressure.

Do not introduce LLMs, remote dialogue APIs, inferred emotions or generated user profiles. Personality and progression must remain deterministic and transparent.

Acceptance: interaction branches, expression/event mapping, quiet/work-hour gates, frequency settings, companion window recovery, visibility and dismissal tests.
```

## Prompt P0.9 — Mood, energy and session reflection

```text
Complete P0.9 Mood and Energy Check-ins using the existing mood_checkins and session_reflections capabilities.

Check-in fields:
- self-reported mood using neutral language;
- energy level and motivation level using clearly labelled scales;
- preferred support style (encouragement, quiet, practical next step, break reminder);
- optional note;
- timestamp and optional link to a daily plan/session.

Reflection fields:
- outcome of the focus session (completed intended work, partial progress, changed plan, interrupted, other);
- optional short note;
- optional next action;
- explicit user action to mark a linked task complete.

Rules:
- these are self-reported entries only; never infer them from application activity or behaviour;
- do not diagnose or offer medical conclusions;
- make entries editable/deletable through data controls;
- do not force a check-in after every session;
- do not automatically mark the task complete when a timer expires.

Acceptance: validation, persistence, history, edit/delete, optional use, task-completion rule and privacy copy tests.
```

## Prompt P0.10 — Reports, local export and privacy controls

```text
Complete P0.10 Reports and Privacy using existing local report/export/history services.

Daily report should distinguish:
- observed active application time;
- idle time excluded from totals;
- productive/distracting/unclassified app time;
- focus session planned vs accumulated time;
- sessions started/completed/ended early;
- daily missions selected/completed/carry-forward;
- breaks planned/actual/completed;
- distraction reminders and recovery actions;
- self-reported reflections/check-ins where the user chooses to include them.

Requirements:
- date selection uses local timezone and handles day boundaries correctly;
- empty data is shown as no recorded data/zero, not interpreted as failure or inactivity;
- label all observed activity as application foreground time, not attention, effort, productivity proof or work output;
- provide local data export with schema/version metadata and clear list of included/excluded data;
- support history deletion with clear categories and consequences;
- block deletion while a session/break or restore operation is active if that would corrupt data;
- preserve profile, task definitions, workspace definitions and app rules unless the user explicitly chooses to delete them;
- show tracking consent and window-title consent separately;
- never export OAuth secrets, browser pairing tokens or other credentials.

Acceptance: report calculations from persisted data, timezone/day-boundary tests, export validity, deletion scope tests, active-session guard and privacy-language review.
```

## Prompt P0.11 — First-run onboarding, permissions and empty states (recommended addition)

```text
Add a polished, skippable first-run onboarding flow that explains the product and helps the user reach the first successful focus session without enabling tracking by default.

Flow:
1. Explain CaughtYouSlacking and Scout in plain language.
2. Let the user select a display name and optional audience profile.
3. Set a goal or skip.
4. Create/select a first task.
5. Offer a starter workspace, but allow skip.
6. Explain exactly what app activity tracking collects, what it does not collect, and why it is optional. Provide separate explicit choices for activity tracking and window-title capture; both default off.
7. Explain browser extension and calendar integrations as optional future setup, never mandatory.
8. Start the first focus session or go to the dashboard.

Also add coherent empty states for no project, no task, no mission, no workspace, no focus history, no calendar connection, no browser extension, no journal and no report data.

Requirements:
- onboarding progress persists so it can resume after restart;
- skip and back controls work;
- no permission is silently granted;
- all settings can be changed later;
- avoid dark patterns or repeated permission nagging;
- first-run demo content must be clearly marked and removable, not mixed with real user analytics.

Acceptance: clean install, skipped onboarding, interrupted onboarding, permission toggles, first task/focus completion, and empty-state navigation tests.
```

---

# P1 — Scout relationship, memory and companion progression

P1 builds on the deterministic companion. Keep all user memory local and explicitly user-authored/approved.

## Prompt P1.12 — Personality and relationship progression

```text
Complete P1.12 Personality and Relationship Engine using the existing P1Service and companion event pipeline.

Current foundations include personality choices (supportive, curious, playful, cheeky), interaction-frequency preferences and deterministic message adaptation. Do not duplicate these. Complete the relationship/milestone progression and history.

Requirements:
- define Scout's stable identity, tone boundaries and authored response catalogue;
- personality is a response-style modifier, not an intelligence or inference layer;
- relationship milestones are earned from meaningful user-chosen actions such as completed focus sessions, task milestones, rituals or weekly reflections;
- store milestone code, earned timestamp, trigger event and description;
- allow the user to review relationship history and achievements;
- prevent duplicate milestone grants through unique event/milestone keys and transactional updates;
- allow the user to disable progression/rewards while retaining basic Scout interactions;
- missed days, streak breaks, breaks, rest, pauses or low activity must never reduce affection, relationship level or previously earned rewards;
- never reward raw screen time alone;
- quiet hours, work hours, frequency and mute settings remain authoritative.

Add deterministic progression tests and ensure the renderer reflects persisted state rather than a hard-coded level.
```

## Prompt P1.13 — Local memory, journal and personal notes

```text
Complete P1.13 Local Memory and Journal using the existing journal/memory tables and P1 IPC APIs.

The journal should support:
- entry kinds: memory, note, reflection and achievement (use the repository's validated enum or extend it safely);
- title and bounded body;
- created/updated timestamps;
- pin/unpin;
- edit and delete;
- tags or lightweight categories;
- search by title/body and filters by entry kind, tag and date range;
- sort by newest, oldest and pinned;
- pagination or incremental loading beyond the current 100-entry view;
- a detail view and a useful empty state;
- optional links to a task, session, ritual or milestone without making the journal unusable when the linked record is deleted.

User-approved memory:
- Scout may use only content explicitly saved/approved by the user as memory;
- ordinary notes/reflections must not silently become profile facts;
- show exactly what Scout can refer to and provide edit/delete/disable controls;
- never infer personality, health, relationships, beliefs or private facts from app activity.

Acceptance: edit/search/filter/pin/delete, validation bounds, persistence, linked-record deletion, privacy consent, pagination and injection/escaping tests.
```

## Prompt P1.14 — Daily rituals and ritual scheduling

```text
Complete P1.14 Daily Rituals using the existing seeded rituals and completion flow.

Ritual types may include:
- morning intention / choose today's main mission;
- start-work check-in;
- break reset;
- end-of-day reflection;
- optional custom ritual.

Capabilities:
- create, edit, reorder, enable/disable, duplicate and delete custom rituals;
- define steps/checklist prompts;
- choose schedule/time and days of week;
- snooze or skip without penalty;
- quiet-hour-aware reminders and notification frequency;
- mark complete explicitly and store completion timestamp and optional note;
- create a journal achievement only after a real completion;
- show completion history and weekly summary;
- avoid duplicate completion for the same scheduled occurrence;
- handle timezone, DST and missed schedules according to a clear skip/catch-up policy.

Rituals are optional tools, not compulsory streaks. Disabled rituals cannot be completed through stale UI or direct IPC. Test scheduler, recurrence, quiet hours and idempotency.
```

## Prompt P1.15 — Companion animation, gestures, sounds and optional voice

```text
Complete P1.15 Companion Interaction and Animation using the existing Scout artwork, companion window and settings.

Implement:
- a clear animation/state map for idle, focused, curious, happy, concerned, resting, encouraging and celebration;
- user-initiated petting/tap/click interactions and a small set of non-intrusive gestures;
- transitions that respect reduced-motion and low-power settings;
- configurable idle animation and expression preferences;
- optional sound effects with master volume and per-category toggles;
- optional voice lines only if a local or explicitly consented speech implementation is available;
- separate voice preference from voice capability so the UI never suggests voice works when no engine exists;
- graceful static-image fallback when animation/media is unavailable;
- accessible labels and keyboard alternatives for every interactive gesture.

Do not call remote speech services by default, do not activate the microphone, and do not record user speech. Do not autoplay startling or frequent sounds. Honour mute, quiet hours and OS accessibility settings.

Acceptance: animation-to-event tests, reduced-motion tests, mute and volume, asset fallback, keyboard accessibility, and truthful voice capability UI.
```

## Prompt P1.16 — Adventure, Basecamp, collections and earned unlocks

```text
Complete P1.16 Scout Adventure and Basecamp as a lightweight optional progression layer, not a time-wasting game.

Current foundations include local equipment selection and seeded environments/accessories. Complete the progression model:
- Basecamp home with Scout's current environment and equipped accessories;
- selectable locations/expeditions with authored descriptions and visual assets;
- collections for earned decorations, accessories and memories;
- reward/unlock definitions with deterministic eligibility conditions;
- unlocks tied to meaningful actions such as task completion, focus-session reflection, ritual completion or weekly review—not raw application time;
- preview locked content and explain its unlock condition;
- equip/unequip and restore defaults;
- persist ownership and equipped selections locally;
- add a progression history and avoid duplicate rewards;
- keep rewards cosmetic/supportive and never gate core productivity capabilities.

Do not add loot boxes, gambling mechanics, pay-to-win, scarcity manipulation or punishment for missed days. Use existing Scout art where possible; do not fabricate asset paths. If new art is necessary, use a clearly documented placeholder asset request and keep functional fallback UI.

Acceptance: unlock conditions, no duplicate grants, ownership/equipped persistence, reset behaviour and privacy-safe reward logic.
```

## Prompt P1.17 — Weekly review and next-week planning

```text
Complete P1.17 Weekly Review using local P0/P1 data only.

Review should cover the trailing seven local calendar days and clearly state its date range:
- planned vs completed missions;
- completed/paused/ended focus sessions and actual accumulated focus time;
- task/project progress;
- breaks and recovery returns;
- rituals completed/skipped (without moral scoring);
- user-authored journal/reflection highlights only when selected;
- mood/energy trends only from explicit check-ins and only when the user chooses to include them;
- optional comparison with the previous week, with adequate-data warnings.

Planning:
- invite the user to choose one or more priorities for next week;
- identify unfinished commitments as suggestions, not automatically carried over;
- let the user select tasks to carry forward and set new due dates explicitly;
- save a weekly review entry and next-week plan locally;
- allow edit/delete and export through existing data controls.

Do not label a week as good/bad, do not infer emotions, and do not present measured foreground time as work output. Empty data should be described neutrally. Test week boundaries, timezone/DST and optional data inclusion.
```

## Prompt P1.18 — App-wide accessibility and personalization

```text
Complete P1.18 Accessibility and Personalization across the entire app, not only the settings form.

Implement and verify:
- full keyboard navigation and visible focus indicators;
- semantic heading hierarchy, accessible names and labels;
- screen-reader announcements for timer/session changes, validation errors and status updates without excessive chatter;
- reduced-motion applied to every page, Scout window, transition and animation;
- high-contrast theme with adequate contrast in all states;
- text scaling across all pages, dialogs, tables, controls and companion surfaces without clipping;
- theme contrast and focus-state checks;
- non-colour indicators for statuses and charts;
- configurable notification/sound preferences;
- predictable keyboard shortcuts with discoverable help and no conflict with text entry;
- correct focus trapping/restoration in modal dialogs;
- accessible alternative to drag-and-drop sorting and Scout gestures.

Use automated accessibility checks where practical and manually inspect the main workflows. Add tests for saved settings and verify they actually affect all relevant components. Do not claim accessibility is complete because a preference can be saved.
```

---

# P2 — Advanced productivity and integrations

P2 extends the local-first productivity engine. Complete each module through an end-to-end path. Do not move cloud sync, shared presence or billing into P2.

## Prompt P2.18 — Advanced routine automation

```text
Complete P2.19 Advanced Routine Automation on top of the existing routines service and P2 scheduler. Do not create a second scheduler or routine database without proving the existing one cannot be extended.

Scheduling:
- one-time, daily, weekdays, selected weekdays, weekly, interval and (where practical) monthly recurrence;
- local timezone and daylight-saving-safe schedule interpretation;
- next-run preview, last-run, next-run, enabled/disabled and missed-run policy;
- pause, resume, edit, duplicate and cancel;
- safe behaviour when the machine is asleep, off or the application has been quit.

Triggers:
- time-based trigger;
- workspace started/ended;
- focus session started/paused/completed;
- task created/completed/due (only where supported by real events);
- explicit user action.

Workflow engine:
- multi-step routines with ordered actions;
- action types reuse notification, focus, break, existing workspace launch, task selection/creation where safe, and user-approved app actions;
- conditional steps with a constrained condition builder (not arbitrary JavaScript or shell commands);
- supported conditions: time/day, selected task state, active workspace, focus state and user-defined safe boolean rules;
- each step has validation, permission requirements, timeout and result;
- retry with configurable limit/backoff for retryable failures only;
- pause/resume at step boundaries, cancellation and failure recovery;
- execution timeline with step-by-step details and safe error messages.

Reliability:
- use a durable job/step claim model with unique execution keys and transactional claiming;
- duplicate ticks/restarts must not execute the same action twice;
- define what happens after sleep, shutdown or missed runs (skip, run once on next start, or bounded catch-up); user controls the policy;
- do not claim a job runs while the application is fully quit unless a real, consented Windows background/start-at-login mechanism has been implemented and tested;
- if a background scheduler is proposed, create an architecture decision record first, explain permissions, visibility, uninstall and battery impact, and obtain product approval before adding a Windows service or startup task;
- non-notification actions require explicit permission at setup and re-check authorization at execution;
- never run arbitrary commands or silently open apps.

Acceptance: recurrence/DST, trigger delivery, conditional evaluation, idempotency, retries, pause/resume, cancellation, permission revocation, app restart, machine sleep and failure recovery tests.
```

## Prompt P2.19 — Advanced workspace automation and restoration

```text
Complete P2.20 Advanced Workspace Automation using the existing WorkspaceService, workspace_presets, workspace_runs and P2 application-group support.

Workspace profiles:
- multiple named profiles per user/project;
- built-in and custom templates;
- clone/duplicate, import/export with schema version and validation;
- app groups with executable path, arguments, working directory, launch order, delay, optional/required flag and health-check method;
- terminal profiles and multiple terminal choices;
- project directory and environment variables only when stored/handled safely;
- browser shortcuts, domain shortcuts and documentation links;
- workspace-specific app rules, focus settings, routines and website rules.

Launch orchestration:
- preflight executable/file/directory existence and permissions;
- detect missing dependencies and display a dependency report;
- explicit launch preview and confirmation;
- execute ordered launches with bounded timeout and per-app result;
- provide cancellation and partial failure handling;
- do not launch shell snippets or use shell:true;
- capture a run snapshot of the workspace configuration and app launch results.

State restoration:
- investigate realistic Windows APIs for enumerating owned windows/processes and restoring user-selected apps;
- snapshot only app/process/window metadata needed for restoration, never window content or screenshots;
- restore only after user confirmation;
- if reliable window geometry/monitor restoration is not possible for an application, state that limitation rather than faking it;
- distinguish configuration restore from actual OS session restore;
- provide recovery actions after a partial launch or failed restore.

Analytics:
- workspace launches, success/failure rate, launch duration, most-used workspaces and app launch failures;
- retain historical snapshots even if a workspace is later edited/deleted.

Acceptance: import/export validation, template clone independence, dependency detection, sequential launch, cancellation, partial failures, state snapshot/restore, multi-monitor handling and run analytics tests.
```

## Prompt P2.20 — Browser awareness and website control

```text
Complete P2.21 Browser Awareness using the existing Chrome/Edge Manifest V3 extension and local loopback bridge.

Preserve privacy: domain-only capture; no full URLs, page titles, page content, forms, search queries, screenshots, keystrokes or clipboard. Tracking stays off until explicitly enabled in both the desktop app and extension.

Extension capabilities:
- connect/pair with the desktop app using a revocable, rotated, locally scoped pairing token;
- show clear connected/disconnected/tracking status;
- capture active tab hostname and active duration only;
- classify domains productive, distracting or neutral using global rules and workspace-scoped overrides;
- website allowlists, blocklists and custom categories;
- temporary exceptions with expiry and visible countdown;
- per-browser profile and separate browser identity where technically supported;
- queue unsent domain-duration events durably in extension storage and retry with bounded backoff after service worker suspension/restart;
- de-duplicate event delivery and prevent replay from inflating duration;
- show last sync, queued events and bridge errors in the desktop UI;
- provide a clear forget/unpair flow.

Bridge security:
- bind only to loopback (127.0.0.1), never all interfaces;
- require authentication for every write;
- validate origin, method, payload size and schema;
- rate-limit requests and rotate tokens;
- use restrictive CORS and defend against DNS rebinding/CSRF-style requests;
- handle port conflicts with a visible diagnostic;
- fail open when the app is unavailable and clearly explain that blocking is inactive.

Blocking:
- use Manifest V3 declarativeNetRequest rules;
- apply only while a user-enabled protection profile is active;
- show which rule caused a block and provide permitted temporary exception path;
- never break browser access silently; rules expire/clear safely on disconnect or disable.

Analytics:
- daily/weekly domain usage by category and browser;
- configurable retention and deletion;
- no inference that time on a website proves attention or productivity.

Distribution:
- prepare extension packaging and store-readiness documentation, but do not claim public store availability until actual Chrome Web Store/Edge Add-ons review and publication have happened.

Acceptance: extension unit tests, durable queue/replay, deduplication, token revocation, local bridge security, tracking off default, cross-browser checks and real Chrome/Edge enforcement tests on Windows.
```

## Prompt P2.21 — Calendar integrations and meeting-aware planning

```text
Complete P2.22 Calendar and External Integrations by extending the existing Google Calendar and Microsoft Graph OAuth/PKCE implementation.

Connection management:
- Google Calendar and Microsoft Outlook Calendar;
- explicit connect/disconnect and permission explanation;
- store provider tokens only using Electron safeStorage or an equally suitable OS-backed secret store;
- never export tokens or write them to logs;
- support refresh, revoked credentials, expired tokens, reconnect and provider errors;
- display connection and last-sync status.

Synchronization:
- complete pagination and incremental/delta sync where supported;
- select which calendars are included;
- handle timezones, recurring events, cancellations, deleted events and all-day events;
- deduplicate by stable provider event identity;
- store only required event fields and follow a documented retention policy;
- avoid overwriting provider data on sync conflicts.

Planning:
- show today's/this week's schedule;
- detect busy and available windows from actual calendar events;
- identify meeting overlaps and travel/buffer preferences where configured;
- offer focus-block suggestions that respect working hours, existing meetings, tasks, deadlines, breaks and quiet hours;
- user must confirm before writing a focus block to the provider calendar;
- allow editing/removing app-created focus blocks and prevent duplicate calendar writes;
- add calendar-derived task reminders where the user opts in;
- support explicit task-to-calendar linking and optional task import;
- define two-way task synchronization carefully: conflict preview, field ownership and no silent overwrite.

Meeting-aware sessions:
- warn before a focus session would overlap an upcoming meeting;
- do not auto-stop work or change tasks without user approval;
- optional preparation/follow-up buffers;
- reminder delivery respects quiet hours and notification preferences.

Acceptance: provider mock tests, OAuth state/PKCE validation, token encryption, refresh/revoke, pagination/delta, recurring event/timezone tests, sync deduplication, conflict resolution and live Google/Microsoft tests when user-owned registrations are configured.
```

## Prompt P2.22 — Advanced focus protection

```text
Complete P2.23 Advanced Focus Protection by extending the current protection profiles and extension enforcement.

Profiles:
- named protection profiles (Deep Work, Study, Writing, Custom, etc.);
- app and website allowlists/blocklists;
- workspace-specific profiles;
- focus-session-specific profiles;
- scheduled quiet/protection windows;
- activation rules from explicit user actions, workspace events, focus events or schedule triggers;
- start/end time, duration, auto-expiry and next scheduled activation preview.

Website enforcement:
- integrate with the paired extension's declarativeNetRequest rules;
- show blocked domain, active profile and reason;
- temporary exception with duration/reason and expiry;
- emergency override and break override with explicit acknowledgement;
- pause/resume protection and clear status;
- record each block, exception, override, pause and expiry.

Application enforcement:
- default behaviour remains non-destructive warnings;
- offer an optional strict mode only after a clear warning about data loss and application limitations;
- prefer preventing new launches or presenting a blocking prompt over force-killing an already-running process;
- never terminate an app with unsaved work automatically;
- require explicit per-profile permissions and provide immediate emergency override;
- allow users to choose permitted apps and exempt critical/system apps;
- fail safely when process identity cannot be verified.

History and reports:
- enforcement actions, overrides, allowed exceptions, pause/resume and failure states;
- explain which protection rule was applied;
- do not hide protection state from the user.

Acceptance: scheduled activation, automatic expiry, user override, break override, website rules, strict mode opt-in, safe process handling, profile/workspace interactions and full audit-history tests.
```

## Prompt P2.23 — Advanced analytics, backup, restore and export

```text
Complete P2.24 Advanced Analytics and Data Portability using persisted P0/P1/P2 records.

Analytics:
- project-level time and task outcome trends;
- task-level actual vs estimated time and estimate accuracy;
- workspace launch/performance analytics;
- focus session duration, completion and consistency;
- daily, weekly and monthly trends;
- date-range comparisons;
- app and domain usage trends split by user-defined category;
- productive/distracting/unclassified observed-time comparisons with clear caveat that foreground time is not proof of attention/output;
- routine/automation completion and failure analytics;
- distraction and recovery trend analysis;
- break duration and frequency analysis;
- optional goals and trend context without punitive scores.

Calculation rules:
- calculate from persisted records using timezone-aware buckets;
- document formulas, excluded states, missing data and partial periods;
- do not infer values where records do not exist;
- avoid misleading percentages when the denominator is zero or the data volume is insufficient;
- allow custom date range and saved report presets.

Exports:
- CSV for individual datasets and filtered analytics;
- PDF report with date range, definitions, caveats and charts;
- versioned JSON full-data export;
- import JSON/CSV only through a preview/validation flow with duplicate detection, conflict handling and rollback;
- never include OAuth tokens, browser pairing tokens or OS secrets.

Backup/restore:
- manual and optional scheduled SQLite backup;
- backup list/history with path, timestamp, size and schema version;
- retention policy controlled by user;
- backup verification/integrity check;
- staged restore with pre-restore backup, integrity check and rollback on failure;
- never overwrite the live database before the candidate restore is validated;
- show clear restore consequences and require confirmation.

Acceptance: metric unit tests, timezone buckets, empty data, estimate accuracy, export/import round-trip, invalid file rejection, conflict preview, backup integrity, staged restore and rollback tests.
```

## Prompt P2.24 — Product customization and personalization profiles

```text
Complete P2.25 Customization by extending the current personalization profiles and existing theme/settings architecture.

Scout customization:
- scale/size;
- visibility and show/hide rules;
- persisted drag position;
- per-monitor placement and restore after display changes;
- selected character/appearance and accessory choices from owned assets;
- idle animation and expression preferences;
- animation intensity and reduced-motion integration;
- optional sound library and per-category volume/mute;
- voice setting only when a real, consented voice implementation exists.

App customization:
- environment/basecamp themes;
- workspace theme or accent;
- notification styles, event categories, frequency, quiet hours and OS notification controls;
- focus duration presets;
- break duration presets;
- custom preset creation, edit, duplicate, delete and apply;
- text scale, high contrast and reduced motion must use the P1 global accessibility system.

Profiles:
- save, rename, edit/overwrite, duplicate, apply and delete;
- preview before applying;
- optional export/import with schema version and validation;
- one active profile with deterministic precedence for global preferences vs workspace overrides;
- persist profile and selected state across restart;
- explain when a profile option cannot be supported on the current display/platform.

Acceptance: drag/multi-monitor persistence, profile edit/overwrite, precedence rules, theme coverage across all pages, accessibility integration, sound/motion preferences and import/export tests.
```

---

# P3 — Social, cloud and commercial expansion

**P3 must not start until P0–P2 are stable, tested and packaged.** P3 is a strategic expansion, not a prerequisite for the core productivity product. Create an architecture decision record before adding backend, real-time transport or payment providers. Keep local-only use available.

## Prompt P3.26 — Scout Together: friends and shared focus rooms

```text
Design and implement P3.26 Scout Together as an optional, privacy-first social focus feature.

Before coding, create an architecture decision record for the real-time service, identity model, data minimization, hosting, authentication and abuse controls. Do not select a provider silently. Present the recommendation and trade-offs in docs/decisions/ and use the existing stack only where appropriate.

User features:
- invite a friend by secure expiring invitation link/code;
- accept, decline, block and revoke invitations;
- create/join private focus rooms;
- room owner controls membership and removes members;
- optional presence states: available, focusing, on break, finished, hidden;
- user chooses whether to share status, planned session duration, task title or only anonymous focus presence;
- shared focus timer and synchronized session start/end events;
- optional room messages/reactions/check-ins using bounded authored content;
- shared milestone celebrations without ranking by screen time;
- leave room and delete shared account data.

Privacy and safety:
- sharing off by default;
- never share app names, window titles, browser domains, task notes, journal entries or mood check-ins automatically;
- each data field requires explicit consent and can be revoked;
- presence is voluntary and hide/offline mode is available;
- no public profiles or discoverability by default;
- rate limit invites/messages and provide block/report controls;
- protect against invitation spam and account enumeration;
- do not create coercive leaderboards, streak shame or forced attendance.

Offline/local-first:
- P0–P2 must continue working if social service is offline;
- reconnect should not duplicate room events;
- show connection state and queued state honestly.

Acceptance: invitation lifecycle, membership authorization, room presence, revocation, hide mode, abuse controls, reconnect, duplicate event handling and privacy tests.
```

## Prompt P3.27 — Accountability partners and shared goals

```text
Implement P3.27 Accountability Partners as an opt-in extension of the P3 social identity/consent model.

Features:
- send, accept, decline, expire and revoke partner invitations;
- define one or more shared goals with owner and participant roles;
- choose what is shared: goal title, milestone status, manual check-in, selected planned session or completed milestone;
- schedule gentle partner check-ins with configurable cadence and quiet hours;
- send supportive authored encouragement or a bounded private message where messaging is enabled;
- create shared routines only when all participants explicitly accept them;
- allow editing, pausing, leaving and deleting shared goals;
- show shared progress without exposing private task lists or activity history.

Privacy/safety:
- each partner sees only specifically shared fields;
- no automatic transfer of local journal, mood, browser/app activity, task descriptions or reports;
- revocation immediately stops future sharing and provides a documented policy for already delivered messages/events;
- block/report controls and rate limits;
- no manager/employee surveillance use case;
- no punitive missed-check-in or streak-loss mechanism.

Acceptance: invitations, permissions matrix, consent revocation, shared goal lifecycle, check-in scheduling, quiet hours, blocking and data deletion tests.
```

## Prompt P3.28 — Study groups and small teams

```text
Implement P3.28 Study Groups and Teams as private, consent-based collaboration spaces.

Features:
- create private group, invite members, join/leave, transfer ownership and delete group;
- roles: owner, group admin and member with least-privilege permissions;
- shared focus sessions and optional group schedules;
- shared goals, study plans and group challenges;
- group milestones and opt-in celebrations;
- group resource links and notes with clear ownership;
- member roster with user-controlled presence;
- group settings for visibility, invitations, message permissions and retention;
- moderate group membership and remove/report abusive members.

Privacy:
- no individual application monitoring, screenshots, keystrokes or hidden activity reports;
- no default per-member productivity ranking;
- group admins cannot see private tasks, personal calendar, journal, mood or browser/app history;
- group metrics are limited to voluntarily shared sessions and group-level aggregate data;
- sharing is revocable and role changes take effect server-side immediately.

Acceptance: role authorization tests, group invitation, removal/leave, challenge lifecycle, consent controls, anti-abuse and group data deletion tests.
```

## Prompt P3.29 — Cloud accounts, multi-device sync and encrypted backup

```text
Implement P3.29 Cloud Accounts and Synchronization only after an approved architecture decision record and threat model.

Goals:
- optional account creation/sign-in and sign-out;
- link/unlink devices with visible device list and revoke controls;
- selective sync of user-approved data;
- encrypted cloud backup and restore;
- offline-first operation with a durable local outbox and retry;
- sync status, conflict status and last successful sync;
- account data export and account deletion;
- schema/version migration across client and server.

Data policy:
- local-only mode remains first-class and requires no account;
- cloud sync starts disabled until the user explicitly opts in;
- define a field-level sync matrix; never upload all SQLite tables by default;
- OAuth provider tokens, browser pairing tokens and OS secrets are never synced as ordinary data;
- journal, mood, browser/domain activity and task descriptions require explicit inclusion choices;
- use transport encryption and a well-reviewed at-rest encryption design; assess client-side/end-to-end encryption for sensitive user data;
- define key generation, recovery, device revocation, lost-device and account deletion behaviour before coding;
- minimize server retention and log personal data;
- implement conflict resolution for tasks, preferences, rituals, workspaces and journal entries; never silently discard user edits;
- use idempotent sync operations and stable identifiers;
- protect against replay, duplicate events and cross-account data leakage.

Backend:
- choose provider only through documented ADR with security, cost, region, portability and operational trade-offs;
- enforce authorization at the database/API layer, not only in the client;
- add migrations, API validation, rate limits, backups, monitoring and restore drills;
- isolate P3 cloud code from the P0–P2 local services.

Acceptance: auth lifecycle, device revocation, offline/online sync, conflict resolution, encryption review, account deletion, export, schema upgrades and cross-account authorization tests.
```

## Prompt P3.30 — Monetization, licensing and entitlements

```text
Implement P3.30 Monetization and Licensing only after product/business decisions are approved. Do not connect a live payment provider or charge a card in this task.

Product model to support (subject to final approval):
- free core tier;
- optional personal lifetime licence;
- optional recurring service plan for cloud/social features;
- transparent feature/limit comparison;
- user-visible licence and entitlement state.

Technical requirements:
- define a provider-agnostic entitlement model and adapter boundary;
- distinguish local core features from server-dependent paid services;
- activation/deactivation and device limits where applicable;
- secure entitlement verification and signed receipts/tokens;
- offline grace-period policy for already purchased licences;
- subscription state, renewal, cancellation, refunds and chargeback handling;
- restore purchase flow;
- prevent payment/activation replay and duplicate fulfilment;
- do not place payment secrets in the desktop renderer or repository;
- never block access to a user's local data or export because a subscription expires;
- provide clear cancellation and renewal disclosures;
- create sandbox/test mode and automated payment lifecycle tests.

Business/legal decisions required before live launch: exact tiers, prices, taxes, billing provider, refund policy, renewal language, regional availability and consumer-law review. Do not invent these decisions. Build the abstraction and sandbox integration only after approval.
```

## Prompt P3.31 — Commercial distribution, updates and support operations

```text
Complete P3.31 Commercial Distribution for a Windows 10/11 x64 product using the existing electron-builder NSIS packaging pipeline and .NET native monitor.

Release engineering:
- reproducible versioned release build;
- Windows code signing certificate integration and verification;
- signed installer and signed update metadata;
- secure auto-update with HTTPS, signature verification, rollback and staged rollout;
- explicit update consent/setting and clear release notes;
- installer upgrade, repair, uninstall and data retention choices;
- do not delete user data on uninstall unless the user explicitly chooses it;
- verify native helper and browser extension resources are packaged correctly;
- support clean install and in-place upgrade from prior P0/P1/P2 database versions;
- provide rollback/recovery if a migration or update fails.

Onboarding and operations:
- first-run setup and optional integration setup;
- local diagnostics export with redaction;
- feedback/support entry point;
- knowledge base and troubleshooting docs;
- opt-in crash reporting only after consent, with a clear payload preview/category explanation and PII scrub;
- no default analytics/telemetry collection;
- crash reports must not include window titles, task text, journal, tokens, URLs or personal notes;
- release channels (stable/beta) only if support and update policies are defined.

Acceptance:
- installer signature verification;
- fresh install and upgrade tests;
- update integrity and rollback tests;
- database migration recovery;
- uninstall data policy;
- native monitor packaging;
- extension resource packaging;
- crash-report consent and redaction;
- Windows smoke test on supported OS versions.

Do not claim Microsoft Store, Chrome Web Store or Edge Add-ons distribution is complete until an actual approved listing exists.
```

---

# Additional recommended product work beyond the roadmap

These are not reasons to expand scope immediately. They are important gaps for a stable, usable product. Prioritize them after the core P0/P1 work or alongside the relevant modules.

## Prompt X.1 — Global search, command palette and bulk management

```text
Add a fast, accessible global search and command palette across user-owned entities.

Search projects, tasks, workspaces, routines, journal entries, app rules, website domain rules and saved reports. Results must respect each module's privacy/visibility settings. Provide keyboard shortcut, recent items and safe quick actions. Never execute destructive actions directly from a search result without confirmation.

Add bulk operations where they reduce repetitive work: archive/reopen tasks, change project/priority, add/remove app/domain classifications, enable/disable selected routines and export selected records. Show a preview/count and allow undo where practical. Validate all bulk operations in main-process services and test partial failure/rollback.
```

## Prompt X.2 — Notification center and communication preferences

```text
Create a unified notification preference and history system across Scout, focus timer, breaks, routines, browser protection, calendar and system notifications.

Support per-event enable/disable, channel (in-app/OS/sound), quiet hours, frequency/cooldown, snooze and notification history. Critical safety/status messages (for example, tracking paused or extension disconnected) must be distinguishable from motivational prompts. Avoid duplicate notifications when both renderer and main process observe the same event. Never send notification text containing private task/journal content unless the user explicitly enables previews.

All notification preferences must apply in the main-process notification service, not only the UI. Add tests for quiet hours, cooldown, duplicate event IDs, permission denied and OS notification unavailable.
```

## Prompt X.3 — Security review and local threat model

```text
Perform a security hardening pass focused on Electron desktop applications and the existing local HTTP bridge.

Review: Electron BrowserWindow configuration, navigation, preload exports, IPC validation, path traversal, file import/export, process launching, native helper input/output, SQLite queries, secrets at rest, extension pairing, local HTTP bridge origin/authentication/rate limits, OAuth state/PKCE/token lifecycle, logs, updater and installer.

Create a threat model listing assets, trust boundaries, attacker capabilities, abuse cases and mitigations. Fix high/critical issues with regression tests. Do not weaken app security for convenience. Do not log tokens, journal text, window titles or task descriptions. Ensure package dependencies are pinned/updated through a controlled review, not blind major upgrades. Add a security reporting document and dependency-audit procedure.
```

## Prompt X.4 — Data retention, privacy dashboard and user data lifecycle

```text
Create a user-facing privacy/data dashboard that explains exactly what CaughtYouSlacking stores locally and, in P3, what is synced/shared.

For every data category show: purpose, collection state, location, retention, export inclusion, deletion behaviour and current consent. Categories include profile/preferences, tasks/projects, focus/break sessions, activity segments, optional window titles, Scout events, journal, mood check-ins, browser domains, calendar event metadata, automations, backup files and optional cloud/social records.

Implement per-category retention and deletion where safe. Provide export before deletion, clear irreversible deletion confirmations, and a deletion result report. Do not delete credentials incorrectly or leave orphan records. Keep a local-only mode. No hidden telemetry or automatic data sharing.
```

## Prompt X.5 — Diagnostics, performance and supportability

```text
Improve local diagnostics and runtime health without adding default telemetry.

Provide a diagnostics page with app version, OS version, database schema version, native monitor status, extension bridge status, calendar connection state, scheduler status, last backup status and recent sanitized errors. Include copy/export diagnostics with a preview and redaction.

Measure local performance for startup, database queries, renderer responsiveness, monitor sampling and large task/journal/report datasets. Add bounded logs with rotation and retention. Avoid storing user content in logs. Add failure simulation tests for database busy/corrupt, monitor not found, bridge unavailable, OAuth expiry and disk-full/backup failure.
```

## Prompt X.6 — Internationalization and time/date correctness

```text
Prepare the app for multiple locales without changing the current default language unnecessarily.

Centralize user-facing strings and date/number/time formatting. Support 12/24-hour preference, locale-aware dates, week start, decimal formats and IANA timezone. Ensure all recurrence, daily mission, weekly review, calendar and analytics boundaries use one tested timezone policy. Test DST spring-forward/fall-back, overnight shifts, travel/timezone changes and system clock adjustments. Do not store ambiguous local timestamps as the sole identity of an event.
```

## Prompt X.7 — Release qualification and regression suite

```text
Create a release qualification suite for the whole application.

Cover fresh install, upgrade from each shipped schema version, task/project CRUD, daily mission planning, workspace launch preview, focus/break transitions, monitor tracking opt-in/out, recovery cooldown, Scout window, P1 journal/ritual/weekly review, P2 automation, browser extension, Google/Microsoft calendar, protection, analytics export, backup/restore and uninstall/update.

Separate automated tests from tests that require a real Windows machine, Chrome/Edge, provider registration or code-signing certificate. Add a release checklist and evidence log. A release must not be marked ready while critical data loss, privacy, security, migration, installer or core focus-loop failures remain.
```

---

# Recommended implementation sequence

Use this sequence rather than asking Antigravity to build everything at once:

| Order | Prompt | Goal |
|---:|---|---|
| 1 | 00 | Verify repository and baseline; create feature matrix |
| 2 | P0.0 | Stabilize lifecycle, migrations, IPC and Windows helper |
| 3 | P0.1–P0.10 | Verify and complete the core daily loop, one module at a time |
| 4 | P0.11 | Onboarding and empty states |
| 5 | P1.12–P1.18 | Finish Scout relationship, journal, rituals, adventure, review and accessibility |
| 6 | P2.18–P2.24 | Complete advanced productivity modules one at a time |
| 7 | X.2, X.3, X.4, X.5, X.7 | Notifications, security, data lifecycle, diagnostics and qualification |
| 8 | X.1, X.6 | Search/bulk workflows and localization polish |
| 9 | P3.26–P3.28 | Social collaboration, only if product strategy requires it |
| 10 | P3.29 | Cloud accounts and sync, after security/architecture approval |
| 11 | P3.30 | Monetization and entitlements, after business/payment decisions |
| 12 | P3.31 | Commercial distribution and production operations |

## Suggested release gates

- **P0 release gate:** a user can plan a day, create/select a task, start a workspace, run focus and breaks, receive respectful recovery choices, interact with Scout, review a report, export/delete local history and safely restart the app. Tracking is opt-in and data is not lost on upgrade.
- **P1 release gate:** Scout has reliable deterministic personality, user-controlled local memory, rituals, earned progression, weekly reflection and app-wide accessibility. No feature punishes missed days.
- **P2 release gate:** automation is durable/idempotent; workspaces are safely orchestrated; browser and calendar integrations are genuinely connected; protection is transparent and revocable; analytics/backup/restore work; customization applies throughout the app.
- **P3 release gate:** social sharing has granular consent and abuse controls; cloud sync has a threat model and conflict recovery; billing cannot lock users out of local data; production updates/installers are signed and recoverable.

# Final instruction to Antigravity

```text
Do not treat this prompt pack as a request to rewrite the application in one pass. Execute only the prompt I provide for the current stage. First inspect the actual code and prove what is already implemented. Extend the existing implementation, preserve existing user data and architecture, close only the verified gaps, test the end-to-end workflow, update documentation and report honestly. If you discover that a requirement conflicts with the existing product privacy rules or would require an unapproved external service, stop at an architecture decision and explain the options rather than silently choosing a solution.
```
