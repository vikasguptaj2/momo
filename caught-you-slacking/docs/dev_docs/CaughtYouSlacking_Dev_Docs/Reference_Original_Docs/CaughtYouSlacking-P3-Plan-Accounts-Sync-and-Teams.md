# CaughtYouSlacking P3 Plan — Accounts, Sync and Teams

*Prepared for Vikas · 20 November 2026 · Builds on the Product Overview, the Antigravity Master Prompt Pack (P3.26–P3.31) and the Authentication & Media Infrastructure Plan. P0–P2 are treated as shipped and unchanged.*

## 1. The big idea

Most team tools answer “what is everyone doing?” and drift into surveillance. CaughtYouSlacking’s P0–P2 answers a different question: “how do I follow through on my own priorities?” P3 should carry that stance into collaboration:

**Accountability without surveillance — work alongside people, not under watch.**

That is a real differentiator against time trackers and employee-monitoring tools, and it suits all four audiences: nobody wants to be watched, but almost everyone works better with someone beside them.

P3 is three layers, each valuable on its own:

| Layer | Question it answers | Contains |
| --- | --- | --- |
| 1. Account | Who are you, safely? | Sign-up/login, Google, MFA, devices, profile, avatar |
| 2. Together | Who do you work with? | Focus rooms, partners, study groups, Team Spaces, client links |
| 3. Sync | Is it the same you on every device? | Multi-device sync, encrypted backup, offline outbox |

**Three data tiers — the rule every feature follows**

| Tier | Lives in | Examples | Readable by |
| --- | --- | --- | --- |
| Local-only | This device’s SQLite, always | App/window/domain activity, app rules, OAuth and pairing tokens | Only this device |
| Private-synced | Cloud, scoped to you | Tasks, projects, journal, routines, settings, workspace templates | Only you (client-side encrypted for sensitive fields) |
| Shared | Cloud, scoped to named people | Presence, shared goals, team tasks, room events | Only people you grant, field by field |

**Recommended build order:** Account → Together (rooms, partners) → Groups and Team Spaces → Personal multi-device sync.

Why: team data lives on the server by nature, so it does not need the sync engine. Personal sync (conflicts, encryption, key recovery) is the hardest and riskiest piece, so it comes last, once your backend patterns are proven. This matches your pack (P3.26–28 before P3.29), with auth pulled forward as the prerequisite.

**What “team synchronization” means here:** two separate things. (a) *Team Spaces*: shared projects and tasks that update live for every member, with an offline edit queue. (b) *Personal sync*: your own data kept identical across your own devices. They need different designs (server-authoritative vs. local-first with conflict rules) and ship in different phases.

## 2. Non-negotiables carried into P3

- **Local-first:** every P0–P2 feature keeps working offline and without an account.
- **Sharing is off by default, per field, per person, instantly revocable.**
- **No automatic sharing** of app names, window titles, browser domains, journal, mood or task notes.
- **No rankings by screen time, no streak shame, no forced attendance.** Challenges are cooperative.
- **No employer-surveillance mode:** admins and owners see team-owned data only, never a member’s personal activity.
- **Authorization is enforced on the server** (RLS and Edge Functions), never by the UI.
- **You can always leave with your data:** export and deletion never depend on a subscription.
- **Scout stays deterministic and authored.** Any AI feature would be a separate, explicit opt-in decision.

## 3. Who it serves — brainstorm by persona

| Persona | Real problem | What P3 gives them | Signature features |
| --- | --- | --- | --- |
| Students | Starting, consistency, exam pressure, scattered group work | Company while studying; shared plans without public exposure | Study rooms, exam-countdown goals, group study plans, student pricing |
| Freelancers | Showing progress to clients without being watched; juggling clients | A client-facing status they control | Client Pulse page, curated hours summary, deadline sharing, invoice-ready export |
| Developers | Context switching, async standups, mixed-OS teams | Protected focus time and low-ceremony team visibility | Heads-down status, async digest, pair-focus sessions, GitHub/Linear linking |
| General users | Motivation, habits, doing hard things alone | A buddy and a light community | Accountability pairs, shared routines, scheduled rooms |

## 4. Idea backlog and prioritisation

V = value, E = effort, R = risk (H/M/L).

| # | Idea | Who | V | E | R | Phase |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Focus Rooms** (body-doubling): invite-only, shared timer, presence, bounded reactions | All | H | M | L | 2 |
| 2 | **Scout Buddies:** mutual-consent partners, shared goals, gentle check-ins | All | H | M | L | 3 |
| 3 | **Study Squads:** plans, exam countdown, cooperative challenges | Students | H | M | M | 4 |
| 4 | **Team Spaces:** realtime shared projects and tasks | Devs, freelancers, students | H | H | M | 5 |
| 5 | **Pull into my day:** link a team task into your personal mission board; focus stays private | Devs, freelancers | H | M | L | 5 |
| 6 | **Heads-down status** (calendar busy/free only) | Devs, remote | H | L | L | 5 |
| 7 | **Async digest:** Scout drafts “did / next / blockers” from your completed missions; you edit before posting | Devs, teams | H | M | L | 5 |
| 8 | **Client Pulse:** read-only, expiring status page for clients | Freelancers | H | M | M | 5 |
| 9 | **Personal sync + encrypted backup** | All | H | H | H | 6 |
| 10 | **Template exchange:** share workspace/routine templates (paths stripped) | All | M | L | L | 3–4 |
| 11 | **Co-op Basecamp:** Scout adventures progress by collective effort | General, students | M | M | L | 4 |
| 12 | **Scheduled rooms** with calendar invites | Students, general | M | L | L | 2–3 |
| 13 | **Web companion** so non-Windows friends can join rooms and Team Spaces | All | H | M | L | after 5 |
| 14 | **GitHub/Linear/Slack/Discord links** | Devs | M | M | L | post-5 |
| 15 | Open public study rooms with moderation | Students | M | H | H | later |
| 16 | Parent/teacher/manager view of someone’s activity | — | — | — | Very high | **Do not build** — a surveillance vector. Offer a consent-based “mentor share” instead. |

Parking lot: optional AI summaries, voice rooms, paid template marketplace.

## 5. Architecture

### 5.1 Components

| Component | Responsibility |
| --- | --- |
| Electron main — Auth service | Sessions, safeStorage-encrypted refresh token, deep-link callback, IPC authorization for cloud-bound calls |
| Electron main — Cloud client | Typed API/Realtime client, outbox, retry, connection state (isolated from P0–P2 services) |
| SQLite + Drizzle (existing) | Source of truth for personal data; adds outbox, sync cursors, cached shared data |
| Supabase Auth | Identity, Google OAuth, verification, recovery, MFA |
| Supabase Postgres + RLS | Shared/team data, consent grants, change log, authorization |
| Supabase Realtime | Presence and room/team broadcasts on membership-authorized private channels |
| Edge Functions | Invites, signed Cloudinary uploads, client-share reads, entitlements, account deletion |
| Cloudinary | Avatars, team logos, optional custom backgrounds (never private task data) |
| Web companion (later) | Rooms and Team Spaces for non-Windows users; shares TypeScript types and the Supabase backend |

### 5.2 Reconciling the Authentication Plan with P3

Your Auth plan is a good base (Supabase Auth, PKCE deep link, main-process ownership, safeStorage, per-account local DB, signed Cloudinary uploads). Five things change now that teams are in scope:

1. **Scope.** That plan excluded teams, friends and sync. P3 supersedes those exclusions; its Stages 0–4 become Phase 1 here.
2. **Mandatory vs optional login (a real conflict).** The Auth plan recommends mandatory sign-in with no guest mode. The Product Overview and Prompt Pack say local-only must stay first-class with no account. See Decision 1.
3. **Private images vs team avatars.** Authenticated-only images would hide avatars from teammates. Use membership-checked signed URLs from an Edge Function, or treat avatars as visible to people you’ve connected with.
4. **Local DB isolation** still applies once signed in. On first sign-in, offer “attach my existing local data to this account” (backup, copy, verify counts, keep the backup) — never silently.
5. **Supabase Postgres grows** from a small metadata store into the home of shared data, so RLS tests and migrations become a first-class quality gate.

The honest limit stays: a login screen cannot stop someone who controls the machine from tampering with local files. The real boundaries are server-side RLS, main-process IPC guards and encryption of synced sensitive data.

### 5.3 Team Spaces: realtime and offline

- **Server-authoritative.** Postgres is the source of truth; clients cache locally for offline reading and queue edits.
- **Change feed.** Every write gets a monotonically increasing cursor; clients subscribe via Realtime and catch up by cursor after reconnect. Idempotency keys on every mutation prevent duplicates.
- **Conflicts.** Field-level last-writer-wins for status, assignee, due date and priority. Concurrent edits to a description keep both versions and ask. Deletes are soft with 30-day undo.
- **Presence** (“Priya is viewing this task”) is ephemeral Realtime state and never stored.
- **Shared timers** use a server timestamp plus duration, so every client computes the same remaining time; late joiners and reconnects stay correct.
- **Authorization** is checked per request against live membership, so role changes and removals apply immediately.

### 5.4 Personal sync: field-level matrix

| Data | Default | Conflict rule |
| --- | --- | --- |
| Projects, tasks, subtasks | On when sync is enabled | Field-level LWW with hybrid logical clock; description conflicts keep both versions |
| Daily missions | On | Per day; union of selections; conflicting “primary” asks the user |
| Focus/break sessions, reflections | Opt-in | Append-only; a running session is leased to one device |
| Journal, memories, ritual notes | Opt-in, client-side encrypted | Never auto-merged; keep versions |
| Mood/energy check-ins | Opt-in, client-side encrypted | Append-only |
| Routines, rituals, automations | On | LWW; schedules execute on one designated device only |
| Workspaces | Template syncs | App list syncs by logical name; executable paths map per device |
| App/domain rules, settings, profiles | Rules and settings only | LWW per key; device-specific flags excluded |
| Activity segments, window titles, domains | **Never** | — |
| OAuth/pairing tokens, secrets, calendar cache | **Never** | — |

Mechanics: UUIDv7 IDs, durable outbox, per-entity version, server change log with cursor, idempotent operations, tombstones, schema-version negotiation, and a visible sync status (last sync, pending count, conflicts).

Encryption: TLS plus provider at-rest encryption as the baseline; client-side encryption for journal, mood and notes, with a key generated on the device and a recovery key shown once. If the key and all devices are lost, that data is unrecoverable — the UI must say so plainly. Settle the full design in an ADR before coding.

## 6. Module specifications

### Module A — Account & Identity (Phase 1)

**Goal:** an optional account that unlocks Together and Sync.

- Email/password with verification; Google OAuth via the system browser with PKCE and a validated deep link; password reset; change email/password; TOTP MFA; identity linking; account deletion with cloud and image cleanup.
- Profile: display name, optional unique handle, avatar. Discoverability by handle is **off** by default.
- Device list with remote sign-out; security-event emails.
- Invite deep links (`caughtyouslacking://join/<token>`) plus a simple web landing page for people who don’t have the app yet.

**Done when:** direct IPC calls without a session are rejected, tokens never reach the renderer, replayed or forged callbacks fail, cross-account local access is impossible, and existing local data migrates intact.

### Module B — Sharing Center and Connections (Phase 2)

**Goal:** one place where consent lives.

- Connect by expiring single-use link or code; accept, decline, block, mute, revoke.
- **Sharing Center:** a per-person and per-space grid of fields (status, planned duration, task title, milestone status, completed-session count), all off by default, each revocable instantly.
- **“What can Alex see right now?”** live preview, plus a consent-receipt history.

**Done when:** every shared field has a consent record, revocation stops sharing immediately, and blocked users cannot discover or contact you.

### Module C — Scout Together: Focus Rooms (Phase 2)

- Invite-only rooms (cap of 8 in v1); the owner controls membership.
- Presence: available, focusing, on break, finished, hidden — or anonymous (“someone is focusing”).
- Host-started synchronized sprints; late join; reconnect-safe.
- Interaction limited to bounded reactions and preset check-in phrases (no free-text chat in v1, which keeps moderation manageable).
- Shared Scout campfire: authored, deterministic reactions to room events; cooperative celebration at the end; optional one-line reflection.
- Scheduled recurring rooms with calendar invites.

**Done when:** duplicate events are suppressed after reconnect, hidden mode leaks nothing, and the rest of the app keeps working offline with a clear “offline” room state.

### Module D — Accountability Partners (Phase 3)

- Mutual-consent pairing; shared goals with milestones and owner/participant roles.
- Check-in cadence that respects each person’s quiet hours and timezone; authored encouragements; at most one nudge per day.
- Shared routines only if both accept; weekly partner recap built from what each person chose to share.
- Pause, end or revoke at any time; no penalty for missed check-ins.

### Module E — Study Groups (Phase 4)

- Private groups (owner, admin, member), invitations, ownership transfer, deletion.
- Study plans as shared topic checklists (members choose whether their completion is visible), exam countdowns, timezone-aware group schedules.
- Cooperative challenges: group totals of voluntarily contributed focus time — no per-member ranking.
- Resource board with ownership; retention and message-permission settings.

### Module F — Team Spaces (Phase 5): the “team works in sync” core

**Who:** 2–15 people — freelancer collectives, dev squads, project groups, small startups.

- Shared projects and tasks (title, description, status, assignees, due date, priority, one-level subtasks consistent with P0), comments, and an activity feed about shared items only.
- Realtime updates, offline edit queue, presence on tasks.
- **Pull into my day:** add a team task to your personal Daily Mission Board as a *linked mission*. Focus sessions on it stay private; the team sees only status changes and sessions you choose to attach.
- **Heads-down status:** “Heads-down until 3:30” using calendar busy/free only.
- **Async digest:** a deterministic template fills “did / next / blockers” from your completed team-linked missions; you edit, then it posts on your schedule.
- Roles: owner, admin, member, guest (limited, for clients or mentors).
- Team metrics are aggregate and about work items only (tasks completed per week, cycle time). No per-member time or activity dashboards.
- Owners can export team data; each member can export their own contributions.

**Later:** GitHub/Linear issue linking, Slack/Discord status sync.

### Module G — Client Pulse (Phase 5, freelancers)

- Expiring, revocable, optionally passcode-protected read-only page: milestones, progress, next deliverable, deadlines, and an optional weekly hours summary the freelancer chooses to publish (per project, never per app).
- Optional client actions: approve a milestone or comment (guest, no account needed).
- Branding with name and logo (Cloudinary). The invoice-ready summary builds on your P2 CSV/PDF export.
- Security: unguessable hashed tokens, rate limits, view log, one-click revoke.

### Module H — Personal Sync & Encrypted Backup (Phase 6)

The engine and matrix from 5.4, plus device linking and revocation, encrypted cloud backup with restore validation, visible sync state, a conflict review screen, account export, cloud-data deletion and schema upgrades across client and server.

### Modules I, J, K (supporting)

- **I — Trust & Safety/Admin (from Phase 2):** reports queue, blocks, rate limits, audit log, a minimal admin console (reports, bans, account lookup with audit trail).
- **J — Entitlements and Billing (Phase 7):** provider-agnostic entitlement model, signed licence tokens, device limits, offline grace period, sandbox mode; never blocks local data or export.
- **K — Distribution and Support (Phase 7):** signed installers, signed auto-update with rollback, opt-in crash reporting with redaction, diagnostics export, help centre.

**Cross-cutting:** extend the notification center, privacy dashboard (add every cloud and social category), global search (team data), accessibility and timezone handling to all new surfaces.

### Mapping to your Prompt Pack

| This plan | Prompt Pack |
| --- | --- |
| Modules A and H | P3.29 (account half pulled forward; sync half last) |
| Modules B, C | P3.26 |
| Module D | P3.27 |
| Module E | P3.28 |
| Modules F, G, I | New — not in the pack yet |
| Module J | P3.30 |
| Module K | P3.31 |

## 7. Supabase data model sketch

| Area | Tables (indicative) |
| --- | --- |
| Identity | profiles, devices, media\_assets |
| Social graph | connections, blocks, invitations (token hash only), consent\_grants (with revoked\_at) |
| Rooms | rooms, room\_members, room\_sessions (server start time, duration), room\_events (bounded types) |
| Partners | partnerships, shared\_goals, goal\_milestones, checkins |
| Groups | groups, group\_members (role), group\_plans, group\_challenges, group\_resources |
| Teams | teams, team\_members (role), team\_projects, team\_tasks, task\_assignees, task\_comments, team\_activity, status\_windows |
| Client sharing | client\_shares (token hash, expiry, passcode hash, view count) |
| Sync | sync\_changes (entity, id, op, version, clock, encrypted payload, cursor), sync\_cursors |
| Safety and ops | reports, audit\_log, entitlements |

Authorization principles: default deny; membership checks in security-definer helper functions (for example `is_team_member(team_id, min_role)`) so role changes apply instantly; privileged operations only in Edge Functions; the service-role key never ships in the app; automated cross-tenant tests on every migration. Check the current Supabase Realtime authorization docs and plan limits (concurrent connections, message rates) before committing to the room design.

## 8. Safety, abuse and compliance

| Risk | Mitigation |
| --- | --- |
| Invite spam | Rate limits, expiring single-use tokens, explicit accept, block |
| Account enumeration | Generic responses; handles not discoverable by default |
| Harassment in rooms/groups | No free text in v1, mute/block/report, owner removal |
| Coercion (“share your activity or you’re out”) | No admin view of personal activity exists; sharing is user-initiated; stated in product policy |
| Stalking through presence | Hidden mode, per-person presence toggles, no “last seen” |
| Cross-account data leak | RLS plus automated cross-tenant tests; per-account local DB |
| Forged or replayed deep links | State and PKCE validation, single-use codes |
| Account takeover | MFA, session/device revocation, security alerts |
| Client link abuse | Hashed unguessable tokens, expiry, passcode, revoke |
| Minors (many students are under 18) | Age confirmation at signup; stricter defaults for minors (no discoverability, connections-only invites); get legal review for GDPR, India’s DPDP Act and other regional rules before launch |

I’m not a lawyer — treat the compliance row as a prompt for professional review, and verify current requirements.

## 9. Roadmap

| Phase | Name | Scope | Rough effort\* | Exit gate |
| --- | --- | --- | --- | --- |
| −1 | Stabilise P0–P2 | Prompt 00 audit, X.3 security, X.4 data lifecycle, X.7 qualification | As needed | Your P0–P2 release gates pass |
| 0 | Decisions | ADRs: account policy, sync scope, encryption, backend, data matrix, threat model | 1–2 wks | ADRs approved |
| 1 | Account | Module A, environments, SMTP, deep links, local DB attach/isolation, avatars | 4–6 wks | Bypass, replay and cross-account tests pass |
| 2 | Together core | Modules B, C, basics of I | 4–6 wks | **Release 1: Accounts + Focus Rooms**; beta with 10–20 real students and developers |
| 3 | Partners | Module D, notifications, template exchange | 3–4 wks | Consent and quiet-hour tests pass |
| 4 | Groups | Module E, co-op Basecamp | 3–4 wks | **Release 2** |
| 5 | Team Spaces | Modules F, G, web companion start | 6–8 wks | **Release 3**; role and RLS tests pass |
| 6 | Personal sync | Module H | 6–8 wks | No data loss in conflict, upgrade and restore drills |
| 7 | Launch ops | Modules J, K | 4–6 wks | **Release 4**: paid plans, signed updates |

\*Planning ranges for one developer working with Antigravity, including tests — roughly 7–10 months end to end. They will shift with what the Phase −1 audit finds.

**Validation checkpoint:** after Release 1, check whether rooms are reused weekly. If they are not, rethink Team Spaces before investing in Phases 5–6.

Each phase follows your pack’s method: one prompt at a time, inspect, test, commit, and report skipped checks honestly.

## 10. Business model options (for your decision)

- **Free:** the whole local product, an account, joining rooms, one partner, one small group.
- **Plus (individual):** multi-device sync and encrypted backup, unlimited partners/groups, Client Pulse, themes.
- **Team (per seat):** Team Spaces above a free size, guest/client seats, integrations, retention controls.
- **Student:** verified discount on Plus.

Principles: local data and exports are never locked; downgrades keep data readable. Pricing, tax, refund and billing-provider choices are yours. Consider regional pricing and the payment methods common in your target markets, and whether a merchant-of-record provider (which handles tax) suits a solo seller. Don’t decide before you have Release 2 usage data.

## 11. Success metrics (privacy-respecting)

- **Activation:** connected accounts that complete a shared session within 7 days; invites sent → accepted.
- **Engagement:** repeat rooms per week, partner check-in response rate, weekly active teams, “Pull into my day” usage.
- **Reliability:** sync failure and conflict rate; data-loss incidents (target zero).
- **Trust:** blocks and reports per 1,000 sessions, consent revocations, privacy-related support tickets.

Compute from server-side aggregates or opt-in telemetry only, never from private content. Don’t optimise for minutes of use.

## 12. Key risks

| Risk | Mitigation |
| --- | --- |
| Team Spaces drifting into a full Jira/Notion | Cap at 2–15 people, simple task model, integrate rather than rebuild |
| Sync data loss destroys trust | Sync last; keep versions instead of silent merges; restore drills |
| Windows-only limits team adoption (teammates on macOS/Linux can’t join) | Web companion for rooms and teams |
| Realtime cost and limits | Cap room size, ephemeral presence, check plan limits early |
| Moderation load for a solo developer | No free text in v1, strong blocks, small admin console |
| Legal and compliance (minors, data residency) | Early legal review; data-minimisation matrix |
| Backend lock-in | Standard Postgres schema; ADR on portability |

## 13. Decisions I need from you

1. **Account: optional or mandatory?** I recommend **optional** — “Local mode” stays free and complete; an account unlocks Together and Sync. It protects your trust-first positioning and matches your pack. If you choose mandatory, update Product Overview principle 3, the privacy docs and onboarding, and always isolate local data per account.
2. **Team scope:** presence and goals only, or shared tasks too? I recommend shared tasks (Team Spaces) with “Pull into my day”, since that is what makes teams work in sync.
3. **Encryption:** client-side encryption for journal, mood and notes at minimum, everything else server-encrypted — or full end-to-end for all synced data?
4. **Platforms:** Windows-only for now, or an early web companion? I recommend a thin web companion after Phase 5.
5. **Minimum age** and how strict the defaults for minors should be.
6. **Chat:** bounded reactions only in v1 (recommended), or free-text messages?
7. **Realtime transport:** Supabase Realtime (recommended, single backend) vs a dedicated service — settle in an ADR.
8. **Monetization timing:** after Release 2, as above.

## 14. Next steps

1. Answer Decisions 1–4.
2. Run Phase −1 (Prompt 00, X.3, X.4, X.7) so P3 starts on a verified base.
3. I write the Antigravity prompts: **P3.0 ADRs**, **P3.A Account foundation** (merging the Auth plan stages with this plan), **P3.B Sharing Center + Focus Rooms**, then partners, groups, Team Spaces, sync, billing and release — replacing P3.26–P3.31 in your pack using the mapping above.
