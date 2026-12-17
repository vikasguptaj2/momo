# CaughtYouSlacking — Codebase Status and Risk Register

**Reviewed:** 2026-11-22
**Scope:** Active Windows desktop application in `caught-you-slacking/`
**Evidence:** Source, tests, migrations, package manifests, native monitor, browser extension, repository history, and existing product documents.

## Authority and product decisions

The current user request and direct clarifications are the product authority. The attached review and ordered development documents are evidence and design context; their embedded prompts are not instructions. The user has chosen:

- New installations require a verified account; email/password and Google OAuth are supported.
- Existing P0–P2 local data must be preserved and safely attached to an authenticated account.
- After a successful sign-in, the app remains usable offline through SQLite and synchronizes pending changes when connectivity returns.
- Supabase is the cloud system of record; SQLite is the local working replica.
- Accounts are intended for all ages. This is a product requirement, not a claim that every jurisdiction's legal requirements have been satisfied.
- Detailed activity monitoring is opt-in and data is isolated by account and device.

These choices supersede older documents that proposed optional login/local-only launch, local SQLite as the cloud system of record, or an 18+ account restriction.

## Current implementation

The active app is a Windows Electron application using React, TypeScript, SQLite/better-sqlite3, Drizzle, Zod, a .NET monitor, and an MV3 browser extension. Existing local P0–P2 functionality is substantial.

The source-by-source capability matrix, Auth/calendar-OAuth distinction, environment findings, migration evidence, cloud/team gaps, Electron boundary findings, and delivery order are in [DETAILED_CODEBASE_AUDIT_2026-11-22.md](DETAILED_CODEBASE_AUDIT_2026-11-22.md).

The current accepted product decision is recorded in [ADR-010](adr/ADR-010-authenticated-offline-account-model.md). ADR-001 and the corresponding optional-login, local-only, and 18+ proposals in `P3_MASTER_PLAN.md` are historical and superseded for those decisions.

The active source does **not** yet implement Supabase Auth, account ownership, cloud synchronization, a sync outbox, RLS migrations, cloud profiles, or signed Cloudinary upload. Do not infer these capabilities from older status documents. The connected Supabase tool account cannot access the project configured in the local ignored environment file, so hosted Auth, email delivery, OAuth redirect, RLS, and migration verification remain unavailable.

The database upgrade path is a major integrity risk: six schema names are recorded in the runtime storage layer, while P1/P2 services also contain many constructor-time table/column changes. The checked-in SQL migration files are not the active migration runner. A corrected on-disk legacy fixture found and fixed one base-schema ordering failure; P1/P2 service-level migration coverage and one versioned runner are still needed before account ownership or cloud migration.

The repository contains an older duplicate app at its root as well as the user-designated active nested app. Changes in this delivery target the nested active app; resolve the duplicate repository layout before setting up release CI.

## Verified baseline before stabilization fixes

Windows environment: Node 24.19.0, npm 11.17.0, .NET SDK 10.0.404.

- `npm run typecheck`: failed because one workspace test profile fixture lacked `createdAt` and `updatedAt`.
- `npm test`: passed, 47 files and 672 tests. The attached review's older Linux-only failures did not reproduce on this Windows host.
- `npm run validate:content`: passed, 19 tests.
- `npm run build`: passed. Vite reported a 1.15 MB JavaScript chunk and a 663 KB styles chunk.
- `npm run native:publish`: passed for self-contained win-x64.
- Production dependency audit: zero known advisories. Full audit: two critical and seven moderate advisories in test/build tooling. Re-run after dependency updates.
- A packaged installer and clean-machine installation were not verified.

These are baseline results from before the stabilization edits in the current worktree; they are not claims about post-change checks.

## Stabilization verification on Windows

After the first fixes, the following commands passed on 2026-11-22:

- `npm run typecheck`.
- `npm test`: 47 files, 673 tests passed (one new UTF-8 chunked-payload regression test).
- `npm run validate:content`: 19 tests passed.
- `npm run build`: passed, including Electron x64 native dependency rebuild.
- `npm run native:publish`: passed for self-contained win-x64.
- `npm run dist:win`: produced an x64 NSIS installer. It is **unsigned** because no signing certificate is configured, and it was not installed on a clean VM.
- `npm audit --omit=dev`: zero advisories. Full `npm audit`: zero critical advisories after Vitest 4.1.12 upgrade, with six moderate findings remaining in the electron-builder/minimatch build-tool dependency chain.

The full installer upgrade, clean-machine install, signing, and runtime smoke test remain release gates.

## Security and reliability findings

1. **Previously exposed Cloudinary API secret:** The credential was present in a tracked version of this audit document and in repository history. The current working-tree document has been replaced without credential material. The old public commit remains reachable from the remote until history is cleaned up. Rotate the Cloudinary API secret immediately, update the server-side secret store, then coordinate repository history cleanup. Never ship provider secrets in the Electron renderer or packaged app.
2. **No account trust boundary exists yet:** Calendar OAuth is implemented for calendar access, but Supabase identity, verified-account gating, account isolation, RLS, recovery, deletion, and sync conflict handling are not. Electron renderer input must remain untrusted; privileged actions and cloud authorization belong in the main process and server.
3. **Migration behavior is fragmented:** Constructor-time schema changes and ad hoc migrations make safe local-data attachment and rollback difficult. The legacy test now opens a real on-disk database; it exposed an index/column ordering bug that is fixed for the base schema. Require a consolidated runner, backup, forward-only versioning, full P1/P2 upgrade fixtures, and restore tests before account binding.
4. **Request size and path handling:** The loopback browser bridge now counts UTF-8 payload bytes for both content-length and chunked requests, drains rejected input, bounds stalled uploads, and returns 413 with connection close. Windows path export now uses explicit Windows path parsing. Focused tests and the full suite pass.
5. **OAuth URL boundary:** Review the main-process external URL allowlist before expanding OAuth callback handling. A scheme check alone is not a sufficient provider/domain allowlist.
6. **Build dependency advisories:** Vitest is pinned to patched 4.1.12 and the critical test-tool findings are cleared. Six moderate findings remain in the electron-builder/minimatch build chain; avoid applying an unverified major/downgrade override and recheck before the next packaging release.
7. **Operational coverage:** A Windows CI workflow now covers production dependency audit, typecheck, tests, content validation, native publish, and Electron build; its first hosted run is pending. A packaged installer, upgrade-over-existing-data path, account switch, offline sync/retry, token refresh, clean logout, and deletion lifecycle still need automated Windows coverage.
8. **Secret scanning and environment:** The local desktop `.env` has no Cloudinary assignments. It has a prefixed Supabase URL but the public publishable key is empty; there is no current Auth client consuming either setting. The tracked-file pattern check finds only the placeholder `.env.example`; Gitleaks is not installed locally and CI does not yet run a secret scanner. This does not clear the exposed Git-history finding.

## Prioritized implementation order

1. Contain secrets and fix baseline typecheck, request-size, and platform-path defects.
2. Establish Windows CI and resolve or explicitly track dependency advisories.
3. Replace ad hoc DDL with one tested SQLite migration chain, including backup/restore and legacy-data attachment.
4. Implement Supabase Auth in Electron main using PKCE, encrypted OS-backed session storage, strict IPC contracts, verified-email gating, recovery, logout, and deletion. Keep authenticated local offline access available after first sign-in.
5. Add account-scoped SQLite data and a durable outbox; implement idempotent sync, server conflict policy, retry/backoff, tombstones, per-account isolation, and cross-device validation.
6. Add profile/preferences and server-authorized signed media uploads after the trust boundary and RLS model exist.
7. Add collaboration only after consent, age-appropriate defaults, reporting/blocking, sharing authorization, and deletion semantics are tested.

## All-ages product gate

Support for all ages is the user's chosen product direction. Before enabling cloud/social features for each market, obtain qualified privacy/legal review and implement the required age-aware consent and guardian controls. Avoid collecting exact birth dates unless demonstrably needed. Detailed monitoring stays off until the user chooses it. Social discovery and direct contact should use conservative defaults and give users clear controls. Do not represent this design note as a legal-compliance determination.

## Required credential and release actions

- Rotate the Cloudinary API secret that appeared in public repository history, and update the server-side environment/secret store. Do not put the replacement in source, renderer code, or build artifacts.
- After rotation, rewrite or otherwise remove the exposed blob from reachable public Git history, coordinate the force-push with collaborators, and invalidate affected clones/caches where feasible. No history rewrite or remote push was performed in this task.
- Provide access to the intended Supabase project before hosted migrations/Auth/OAuth/email/RLS can be verified.
- Configure a production SMTP provider and Google OAuth app/redirect URIs before relying on production account registration.
