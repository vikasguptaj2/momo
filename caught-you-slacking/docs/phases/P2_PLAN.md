# Phase 3 (P2) Implementation Plan: Advanced Productivity, Integrations & Release Quality

**Document:** `docs/phases/P2_PLAN.md`  
**Phase:** Phase 3 (P2) Advanced Productivity, Integrations and Release Quality  
**Parent Blueprint:** Antigravity Prompt Pack v2 (`07_Prompts_Phase3_P2_Advanced_Productivity.md`)  
**Standard:** Global Contract & Windows Local-First Architecture  
**Status:** DRAFTED & READY FOR REVIEW  
**Date:** 2026-11-22  

---

## 1. P1 Gate Confirmation

- **Document:** `docs/phases/P1_GATE.md`
- **Result:** **PASSED & FULLY QUALIFIED**
- **Test Baseline:** 46 test suites passing with 639 automated tests (`npm test`), 0 TypeScript compiler errors (`npm run typecheck`), 19/19 passing Scout content validation checks (`npm run validate:content`), and clean Electron production build (`npm run build`).
- **Blockers for P2:** **ZERO**. All core relationship, memory, rituals, companion animation, basecamp, weekly review, accessibility, adaptation, and content catalogue modules (P1.1 – P1.9) are complete, privacy-isolated, and verified.

---

## 2. Specialized Codebase Audits

### 2.1 Every Network Call in the Codebase

CaughtYouSlacking operates on a strictly offline, local-first model. The only external network requests permitted in the entire codebase occur within the Calendar Integration service (`src/main/services/p2.ts`) and only after the user explicitly provides their OAuth Client ID and initiates an account connection:

1. **Google OAuth Token Exchange & Refresh:**
   - `POST https://oauth2.googleapis.com/token` (`src/main/services/p2.ts:1627`, `1646`)
2. **Microsoft OAuth Token Exchange & Refresh:**
   - `POST https://login.microsoftonline.com/{tenantId}/oauth2/v2.0/token` (`src/main/services/p2.ts:1627`, `1646`)
3. **Account Identity Lookup (Display Name & Email):**
   - `GET https://www.googleapis.com/oauth2/v2/userinfo` (`src/main/services/p2.ts:1638`)
   - `GET https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName,displayName` (`src/main/services/p2.ts:1638`)
4. **Calendar Source Discovery:**
   - `GET https://www.googleapis.com/calendar/v3/users/me/calendarList` (`src/main/services/p2.ts:1655`)
   - `GET https://graph.microsoft.com/v1.0/me/calendars?$select=id,name,isDefaultCalendar` (`src/main/services/p2.ts:1658`)
5. **Calendar Event Synchronization (Delta/Incremental):**
   - `GET https://www.googleapis.com/calendar/v3/calendars/primary/events?syncToken=...` (`src/main/services/p2.ts:1681`)
   - `GET https://graph.microsoft.com/v1.0/me/calendarView?@odata.deltaLink=...` (`src/main/services/p2.ts:1693`)
6. **Optional Focus Block Creation (User-Confirmed Only):**
   - `POST https://www.googleapis.com/calendar/v3/calendars/primary/events` (`src/main/services/p2.ts:1754`)
   - `POST https://graph.microsoft.com/v1.0/me/events` (`src/main/services/p2.ts:1757`)
7. **Optional Focus Block Deletion:**
   - `DELETE https://www.googleapis.com/calendar/v3/calendars/primary/events/{id}` (`src/main/services/p2.ts:1770`)
   - `DELETE https://graph.microsoft.com/v1.0/me/events/{id}` (`src/main/services/p2.ts:1771`)
8. **Local Loopback Bridge Server (Inbound Local IPC Only):**
   - `http.createServer` bound strictly to `127.0.0.1:47831` (`src/main/services/browser_bridge.ts:73`). Handles extension pairing, declarativeNetRequest dynamic rules synchronization, temporary website exceptions, and offline event batch queuing. Does not communicate over any external network interface.

---

### 2.2 Every Place Secrets Are Stored

1. **Calendar OAuth Access & Refresh Tokens:**
   - Table: `p2_calendar_connections`
   - Columns: `encrypted_access_token`, `encrypted_refresh_token`
   - Protection: Encrypted on Windows via Electron `safeStorage` (DPAPI machine/user key). In fallback/mock environments, wrapped via AES-GCM vault. Never returned in plaintext to the renderer process.
2. **Pending OAuth Authorization State:**
   - Table: `p2_config`
   - Keys: `oauth_google`, `oauth_microsoft`
   - Contents: Ephemeral PKCE `code_verifier` and cryptographic `state` token with 10-minute auto-expiry.
3. **Browser Bridge Extension Pairing Token:**
   - Table: `p2_config`
   - Key: `browser_pairing_token`
   - Contents: 64-character high-entropy hexadecimal secret. Validated using `crypto.timingSafeEqual` to prevent timing attacks.
4. **Export & Diagnostic Scrubbing Invariant:**
   - Handled in `ReportsService.generateExport()` (`src/main/services/reports.ts:280`) and `ReadinessService.getSanitizedReport()`.
   - Keys containing `token`, `secret`, `password`, or `auth` are strictly stripped from all exports and debug payloads.

---

### 2.3 Every Scheduler or Interval

1. **Main Process Checkpoint Schedulers (`src/main/index.ts`):**
   - `focusCheckpoint` (`setInterval`, 10,000 ms): Checkpoints accumulated focus seconds and break seconds; checks deadline notification triggers.
   - `automationCheckpoint` (`setInterval`, 15,000 ms): Polls `p2.runDueAutomations()` for due workflow triggers (schedule, time window, launch events).
   - `ritualCheckpoint` (`setInterval`, 60,000 ms): Evaluates `p1.checkAndDispatchDueRituals()` and triggers gentle companion notifications.
   - `calendarCheckpoint` (`setInterval`, 900,000 ms / 15 mins): Background incremental sync of connected calendars (`p2.syncConnectedCalendars()`).
2. **Process Monitoring & Recovery Timers:**
   - `MonitorService.restartTimer` (`setTimeout`, 2,000 ms in `src/main/services/monitor.ts`): Debounced respawn of native Windows activity monitor on abnormal child process exit.
   - `render-process-gone` recovery timer (`setTimeout`, 1,000 ms in `src/main/index.ts:207`): Restores the main renderer window if the webContents crash.
3. **Browser Bridge Rate Limiting:**
   - `RATE_LIMIT_WINDOW_MS` (`src/main/services/browser_bridge.ts:15`): 60-second sliding window bounding incoming extension requests to $\le 120$ requests/min.
4. **UI Renderer Heartbeat Intervals:**
   - `P1Page.tsx`: 1,000 ms interval for active ritual progress, countdown timers, and live clock synchronization.

---

### 2.4 Every Timestamp Stored as Local Time Instead of UTC

All primary timestamps representing points in time (`started_at`, `ended_at`, `created_at`, `updated_at`, `unlocked_at`, `last_sync_at`, `completed_at`) are stored as **ISO 8601 UTC strings** (`new Date().toISOString()`).

The following fields store local calendar dates or clock times to preserve the user's intended human schedule across timezone changes and daylight saving time (DST) shifts:

1. **`daily_plan_items.date`** — Local calendar date (`YYYY-MM-DD`, e.g. `'2026-11-22'`).
2. **`weekly_reviews.from_date` & `weekly_reviews.to_date`** — Local calendar boundaries (`YYYY-MM-DD`). The associated `timezone` column preserves historical attribution.
3. **`scout_ritual_completions.occurrence_date`** — Local calendar date (`YYYY-MM-DD`) ensuring a ritual is completed once per local day regardless of UTC boundaries.
4. **`relationship_state.last_point_date`** — Local calendar date (`YYYY-MM-DD`) used to reset the 100-point daily cap at local midnight.
5. **`scout_rituals.time_of_day`** — Local clock time (`HH:MM`, e.g. `'08:30'`).
6. **`p2_automations.time_of_day`** — Local clock time (`HH:MM`, e.g. `'09:00'`).
7. **`user_profile.work_start_time`, `work_end_time`, `quiet_start_time`, `quiet_end_time`** — Local clock times (`HH:MM`).
8. **`tasks.due_at`** — Can store either a date-only string (`YYYY-MM-DD`) or a full ISO 8601 timestamp. P2.10 will enforce strict UTC instants with local-day helper methods.

---

### 2.5 Every Integer Primary Key That P3 Sync Needs to Map

In CaughtYouSlacking, **every domain model table already uses string UUIDs** (`id TEXT PRIMARY KEY`) or composite text keys:
- `projects`, `tasks`, `task_history`, `focus_sessions`, `break_sessions`, `activity_segments`, `idle_segments` $\to$ `id TEXT PRIMARY KEY` (UUID)
- `workspace_presets`, `workspace_runs`, `p2_workspace_apps` $\to$ `id TEXT PRIMARY KEY` (UUID)
- `p2_automations`, `p2_automation_runs` $\to$ `id TEXT PRIMARY KEY` (UUID)
- `p2_website_rules`, `p2_protection_profiles`, `p2_protection_rules`, `p2_calendar_events` $\to$ `id TEXT PRIMARY KEY` (UUID)
- `scout_journal`, `scout_rituals`, `scout_ritual_completions`, `weekly_reviews`, `relationship_events` $\to$ `id TEXT PRIMARY KEY` (UUID)

The **only tables with integer primary keys** across the entire database are:
1. **`p2_schema_migrations.version`** — `INTEGER PRIMARY KEY`. Internal local migration sequence number; not synchronized across clients.
2. **SQLite Implicit `rowid`** — Standard 64-bit signed integer row identifier utilized in `scout_journal` tie-breaking order (`ORDER BY pinned DESC, created_at DESC, rowid DESC`).

*P3 Sync Impact:* Zero domain tables require integer-to-UUID translation. In P2.11, all syncable tables will gain explicit UUIDv7 columns and `updated_at` / `deleted_at` tombstones to ensure conflict-free sync for Phase 4 (P3).

---

## 3. Module Gap Analysis & Implementation Roadmap (P2.1 – P2.11)

### P2.1 — Scheduled and Conditional Routine Automation
- **Goal:** Routines that start themselves safely at the right moment — safely and exactly once.
- **Baseline Status:** Substantial (`p2.ts:148-350`, `src/main/engines/workflow_engine.ts`, `p2_routine_automation.test.ts`).
- **Gaps:**
  1. Transactional compare-and-set job claiming with `claim_token` and `claimed_at` to guarantee safety under concurrent workers.
  2. Condition builder validation (max depth 2, AND/OR logic).
  3. Action confirmation policy: workspace launch and focus start require a confirmation toast unless user enables "run without asking".
  4. Dry-run / "test this routine" preview feature.
  5. UI disclaimer: *"Automations run while CaughtYouSlacking is open."*
- **Risks:** Double execution under concurrent ticks or application restart mid-run. Mitigated by idempotency keys (`automation_id:scheduled_for`) and transactional claim tokens.
- **Effort:** 1.5 days. **Order:** 1.

---

### P2.2 — Advanced Workspaces
- **Goal:** Complex setups (multi-repo dev, study references, client work) in one dependable launch.
- **Baseline Status:** Substantial (`workspace.ts`, `p2.ts:26-33`, `p2_workspace_automation.test.ts`).
- **Gaps:**
  1. App groups with explicit dependency ordering and `wait_for_process` timeout safeguards.
  2. Cycle detection in dependency DAGs.
  3. Variable interpolation (`${projectDir}`, `${date}`) with validation and strict prohibition of shell expansion.
  4. Import/export workspace as versioned JSON with path review, malicious JSON rejection (path traversal / prototype pollution), and secret stripping.
  5. Workspace restore reporting with honest limitations (inability to restore arbitrary third-party window state).
- **Risks:** Path traversal in workspace JSON or malicious executables; hanging processes. Mitigated by strict path validation, cycle detection, and spawn timeouts.
- **Effort:** 1.5 days. **Order:** 2.

---

### P2.3 — Browser Awareness and Blocking
- **Goal:** Optional domain-level awareness and blocking that is secure, private, and fails open.
- **Baseline Status:** Complete baseline (`src/main/services/browser_bridge.ts`, `p2_browser_awareness.test.ts`).
- **Gaps:**
  1. Manifest V3 extension bundle packaging (`content/extension/`) with declarativeNetRequest dynamic rules.
  2. Fail-open verification: extension halts blocking and displays status if app terminates or bridge closes.
  3. Strict eTLD+1 domain stripping option (zero URL path, query string, or page content collection).
  4. Explicit browser tracking consent toggle (off by default) and incognito exclusion verification.
- **Risks:** Local port hijacking or DNS rebinding; user lockout. Mitigated by Host header validation, timingSafeEqual pairing checks, and fail-open design.
- **Effort:** 1.5 days. **Order:** 3.

---

### P2.4 — Calendar Integration
- **Goal:** Plan the day around real meetings and suggest focus blocks — with explicit consent.
- **Baseline Status:** Complete baseline (`p2.ts:1599-1799`, `src/main/engines/calendar_engine.ts`, `p2_calendar.test.ts`).
- **Gaps:**
  1. Complete cache deletion on disconnect (zero orphaned meeting records).
  2. Separate toggle for meeting titles (stores only busy status when titles are disabled).
  3. Suggestions strictly require user confirmation before any calendar event write (write scope off by default).
  4. Delta link and syncToken expiration recovery testing with fixture responses.
- **Risks:** Token leakage in renderer or logs; stale calendar cache. Mitigated by DPAPI safeStorage and incremental sync tokens.
- **Effort:** 1.5 days. **Order:** 4.

---

### P2.5 — Focus Protection
- **Goal:** Help users protect focus without trapping them.
- **Baseline Status:** Substantial (`p2.ts:180-205`, `src/main/engines/protection_engine.ts`, `p2_focus_protection.test.ts`).
- **Gaps:**
  1. Three distinct modes: Gentle (prompts only, default), Guarded (block pages with easy override), Strict (opt-in delay + reason prompt + emergency exit).
  2. Hard exemption enforcement: operating system, developer processes, and CaughtYouSlacking can never be blocked or terminated.
  3. Ending or crashing a focus session immediately lifts all protection rules.
  4. Local override audit history (`p2_protection_history`).
- **Risks:** Accidental closing of unsaved user work or system lockup. Mitigated by non-destructive warnings and strict system process exemptions.
- **Effort:** 1 day. **Order:** 5.

---

### P2.6 — Analytics, Export, Backup and Restore
- **Goal:** Understand trends and never lose data.
- **Baseline Status:** Substantial (`src/main/engines/analytics_engine.ts`, `reports.ts`, `p2_analytics_portability.test.ts`).
- **Gaps:**
  1. Staged database restore: validate checksum $\to$ restore into staging DB $\to$ run migrations $\to$ integrity check $\to$ user confirmation $\to$ atomic file swap with pre-restore backup.
  2. Live backup execution using SQLite Online Backup API (`VACUUM INTO` or `backup()` stream), never raw file copies while open.
  3. Block backup/restore while a focus session, break, or routine is running.
  4. Multi-format exports: CSV per entity, PDF summary report, versioned full JSON.
- **Risks:** SQLite file corruption during live backup; data loss on restore. Mitigated by staging DB verification and pre-restore rollback backups.
- **Effort:** 2 days. **Order:** 6.

---

### P2.7 — Customization Profiles
- **Goal:** Users shape the app to their role and taste.
- **Baseline Status:** Substantial (`src/main/engines/customization_engine.ts`, `p2_customization.test.ts`).
- **Gaps:**
  1. High-contrast theme compliance checks ($\ge 4.5:1$ text contrast).
  2. Role presets (Student, Developer, Freelancer, Writer/Designer, General) bundling durations, rituals, workspaces, and Scout style.
  3. Applying presets previews changes and never deletes user tasks or notes.
  4. Export/import customization settings bundles (strictly excluding personal productivity data).
- **Risks:** Accidental overwrite of preferences. Mitigated by live preview and per-section reset controls.
- **Effort:** 1 day. **Order:** 7.

---

### P2.8 — Diagnostics and Performance Budgets
- **Goal:** The app stays fast and problems are easy to report without leaking private data.
- **Baseline Status:** Basic (`readiness.ts`).
- **Gaps:**
  1. Synthetic 1-year dataset generator ($> 1,000$ sessions, 5,000 tasks, 100,000 activity segments).
  2. Performance budgets verification: startup $< 2.5$ s, idle CPU $< 1\%$, query duration $< 50$ ms on 1-year data. Documented in `docs/PERFORMANCE.md`.
  3. Dedicated in-app diagnostics view: monitor status, extension bridge, DB size, SQLite integrity check, sanitized error logs.
  4. Diagnostic bundle export with strict redaction (task titles, paths, and journal notes replaced with sanitized placeholders).
- **Risks:** Diagnostic bundles leaking personal data. Mitigated by automated redaction filter tests.
- **Effort:** 1.5 days. **Order:** 8.

---

### P2.9 — Security Hardening, Privacy Dashboard and Data Lifecycle
- **Goal:** Pass a rigorous security and privacy review before Phase 4 (P3) adds cloud synchronization.
- **Baseline Status:** Partial.
- **Gaps:**
  1. Produce `docs/security/THREAT_MODEL_LOCAL.md` (STRIDE analysis over main, renderer, monitor, bridge, extension, OAuth, filesystem).
  2. Electron security hardening: verify fuses (`RunAsNode` disabled, cookie encryption enabled), verify ASAR integrity, and safe `openExternal` allowlists.
  3. IPC fuzzing test suite against all registered IPC handlers.
  4. Privacy dashboard view: categorized breakdown of stored data, retention policies, and "Delete Everything" action with post-delete verification.
- **Risks:** IPC privilege escalation or malicious URL injection. Mitigated by strict Zod schema validation and protocol allowlists.
- **Effort:** 2 days. **Order:** 9.

---

### P2.10 — Internationalization and Time Correctness
- **Goal:** Ready for multiple languages; all dates and durations correct everywhere.
- **Baseline Status:** Timezone utilities in `schedule.ts`, i18n keys in `content_schema.ts`.
- **Gaps:**
  1. Setup `i18next` framework with English base and pseudo-locale (`qps-ploc`) for testing UI expansion and truncation.
  2. Locale-aware number, date, and duration formatting via native `Intl`.
  3. Ensure all stored instants are ISO 8601 UTC.
  4. Timezone shift verification test: user flies across international date line / timezones (e.g. Kolkata $\to$ London) and historical data remains intact.
- **Risks:** UI clipping under translated strings or incorrect date bucket attribution across DST boundaries.
- **Effort:** 1.5 days. **Order:** 10.

---

### P2.11 — P3 Readiness Hooks
- **Goal:** Make Phase 4 (P3: cloud accounts, sync, teams) safe and cost-effective without adding any cloud code or remote dependencies.
- **Baseline Status:** Not started.
- **Gaps:**
  1. In-process Domain Event Bus in main process with typed events and ordered subscribers.
  2. Add UUIDv7 stable ID column and backfill migration for syncable tables (`projects`, `tasks`, `daily_plan_items`, `workspace_presets`, `routines`).
  3. Add `updated_at` (UTC ms) and `deleted_at` (soft-delete tombstones) columns.
  4. Author in-code Data Classification Registry: tagging every table and column (`local_only` | `personal_private` | `shareable`).
  5. Local feature-flag service for future cloud features (default off).
  6. Author `src/main/cloud/README.md` documenting P3 interfaces with zero remote dependencies.
- **Risks:** Premature cloud dependencies or data classification omissions. Mitigated by dependency diff assertion tests.
- **Effort:** 2 days. **Order:** 11.

---

## 4. Phase 3 (P2) Release Gate Criteria

Recorded in `docs/phases/P2_GATE.md`:
1. **Full Automated Suite**: All P0, P1, and P2 tests pass with zero regressions.
2. **Packaged Windows VM Installation**: NSIS installer succeeds on clean Windows 10/11 environment.
3. **End-to-End User Journeys**: Routine automation fires once; advanced workspace with dependency groups launches; browser extension pairs, blocks, and fails open; calendar connects and syncs; database backup and staged restore succeeds.
4. **Privacy Dashboard Truthfulness**: Data displayed in the privacy dashboard accurately reflects physical SQLite records.
5. **Zero Remote Leaks**: Network audit confirms network calls are restricted exclusively to calendar providers after explicit user consent.
