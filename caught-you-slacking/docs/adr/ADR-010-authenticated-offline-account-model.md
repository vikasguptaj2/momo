# ADR-010: Verified Accounts, Offline SQLite, and Cloud Synchronization

**Status:** Accepted (direct user decision)  
**Date:** 2026-11-22  
**Deciders:** Product owner  
**Technical Scope:** Identity, account ownership, local data attachment, synchronization, and age-aware onboarding

## Context

The active P0–P2 application stores productivity data in one local SQLite database and has no application account identity or cloud sync. Earlier P3 proposals recommended optional accounts, Local Mode as the system of record, and an 18+ launch restriction. The user has since selected a different product direction. This decision records that direction so historical planning material is not mistaken for current requirements.

## Decision

1. **Verified account gate for new installations.** A new installation must complete email/password or Google authentication and satisfy the configured email-verification requirement before opening the productivity workspace. Calendar-provider OAuth remains a separate integration.
2. **All-ages product direction.** Do not impose a blanket 18+ account restriction. Onboarding and social capabilities must support applicable age and guardian-consent rules by jurisdiction. The app must not claim legal compliance until the required policies and review are complete.
3. **Preserve and attach existing local data.** Existing P0–P2 records must remain recoverable and be safely associated with the authenticated account. Before migration, verify the database, create a recoverable backup, explain the data categories involved, and use an idempotent, resumable migration. Never erase the source database until the destination is verified and the user can recover from failure.
4. **Offline operation after successful authentication.** SQLite remains the local working replica. After the first successful verified sign-in, local reads and writes continue without connectivity. Durable pending changes synchronize automatically when connectivity returns; authentication expiry can pause cloud operations but must not destroy local work.
5. **Cloud authority and account isolation.** Supabase is the cloud system of record; SQLite is the device-local working replica/cache. Cloud access must be protected by server-side authorization and row-level security. Local storage, queued operations, sessions, and sync cursors must be isolated by account and device. Never expose one account's data when another account signs in.
6. **Explicit data classification before upload.** Preserve all current data locally during account attachment. Before a category is uploaded, document its purpose, retention, visibility, and sync eligibility. Detailed monitoring, window titles, browser history, journals, mood notes, and private Scout memories must never be silently uploaded or shared. Team sharing requires a separate user action and server-side authorization.
7. **Credential boundary.** A Supabase public/anon or publishable key may be included as a public client setting. Service-role/secret keys, OAuth client secrets, session tokens, and Cloudinary API secrets must not be placed in renderer-visible configuration or packaged desktop files. Cloudinary signing belongs in an authorized backend.
8. **Historical decisions.** This ADR supersedes the account, age, and sync-authority decisions in ADR-001, the conflicting sync assumptions in ADR-003, and corresponding proposals in `P3_MASTER_PLAN.md`. Their remaining privacy and collaboration design guidance is informative where it does not conflict.

## Consequences

- The current app cannot safely enforce this decision until authentication, account-isolated local storage, a versioned migration chain, Supabase RLS, and durable sync are implemented and tested.
- Existing local data must not be migrated by simply adding an account ID to the shared database; the attachment flow needs backup, verification, crash recovery, and an account-switch denial test.
- Supabase hosted configuration, Google OAuth credentials, and production email delivery are external prerequisites for end-to-end account verification.
- The local Supabase URL is present, but the public key is currently absent. No usable Supabase project credentials were available in this worktree, so the `.env` key remains intentionally empty.
- Account deletion must revoke sessions and remove cloud records, local replicas, queued writes, cached media, and recoverable backups according to a documented retention policy.
- Spaces, Focus Rooms, Buddy Pairs, Study Squads, Dev Teams, and multi-device sync remain future work until authorization, abuse controls, privacy boundaries, and age-aware safeguards are implemented.

## Acceptance gates for implementation

- New installs cannot reach the workspace without a verified account; returning authenticated devices can work offline.
- Local data attachment is repeatable, recoverable, and does not lose or cross-expose data when the process crashes or the account changes.
- Reconnect sync is idempotent, ordered where required, conflict-aware, and tested under duplicated delivery, offline edits, revocation, and multi-device use.
- Supabase tests prove a user cannot read or mutate another account's rows; no authorization relies on renderer state or user-editable metadata.
- Public client settings are absent from logs and validated in the correct process; privileged credentials are only in backend secret storage.
