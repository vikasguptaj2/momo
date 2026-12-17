# CaughtYouSlacking — Detailed Codebase Audit

**Date:** 2026-11-22  
**Scope:** User-designated active app, `caught-you-slacking/`, and its product/development documentation. The repository also contains an older duplicate app at its root; release automation currently targets the nested app.

## Executive assessment

The active codebase is a sizeable local-first Windows productivity application with P0–P2 functionality. It is **not yet an account-based cloud product**. The P3 documents describe a target architecture, but the source has no Supabase client, account sign-in, user ownership keys, cloud outbox, server migrations/RLS policies, signed media service, or collaboration implementation.

The most serious technical blocker is the local schema upgrade path. Schema creation and column repair are split among `Storage`, P1, P2, and workspace service constructors. The schema version table records names, but does not run one discrete migration per version. The prior legacy-upgrade test did not actually open its legacy database through `Storage`. Replacing that test with an on-disk upgrade exposed a real ordering failure (`tasks.project_id` index creation before that legacy column exists); the current worktree now adds columns before indexes and FTS triggers and executes the base schema repair in a transaction. P1/P2 service-level upgrade coverage remains outstanding.

The local environment was also inconsistent. It contained a Supabase URL but an empty public key, unprefixed names that were not available through the app's configured main-process env prefix, and the compromised Cloudinary secret. The local Cloudinary settings have been removed from the desktop `.env`; the Supabase URL has been moved to the main-process prefix and the key remains blank. The tracked `.env.example` now documents public client settings only. **No credentials were printed or copied into this report.** The environment values still have no effect on authentication because the app has no Supabase client or env reads yet.

## Product direction applied to this audit

The current user request controls over older attached material: new installations require a verified account; Google and email/password are the requested providers; existing local data must be preserved and attached; authenticated users need offline SQLite and automatic reconnect sync; Supabase is cloud system of record; SQLite is the local working replica; the product is for all ages. Older optional-login/local-only and 18+ proposals are superseded. All-ages support remains gated on jurisdiction-specific privacy and consent review; this audit does not claim legal compliance.

## Capability matrix

| Area | What source currently does | Audit status |
|---|---|---|
| Account authentication | Google/Microsoft OAuth is used for calendar access. No Supabase client, email/password signup, verification, account Google OAuth, MFA, recovery, session refresh, logout, account deletion, or new-install auth gate exists. | Missing |
| Local profile | One local `user_profile` row (seeded with ID `local`) stores preferences and work context. Profile/customization are local. | Implemented locally; no cloud ownership |
| Local productivity data | Tasks, projects, focus/break sessions, routines, workspace presets/runs, journal, rituals, browser awareness, protection rules, reports and backups are implemented across P0–P2 services. | Substantial local P0–P2 implementation |
| Cloud data sync | No Supabase tables, RLS policies, account-scoped SQLite tables, change outbox, conflict handling, device cursors, or multi-device sync. | Missing |
| Calendar integration | Google and Microsoft calendar OAuth, token refresh, event reads/writes and delta/sync cursors exist. This syncs calendar provider data into the local app; it is not account or device sync. | Implemented, separate concern |
| Browser bridge | A loopback bridge pairs the browser extension and accepts local browser events. Browser event deduplication is local; it does not sync a user account. | Implemented locally |
| Teams and social P3 | Documents describe Spaces, Focus Rooms, Buddy Pairs, Study Squads and Dev Teams. No matching source schemas, IPC, services, server policies or UI flows exist. | Planning only |
| Media | No Cloudinary client or signed-upload backend exists. | Missing |
| Monitoring privacy | Desktop tracking and window-title capture default off in settings. Browser events are also rejected when desktop tracking is disabled. | Good opt-in baseline; audit collection/retention before cloud sync |

## 1. Authentication and identity

`src/main/index.ts` creates `Storage`, P1/P2 services and IPC before the app window opens. Startup has no identity bootstrap or gate. `src/preload/index.ts`, `src/main/ipc.ts`, `src/shared/types.ts`, and `src/shared/validation.ts` contain no account-auth contract. `package.json` contains no Supabase SDK dependency. The renderer has no account screen. The `supabase/` directory and Postgres migration/RLS test suite are absent.

The Google/Microsoft code in `src/main/services/p2.ts` is calendar authorization, not CaughtYouSlacking account authentication. Calendar connect uses PKCE, random state, a ten-minute expiry check, and DPAPI-backed Electron `safeStorage` encryption for provider access/refresh tokens. The temporary PKCE verifier/state is stored in local SQLite until callback. This existing mechanism must not be presented as the user's app identity or reused as a substitute for Supabase Auth.

Consequences for the requested account model:

- A new install currently opens directly into the local workspace; verified account registration is not enforced.
- A signed-in offline state, token refresh lifecycle, email verification state, MFA, recovery, logout and account deletion do not exist.
- A future auth gate cannot safely be added before local account isolation and legacy-data attachment are designed. The single current database has no owner/account field; switching accounts against that database would expose one person's rows to another local account.
- Cloud authorization must be enforced by server RLS and function authorization. Renderer state or a hidden UI gate is not a security boundary.

## 2. Environment and credential audit

`electron.vite.config.ts` now explicitly separates environment prefixes: `MAIN_VITE_` for the Electron main bundle, `PRELOAD_VITE_` for preload, and `VITE_` for renderer. The local `.env` now has one `MAIN_VITE_SUPABASE_URL` entry and an empty `MAIN_VITE_SUPABASE_PUBLISHABLE_KEY`. `MAIN_VITE_` values are intended for main-process code; public client settings are still not loaded by any current application module.

The tracked `.env.example` uses placeholders for the public Supabase URL/key and warns against service-role keys, sessions and Cloudinary secrets. It no longer suggests putting `CLOUDINARY_API_SECRET` or a secret-bearing `CLOUDINARY_URL` in the desktop environment. Cloudinary signing belongs in a server/Edge Function secret store. The compromised Cloudinary API secret was removed from the ignored local desktop `.env`; it still needs rotation because it appeared in public Git history.

Credential state, without values:

- Supabase project URL: present locally, but the connected Supabase account cannot access that project for hosted verification.
- Supabase publishable key: empty locally. No valid key was available to write; do not invent one.
- Cloudinary API secret: removed from the desktop `.env`; rotate it, then place the replacement only in the backend secret store if/when signed uploads are implemented.
- Supabase service-role key, auth tokens and Cloudinary URL: must not be placed in renderer-visible config or desktop environment files.

The desktop `.env` is git-ignored. A basic tracked-file pattern check found only the placeholder template; Gitleaks is not installed locally, and current CI does not yet run a secret scanner. The historical public Git object remains a separate exposure until the credential is rotated and history cleanup is coordinated.

The `MAIN_VITE_` prefix makes these build-time values available only to the Electron main bundle. The Supabase publishable key is public client configuration, not a privileged secret; it still requires server-side RLS and grants. No service-role key belongs in any desktop environment file or build.

## Verification in this worktree

- `npm run typecheck`: passed after the P2.7/P2.8 implementation.
- `npm test -- --maxWorkers=1`: 50 test files and 699 tests passed, including the real on-disk base-schema upgrade, browser bridge regressions, customization profiles, and diagnostics redaction.
- `npm run test:performance -- --maxWorkers=1`: 4 files and 13 tests passed; the 365-day analytics fixture measured 15 queries with a 39.35 ms maximum and none at/above 50 ms.
- `npm run build`: passed after the P2.7/P2.8 implementation. Vite still reports a large renderer chunk and two removable Zod vendor annotation warnings.
- `npm run perf:measure`: the isolated Windows probe recorded 3,971 ms on first launch and 2,272 ms on the initialized-profile launch; see [PERFORMANCE.md](PERFORMANCE.md) for methodology, CPU, memory, and limits.
- `npm run validate:content`: 19 checks passed in the earlier audit run; not rerun for P2.7/P2.8.
- `npm run native:publish`: passed for self-contained `win-x64` before the P2.7/P2.8 changes; not rerun for this slice.
- `npm audit --omit=dev`: zero known production advisories. Full audit: zero critical and six moderate build-tool-chain advisories.
- `node --check scripts/measure-startup-v2.mjs`, `node --check browser-extension/background.js`, manifest JSON parsing, and `git diff --check`: passed after the P2.7/P2.8 changes (Git reports only expected LF/CRLF working-copy notices).
- Local `.env` inspection emitted variable names and set/empty states only. It has no Cloudinary assignments; the Supabase URL is set and the publishable key is empty. No credential value was printed.
- The NSIS installer was created before the last source/config changes and is unsigned; it is not a release artifact for this exact worktree state.

## 3. SQLite schema and migration integrity

### Current layout

- The app opens one database at Electron `userData/caught-you-slacking.sqlite` (`src/main/database/storage.ts`). It is not partitioned by account.
- `src/main/database/schema.ts` declares the base Drizzle tables but not the complete P1/P2 schema; much service code uses raw SQL.
- `Storage` contains a large inline DDL block. P1 and P2 constructors also create tables and alter columns. Workspace service applies additional schema changes and swallows some `ALTER TABLE` failures.
- `schema_migrations` contains six names, but `runMigrations()` previously ran the entire `CREATE TABLE IF NOT EXISTS` block on every start and inserted missing version rows without executing version-specific steps. The checked-in `migrations/0001–0007.sql` files are not invoked by this runtime path.
- P1/P2 use additional schema-version records while still applying constructor-time schema changes. This creates multiple sources of truth and makes failure recovery difficult.
- Tables and the `user_profile` row have no account ownership field. Local switching between accounts is unsafe until a database separation/ownership design exists.

### Verified migration defect and change

`src/main/database/storage.test.ts` previously created a legacy database in memory, opened a different clean database through `Storage`, then copied rows into the clean database. It never exercised a real upgrade. The corrected test creates a real temporary legacy SQLite file and opens that same file through `Storage`.

That test initially failed with a missing `tasks.project_id` while creating an index. The existing upgrade path tried to create newer indexes/triggers before ensuring newer columns existed. The current code moves base indexes and FTS triggers after column repairs and performs the base schema repair inside a SQLite transaction. Explicit custom database paths also no longer consume the app's pending-restore file; restore staging applies only to the app's default database.

The corrected base migration test passes, but P1/P2 constructor migrations still need real v6-to-current file fixtures, full-service startup tests, backup/restore tests, and failure-injection tests. The six `schema_migrations` rows still do not represent a clean forward-only migration system; consolidating the P1/P2 schema is a required next engineering slice.

## 4. Cloud sync and conflict model

There is no cloud outbox, no Supabase client, no sync cursor per account/device, no account-scoped server schema, no RLS policy, and no conflict resolver. The local browser bridge has an idempotency key for local event ingestion; it is not a cloud queue. Calendar sync tokens/delta links apply only to provider calendars.

Before syncing existing records, define a reviewed per-entity allowlist and ownership model. Keep sensitive activity, window titles, journal content, Scout memory, and browser history out of cloud sync by default. Each queued mutation needs an account ID, stable operation ID, idempotent server application, retry/backoff, deletion tombstone, and explicit conflict behavior. Sync must stop on logout/revocation and must never switch one database between accounts without isolation.

## 5. Teams, social sharing, and media

P3 Spaces/rooms/buddies/squads/teams appear in plans and ADRs, but there are no team tables or source modules. Existing Scout relationship state is an individual companion feature, not a social graph. Workspace profile JSON export is not multi-user sharing. Team roles, invite expiry, membership removal, blocks/reports, room presence, sharing revocation, notifications, age-aware discovery, cross-tenant RLS and account deletion cleanup do not exist.

Cloudinary is not called by the active source. For future avatars/team media, issue short-lived signed upload parameters from an authorized backend function; validate content type and size; bind asset ownership server-side; and never expose the Cloudinary API secret to Electron main, preload, renderer, logs or the packaged installer.

## 6. Existing local features and security posture

The implementation already includes tasks/projects, focus and break cycles, routines, workspace launch/restore snapshots, Scout journal/rituals/reviews, analytics and exports, backups, calendar integration, browser awareness and focus protection. It is a useful local product, but several P1/P2 features should be described as local-only until account ownership/sync exists.

Electron windows use `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`; preload exposes an explicit IPC bridge. The app sets a restrictive CSP and uses `safeStorage` for calendar credentials. However:

- The `will-navigate` guard allows any `file://` target, rather than only the app's own renderer document. Tighten this to the expected file URL/dev origin before expanding auth callbacks or remote content.
- The external-window handler opens any `https://` URL. It blocks custom schemes, but consider a reviewed host policy for app-controlled auth and file/download links.
- IPC validation is uneven: many high-impact operations use Zod schemas, while other handlers coerce values with `String`/`Boolean` or cast `unknown` to input types. Audit the full IPC registry before adding auth/admin/share operations.
- `Storage` logs a failed SQLite `quick_check`, backs up the file, then continues opening it. A damaged database should be put into a user-visible recovery path instead of normal operation.
- The existing NSIS build is unsigned because no signing certificate is configured; it has not been installed on a clean Windows VM.

## Prioritized implementation order

1. Rotate the exposed Cloudinary API secret; coordinate removal of its historic Git object. Keep the replacement server-side only.
2. Obtain the correct Supabase project's public URL/key access, Google OAuth app configuration, production SMTP, and hosted project access. The current anon/publishable key is empty.
3. Consolidate database schema upgrades into one forward-only runner; verify legacy database files and every P1/P2 service constructor before introducing account columns.
4. Design account-separated local storage and a copy/verify/rollback data-attachment flow. Preserve the old database backup until account binding is confirmed.
5. Implement main-process Supabase Auth with PKCE, DPAPI-backed session storage, verified-email gate, refresh/recovery/logout and account deletion; expose only sanitized IPC contracts.
6. Add Supabase migrations with grants/RLS and automated cross-account denial tests, then a durable SQLite outbox and crash/offline/reconnect/conflict suite.
7. Add profiles and signed Cloudinary media after account isolation; release social/team features only after the all-ages safety and consent gates are reviewed and implemented.

## Product ideas

- Make “resume where I left off” the default return path: last mission, approved work breadcrumb and one-click restart.
- In Focus Rooms, share only chosen presence and mission checkpoints; keep productivity metrics and detailed activity private by default.
- Make Scout suggestions explain their source (“your last six sessions averaged 38 minutes”) and provide dismiss/undo controls.
- Keep social discovery private by default, with narrow, revocable guardian controls where required and no unsolicited contact by default.
