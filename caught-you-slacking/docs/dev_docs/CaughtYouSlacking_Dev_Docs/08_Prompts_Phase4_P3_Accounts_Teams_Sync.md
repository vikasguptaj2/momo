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
