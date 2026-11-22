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
