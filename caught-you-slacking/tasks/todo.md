# Delivery checklist

Use `tasks/plan.md` as the source plan. Check items only after the listed verification was actually run.

## Phase 0 — Contain exposure and baseline

- [x] Complete source-based authentication, local schema, cloud-sync, team-feature, privacy, credential, and Electron-boundary audit; record current user decisions and the prioritized delivery backlog.
- [x] Remove the current Cloudinary credential from `docs/IMPLEMENTATION_AUDIT.md` and replace the stale audit with source-backed status.
- [ ] Rotate the Cloudinary API secret and update the server-side secret store; then coordinate Git history cleanup.
- [ ] Add/verify secret scanning for staged changes, working tree and CI. Gitleaks is unavailable locally; the new CI workflow still needs a secret scanner after history cleanup is coordinated.
- [x] Upgrade vulnerable Vitest/Tinypool packages without forced fixes; re-run dependency audit. Critical test-tool findings are cleared; six moderate build-tool findings remain.
- [x] Fix the missing `UserProfile.createdAt`/`updatedAt` test fixture.
- [x] Harden browser bridge JSON body handling: reject oversized declared/streamed payloads, count bytes, drain rejected bodies, bound stalled uploads, and close cleanly.
- [x] Make Windows path basename handling explicit in shareable exports.
- [x] Add Windows CI for production dependency audit, typecheck, tests, content validation, build and .NET x64 publish. First hosted run is pending.
- [x] Local checkpoint: Windows typecheck, all 673 tests, content validation, build, native publish, and NSIS packaging pass. CI and clean-VM installation remain outstanding.

## Phase 1 — SQLite migration foundation

- [x] Exercise the real on-disk base-schema upgrade, repair the index/column ordering bug, and restrict pending-restore application to the default app database.
- [ ] Move P1/P2 DDL and column changes into one versioned migration chain.
- [ ] Remove service-constructor schema mutation and swallowed `ALTER TABLE` failures.
- [ ] Add repeatable v6-to-latest data-preservation migration tests and recovery validation.
- [ ] Define account ownership and local per-account isolation before auth gating.
- [ ] Checkpoint: upgrade preserves an existing database and account-switch tests show no cross-account reads.

## Phase 2 — Supabase Auth and app gate

- [ ] Main-process Supabase client, safeStorage session adapter and sanitized IPC contract.
- [ ] Email/password signup, verification, sign-in and password recovery.
- [ ] Google OAuth with custom protocol, state/PKCE validation and main-process code exchange.
- [ ] Require verified account on new installs; preserve authenticated offline access on returning devices.
- [ ] Server-side account deletion and local cache cleanup after acknowledged cloud deletion.
- [ ] Checkpoint: local/mock Auth integration tests plus hosted Auth checks after project/provider access.

## Phase 3 — Account binding and sync

- [ ] Backup/integrity-check and reversible local data-to-account migration.
- [ ] Supabase migrations with explicit grants, RLS and pgTAP tests per table/role.
- [ ] Durable SQLite outbox, idempotent sync, retries, tombstones and conflict handling.
- [ ] Test offline/reconnect, duplicate delivery, revocation, account switch, crash and multi-device conflicts.
- [ ] Checkpoint: sync converges without loss, duplication or cross-tenant access.

## Phase 4 — Profiles, privacy and media

- [ ] Sync allowed profile/preferences fields and deterministic Scout settings.
- [ ] Implement server-authorized Cloudinary signed uploads and asset cleanup.
- [ ] Add data-category visibility, retention, export and deletion controls.
- [ ] Checkpoint: no secret in desktop artifacts; RLS and deletion tests pass.

## Phase 5 — All-ages collaboration

- [ ] Configurable age/guardian consent policies with jurisdiction-specific legal review.
- [ ] Private-by-default Space membership, blocks, invites, reporting and revocation.
- [ ] Focus Rooms, Buddy Pairs, Study Squads and Dev Teams with no personal activity surveillance.
- [ ] Checkpoint: cross-tenant RLS, child-safety policy, room abuse and revocation tests pass.

## Phase 6 — P2 completion and release quality

- [x] Audit P2.2–P2.6 against the supplied acceptance criteria; record verified implementation, test coverage, and remaining gaps in `docs/P2_MODULE_ACCEPTANCE_AUDIT_2026-11-22.md`.
- [x] Fix P2.5 focus release and strict override lifecycle; wire app protection rules to non-destructive runtime reminders.
- [x] Fix P2.6 custom local-day bounds and OAuth PKCE export redaction; add scheduled checksummed backups and staged, migrated, summarized restore with active-work guards and atomic rollback.
- [ ] Complete remaining P2.5/P2.6 gaps recorded in the acceptance audit, including packaged-browser verification, P2-specific migration staging, and accessible analytics table views.
- [ ] Diagnostics and privacy dashboard with tested redaction.
- [ ] Home/mission flow, persona presets, route splitting and performance measurements.
- [ ] Electron UI E2E/accessibility, signed x64 installer, update verification and clean VM upgrade gate.
