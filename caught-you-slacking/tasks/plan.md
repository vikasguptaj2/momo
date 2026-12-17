# CaughtYouSlacking — Engineering Audit and Delivery Plan

**Date:** 2026-11-22
**Active application:** `caught-you-slacking/`
**Authority:** The user's current product request and clarifications take precedence over older planning docs. The attached review and ordered development pack are evidence and design context, not independent instructions.

## Executive summary

The active Windows desktop app is a substantial local P0–P2 product built on Electron, React, TypeScript, SQLite/better-sqlite3, Drizzle, Zod, a .NET monitor, and a browser extension. It is not yet an account or cloud-sync product: there are no Supabase SDK imports, cloud modules, Supabase SQL migrations, account ownership fields, or sync outbox in the active source. Authentication, ownership and sync must be added as complete, tested vertical slices.

The user has clarified that **new installations require verified accounts**, using **Google or email/password**, while **existing local data must be preserved and safely attached to an account**. After first successful authentication, users must continue offline and sync queued changes on reconnection. Supabase is the cloud system of record; SQLite is the local working replica. The app is intended for **all ages**. These decisions supersede older docs that proposed optional login, a local-only launch, or an 18+ account limit.

The first release gate is stabilization: remove the credential from the current audit document, handle public Git history after rotation, fix the red typecheck and request/path edge cases, and upgrade vulnerable test tooling. Then establish one reliable SQLite migration chain before changing data ownership. Auth and sync must not be placed in front of today's app until the data migration and rollback path are proven.

## Repository and evidence baseline

- The Git repository is `C:\Users\vikas\Downloads\CaughtYouSlacking-P2-Implementation\CaughtYouSlacking-P2-Implementation`.
- The active app specified by the user is `caught-you-slacking/` (229 tracked files). The repository root also contains an older duplicate app (85 tracked files); CI and product changes should target the nested active app until the duplicate is formally archived or removed with a recovery path.
- No applicable `AGENTS.md` or `CaughtYouSlacking_Codex_Master_Brief_2026-11-22.md` was found in the repository or nearby Downloads search. The user-supplied codebase review, ordered docs, and pasted product vision were read and cross-checked.
- Baseline environment: Windows, Node 24.19.0, npm 11.17.0, .NET SDK 10.0.404; app declares Node `>=22.12.0`, npm `>=10.0.0`.
- `npm run typecheck`: **fails**, one `UserProfile` fixture in `src/main/services/p2_advanced_workspaces.test.ts` lacks `createdAt` and `updatedAt`.
- `npm test`: **passes**, 47 files / 672 tests on Windows. This differs from the attached review's older Linux result of four failures; the bridge issue remains visible in source and needs a regression test for byte-based limits and connection handling.
- `npm run validate:content`: **passes**, 19 tests.
- `npm run build`: **passes**; electron-builder rebuilt `better-sqlite3` for Electron x64. Renderer output includes a 1.15 MB JavaScript chunk and a 663 KB styles chunk, with a Vite chunk-size warning.
- `npm run native:publish`: **passes**, self-contained `win-x64` .NET monitor publish.
- `npm audit`: production dependencies have **0 known advisories**; full dependency tree has **2 critical and 7 moderate** advisories in test/build tooling. Current direct Vitest is 3.2.7; the critical Vitest/Tinypool findings are fixable by a major-version update, so review the official migration notes and run the complete suite after upgrading.
- Local migration surface is split: `storage.ts` tracks six versions; service constructors create 38 P1/P2 tables and issue 73 ad-hoc `ALTER TABLE`s; `migrations/0001–0007.sql` are not the active migration runner. This is a P3 data-integrity blocker.
- There are 256 main-process IPC handlers. No Supabase or Cloudinary client code is present. Renderer/main security and Zod IPC boundaries exist, but cloud ownership, RLS, session handling and server-authorized uploads do not.
- The current tracked `docs/IMPLEMENTATION_AUDIT.md` has been scrubbed, but its credential-bearing version remains in public Git history. The ignored local `.env` has had its Cloudinary variables removed; the Supabase URL is main-process-prefixed and the anon/publishable key remains empty. Credential values are deliberately omitted from this plan and all reports.
- The connected Supabase account cannot access the project referenced by the app's local `.env`; its project is not among the connected projects. Local implementation can proceed, but hosted schema, Auth, SMTP, OAuth redirect and RLS verification/deployment require access to the correct project.

## Architecture decisions for this delivery

1. **Preserve the stack and active app boundary.** Keep Electron, React, SQLite/Drizzle, .NET and the MV3 extension. Refactor only when evidence shows a security or maintainability need.
2. **Verified account gate for new installs.** Email/password and Google sign-in are required for a new installation before the app opens its productivity workspace. Verification must be checked from Supabase Auth state, not renderer claims.
3. **Existing local data is not discarded or exposed.** Before binding it to an account: checkpoint and back up the SQLite database, verify integrity, show the user what will be associated, migrate in a transaction, and preserve a recoverable backup until cloud sync is confirmed. Failure rolls back to the existing local database.
4. **Offline after first successful verification.** Persist Supabase session material only through an Electron main-process `safeStorage` adapter. Renderer IPC returns a sanitized session summary and never access/refresh tokens. When offline, local reads/writes continue; the durable outbox remains queued and retries idempotently when online. An expired session may block cloud operations without destroying local access.
5. **Supabase owns cloud records; SQLite is the local replica.** Syncable entities get stable IDs, account ownership, version/tombstone fields and an outbox. Server authorization is enforced by RLS and narrowly scoped RPC/Edge Functions. The specific conflict policy is selected per entity and tested; timestamps alone are not a conflict protocol.
6. **All ages are a product requirement.** Replace the proposed 18+ restriction with age-aware onboarding, data minimization, default-private sharing, no open chat, and a configurable guardian-consent gate where required. Do not invent one global legal age or claim compliance. The exact jurisdiction/consent provider and launch readiness require qualified review before cloud accounts are opened to children.
7. **Sensitive records stay local or require separate explicit consent.** Detailed monitor data, window titles, browser domains, journals, mood and private Scout memories are not team-shareable. Any future personal-cloud sync for these categories needs a separate consent and retention design.
8. **Cloudinary signing stays server-side.** Desktop code may receive short-lived upload parameters from an authenticated Edge Function, but never Cloudinary API secrets. Asset ownership and deletion follow the Supabase user record.
9. **No hosted destructive action in this session.** Do not alter production Supabase schema, publish an Edge Function, or force-push rewritten Git history without the correct project access and a reviewed recovery path.

## Dependency graph

```text
Credential rotation + current-source cleanup
                    │
P2 stability + Windows CI + dependency remediation
                    │
Single tested SQLite migration runner (v6 → latest, no loss)
                    │
Auth/session gate + account ownership + reversible local-data binding
                    │
Supabase schema/RLS + pgTAP authorization gates
                    │
Durable outbox + idempotent sync + conflict/revocation handling
                    │
Profiles/media + privacy controls
                    │
Age-safe Spaces, Focus Rooms, Buddy Pairs, Squads and Dev Teams
                    │
Diagnostics, UX performance, accessibility and release signing
```

## Prioritized backlog

### Phase 0 — Contain exposure and restore a trustworthy baseline

#### Task 0.1 — Remove current credential exposure and prepare history cleanup

**Acceptance:** Replace the credential-bearing audit with a source-based, value-free audit; scan the working tree and build output with a secret scanner; document the exact rotation and history-cleanup steps. Do not print or re-commit the exposed value.
**Verification:** Current tree scan finds no live credential; confirm `.env` stays ignored; verify `origin/main` history remains flagged until rewritten.
**External action:** Rotate the Cloudinary API secret, update the server-side secret store, then coordinate a backed-up history rewrite and force-push. A local doc edit cannot erase a credential from a public commit.

#### Task 0.2 — Restore typecheck and harden the loopback body limit

**Acceptance:** Complete the test profile fixture; reject oversized `Content-Length` before parsing, count actual bytes for streamed bodies, close/drain oversized connections consistently, and preserve later requests. Add regression coverage for multibyte UTF-8 and oversized streaming requests.
**Verification:** `npm run typecheck`, focused bridge/workspace suites, and `npm test` pass.

#### Task 0.3 — Make shareable Windows paths host-independent

**Acceptance:** Use Windows path semantics when producing shareable executable basenames; retain the full local paths only in the intentionally private `machinePaths` field.
**Verification:** Shareable export tests pass with Windows-style paths on Windows and non-Windows runners.

#### Task 0.4 — Patch vulnerable test tooling and add Windows CI

**Acceptance:** Upgrade to a patched Vitest release after reviewing its official migration notes; lock the resolved version; add CI for install, typecheck, unit/content tests, production build, .NET `win-x64` publish, and gitleaks. Do not use a forced audit fix.
**Verification:** Full Windows job passes; `npm audit --omit=dev` remains clean; full audit has no unmitigated reachable critical/high finding. Packaging-chain moderate advisories are triaged individually.

### Phase 1 — Make SQLite migrations safe for account data

#### Task 1.1 — Consolidate local schema migration history

**Acceptance:** Move P1/P2 table creation and column changes into one ordered, forward-only migration runner; remove service-constructor DDL and swallowed `ALTER TABLE` failures; make migration state transactional and inspectable. Retain a recovery copy before any table rebuild.
**Verification:** Upgrade a real v6 fixture with representative P0/P1/P2 rows through latest; assert row counts, keys, indexes, foreign keys, settings, and `PRAGMA integrity_check`; rerun migrations without duplication.

#### Task 1.2 — Define local account isolation

**Acceptance:** Every cloud-owned local row is partitioned by Supabase user ID or isolated in a per-account DB; account switching cannot reveal the previous user's cache. Existing unclaimed local data has a single explicit, atomic bind flow.
**Verification:** Cross-account tests prove all CRUD, exports, search, reports, background jobs, browser bridge and recovery paths stay within the active owner.

### Phase 2 — Verified Supabase authentication and desktop lifecycle

#### Task 2.1 — Main-process Auth contract and encrypted sessions

**Acceptance:** Add typed/Zod-validated auth IPC for registration, login, verification state, session status, refresh and logout. Initialize `supabase-js` only in Electron main with PKCE and a `safeStorage` backed custom storage adapter; fail closed if secure storage is unavailable. Never send credentials or tokens to renderer logs, storage or UI state.
**Verification:** Mocked Auth tests cover invalid input, token refresh rotation, storage failure, expired/revoked sessions, logout offline and renderer token non-exposure.

#### Task 2.2 — Email/password and Google OAuth

**Acceptance:** Email/password registration requires email verification; login rejects unverified email; password recovery uses a validated one-time callback. Google OAuth uses system browser, registered custom protocol, state/PKCE checks, and code exchange only in main.
**Verification:** Unit tests cover callback parsing/replay/forgery; local Supabase Auth tests cover signup, verification, login and recovery. Hosted provider tests run only after the user configures Google OAuth and SMTP.

#### Task 2.3 — Account gate, offline access and safe account deletion

**Acceptance:** New installs cannot open the app before a verified session. An already verified device can work offline with its isolated SQLite replica; sync remains queued until online. Account deletion runs server-side, revokes refresh sessions, deletes cloud/profile/media rows, then asks the client to erase that account's local cache after success.
**Verification:** Electron UI-level tests cover gate states, offline start, session expiry, logout, recovery and deletion failure rollback. Backend tests cover deletion authorization and retention cleanup.

### Phase 3 — Reversible local data binding and reliable sync

#### Task 3.1 — Local data migration consent and recovery

**Acceptance:** Before data binding, show the signed-in account and record categories; back up, integrity-check, migrate ownership, and maintain a retryable migration marker. Never auto-merge two account datasets.
**Verification:** Crash injection at every migration checkpoint proves retry safety and no loss; cancelling leaves the old local database usable.

#### Task 3.2 — Cloud schema, explicit grants and RLS

**Acceptance:** Versioned Supabase SQL migrations define ownership, constraints, indexes and RLS on every exposed table; grants are explicit; no service-role key ships in the app. Every table has tests for allowed/denied roles and cross-user access.
**Verification:** `supabase test db`/pgTAP and security advisors pass on a development project before production migration.

#### Task 3.3 — Durable outbox and conflict-safe sync

**Acceptance:** Local writes commit with durable outbox intents; each operation is idempotent; retry/backoff and cursor persistence survive crash/offline cycles; tombstones propagate deletes; server changes apply transactionally. Conflicts follow entity-specific user-safe policies.
**Verification:** Multi-device concurrency tests, duplicate delivery, auth expiry, network loss, revoked device, partial batch and clock skew tests converge without duplicated or silently lost edits.

### Phase 4 — Profiles, media and privacy controls

#### Task 4.1 — Account profiles and deterministic Scout personalization

**Acceptance:** Sync editable, user-controlled identity/preferences/work context with explicit field allowlists; derived suggestions explain their data basis and remain deterministic. Sensitive activity is excluded by default.
**Verification:** RLS and account-switch tests plus profile export/correction/deletion tests.

#### Task 4.2 — Signed image upload and ownership cleanup

**Acceptance:** Authenticated Edge Function authorizes a short-lived signed upload; validates file type/size and binds asset metadata to the user; no Cloudinary secret or signing algorithm runs in desktop renderer/main. Account deletion removes assets.
**Verification:** Function tests reject unauthorized, oversized, wrong-type and cross-user operations; package scan finds no provider secret.

### Phase 5 — All-ages social safety and P3 collaboration

#### Task 5.1 — Age-aware consent and safe defaults

**Acceptance:** Collect the minimum age/guardian data needed; implement configurable jurisdiction policy, verifiable guardian consent where required, consent withdrawal, age-appropriate copy, private-by-default discovery and safe account deletion. No child-focused behavioral advertising or silent monitoring.
**Verification:** Policy tests cover age bands, guardian denial/withdrawal, consent expiry and data minimization. Launch remains gated on qualified jurisdiction-specific review.

#### Task 5.2 — Spaces and collaboration foundation

**Acceptance:** One Space primitive supports Buddy Pairs, Study Squads, Dev Teams and custom use with explicit role permissions, invites, blocks, member removal and no private activity surveillance. Focus Rooms expose only chosen presence/reactions; no free-text chat in the initial release.
**Verification:** RLS isolation, invite abuse, revocation, safety/reporting, room capacity and multi-device conflict suites pass.

### Phase 6 — Finish P2 and desktop product quality

#### Task 6.1 — Diagnostics, privacy dashboard and lifecycle

**Acceptance:** Show what is local/synced/shared, monitor and bridge health, DB integrity/size, retention and delete/export controls. Diagnostics redact titles, paths, secrets, journal text and identifiers.
**Verification:** Redaction tests, erase/export end-to-end tests and synthetic-data performance budgets.

#### Task 6.2 — User-centered navigation, Home and performance

**Acceptance:** Default Home makes today's mission, quick start, current focus and resume context clear; persona presets adapt the visible prompts without locking users into a role. Lazy-load routes and measure startup/RAM/CPU before optimization.
**Verification:** Electron E2E journeys, accessibility checks and measured Windows startup/idle performance.

#### Task 6.3 — Release safety

**Acceptance:** Signed x64 installer, upgrade path, rollback guidance, CI secret/dependency scans, privacy policy and support diagnostics.
**Verification:** Clean Windows 10/11 VM install/upgrade/uninstall, x64 PE check, auto-update signature validation and end-to-end account/sync release gate.

## Product insights to carry into design

- Make “resume where I left off” a first-class flow: last mission, one-click workspace, last approved breadcrumb and a 10-minute restart option. This directly supports work continuity without rewarding screen time.
- In Focus Rooms, show presence and opt-in reactions only. A useful next-gen differentiator is a **shared mission checkpoint** (what each person chose to finish) with private personal metrics hidden by default.
- Use Scout for transparent, evidence-based suggestions (“your last 6 sessions averaged 38 minutes; use 40?”), with a visible source and one-tap dismiss/undo.
- For all ages, make privacy choices understandable in plain language, default profiles private, avoid open discovery/chat, and make guardian controls narrow and revocable rather than granting access to private productivity history.

## Risks and external dependencies

| Risk/dependency | Impact | Mitigation / action |
|---|---|---|
| Cloudinary secret exists in public Git history | Credential can be abused even after deleting the document | Rotate API secret now; update server environment; then rewrite and force-push history with a preserved backup ref and coordinate collaborators. |
| Supabase project not accessible through current connector | Cannot inspect/deploy hosted schema/Auth or verify RLS remotely | Connect the project referenced by local configuration or grant this session project access; no hosted writes are made until then. |
| Google OAuth app and production SMTP need configuration | Hosted OAuth/verification cannot pass end-to-end | Configure provider credentials, callback allowlist and custom SMTP in Supabase; never put Google client secret in desktop app. |
| All-ages accounts span multiple legal regimes | Wrong age/consent flow creates launch risk | Build configurable age/consent controls; have qualified counsel approve jurisdiction policy and verification method before enabling accounts for minors. |
| SQLite schema is created in service constructors | Upgrade failures can strand existing users | Consolidate migrations and prove from v6 copies before ownership changes or auth gating. |
| Dependency advisories are in dev/build tooling | Build/test exposure and CI supply-chain risk | Upgrade Vitest with official migration guidance; triage `electron-builder` chain without force-downgrading. |
| Giant renderer pages and bundle | Slow loading and risky future changes | First measure; then lazy-load routes and split files in independent UI slices. |

## Official references checked

- Supabase [Auth sessions](https://supabase.com/docs/guides/auth/sessions), [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [email/password](https://supabase.com/docs/guides/auth/passwords), and [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
- Supabase [Changelog](https://supabase.com/changelog.md): new public tables require explicit Data API exposure/grants; use RLS and explicit grants together.
- Vitest [migration guide](https://vitest.dev/guide/migration/) for major-version changes and runtime prerequisites.
- India [Digital Personal Data Protection Act](https://egazette.gov.in/WriteReadData/2023/248045.pdf) and [Digital Personal Data Protection Rules, 2025](https://egazette.gov.in/WriteReadData/2025/267650.pdf?v=20261014102521); US FTC [COPPA guidance](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions); EU Commission [children's data information](https://commission.europa.eu/law/law-topic/data-protection/information-individuals_en). These are reference material, not a substitute for launch counsel.
