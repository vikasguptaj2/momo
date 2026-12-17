# P2.2–P2.8 Acceptance Audit

**Date:** 2026-11-22  
**Scope:** Active nested Windows app source, renderer, preload/IPC, browser extension, native monitor, and focused tests.  
**Method:** Compared the supplied acceptance criteria with runtime call paths and test behavior. Test names and comments were not treated as proof by themselves.

## Summary

| Module | Status | Assessment |
|---|---|---|
| P2.2 Advanced workspaces | **Partial** | Dependency and import/export engines exist, but key controls are absent from the UI and the shareable export leaks absolute paths. |
| P2.3 Browser awareness/blocking | **Partial** | Loopback security, opt-in tracking, a bounded offline queue, and DNR blocking exist; pairing, origin, incognito, status, and fail-open details miss the prompt. |
| P2.4 Calendar | **Partial** | PKCE, DPAPI token storage, refresh, pagination, delta sync, and 410 fallback exist; requested privacy, least-privilege, selected-calendar, and retry behavior is incomplete. |
| P2.5 Focus protection | **Partial** | App rules now generate runtime reminders, Strict override is delayed in the main process, and browser DNR state streams on focus changes. Packaged-browser lifecycle verification and some P2.3 trust requirements remain. |
| P2.6 Analytics/export/backup/restore | **Partial** | Date ranges and OAuth export redaction are fixed; daily checksummed backups and a two-step migrated restore with counts, active-work guards, atomic swap, and rollback are implemented. Analytics presentation and staging of P2-specific migrations remain. |
| P2.7 Customization profiles | **Partial** | Themes, persisted dashboard layout, role previews/apply/undo, starter records, portable settings export/import, and section resets exist. Full rendered contrast coverage and draft-reset behavior remain limitations. |
| P2.8 Diagnostics/performance | **Partial** | Sanitized diagnostics, a one-year query budget test, isolated Windows startup probe, and per-process CPU/memory metrics exist. Steady startup and sampled idle CPU passed one local run; first-run startup missed the target and cross-machine repetition is outstanding. |

## P2.2 — Advanced workspaces

### Implemented

- Service-level profile inheritance and child overrides exist in `WorkspaceService`; child app groups fall back to the base workspace when no child apps are defined.
- Workspace app data can store launch order, dependencies, health checks, and a timeout field. The launch engine detects cycles, orders dependencies, runs independent same-tier apps in parallel, and reports results per app.
- Launch uses `spawn(..., shell: false)`. Variable interpolation accepts a known set of variables and rejects unknown variable syntax. Executable and working-directory preflight checks exist.
- Import/export has the `cys.workspace.v2` schema, strict object validation, a 512 KiB JSON-string limit, path-traversal checks, secret-key filtering, and a returned path-review list.
- Restore relaunches the saved executable set, returns per-app outcomes, and states that it does not restore unsaved edits or arbitrary window layouts.

### Gaps against the prompt

1. **Shareable export leaks absolute machine paths.** `exportWorkspaceProfile(..., { shareable: true })` replaces paths in the preset/app entries but puts the original paths in `machinePaths` in the same exported JSON. The focused test explicitly expects an absolute path there. The Workspace page does not offer the `shareable` option and calls export with its default (`false`), so the user-facing export can also include configured paths and secret-like environment entries.
2. **Profiles and dependencies are not user-configurable in the current UI.** Profile creation/effective-config methods are exposed through preload/IPC, but `WorkspacePage` does not call them or provide profile controls. `P2Page` does not expose `dependsOn` or `waitForProcessTimeoutSeconds`, although storage/types accept them.
3. **“Wait for process” is not a readiness wait.** The timeout bounds the `spawn` callback. A process is considered launched when Windows emits `spawn`; it does not wait for a service/process-ready signal. File/HTTP health checks use a fixed 3-second timeout rather than the per-app timeout.
4. **Unknown dependency IDs are silently ignored.** The launch engine filters dependencies not found in the app map before checking readiness. A misspelled dependency therefore does not block launch or produce the advertised “unresolvable dependency” result.
5. **The import size limit is bypassed by the actual UI path.** `WorkspacePage` parses the pasted JSON and sends an object to IPC. The 512 KiB limit only runs when `importWorkspaceProfile` receives a string; the export schema also has no maximum lengths on its top-level arrays. The import result’s `pathsForReview` and `secretsStrippedCount` are not shown to the user.
6. Secret removal is based on environment-variable names matching words such as `token`, `secret`, `key`, or `password`; it cannot detect a secret placed under an innocuous key.

### Verdict

The launch engine is a useful base, but the acceptance criteria are **not met end-to-end**. The shareable path leak and size-limit bypass should be fixed before relying on workspace JSON as a sharing format.

## P2.3 — Browser awareness and blocking

### Implemented

- Extension tracking defaults off and requires both its own enabled setting/token and desktop tracking to accept events. The extension sends the active HTTP(S) hostname and duration, not URL path/query/content.
- The bridge binds to `127.0.0.1`, rejects malicious Host headers, uses a bearer token with timing-safe comparison, rate-limits requests, validates event payloads, caps JSON bodies at 64 KiB, rotates/revokes the token, and deduplicates local event ingestion.
- Extension events persist in `chrome.storage.local`, batch on reconnect, and the queue is capped at 200. Domain rules are combined with workspace-scoped rules. Blocking uses dynamic DNR rules and removes rules when refresh detects an unavailable bridge.
- Incognito collection is now explicitly rejected in the extension, and its manifest prevents Incognito access. A loopback SSE rule stream pushes focus/profile/override changes to connected extensions; extension alarms also refresh rules every 30 seconds and bridge loss clears DNR rules when detected.

### Gaps against the prompt

1. The listener and extension use fixed port `47831`; there is no random-port selection/handshake. A port collision disables the bridge.
2. Pairing uses a reusable random token copied manually, not a one-time code. The desktop token is stored as plaintext in `p2_config`; the extension copy is in `chrome.storage.local`, not DPAPI-backed storage.
3. The Origin check accepts any origin beginning with `chrome-extension://`, `moz-extension://`, or `edge-extension://`; it does not pin the approved extension ID.
4. The extension is not allow-listed by exact extension ID. The bridge accepts extension-scheme origins broadly; pairing token authentication remains the second trust boundary.
5. The SSE stream pushes state changes while connected, but there is no packaged Chrome/Edge integration test proving Manifest V3 service-worker reconnect/close behavior on every supported browser version. The 30-second alarm is the fallback.
6. The bridge has a version endpoint, but the extension does not compare versions and the app status model has no extension version/mismatch state. “Bridge bound” means the listener is running; it does not mean an extension is connected.
7. The bounded queue drops the oldest event silently when full. The exponential backoff variable is updated but not used to schedule retries; the alarm polls at a fixed interval.
8. The block page offers **15 minutes**, not the requested 5 minutes, and has no separate “This is for work” action.

### Verdict

Core local collection and blocking work, and Incognito exclusion plus event-driven rule updates are now present. Pairing, exact origin authorization, visible connection state, and packaged-browser verification remain incomplete.

## P2.4 — Calendar integration

### Implemented

- OAuth opens the system browser, uses PKCE and random state, rejects missing/mismatched/expired state, and stores access/refresh tokens through Electron `safeStorage` (Windows DPAPI). Tokens refresh automatically.
- Google pagination, Google sync tokens and 410 full resync are implemented. Microsoft follows `nextLink`/`deltaLink`; all-day parsing and timezone-related engine cases have tests.
- Calendar sources can be listed and toggled. Focus suggestions are computed separately; remote focus-block creation requires a user-triggered action, not automatic suggestion behavior.
- Local disconnect clears tokens, synced events, and calendar-source rows.

### Gaps against the prompt

1. **Initial OAuth requests write scopes.** Google requests `calendar.events` plus `calendar.readonly`; Microsoft requests `Calendars.ReadWrite` plus `Calendars.Read`. Event creation is therefore authorized at initial connection, not behind a later write-scope upgrade/default-off choice.
2. **Calendar selections do not drive sync.** The source list and `selected` flags exist, but Google sync always fetches `calendars/primary/events`; Microsoft sync uses `/me/calendarView` (the default calendar). Selected secondary calendars are not synchronized.
3. **Event titles are always saved.** There is no title-capture toggle; synced events store the provider title in SQLite.
4. **There is no 429/5xx retry/backoff.** Non-OK Google responses fail immediately. Microsoft treats any failure while a delta link exists as a reason to clear it and attempt a full resync, including errors that are not an expired delta token.
5. Disconnect deletes local tokens/cache but does not call a provider revocation endpoint or otherwise revoke the provider grant.

### Verdict

Calendar authentication and incremental sync are substantial, but least-privilege consent, multiple selected calendars, title privacy, remote revocation, and resilient retries are **not complete**.

## P2.5 — Focus protection

### Implemented

- The UI exposes `warn`, `block-websites`, and `strict` profiles. Profiles have workspace association, scheduled windows, focus-session-only behavior, bounded durations, break overrides, and a reasoned/audited emergency override.
- Website rules compile to DNR rules. Exception, pause, resume, override, block, warning, and expiry history is persisted. System/developer processes and CaughtYouSlacking are exempted. The code does not kill or hide apps.
- App rules now run from the activity sampling path during focus. Even a Strict app rule produces a reminder; the app remains open. Focus end, pause/break, profile changes, and overrides push refreshed rules to connected extensions over the loopback stream. Scheduled state is checked every ten seconds.
- Strict emergency override waits five seconds in the main process, requires a reason and acknowledgement, and is recorded locally. Non-Strict emergency exit remains available without the delay.
- Strict mode requires explicit acknowledgement. Tests cover schedule calculations, workspace/focus profile selection, audit history, and non-destructive app handling.

### Gaps against the prompt

1. App rules are reminders by design. Windows app launch blocking is not implemented; the product never closes, kills, hides, or prevents an already-running app from opening.
2. Focus release is pushed to connected extensions. If a service worker is suspended or the stream is unavailable, release falls back to its 30-second alarm/error path; this needs packaged Chrome/Edge verification.
3. Scheduled windows are checked every ten seconds, so transition latency can be up to one checkpoint interval.

### Verdict

Runtime app reminders, strict delay, scheduled checks, and event-driven browser release are implemented. Exact browser release latency during service-worker suspension remains unverified.

## P2.6 — Analytics, export, backup, and restore

### Implemented

- Analytics supports preset spans and custom dates, comparisons, task/project/workspace metrics, observed app/domain time, breaks, distractions, recoveries, and CSV datasets. Date-only ranges now use the profile timezone and include the full ending day across DST. PDF reports use a sandboxed Electron window; full JSON is versioned and excludes calendar tokens, browser credentials, and transient `oauth_*` PKCE state.
- SQLite backup uses `better-sqlite3`’s online `backup()` API, writes a SHA-256 sidecar, and rotates ten scheduled local backups. A due check runs at startup and hourly; manual backups can still use a user-selected path.
- Restore now verifies the checksum when present, rejects unsupported future core schema versions, migrates a candidate copy, checks integrity, and shows per-table counts before a separate confirmation. Active focus/break/routine work is checked at preview, confirmation, and startup. The confirmed file is swapped by same-directory rename after retaining a checksummed pre-restore copy; a failed post-swap validation rolls back.

### Gaps against the prompt

1. Restore migrates the core `schema_migrations` set in staging. P2-specific table migrations still run in `P2Service` after the atomic swap during next startup, with the pre-restore copy retained if startup fails.
2. Historical backups without a `.sha256` sidecar can still pass SQLite integrity/schema checks so existing user backups remain restorable; they do not have checksum verification evidence. New backups always write sidecars.
3. JSON export remains all-or-nothing; category selection is available for CSV only. The UI’s tabular view is limited to task-estimate rows, not a table alternative for every chart/metric.

### Verdict

The custom-range and transient OAuth export defects are fixed. Scheduled local backups and the core staged restore safeguards are implemented; full P2-specific migration staging and richer analytics presentation remain.

## P2.7 — Customization profiles

### Implemented

- Theme modes include light, dark, system, and high contrast. Accent controls use a computed black/white foreground and the shared contrast calculator; OS contrast/color-scheme changes are observed. Legacy theme names still resolve.
- The Overview dashboard supports widget visibility and ordering. Layout validation rejects unknown/duplicate/missing widgets and hiding every widget. The layout persists with the active customization profile and in local `p2_config` for the no-profile case.
- Student, Developer, Freelancer, Writer/Designer, and General presets preview settings changes before apply. Presets include focus/break durations, duration choices, theme/accent, Scout appearance/animation, and a role workspace/ritual starter. Apply creates/reuses a path-free workspace and one starter ritual with stable IDs. Reapplying preserves user edits to those starter records. Undo restores the prior active settings and intentionally keeps starter records so no user data is deleted.
- Versioned profile JSON import is capped at 64 KiB and validates package/config keys and settings. Portable export removes the local profile name, Scout screen position, free-form workspace/ritual notes, and the legacy environment hint. It contains preferences only; no productivity records are exported.
- Reset controls exist for appearance, Scout, sound, durations, notifications, accessibility, and dashboard layout. The UI now says editor resets remain a draft until the profile is saved.

### Gaps against the prompt

1. Contrast tests prove AA foreground selection for preset/custom accents and AAA for the high-contrast emphasis colors, but do not compute every rendered text/control/background combination across every screen, state, and legacy theme.
2. Undo restores the previously active settings profile only; any newly created role starter workspace/ritual remains and is disclosed in the preview. This preserves user data but is not a transactional removal of generated records.
3. Reset controls edit the current customization draft and require Save. Dashboard layout reset persists immediately. The reset semantics differ by scope and are explained in the UI.

### Verdict

The primary flows are implemented and covered by unit/service tests. Full visual contrast auditing and consistent saved-versus-draft reset semantics remain before calling P2.7 fully accepted.

## P2.8 — Diagnostics and performance

### Implemented

- The local diagnostics view reports runtime versions, startup timing, main-process RSS, aggregate Electron working set, sampled CPU with sanitized process-type breakdown, database file/WAL/SHM size, SQLite integrity/schema version, safe query timing aggregates, monitor/bridge/calendar state, schedulers, and sanitized recent error types.
- Versioned JSON diagnostics preview/export uses a redaction boundary. Errors keep only timestamp, static source, and error class; exception messages are discarded. Query instrumentation retains timing plus a table label, not SQL text or bound values.
- A deterministic in-memory one-year analytics fixture and regression test exercise 29,200 activity samples plus synthetic focus, break, browser, workspace, task, distraction, and recovery history. The test fails on any measured query at/over 50 ms.
- An isolated Windows Electron probe uses a disposable user-data directory, measures first-run and steady-state process launch to renderer-reported interactivity, and samples app CPU on a 15-second cadence. It never opens the user's database. The default `perf:measure` command exits nonzero on a steady-startup or adequately sampled CPU budget regression.
- Migration 7 adds the idempotent `idx_activity_analytics` covering index; it changes no user rows. Database integrity and migration upgrade tests cover the migration path.

### Measured on 2026-11-22

- Host: Windows x64, 11th Gen Intel Core i3-1115G4, 4 logical CPUs, 7.75 GiB RAM.
- Fresh temporary profile first launch: **3,971 ms** to interactive (over the 2,500 ms goal).
- Second process launch with an initialized local database: **2,272 ms** (under the goal by 228 ms in this single run). Main-module-to-interactive was 1,468 ms; window-ready was 968 ms after main module entry.
- Main-process RSS at interactive: **129.1 MB**; aggregate Electron app working set: **348.2 MB**.
- Sampled idle CPU: **0.68%** average over a 45-second window (4 samples); Electron Browser 0.26%, GPU 0.27%, Utility 0.01%, other 0.14%.
- One-year analytics fixture: **15 measured queries**, maximum/p95 **39.35 ms**, and **0 queries over 50 ms**.

### Gaps against the prompt

1. First-run startup exceeded 2.5 seconds, and steady startup passed with a small margin on only one Windows machine/run. This is not evidence that all mid-range PCs meet the budget.
2. CPU sampled below 1% in one no-user-activity probe. The probe disables tray/companion windows and the loopback bridge to avoid colliding with a live installation; live monitoring, connected calendars, visible user interaction, and scheduled backup activity can change CPU results.
3. The diagnostics data records the local sample and host process metrics; it does not yet retain a multi-run benchmark history or guarantee a fixed machine specification in CI.
4. The one-year fixture measures analytics statement execution, not a year of every table under concurrent production writes. The indexed activity aggregation remains close enough to 50 ms that lower-powered or contended hardware should be measured separately.

### Verdict

Sanitized diagnostics, query performance regression coverage, and a reproducible local Windows startup/CPU probe are implemented. The steady launch and sampled idle CPU met their budgets in one run; first-run startup did not. P2.8 remains partial pending startup improvement and repeatable hardware-specific results.

## Verification run

The focused command covered all five suites:

```text
npm exec vitest -- run src/main/services/p2_advanced_workspaces.test.ts src/main/services/p2_browser_awareness.test.ts src/main/services/p2_calendar.test.ts src/main/services/p2_focus_protection.test.ts src/main/services/p2_analytics_portability.test.ts --reporter=dot
```

After isolating the focus-protection test bridge port from the browser-awareness suite’s test-port range: **5 files passed, 93 tests passed**. The first combined run had one `ECONNREFUSED` because both test files tried to bind port `47841`; this was a test harness collision, not a product server failure. The focus test now uses port `49123`. Passing tests do not cover the gaps above; in particular, there is no packaged Chrome/Edge end-to-end run or live provider OAuth/revocation test.

### Implementation-slice verification

After the P2.5/P2.6 changes in this worktree:

- `npm test`: **47 files passed, 688 tests passed**.
- `npm run typecheck`: passed.
- `npm run build`: passed, including Electron native dependency rebuild. Rollup printed two removable annotation warnings from Zod vendor files.
- `node --check browser-extension/background.js`, manifest JSON parse, and `git diff --check`: passed.
- `npm run native:publish`: passed; the .NET Windows monitor published as a self-contained `win-x64` single-file executable.
- No packaged Chrome/Edge test, live provider OAuth test, or installer signing check was run in this slice.

### P2.7/P2.8 implementation-slice verification

- `npm test -- --maxWorkers=1`: **50 files passed, 699 tests passed**.
- `npm run test:performance -- --maxWorkers=1`: **4 files passed, 13 tests passed**; the one-year query fixture recorded a 39.35 ms maximum across 15 measured queries.
- `npm run typecheck`: passed.
- `npm run build`: passed. Vite emitted two removable annotation warnings from Zod vendor files; the renderer bundle remains large.
- `node --check scripts/measure-startup-v2.mjs`, `node --check browser-extension/background.js`, manifest JSON parsing, and `git diff --check`: passed.
- Windows probe: initialized-profile launch 2,272 ms; first launch 3,971 ms; sampled idle CPU 0.68%; main-process RSS 129.1 MB; total Electron working set 348.2 MB. This is one machine/run, and first launch misses the startup target. Full method and caveats are in `docs/PERFORMANCE.md`.
- The query regression test and Windows performance probe are separate: CI runs the deterministic query/redaction tests, while startup/CPU budget measurement is an explicit local command pending a stable benchmark host.

## Recommended fix order

1. Fix P2.2 shareable path leakage and the object-import size-limit bypass; add workspace profile/dependency controls and show path-review results.
2. Close P2.3/P2.4 trust and privacy gaps: exact extension origins, safer pairing-token storage/one-time pairing, browser version status, calendar read-only scopes, title toggle, selected-calendar sync, retries, and provider revocation.
3. Verify P2.5’s SSE rule-release/fail-open behavior in packaged Chrome/Edge across service-worker suspension; retain the 10-second schedule transition bound or tighten it if measurements support it.
4. Stage P2-specific database migrations before restore confirmation; add accessible table alternatives for analytics and category selection for JSON exports.
