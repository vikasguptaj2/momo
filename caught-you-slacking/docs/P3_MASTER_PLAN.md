# CaughtYouSlacking — P3 Master Plan

## Authentication, Team Synchronization, Collaboration and Growth

**Prepared for:** Vikas Gupta
**Date:** 20 November 2026
**Starting point:** P0, P1 and P2 MVP implemented (local-first Electron + React + TypeScript + SQLite/Drizzle + .NET monitor + browser extension + calendar). P3 not started.
**Builds on:** Product Overview, Complete Product Implementation Plan, earlier P3 Accounts/Sync/Teams plan, Antigravity Master Prompt Pack.
**Status:** Product and engineering plan for approval. It is not yet an implementation prompt (Section 19 maps it to prompts).

> **Decision precedence (2026-11-22):** This is an exploratory plan, not an instruction set. Its optional-login, 18+-only, and local-only system-of-record proposals are superseded. Follow the user's current requirements and [ADR-010](adr/ADR-010-authenticated-offline-account-model.md): verified accounts for new installs, Google and email/password, all-ages product direction with applicable consent safeguards, Supabase as cloud system of record, SQLite as offline working replica, and safe preservation/attachment of existing P0–P2 data. P3 team features remain planned, not implemented.

---

## How to read this document

| If you want… | Read |
| --- | --- |
| The one-page answer | Section 1 |
| How this resolves the conflicts between your earlier documents | Section 2 |
| The brainstorm: ideas for students, freelancers, developers and everyone else | Sections 4–5 |
| The single concept that makes teams simple to build ("Spaces") | Section 6 |
| Detailed feature specs with acceptance criteria | Section 7 |
| Architecture, database, RLS, realtime | Section 8 |
| How team sync and personal sync actually work | Section 9 |
| How login/authentication works in Electron | Section 10 |
| Build order, sprints and releases | Section 14 |
| What to tell Antigravity | Section 19 |

---

## 1. Executive summary

### 1.1 What P3 becomes

P3 turns CaughtYouSlacking from a personal companion into a **personal companion that also works with other people**, without losing the trust you built in P0–P2.

**Positioning line:** *Work alongside people, not under watch.*

Every competitor in "team productivity" eventually becomes a dashboard where someone watches someone else. CaughtYouSlacking does the opposite: your personal data stays yours, and only the things you deliberately share (a task status, a milestone, "I'm focusing") ever leave your device.

### 1.2 The five things P3 adds

| # | Layer | What the user gets | Who it helps most |
| --- | --- | --- | --- |
| 1 | **Identity** | Optional account: email/password, Google, GitHub, Microsoft, magic link, MFA, devices | Everyone who wants teams or sync |
| 2 | **Spaces** | One shared container with presets: Study Squad, Dev Team, Client Project, Buddy Pair, Circle | All four audiences |
| 3 | **Team Sync** | Shared tasks/boards/goals that update live for every member and work offline | Teams, squads, freelancers with clients |
| 4 | **Together** | Focus Rooms (body-doubling), buddies, check-ins, cooperative challenges | Students, remote workers, anyone who struggles to start |
| 5 | **Personal Sync** | Same tasks, routines and settings on every device; encrypted backup | Anyone with 2+ PCs |

Plus supporting layers: Sharing Center (consent), cloud notifications, trust & safety, web companion, integrations, entitlements/billing, distribution.

### 1.3 Key recommendations (decide these first — details in Section 18)

1. **Account stays optional.** Local Mode remains complete and free. An account unlocks Spaces, Rooms and Sync. You already shipped P0–P2 local-first; forcing login now would break existing users and your privacy promise.
2. **Build one "Space" primitive, not five features.** Study groups, teams, partners and client projects are the same object with different presets. This cuts P3 build effort by roughly a third and keeps the UX consistent.
3. **Build one Sync Core and use it twice.** First for team data (server-authoritative, simpler), then for personal multi-device sync (local-first, harder). Same outbox, change log, cursors and conflict tooling.
4. **Supabase as the single backend** (Auth + Postgres/RLS + Realtime + Edge Functions), Cloudinary only for images. Custom thin sync engine on your existing better-sqlite3/Drizzle database; evaluate PowerSync in a 3-day spike.
5. **Ship in four releases:** R1 Accounts + Focus Rooms → R2 Spaces + Team Sync → R3 Persona packs (Study/Dev/Freelancer) + Web companion → R4 Personal Sync + Paid plans. Validate usage after every release before investing in the next.

### 1.4 Timeline at a glance (one developer + Antigravity)

| Release | Contents | Rough effort |
| --- | --- | --- |
| Phase 0 | Stabilize P0–P2, ADRs, backend environments | 2–3 weeks |
| **R1** | Accounts, profiles, devices, connections, Sharing Center, Focus Rooms | 7–9 weeks |
| **R2** | Spaces, Team Tasks with live sync + offline queue, Pull into my day, Buddies | 8–10 weeks |
| **R3** | Study Squad pack, Dev pack, Freelancer pack (Client Pulse), Web companion | 8–10 weeks |
| **R4** | Personal multi-device sync, encrypted backup, billing, signed updates | 8–10 weeks |

Total: about 8–11 months. These are planning ranges, not promises; they will move after the Phase 0 audit.

---

## 2. Where you are and what changes

### 2.1 Current state

- P0–P2 are implemented locally: projects/tasks, missions, workspaces, routines, focus/breaks, activity awareness, Scout, journal, rituals, weekly review, automation, browser extension, calendar, protection, analytics, backup, customization.
- Everything lives in local SQLite. No account, no server.
- P3 has not been touched. No backend exists yet.

### 2.2 Your earlier documents disagree — here is the resolution

| Topic | Product Overview + Prompt Pack | Complete Implementation Plan | **This plan (resolution)** |
| --- | --- | --- | --- |
| Login | Optional; local-only first-class | Mandatory; no guest mode | **Optional.** Local Mode stays complete. Account unlocks collaboration and sync. |
| Where data lives | Local only for P0–P2 | Cloud is system of record for everything | **Three tiers:** local-only, private-synced (opt-in), shared (opt-in per field). |
| When sync appears | Last (P3.29) | First, re-platform P0–P2 on it | **Sync Core built in R2 for teams, reused for personal sync in R4.** No re-platform of P0–P2. |
| Activity data in cloud | Never | Allowed after consent | **Never synced by default.** Optional encrypted backup only. App names, window titles and domains are never shared with anyone. |
| Groups vs teams vs partners | Separate modules | Separate modules | **One Space primitive with presets.** |

Why not re-platform P0–P2 onto cloud-first now: it is the riskiest possible move (every working feature gets touched), it delays anything users can see by months, and it contradicts the promise users already accepted. The plan below adds cloud capabilities **beside** the local services through a small set of hooks, then lets users opt in.

### 2.3 What must not change

- P0–P2 features keep working with no account and no internet.
- The renderer never sees tokens, never calls Supabase directly, never touches SQLite.
- Scout stays deterministic and authored. No AI in P3 unless you explicitly decide later (Section 18).
- Activity monitoring stays opt-in, window titles stay separate opt-in, domains stay domain-only.
- Nobody — not a team owner, not you as the product operator — can see a person's personal activity.

---

## 3. P3 product principles

These extend the twelve principles in your Product Overview.

1. **Local Mode is a first-class product.** Never degrade it to push sign-ups.
2. **Sharing is off by default, per field, per person/space, and instantly revocable.**
3. **Nothing is shared automatically.** App names, window titles, domains, journal, mood, task notes and reports are never shared unless the user picks that exact field — and app/window/domain data cannot be shared at all.
4. **No surveillance mode, ever.** No manager view of a member's activity, screenshots or time-in-app. Team metrics describe work items, not people.
5. **Cooperative, not competitive.** No leaderboards by minutes, no streak shame, no "who slacked" rankings. Group goals add up voluntary contributions.
6. **Server enforces authorization.** RLS and Edge Functions decide access. UI hiding is never security.
7. **Offline is normal, not an error.** Every shared surface has an honest offline state and an edit queue.
8. **Leaving is easy.** Leave a Space, delete an account, export your data — never blocked by a subscription.
9. **Small by design.** Spaces are for 2–25 people. Integrate with Jira/Linear/Notion instead of rebuilding them.
10. **Scout is the host, not the judge.** In shared contexts Scout celebrates together and never singles anyone out negatively.

---

## 4. Brainstorm — who P3 is for and what they need

### 4.1 Persona deep-dives

#### Students (college, exam prep, self-learners; school students via Local Mode until a parental-consent flow exists)

| Pain | Insight | P3 answer |
| --- | --- | --- |
| "I can't start studying alone." | Body-doubling works: having someone present makes starting easier. | **Focus Rooms** with friends; silent library mode; scheduled study sessions. |
| "Group projects are chaos." | Groups lack a shared plan and clear owners. | **Study Squad Space** with shared checklist, owners, deadlines, exam countdown. |
| "Exams are scary and far away until suddenly close." | Big goals need breaking down and visible progress. | **Exam Countdown + syllabus checklist** that each member ticks privately or visibly. |
| "Friends distract me more than help." | Social features can become distraction. | No free chat in rooms; bounded reactions; focus first. |
| "I share a family PC." | Privacy on shared devices matters. | **Local profiles + app lock** (PIN/Windows Hello). |
| "I'm under 18." | Minors need parental consent under laws like India's DPDP Act. | Full Local Mode now; cloud accounts for minors only after a parental-consent flow and legal review. |

Signature features: Study Rooms, Study Squads, Exam Countdown, Syllabus Checklist, Cooperative Challenges ("Squad studied 40 hours together this week"), Co-op Basecamp, timetable import (ICS), student plan discount.

#### Freelancers and independent workers

| Pain | Insight | P3 answer |
| --- | --- | --- |
| "Clients ask 'what's the status?' constantly." | Clients want confidence, not surveillance. | **Client Pulse:** a read-only, expiring, branded progress page. |
| "I juggle 4 clients and lose track." | Per-client context is key. | **Client Project Space** per client with milestones and deadlines. |
| "Invoicing time is painful." | Their P2 analytics already know focus time per project. | **Curated time summary + invoice-ready export** (CSV/PDF), freelancer chooses what to publish. |
| "Working alone is lonely." | Freelancers want peers without a boss. | **Coworking Rooms** with other freelancers; Buddy pairs. |
| "Clients send feedback in 5 places." | One approval point reduces back-and-forth. | **Milestone approve / request changes** button for clients (guest, no account). |

Signature features: Client Pulse, client approvals, deliverable links, curated hours, invoice export, coworking rooms, per-client workspace templates.

#### Developers and technical teams

| Pain | Insight | P3 answer |
| --- | --- | --- |
| "Context switching kills my day." | Protecting focus needs team awareness. | **Heads-down status** broadcast to team ("Heads-down until 3:30"), driven by your focus session. |
| "Standups waste time." | Most of the content already exists in completed missions. | **Async Standup Digest:** Scout drafts "did / next / blockers" from your team-linked missions; you edit, then post. |
| "Our tasks live in GitHub/Linear." | Don't rebuild Jira. | **Issue linking/import** from GitHub (and later Linear/Jira); PR links on tasks. |
| "Onboarding a new dev takes a day of setup." | Your P2 workspaces already launch environments. | **Team Workspace Templates:** repo URL, required tools, docs, terminal profiles — each member maps paths locally. |
| "Pair programming across timezones." | Shared timers help. | **Pair Focus:** 2-person room with shared timer and handoff notes. |
| "Teammates on macOS/Linux." | Windows-only blocks adoption. | **Web companion** for Spaces and Rooms. |

Signature features: Heads-down, Async Digest, Blocker flag + "ask for help", GitHub linking, Team Workspace Templates, Pair Focus, team Quiet Hours (team-wide no-meeting focus windows).

#### General users (habits, side projects, personal goals)

| Pain | Insight | P3 answer |
| --- | --- | --- |
| "I give up on goals when nobody knows about them." | Light accountability works better than pressure. | **Buddy Pair** with shared goals and gentle check-ins. |
| "I want a small group for reading/fitness/side-projects." | Interest circles motivate. | **Circle Space** (friends) with shared goals and rooms. |
| "I use two PCs (home and office)." | Setup duplication is annoying. | **Personal Sync** of tasks, routines, settings, workspace templates. |
| "I'm afraid of losing my data." | Backup must be easy and trustworthy. | **Encrypted cloud backup** and also "back up to my own Google Drive/OneDrive folder". |

Signature features: Buddies, Circles, Focus Pacts, Personal Sync, Encrypted Backup, template gallery.

### 4.2 Idea bank — scored

V = user value, E = effort, R = risk (H/M/L). "Release" is the recommended slot.

| # | Idea | Personas | V | E | R | Release |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Optional account (email, Google, GitHub, Microsoft, magic link) | All | H | M | M | R1 |
| 2 | MFA (TOTP), device list, remote sign-out | All | H | L | L | R1 |
| 3 | Local profiles + app lock (PIN / Windows Hello) | Students, shared PCs | M | L | L | R1 |
| 4 | Attach existing local data to account (safe migration) | All | H | M | M | R1 |
| 5 | Connections + Sharing Center ("What can Alex see?") | All | H | M | L | R1 |
| 6 | Focus Rooms (body-doubling) with shared timer | All | H | M | L | R1 |
| 7 | Scheduled/recurring rooms with calendar invite | Students, general | M | L | L | R1 |
| 8 | **Spaces** primitive with presets | All | H | M | M | R2 |
| 9 | Team Tasks + Board with realtime sync + offline queue | Teams | H | H | M | R2 |
| 10 | Pull into my day (linked missions) | Devs, freelancers | H | M | L | R2 |
| 11 | Buddy Pairs + shared goals + gentle check-ins | General, students | H | M | L | R2 |
| 12 | Focus Pact ("Let's both start at 7pm") | All | M | L | L | R2 |
| 13 | Space activity feed (shared items only) | Teams | M | L | L | R2 |
| 14 | Mentions + comments (with moderation tools) | Teams | M | M | M | R2 (late) |
| 15 | Study Squad pack: syllabus checklist, exam countdown | Students | H | M | L | R3 |
| 16 | Cooperative challenges (group totals, no ranking) | Students, circles | M | L | L | R3 |
| 17 | Co-op Basecamp (Scout expedition powered by group) | Students, general | M | M | L | R3 |
| 18 | Heads-down status | Devs, remote | H | L | L | R3 |
| 19 | Async Standup Digest | Devs, teams | H | M | L | R3 |
| 20 | Blocker flag + "ask for help" | Teams | M | L | L | R3 |
| 21 | Team Workspace Templates | Devs | H | M | L | R3 |
| 22 | GitHub issue/PR linking | Devs | M | M | L | R3 |
| 23 | Client Pulse page + approvals | Freelancers | H | M | M | R3 |
| 24 | Curated hours + invoice export | Freelancers | H | L | L | R3 |
| 25 | Web companion (Spaces, Rooms, check-ins) | All | H | M | L | R3 |
| 26 | Mobile-friendly PWA for check-ins and room joins | Students, general | M | M | L | R3 (late) |
| 27 | Email digests (weekly Space recap) | Teams | M | L | L | R3 |
| 28 | Personal multi-device sync | All | H | H | H | R4 |
| 29 | Encrypted cloud backup + restore drill | All | H | M | M | R4 |
| 30 | Bring-your-own-storage backup (Drive/OneDrive folder) | Privacy-conscious | M | L | L | R4 |
| 31 | Template gallery (workspace/routine/space templates, paths stripped) | All | M | L | L | R3–R4 |
| 32 | Slack/Discord status sync | Devs | M | M | L | Post-R4 |
| 33 | Linear/Jira import | Devs | M | M | L | Post-R4 |
| 34 | Google Classroom / LMS ICS import | Students | M | M | L | Post-R4 |
| 35 | Mentor share (consent-based, goal-level only) | Students, juniors | M | M | M | Post-R4 |
| 36 | Public study rooms with moderation | Students | M | H | H | Later, maybe never |
| 37 | Voice rooms | All | L | H | H | Parking lot |
| 38 | Optional AI summaries (separate opt-in decision) | All | M | M | M | Parking lot |
| 39 | Manager/parent view of someone's activity | — | — | — | Very H | **Do not build** |
| 40 | Leaderboards by focus minutes | — | — | — | H | **Do not build** |

### 4.3 Features we deliberately refuse

| Request users will make | Why not | What we offer instead |
| --- | --- | --- |
| "Let me see what apps my team uses." | It is surveillance and destroys trust. | Team sees task status and voluntarily attached session counts only. |
| "Let parents/teachers monitor my child." | Coercion risk; legal risk with minors. | Mentor share: student chooses goal-level progress to share. |
| "Rank the squad by hours studied." | Shame mechanics; encourages fake sessions. | Cooperative group total; personal bests visible only to self. |
| "Screenshots for client proof of work." | Invasive; out of product identity. | Client Pulse with deliverables, milestones and curated hours. |
| "Free-text chat in rooms." | Moderation load for a solo developer. | Preset reactions/check-ins in v1; comments on tasks in Spaces later. |

---

## 5. Signature user journeys

These are the end-to-end stories every module must support. Use them as QA scripts.

### J1 — Priya the student starts a study room

1. Priya opens the app (already used locally for 3 months). Clicks **Together** → "Create an account to study with friends".
2. Signs up with Google in her browser; app reopens via deep link. Prompt: "Attach your existing local data to this account?" → she reads what this means (it stays on this device; nothing is uploaded unless she turns on sync) → Yes.
3. Age confirmation → 19 (college student) → standard defaults: not discoverable, invite-only connections.
4. Creates a room "Physics grind", schedules it Mon/Wed/Fri 7 pm, copies the invite link to her WhatsApp group.
5. Three friends join. At 7 pm the host starts a 50/10 sprint. Everyone sees "4 focusing". Priya's task title is hidden (default).
6. At the end Scout's campfire celebrates "Squad finished a 50-minute sprint". Priya's own focus session is saved to her personal history like any P0 session.

### J2 — Arjun's dev team works in sync

1. Arjun creates a **Dev Team Space** "Orion", invites 4 teammates (one on macOS uses the web companion).
2. Imports 20 GitHub issues as team tasks. Assigns three to himself.
3. Clicks **Pull into my day** on one → it appears on his personal Daily Mission Board as a linked mission.
4. Starts focus on it → his status in Orion shows "Heads-down until 11:30" (no task title unless he shares it).
5. On the train with no internet he moves two tasks to Done. The app shows "2 changes waiting to sync". When back online, changes sync; a teammate edited the same task's description meanwhile → a conflict card keeps both versions and asks.
6. At 6 pm the Async Digest drafts "Did: 2 tasks. Next: API auth. Blockers: none". Arjun edits and posts.

### J3 — Meera the freelancer reassures a client

1. Meera has a **Client Project Space** per client (solo Space, guest role available).
2. She creates a Client Pulse link: milestones, next deliverable, deadline, and "14.5 hours this week on this project" (she chose to publish hours, project-level only).
3. Client opens the link (no account), approves Milestone 2, requests changes on Milestone 3.
4. Meera gets a notification; the request becomes a task in her Space; she pulls it into her day.
5. End of month: invoice-ready export (CSV/PDF) from her curated hours.

### J4 — Rahul uses two PCs

1. Rahul has a desktop at home and a laptop. Signs in on both.
2. Turns on **Personal Sync** → chooses: tasks/projects, missions, routines, settings, workspace templates (on); journal (on, encrypted); focus history (off).
3. Saves his recovery key. On the laptop, the coding workspace template appears; the app asks him to map VS Code's path once.
4. Automations run only on the "home desktop" (designated executor) so reminders don't fire twice.

### J5 — Two friends keep each other going

1. Sana and Kabir create a **Buddy Pair**: shared goal "Run 3x/week + read 20 pages/day".
2. Weekly check-in on Sundays, respecting each person's quiet hours and timezone.
3. Kabir misses a week → no penalty, no red streak. Scout offers Sana an authored "send a gentle nudge" option (max once per day).

---

## 6. The core concept — Spaces

### 6.1 Why one primitive

Your earlier plans list Study Groups, Team Spaces, Accountability Partners and Client Pulse as separate modules. Underneath, they all need the same things: membership, invitations, roles, shared items, permissions, realtime, an activity feed, leave/delete, block/report and export. Building them separately means building those foundations four times and creating four different UIs.

**A Space is a private, invite-only container for shared work between 1 and 25 people.** A Space type is simply a preset: which modules are on by default, what the vocabulary is, and which defaults apply.

### 6.2 Space types (presets)

| Space type | For | Default modules | Default member cap | Vocabulary |
| --- | --- | --- | --- | --- |
| **Buddy Pair** | 2 friends/partners | Goals, Check-ins, Rooms | 2 | "Buddy", "Goal", "Check-in" |
| **Circle** | Friends with shared interests | Goals, Rooms, Challenges | 12 | "Circle", "Challenge" |
| **Study Squad** | Students, classmates | Plan (syllabus), Exams, Rooms, Challenges, Resources | 15 | "Squad", "Topic", "Exam" |
| **Dev Team** | Developers, small product teams | Tasks/Board, Heads-down, Digest, Templates, Integrations | 25 | "Team", "Task", "Cycle" |
| **Client Project** | Freelancer + client(s) | Tasks, Milestones, Client Pulse, Hours summary | 1 owner + guests | "Client", "Milestone", "Deliverable" |
| **Custom** | Anything else | Owner picks modules | 25 | Generic |

A Space can turn modules on/off later. Changing type only changes defaults, never deletes data.

### 6.3 Space modules

| Module | What it is | Used by |
| --- | --- | --- |
| Tasks & Board | Shared projects/tasks with list and board (To do / Doing / Review / Done), assignees, due dates, priority, one-level subtasks | Dev Team, Client Project, Study Squad (optional), Custom |
| Goals | Shared goals with milestones and owner/participant roles | Buddy, Circle, Squad |
| Check-ins | Scheduled gentle check-ins with authored prompts | Buddy, Circle |
| Rooms | Focus Rooms attached to the Space (plus standalone rooms) | All |
| Plan | Topic checklist (syllabus, curriculum, roadmap); each member chooses whether their ticks are visible | Study Squad |
| Exams & Deadlines | Countdown items with date and linked topics/tasks | Study Squad, Client Project |
| Challenges | Cooperative group targets made of voluntary contributions | Circle, Squad |
| Resources | Links/notes with an owner (no file hosting in v1) | Squad, Dev Team |
| Heads-down | Status windows from focus sessions or calendar busy/free | Dev Team |
| Digest | Async standup/weekly recap | Dev Team, Squad |
| Templates | Shared workspace and routine templates (paths stripped) | Dev Team, Squad |
| Client Pulse | Read-only client page + approvals | Client Project |
| Integrations | GitHub (later Linear/Jira/Slack/Discord) | Dev Team |
| Activity feed | Structured events about shared items only | All |

### 6.4 Roles and permissions

| Capability | Owner | Admin | Member | Guest (client/mentor) |
| --- | --- | --- | --- | --- |
| View shared items | Yes | Yes | Yes | Only items explicitly shared to guests |
| Create/edit tasks, goals, topics | Yes | Yes | Yes | Comment/approve only (if enabled) |
| Delete others' items | Yes | Yes | — | — |
| Invite members | Yes | Yes | If Space setting allows | — |
| Remove members / change roles | Yes | Yes (not owner/admins) | — | — |
| Change Space settings/modules | Yes | Yes | — | — |
| Create Client Pulse links | Yes | Yes | — | — |
| Transfer ownership / delete Space | Yes (MFA required) | — | — | — |
| Export Space data | Yes | Yes | Own contributions | — |
| See any member's personal activity | **Nobody. This capability does not exist.** | | | |

Rules:

- Owner and admin actions that are destructive (delete Space, transfer ownership, remove admin) require a fresh MFA step-up if MFA is enrolled, and a confirmation.
- Role changes take effect server-side immediately (RLS reads live membership).
- Every Space has at least one owner. Ownership transfer requires the recipient's acceptance.

### 6.5 What members can see about each other

Each member controls, per Space, a **visibility profile**:

| Field | Default | Options |
| --- | --- | --- |
| Display name + avatar | Visible | Always visible inside the Space |
| Presence (available / focusing / break / away) | Visible | Visible, anonymous ("someone"), hidden |
| Planned focus duration | Hidden | Visible / hidden |
| Current task title | Hidden | Only if the task is a Space task; personal task titles are never shown |
| Session count on Space tasks | Hidden | Visible / hidden |
| Topic ticks (Squad plan) | Hidden | Visible / hidden |
| Check-in answers | Visible to the Buddy/Circle only | Per check-in choice |
| App names, window titles, domains, mood, journal | **Never shareable** | — |

---

## 7. Module specifications

Each module lists: purpose, user stories, functional requirements, UX surfaces, data touchpoints, rules, and acceptance criteria. Module letters are used in the roadmap (Section 14) and prompt map (Section 19).

---

### Module A — Identity and Authentication

**Purpose:** a secure, optional account that unlocks collaboration and sync, without ever putting tokens in the renderer.

**User stories**

- As a new user I can sign up with email/password, Google, GitHub or Microsoft, or a magic link/email code.
- As a user I verify my email before joining Spaces.
- As a user I can reset my password, change email/password, link/unlink sign-in methods.
- As a security-conscious user I can enable TOTP MFA and see/revoke my devices.
- As a user I can sign out (this device or all devices) and delete my account.
- As a local user I can keep using the app without ever signing in.

**Functional requirements**

| Area | Requirement |
| --- | --- |
| Providers | Email/password, Google, GitHub (developers), Microsoft (many students have school Microsoft accounts), email OTP/magic link. Supabase supports these social providers ([Supabase OAuth providers](https://supabase.com/docs/guides/self-hosting/self-hosted-oauth)). |
| Flow | PKCE authorization-code flow in the **system browser**, never an embedded webview. Callback via `caughtyouslacking://auth/callback` deep link (or RFC 8252 loopback as a fallback). |
| Token custody | Main process only. Refresh token encrypted with Electron `safeStorage`. Access token kept in memory. Renderer receives only a sanitized `SessionSummary` (user id, display name, avatar URL, aal, email verified). |
| Session lifetime | Short access-token lifetime (Supabase JWT) with automatic refresh. Important because Realtime keeps cached permissions until the JWT expires ([Supabase Realtime authorization](https://supabase.com/docs/guides/realtime/authorization)). |
| Offline | Local Mode always works. Cloud features show "offline" and queue writes. Cached session allows reading cached shared data offline; server rejects writes after expiry until refresh. |
| MFA | TOTP via Supabase Auth MFA; enforce `aal2` for sensitive operations with restrictive RLS policies or Edge Function checks ([Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa)). |
| Devices | Each install registers a device (name, OS, app version, created, last seen). User can revoke → server signs out that device's sessions and the device clears local cloud cache. |
| Profile | Display name, optional unique handle, avatar (Cloudinary signed upload), timezone, locale, age band. Handle discoverability **off** by default. |
| Account deletion | Edge Function: removes cloud rows, avatars, memberships (ownership must be transferred or Spaces deleted first), revokes sessions; local data untouched unless user also chooses "delete local data". 30-day grace with cancel option. |
| Security emails | New sign-in, password changed, MFA changed, device added. |
| Age gate | Ask age band at sign-up. At launch cloud accounts are 18+ only (Decision D10); under-18 users keep full Local Mode. A parental-consent flow with stricter defaults (no discoverability, invite-only) comes later after legal review (Section 11.5). |

**UX surfaces:** Sign-in screen, Account page (profile, sign-in methods, MFA, devices, sessions, danger zone), deep-link return screen, "Attach local data" wizard, offline banner.

**Acceptance criteria**

- No IPC handler for cloud features works without a valid main-process session (test by calling IPC directly from devtools).
- Tokens never appear in renderer memory, logs, crash reports or exports.
- Forged, replayed or mismatched-state deep links are rejected.
- Revoking a device stops its cloud access within one access-token lifetime.
- Local Mode passes the full P0–P2 regression suite with the account feature present but unused.
- Account deletion removes all cloud rows owned by the user (verified by a SQL test) and leaves local data intact unless requested.

---

### Module B — Local Profiles and App Lock

**Purpose:** privacy on shared computers (very common for students and families) and clean separation when a person signs into different accounts.

- Multiple **local profiles** per Windows user, each with its own SQLite file: `profiles/<profileId>/cys.db`.
- Optional **app lock**: PIN or Windows Hello on open and after idle; lock hides Scout's floating window content.
- Signing into account X on a profile binds that profile to X. Signing into a different account creates/uses a different profile — data never mixes.
- Profile switcher in the tray menu.

**Acceptance:** two profiles never read each other's DB; lock screen blocks all IPC except unlock; forgetting the PIN offers "reset lock" that requires Windows Hello or account sign-in (local-only profiles: documented recovery via Windows account).

---

### Module C — Attach Local Data to an Account

**Purpose:** move a P0–P2 user into the account world without fear.

**Flow**

1. After first sign-in: "You have 312 tasks, 48 sessions and 3 months of history on this device. Attach them to your account?"
2. Explain: *Attaching does not upload anything.* It binds this local profile to your account so you can later choose sync.
3. Steps: full SQLite backup (reusing P2 backup) → write `account_binding` row → add sync metadata columns (additive migration) → verify row counts → keep the backup and show where it is.
4. Option "Start fresh profile" instead.

**Acceptance:** counts before = counts after; backup restorable; cancellation at any step leaves the original DB untouched.

---

### Module D — Connections and the Sharing Center

**Purpose:** one place where all consent lives.

**Connections**

- Connect via expiring single-use invite link or 8-character code (no search-by-email by default; prevents enumeration).
- Accept, decline, block, mute, remove. Blocked users cannot see you, invite you or see you in shared Spaces (you are shown as "Member" to them or removed per your choice).

**Sharing Center**

- Grid: rows = people and Spaces, columns = shareable fields (presence, planned duration, Space task titles, session counts on Space tasks, goal progress, topic ticks, check-in answers).
- Everything off by default except presence and display name inside Spaces you joined.
- **"What can Alex see right now?"** live preview rendered from the server's view, not the client's assumptions.
- Consent receipts: every grant/revoke stored with timestamp; user can view history.
- Instant revoke: server deletes the grant; Realtime channel receives a `consent_revoked` event; clients purge cached copies of that field.

**Acceptance:** every shared field has a server-side consent row; revocation stops new data immediately and purges caches on next connection; blocked users get a generic "not found" on every route.

---

### Module E — Spaces Core

**Purpose:** create, configure, join, leave, moderate and export Spaces (Section 6).

**Functional requirements**

- Create Space: name, type preset, icon/colour or logo (Cloudinary), description, timezone, modules.
- Invitations: link (expiry, max uses, role), or code; email invite later via Edge Function with rate limits.
- Join flow: preview Space name, owner, member count, which of your data will be visible (your visibility profile defaults) → join.
- Members page: roles, presence, remove, block, report, transfer ownership.
- Space settings: who can invite, which modules are on, retention for activity feed (e.g., 90 days), guest access.
- Leave Space: your contributions remain as "Former member" (or are anonymized per Space setting); your personal linked missions remain locally as normal tasks.
- Delete Space: owner only, MFA step-up, 30-day soft delete, members notified.
- Export: owner/admin export all Space data (JSON + CSV); members export their own contributions.

**Acceptance:** cross-Space access is impossible (pgTAP tests); removing a member blocks reads/writes immediately at the database and within one JWT lifetime on Realtime; join preview matches what is actually shared.

---

### Module F — Team Tasks and Board (the "team works in sync" core)

**Purpose:** shared projects and tasks that update live for every member, keep working offline, and never lose an edit.

**User stories**

- As a member I see the same board as my teammates within about a second of a change.
- As a member I can edit offline; my changes sync when I reconnect.
- If two of us edit the same thing, I am never silently overwritten on text fields.
- I see who is viewing or editing a task right now (ephemeral presence).

**Data model (shared)**

- `space_projects` (title, description, status, archived)
- `space_tasks` (project, title, description, status, priority, due_at, estimate_min, parent_task_id for one-level subtasks, sort_key, created_by, version, deleted_at)
- `space_task_assignees`
- `space_task_links` (GitHub issue/PR URL, deliverable URL)
- `space_comments` (enabled per Space; R2 late)
- `space_activity` (structured events: created, status_changed, assigned, commented, completed)

**Sync behaviour** (detail in Section 9.3)

- Server-authoritative. Client caches Space data locally in `cloud_cache_*` tables for instant reads and offline viewing.
- Writes go through the outbox as mutation envelopes with `base_version` and an idempotency key.
- Field-level merge: status, priority, assignee, due date, sort order → last writer wins by server order, with the losing change recorded in activity ("Arjun changed status to Done; Priya's earlier change to Review was replaced").
- Title/description concurrent edits → both versions kept; a conflict card asks the user who made the second edit.
- Deletes → soft delete with 30-day undo.
- Board ordering uses fractional index `sort_key` strings to avoid reordering conflicts.

**UX surfaces:** Space → Tasks (list, board, my tasks, filter by assignee/status/due), task drawer, sync status chip ("Synced", "3 pending", "Offline", "1 conflict"), conflict card.

**Acceptance**

- Two clients editing different fields of one task both win.
- Two clients editing the same description offline produce a conflict card with both versions; no text lost.
- Killing the app mid-sync and restarting never duplicates a mutation (idempotency test).
- 500 queued offline mutations sync in bounded batches without blocking the UI.
- A removed member's queued mutations are rejected with a clear "You no longer have access" state, and their local cache of that Space is purged.

---

### Module G — Pull into My Day (Linked Missions)

**Purpose:** connect team work to the personal loop that makes CaughtYouSlacking unique.

- On any Space task: **Pull into my day** → creates a personal mission on the Daily Mission Board linked to the Space task (`linked_space_task_id`).
- Starting a focus session on a linked mission is a normal P0 session — **private**. The Space sees only:
  - status changes you make (e.g., To do → Doing),
  - optionally "1 focus session attached" if you enabled session counts for this Space.
- Completing the linked mission prompts: "Mark the team task Done too?" (never automatic).
- If the Space task is deleted or you lose access, the mission becomes an ordinary personal task with a note.
- Carry-forward and weekly review treat linked missions like any other mission.

**Acceptance:** no focus-session, activity or app data reaches the server for linked missions unless a session-count share is on, and even then only the count.

---

### Module H — Focus Rooms (Scout Together)

**Purpose:** body-doubling — start and stay with work because others are working too.

**Features**

- Room types: **Sprint room** (host-started synchronized timer), **Open room** (everyone runs their own timer, shared presence), **Silent library** (presence only, no reactions).
- Standalone rooms or rooms inside a Space. Invite-only. Cap 8 in v1 (raise after measuring).
- Scheduling: one-off or recurring; add-to-calendar file (ICS) and optional P2 calendar insert; reminder 10 minutes before.
- Shared timer: server stores `started_at` (server time) + `duration`; every client computes remaining time; late join and reconnect stay correct.
- Presence: available, focusing, on break, finished, away, hidden; anonymous mode ("someone is focusing").
- Interaction: bounded reactions (clap, fire, coffee, strong — named icons, not free text) and preset check-in phrases ("Starting now", "Taking a break", "Done!", "Need 5 more minutes").
- Scout campfire: authored, deterministic reactions to room events; cooperative celebration at sprint end ("The room focused for 4 × 50 minutes together").
- Optional one-line private reflection at the end (saved to your personal journal, not shared).
- Each participant's sprint creates a personal P0 focus session linked to `room_session_id` locally.

**Realtime design**

- Channel `room:<roomId>` private channel; Broadcast for reactions/timer events; Presence for status.
- Durable state (room, members, sessions) in Postgres; ephemeral presence never stored.
- Respect Supabase limits: presence calls are limited per client (5 per 30 s on current plans), so send presence only on state change and debounce ([Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits)).
- Event IDs (UUIDv7) for de-duplication after reconnect.

**Acceptance:** late joiner shows the same remaining time ±1 s; reconnect doesn't duplicate reactions or celebrations; hidden mode leaks nothing in Presence payloads; app works offline with a clear "room unavailable offline" state; host leaving transfers host to the next member.

---

### Module I — Buddies, Goals and Check-ins

**Purpose:** gentle, mutual accountability between 2 people (Buddy Pair Space) or a small Circle.

- Mutual-consent pairing (invite → accept).
- Shared goals: title, why (optional, private by default), target (e.g., "3 sessions/week" or "Finish chapter 5"), milestones, owner/participant.
- Progress sources: manual tick, or "count my focus sessions on tasks tagged with this goal" (count only).
- Check-in cadence: daily/weekly/custom; respects each person's quiet hours, working days and timezone (reuses P0.1 schedule).
- Authored check-in prompts ("How did your week go?" with options: Great / Okay / Tough / Skip) + optional short note shared only with the buddy.
- Nudge: at most one per day per buddy, authored text only.
- **Focus Pact:** "Let's both start at 7 pm for 45 minutes" → creates a small room automatically at that time.
- Shared routine (both must accept): e.g., Sunday planning ritual.
- Weekly buddy recap built only from shared fields.
- Pause, end, revoke anytime. No penalties, no broken streak visuals.

**Acceptance:** check-ins never fire during quiet hours of the recipient; ending the pairing removes access immediately; missed check-ins produce no negative state.

---

### Module J — Study Squad Pack

**Purpose:** make group studying structured and calm.

- **Plan (syllabus checklist):** topics → subtopics; import from pasted text (one topic per line) or a CSV; each member ticks privately, optionally visible.
- **Exams & deadlines:** countdown cards ("Physics final in 23 days"), linked to topics; daily "suggested topics" for you, based only on your own unticked topics and the days left (deterministic).
- **Group study schedule:** recurring rooms with timezone-aware times.
- **Cooperative challenge:** "Squad target: 30 hours this week" — sum of voluntarily contributed room/session time; no per-member breakdown shown; personal contribution visible only to self.
- **Co-op Basecamp:** Scout's expedition progresses when the squad completes challenges; everyone unlocks the same collectible.
- **Resources:** links and short notes with owner; report button.
- **Doubt board (later):** questions with answers — only after moderation tools mature.

**Acceptance:** no ranking anywhere; private ticks never leave the device as individual records if visibility is off (only "I contributed to group progress" counts are sent if the user opted in).

---

### Module K — Developer Pack

| Feature | Behaviour |
| --- | --- |
| **Heads-down status** | When you start a focus session on a linked mission or a session marked "team-visible", the Space shows "Heads-down until 11:30". Optionally use P2 calendar busy/free (busy/free only, no titles). Auto-clears on end/cancel. |
| **Team quiet hours** | Space-wide focus windows (e.g., 10:00–12:00 weekdays) shown on members' boards; Scout avoids non-urgent Space notifications then. |
| **Async Standup Digest** | Deterministic template fills Did / Next / Blockers from your team-linked missions (completed yesterday, planned today, tasks flagged blocked). You edit and post on your schedule. Never auto-posts. |
| **Blocker flag + ask for help** | Flag a Space task as blocked with a reason; optional "ask for help" pings chosen members once. |
| **GitHub linking** | GitHub OAuth (separate from sign-in) with minimal scopes; import issues into Space tasks, link PRs, show PR state. Tokens stay in main process `safeStorage`. Webhooks via Edge Function later. |
| **Team Workspace Templates** | Share a P2 workspace as a template: logical app names ("VS Code", "Windows Terminal"), repo URL, docs links, terminal profiles. Executable paths are stripped; each member maps paths once. Launch still requires local preview + confirmation. |
| **Pair Focus** | 2-person sprint room with shared timer and a private handoff note at the end. |

---

### Module L — Freelancer Pack

| Feature | Behaviour |
| --- | --- |
| **Client Project Space** | Solo or small Space per client with milestones, tasks, deadlines, deliverable links. |
| **Client Pulse page** | Read-only web page at `pulse.<yourdomain>/<token>`; unguessable token stored hashed; expiry; optional passcode; revoke in one click; view log. Shows: milestones and status, next deliverable, deadlines, optional hours summary. |
| **Client actions** | Approve milestone / request changes / comment (no client account; rate limited; captcha on abuse). Each action becomes a Space activity event and a notification. |
| **Curated hours** | Freelancer chooses to publish hours **per project per week**, derived from their own P0 focus sessions on linked tasks; can round, edit, or exclude sessions before publishing. Never per app. |
| **Invoice-ready export** | CSV/PDF with client, period, line items (milestones/tasks), hours, rate (entered by freelancer), totals. Builds on P2 export. Not an invoicing/payment system in v1. |
| **Branding** | Freelancer name, logo (Cloudinary), accent colour on the Pulse page. |

**Acceptance:** Pulse page never exposes personal tasks, other Spaces or raw sessions; token brute force is rate limited; revocation returns a neutral "link no longer active" page.

---

### Module M — Personal Multi-Device Sync and Encrypted Backup

**Purpose:** the same you on every device, with no data loss.

- Opt-in, per category (matrix in Section 9.4).
- Device linking: sign in on the second device → choose "Sync from cloud" or "Keep separate".
- **Execution leases:** routines/automations run only on one designated device (default: the first device), changeable in settings. A running focus session is leased to the device that started it; other devices show "Running on Home PC".
- **Workspace templates** sync by logical app name; each device stores its own executable path map.
- **Client-side encryption** for journal, memories, ritual notes, mood check-ins and task descriptions (if chosen): per-account data key generated on device, wrapped with a key derived from a recovery passphrase/recovery key; shown once; lost key = unrecoverable encrypted data (said plainly in UI).
- **Encrypted backup:** full SQLite snapshot encrypted on device, uploaded to Supabase Storage; or to a user-chosen local/Drive/OneDrive folder ("bring your own storage"). Restore with validation and dry run.
- Sync health page: last sync, pending count, conflicts, per-category status, "resync from scratch" (safe: downloads to a staging DB and compares first).

**Acceptance:** conflict, crash-mid-sync, clock-skew, schema-upgrade and restore drills pass with zero data loss; activity segments, window titles, domains and secrets never leave the device.

---

### Module N — Cloud Notifications and Digests

- Extend the P0/P2 notification center with new event types: invites, mentions, assignment, due soon, room starting, check-in, buddy nudge, client approval, conflict, sync failure.
- Channels: in-app, Windows notification, email digest (daily/weekly per Space), web push for web companion later.
- Per-Space and per-event preferences; quiet hours and working days always respected; no private content in OS notification previews unless enabled.
- Server-side dedupe key per notification so reconnects don't duplicate.

---

### Module O — Web Companion

**Purpose:** let teammates and friends on macOS, Linux, Chromebooks and phones join Spaces and Rooms.

- Scope v1: sign in, Spaces (tasks/board, goals, plan, check-ins), Rooms (join, timer, presence, reactions), notifications, Client Pulse hosting.
- Not in scope: activity monitoring, workspaces, automation, browser protection (desktop-only).
- Stack: React + Vite (reuse renderer components and design tokens), same Supabase backend, shared `contracts` package (Zod schemas and types).
- Installable as a PWA for quick check-ins and room joins on phones.

---

### Module P — Trust, Safety and Admin

- Report flows for users, Spaces, rooms, resources, comments, Client Pulse abuse.
- Rate limits: invites, joins, reactions, comments, Pulse actions (Edge Function + Postgres counters).
- Blocks are global across Spaces and rooms.
- Minimal admin console (separate, internal web app, MFA-required, IP allow-list): report queue, user/Space lookup with **audit-logged** access, suspend/ban, appeal notes. No access to private personal content; Space content visible only for reported items, logged.
- Policies: community guidelines, privacy policy update, data processing documentation.

---

### Module Q — Entitlements and Billing

- Provider-agnostic `entitlements` table + signed entitlement token cached on device with offline grace period.
- Plans (structure only; prices are your decision — Section 16).
- Downgrade never deletes data: over-limit Spaces become read-only for new additions, never locked from export.
- Payment provider ADR: consider a merchant-of-record provider for global tax handling, and an India-friendly option (UPI/cards) for local users. Verify fees and requirements at decision time.

---

### Module R — Distribution and Operations

- Signed Windows installer (code-signing certificate), signed auto-update with staged rollout and rollback.
- Version compatibility: server rejects clients below a minimum protocol version with an "update required for cloud features" message — Local Mode still works.
- Opt-in crash reporting with redaction; diagnostics export with preview.
- Status page and incident process for the cloud service.
- Backups of Supabase (point-in-time recovery on paid plan) and monthly restore drill.

---
## 8. Architecture

### 8.1 System diagram

```text
                 ┌──────────────────────────── Windows desktop app ────────────────────────────┐
                 │                                                                              │
                 │  React renderer (existing P0–P2 pages + new Account, Spaces, Rooms, Sync)    │
                 │        │  narrow typed preload API (no tokens, no Supabase client)           │
                 │        ▼                                                                     │
                 │  Electron main process                                                       │
                 │   ├── Existing P0–P2 services (unchanged contracts)                          │
                 │   ├── cloud/auth        session, PKCE, deep links, safeStorage, MFA step-up  │
                 │   ├── cloud/api         typed Supabase client (RPC, PostgREST, Edge Fns)     │
                 │   ├── cloud/realtime    channel manager, presence, reconnect, de-dupe        │
                 │   ├── cloud/sync        outbox, pull by cursor, conflicts, leases            │
                 │   ├── cloud/spaces      Spaces, tasks, goals, plan, digest, pulse            │
                 │   ├── cloud/rooms       rooms, server-time timer                             │
                 │   ├── cloud/sharing     consent grants, visibility profiles                  │
                 │   ├── cloud/crypto      client-side encryption (R4)                          │
                 │   └── cloud/integrations GitHub (R3)                                         │
                 │        │                                                                     │
                 │  SQLite (better-sqlite3 + Drizzle)                                           │
                 │   ├── existing P0–P2 tables (source of truth for personal data)              │
                 │   └── new: account_binding, sync_outbox, sync_cursors, sync_conflicts,       │
                 │            cloud_cache_*, device_path_map, execution_leases                  │
                 │                                                                              │
                 │  .NET monitor + browser bridge (unchanged, never talk to cloud)              │
                 └───────────────────────────────┬──────────────────────────────────────────────┘
                                                 │ HTTPS / WSS (JWT)
                 ┌───────────────────────────────▼──────────────────────────────────────────────┐
                 │ Supabase                                                                     │
                 │  Auth (email, Google, GitHub, Microsoft, OTP, MFA)                           │
                 │  Postgres + RLS (profiles, spaces, tasks, rooms, consent, change log)        │
                 │  Realtime (private channels: space:<id>, room:<id>, user:<id>)               │
                 │  Edge Functions (invites, pulse, cloudinary-sign, account-delete, digests)   │
                 │  Storage (encrypted backups, R4)                                             │
                 └───────────────┬──────────────────────────────────────┬───────────────────────┘
                                 │                                      │
                       Cloudinary (avatars, logos)          Web companion + Client Pulse pages
```

### 8.2 Design rules

1. **Cloud code is isolated** in `src/main/cloud/**`. Existing P0–P2 services do not import Supabase. They emit domain events (e.g., `task.updated`, `focus.started`) that cloud modules subscribe to.
2. **The monitor and browser bridge never touch the network.** Activity data stays local.
3. **Every cloud IPC handler is wrapped** by `withSession()` (and `withAal2()` for sensitive actions).
4. **Renderer reads from local SQLite** (including cache tables) for instant UI; cloud status is a separate stream (`cloud:status` events).
5. **Realtime is a hint, Postgres is the truth.** A Realtime message tells a client "something changed"; the client pulls by cursor.

### 8.3 Proposed repository layout

```text
caught-you-slacking/
├── src/
│   ├── main/
│   │   ├── services/            # existing P0–P2
│   │   ├── cloud/
│   │   │   ├── auth/            # AuthService, DeepLinkHandler, SecureSessionStore
│   │   │   ├── api/             # SupabaseClientFactory, rpc wrappers, error mapping
│   │   │   ├── realtime/        # ChannelManager, PresenceThrottle, EventDeduper
│   │   │   ├── sync/            # Outbox, Pusher, Puller, ConflictService, LeaseService, HLC
│   │   │   ├── spaces/          # SpacesService, TasksService, GoalsService, PlanService
│   │   │   ├── rooms/           # RoomsService, ServerClock
│   │   │   ├── sharing/         # ConsentService, VisibilityService
│   │   │   ├── notifications/   # CloudNotificationBridge
│   │   │   ├── crypto/          # KeyManager, FieldCipher (R4)
│   │   │   └── integrations/    # github/ (R3)
│   │   └── ipc/cloud/*.ts       # guarded handlers
│   ├── preload/cloud.ts         # narrow API surface
│   ├── renderer/features/{account,spaces,rooms,sharing,sync}/
│   └── shared/contracts/        # Zod schemas + types shared with web companion and Edge Functions
├── supabase/
│   ├── migrations/              # SQL, forward-only
│   ├── functions/               # invite-create, invite-accept, pulse-read, pulse-action,
│   │                            # cloudinary-sign, account-delete, digest-send, github-webhook
│   ├── seed/                    # dev-only fixtures
│   └── tests/                   # pgTAP RLS and cross-tenant tests
├── apps/web/                    # web companion (R3)
└── docs/decisions/              # ADRs
```

### 8.4 Local SQLite additions (additive migrations only)

| Table | Purpose | Key columns |
| --- | --- | --- |
| `account_binding` | Which account this profile belongs to | `user_id`, `bound_at`, `backup_path` |
| `device_identity` | This install's registered device | `device_id`, `name`, `registered_at` |
| `sync_outbox` | Durable queue of mutations | `mutation_id` (UUIDv7, PK), `scope_type`, `scope_id`, `entity_type`, `entity_id`, `op`, `base_version`, `payload_json`, `hlc`, `attempts`, `next_attempt_at`, `state` (pending/sending/acked/rejected/conflict), `error_code` |
| `sync_cursors` | Last pulled change per scope | `scope_type`, `scope_id`, `cursor`, `updated_at` |
| `sync_conflicts` | Conflicts waiting for the user | `id`, `entity_type`, `entity_id`, `field`, `local_value`, `remote_value`, `remote_actor`, `created_at`, `resolved_at`, `resolution` |
| `cloud_cache_spaces`, `cloud_cache_space_members`, `cloud_cache_space_tasks`, `cloud_cache_goals`, `cloud_cache_plan_items`, `cloud_cache_rooms` | Read cache of shared data | mirrors server columns + `version`, `cached_at` |
| `linked_missions` (or columns on missions/tasks) | Personal mission ↔ Space task link | `local_task_id`, `space_id`, `space_task_id`, `share_session_count` |
| `device_path_map` | Logical app name → local executable path | `logical_app_id`, `exe_path` |
| `execution_leases` | Which device runs automations / owns a running session | `resource`, `device_id`, `expires_at` |
| `sync_meta` columns (R4) | On personal tables chosen for sync | `version`, `hlc`, `deleted_at`, `sync_state` |

### 8.5 Supabase schema (logical sketch)

```sql
-- Identity
profiles(id uuid pk references auth.users, display_name text, handle citext unique null,
         avatar_asset_id uuid null, timezone text, locale text, age_band text,
         discoverable boolean default false, created_at timestamptz, updated_at timestamptz)
devices(id uuid pk, user_id uuid, name text, os text, app_version text,
        created_at timestamptz, last_seen_at timestamptz, revoked_at timestamptz null)
media_assets(id uuid pk, owner_id uuid, kind text, cloudinary_public_id text, created_at timestamptz)

-- Social graph and consent
connections(id uuid pk, user_a uuid, user_b uuid, status text, created_at timestamptz)  -- a < b
blocks(blocker uuid, blocked uuid, created_at timestamptz, primary key (blocker, blocked))
invitations(id uuid pk, kind text, target_id uuid, role text, token_hash text unique,
            created_by uuid, expires_at timestamptz, max_uses int, uses int, revoked_at timestamptz)
consent_grants(id uuid pk, grantor uuid, audience_type text, audience_id uuid, field text,
               granted_at timestamptz, revoked_at timestamptz null)

-- Spaces
spaces(id uuid pk, type text, name text, description text, timezone text, modules jsonb,
       settings jsonb, change_seq bigint default 0, created_by uuid, created_at timestamptz,
       deleted_at timestamptz null)
space_members(space_id uuid, user_id uuid, role text, status text, joined_at timestamptz,
              visibility jsonb, primary key (space_id, user_id))
space_projects(id uuid pk, space_id uuid, title text, description text, status text,
               version bigint, updated_by uuid, updated_at timestamptz, deleted_at timestamptz)
space_tasks(id uuid pk, space_id uuid, project_id uuid null, parent_task_id uuid null,
            title text, description text, status text, priority smallint, due_at timestamptz,
            estimate_min int, sort_key text, created_by uuid, version bigint,
            field_versions jsonb, updated_by uuid, updated_at timestamptz, deleted_at timestamptz)
space_task_assignees(task_id uuid, user_id uuid, primary key (task_id, user_id))
space_task_links(id uuid pk, task_id uuid, kind text, url text, external_state text)
space_comments(id uuid pk, task_id uuid, author uuid, body text, created_at timestamptz,
               edited_at timestamptz, deleted_at timestamptz)
space_activity(id uuid pk, space_id uuid, actor uuid, kind text, entity_type text,
               entity_id uuid, data jsonb, created_at timestamptz)
goals(id uuid pk, space_id uuid, title text, target jsonb, owner uuid, version bigint, ...)
goal_milestones(id uuid pk, goal_id uuid, title text, done_by uuid null, done_at timestamptz null)
checkins(id uuid pk, space_id uuid, user_id uuid, prompt_key text, answer text,
         note text null, created_at timestamptz)
plan_items(id uuid pk, space_id uuid, parent_id uuid null, title text, sort_key text, version bigint)
plan_progress(plan_item_id uuid, user_id uuid, done_at timestamptz, visible boolean,
              primary key (plan_item_id, user_id))
exams(id uuid pk, space_id uuid, title text, at timestamptz, linked_items uuid[])
challenges(id uuid pk, space_id uuid, title text, target_minutes int, starts_at timestamptz,
           ends_at timestamptz)
challenge_contributions(id uuid pk, challenge_id uuid, user_id uuid, minutes int,
                        source_event_id uuid unique, created_at timestamptz)
status_windows(id uuid pk, space_id uuid, user_id uuid, kind text, until timestamptz)
digests(id uuid pk, space_id uuid, user_id uuid, body jsonb, posted_at timestamptz)

-- Rooms
rooms(id uuid pk, space_id uuid null, owner uuid, name text, mode text, cap int,
      schedule jsonb null, created_at timestamptz, deleted_at timestamptz)
room_members(room_id uuid, user_id uuid, role text, primary key (room_id, user_id))
room_sessions(id uuid pk, room_id uuid, started_by uuid, started_at timestamptz,  -- server time
              duration_s int, break_s int, ended_at timestamptz null)
room_events(id uuid pk, room_id uuid, session_id uuid, user_id uuid, kind text,
            created_at timestamptz)  -- bounded kinds, retention 30 days

-- Client Pulse
client_shares(id uuid pk, space_id uuid, token_hash text unique, passcode_hash text null,
              expires_at timestamptz, revoked_at timestamptz, fields jsonb, view_count int)
client_actions(id uuid pk, share_id uuid, kind text, target_id uuid, comment text, created_at timestamptz)
published_hours(id uuid pk, space_id uuid, user_id uuid, week date, minutes int, note text)

-- Sync
sync_changes(scope_type text, scope_id uuid, seq bigint, entity_type text, entity_id uuid,
             op text, version bigint, changed_fields text[], actor uuid, mutation_id uuid unique,
             created_at timestamptz, primary key (scope_type, scope_id, seq))
personal_records(user_id uuid, entity_type text, entity_id uuid, version bigint, hlc text,
                 payload jsonb, encrypted_payload bytea null, deleted_at timestamptz,
                 primary key (user_id, entity_type, entity_id))     -- R4
user_change_seq(user_id uuid pk, seq bigint)                       -- R4

-- Safety, ops, billing
reports(id uuid pk, reporter uuid, target_type text, target_id uuid, reason text, status text, ...)
audit_log(id bigserial pk, actor uuid, action text, target_type text, target_id uuid,
          meta jsonb, created_at timestamptz)
entitlements(user_id uuid, plan text, source text, valid_until timestamptz, ...)
rate_limits(key text pk, window_start timestamptz, count int)
```

Use `text` IDs only if you choose PowerSync (its docs recommend text IDs for easiest use, per [PowerSync RLS and Sync Streams](https://docs.powersync.com/integrations/supabase/rls-and-sync-streams)); otherwise `uuid` is fine.

### 8.6 Authorization (RLS) patterns

Helper functions keep policies short, fast and consistent:

```sql
create schema if not exists app;

create or replace function app.role_rank(r text) returns int
language sql immutable as $$
  select case r when 'guest' then 0 when 'member' then 1
                when 'admin' then 2 when 'owner' then 3 else -1 end
$$;

create or replace function app.is_space_member(p_space uuid, p_min_role text default 'member')
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.space_members m
    where m.space_id = p_space
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and app.role_rank(m.role) >= app.role_rank(p_min_role)
  );
$$;

alter table public.space_tasks enable row level security;

create policy "members read space tasks" on public.space_tasks
  for select to authenticated
  using (app.is_space_member(space_id, 'member') and deleted_at is null);

-- Writes go through the sync_push RPC, which re-checks membership and versions.
-- Direct insert/update/delete from clients is not granted.
```

Sensitive operations add a **restrictive** MFA policy where the user has MFA enrolled, using the JWT `aal` claim as Supabase documents ([Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa)).

**Realtime private channels.** Disable public Realtime access and authorize topics with RLS on `realtime.messages`; use `realtime.topic()` to check membership ([Supabase Realtime authorization](https://supabase.com/docs/guides/realtime/authorization)):

```sql
create policy "space members join space topic" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and split_part((select realtime.topic()), ':', 1) = 'space'
    and app.is_space_member(app.safe_uuid(split_part((select realtime.topic()), ':', 2)))
  );
```

Notes:

- `app.safe_uuid()` returns null instead of throwing on malformed topics.
- Realtime caches permissions per connection until a new JWT arrives, so a removed member can keep receiving messages until the JWT expires ([Supabase Realtime authorization](https://supabase.com/docs/guides/realtime/authorization)). Mitigate: short JWT lifetime, server broadcasts `member_removed` so honest clients leave immediately, and never send sensitive payloads over Realtime — only "changed" hints, with data fetched through RLS.
- Do not run `alter table realtime.messages enable row level security` in migrations; it is already enabled and the statement can fail ([Supabase Realtime authorization](https://supabase.com/docs/guides/realtime/authorization)).

### 8.7 Realtime topics

| Topic | Extension | Payloads | Who can join |
| --- | --- | --- | --- |
| `space:<id>` | Broadcast + Presence | `changed {scope, seq}`, `member_removed`, `consent_revoked`, presence `{state, until?}` | Active Space members |
| `room:<id>` | Broadcast + Presence | `timer_started`, `timer_paused`, `reaction {kind, event_id}`, `checkin {key}`, presence | Room members |
| `user:<id>` | Broadcast | invites, notifications, device revoked, personal `changed {seq}` (R4) | That user only |

Capacity planning: current published limits are 200 concurrent connections and 100 messages/second on Free, 500 and 500 on Pro; presence is capped at 20/50 messages per second and 5 presence calls per client per 30 seconds ([Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits)). One desktop app should hold **one** socket and multiplex channels. Plan on the Pro plan before public beta and re-check limits at that time.

### 8.8 Edge Functions

| Function | Purpose | Notes |
| --- | --- | --- |
| `invite-create` | Create link/code; store only token hash | Rate limited per user/day |
| `invite-accept` | Validate token, expiry, uses, blocks, age rules; add membership | Generic errors to avoid enumeration |
| `cloudinary-sign` | Signed upload params for avatar/logo | Folder per user, size/type limits |
| `media-url` | Short-lived signed URL for avatars visible to connected users | Membership check |
| `pulse-read` | Serve Client Pulse data for a token | Hash compare, passcode, rate limit, view log |
| `pulse-action` | Client approve/request changes/comment | Captcha on abuse, rate limit |
| `account-delete` | Orchestrate deletion across tables and Cloudinary | Requires aal2 if MFA enrolled |
| `digest-send` | Scheduled email digests | Respects preferences and quiet hours |
| `github-webhook` | Update linked issue/PR state (R3) | Verify webhook signature |
| `entitlement-issue` | Signed entitlement token (R4) | Provider webhooks |

---

## 9. Synchronization design

### 9.1 Two kinds of sync

| | Team sync (R2) | Personal sync (R4) |
| --- | --- | --- |
| Data | Space projects, tasks, goals, plan, rooms | Your own tasks, missions, routines, settings, journal… |
| Source of truth | **Server** (Postgres) | **Your devices** (each local SQLite), server relays and stores |
| Local copy | Cache + offline outbox | Full replica |
| Conflicts | Field-level, server decides order | Field-level with HLC, user resolves text conflicts |
| Encryption | TLS + at-rest (server must read to enforce rules) | Optional client-side encryption for sensitive fields |
| Difficulty | Medium | High |

Both use **one Sync Core**: outbox, push RPC, change log per scope, pull by cursor, conflict store, status UI.

### 9.2 The Sync Core protocol

**Mutation envelope** (validated by a shared Zod schema on client and server):

```ts
type Mutation = {
  mutationId: string;        // UUIDv7, idempotency key
  scope: { type: 'space' | 'user'; id: string };
  entityType: 'space_task' | 'space_project' | 'goal' | 'plan_item' | ... ;
  entityId: string;          // UUIDv7, client-generated
  op: 'create' | 'update' | 'delete';
  baseVersion: number | null;
  fields: Record<string, unknown>;   // only changed fields
  hlc: string;               // hybrid logical clock (R4; optional in R2)
  deviceId: string;
  schemaVersion: number;
};
```

**Push** — `rpc('sync_push', { mutations })`, batches of up to 100 or 256 KB:

1. Server checks JWT, device not revoked, protocol version supported.
2. For each mutation, in one transaction per scope:
   - skip if `mutation_id` already applied (return the previous ack — idempotent);
   - check membership/role via `app.is_space_member`;
   - lock the scope row (`select … from spaces where id = $1 for update`) and increment `change_seq` — this gives a **gap-free, strictly ordered sequence per Space**, avoiding the classic bug where a `bigserial` cursor skips rows from transactions that commit out of order;
   - apply field-level rules (Section 9.3), bump `version` and `field_versions`;
   - write `sync_changes(scope, seq, …)` and `space_activity`;
3. Return per-mutation result: `acked {version, seq}` | `conflict {field, remote}` | `rejected {code}`.
4. After commit, broadcast `changed {scope, seq}` on `space:<id>`.

**Pull** — `rpc('sync_pull', { scope, afterSeq, limit })` returns changes with `seq > afterSeq` plus current row snapshots, if the caller still has access. Client applies them in one SQLite transaction and advances `sync_cursors`.

**Triggers to pull:** app start, reconnect, Realtime `changed` hint, every 60 s while a Space screen is open, and after any push.

**Retry:** exponential backoff with jitter (1 s → 2 → 4 … max 5 min), classify errors: network (retry), auth (refresh then retry), forbidden (reject + purge), validation (reject + show), conflict (store + show).

### 9.3 Conflict rules (team data)

| Field type | Rule | User sees |
| --- | --- | --- |
| Status, priority, due date, assignees, project | Field-level: if `base field version` is stale, server still applies in arrival order (last writer wins) and records the replaced value in activity | Activity line; no blocking dialog |
| Sort order | Fractional `sort_key`; ties broken by entity ID | Nothing |
| Title | If stale base version and remote changed same field → conflict | Small conflict card: keep mine / keep theirs / edit |
| Description, comments | Never auto-merged; conflict keeps both | Conflict card with side-by-side view |
| Delete vs edit | Edit on a deleted item → item restored? **No**: delete wins, edit saved into a recoverable "deleted item draft" for 30 days | "This task was deleted by Priya. Restore?" |
| Membership revoked | Mutations rejected | "You no longer have access to Orion" + local cache purged |

Optional later: use a CRDT text type (e.g., Yjs) for descriptions if conflict cards become common. Measure first.

### 9.4 Personal sync matrix (R4)

| Data | Default when sync is on | Encryption | Conflict rule |
| --- | --- | --- | --- |
| Projects, tasks, subtasks | On | Titles server-readable; descriptions client-side encrypted if chosen | Field-level LWW by HLC; descriptions keep both versions |
| Daily missions | On | Server | Per local date; union of selections; two different primaries → ask |
| Focus/break sessions, reflections | Off (opt-in) | Reflections encrypted | Append-only; running session leased to one device |
| Journal, memories, ritual notes | Off (opt-in) | **Client-side encrypted** | Never merged; keep versions |
| Mood/energy check-ins | Off (opt-in) | **Client-side encrypted** | Append-only |
| Routines, rituals, automations | On | Server | LWW; executes on lease-holding device only |
| Workspace templates | On | Server | Logical apps sync; exe paths per device (`device_path_map`) |
| App/domain rules, settings, customization profiles | On | Server | LWW per key; device-specific keys excluded |
| Scout relationship, Basecamp unlocks | On | Server | Union of earned unlocks (never lose progress) |
| Activity segments, window titles, domains | **Never synced** | — | — |
| OAuth/pairing tokens, secrets, calendar cache | **Never synced** | — | — |

### 9.5 Clocks, leases and time

- **HLC (hybrid logical clock)** per device for personal sync ordering: `max(wall, last) + counter + deviceId`; robust to small clock skew.
- **Server time** for shared timers: client measures offset at connect (`server_now()` RPC, take the median of 3 samples).
- **Leases** for "only one device should do this": `execution_leases` on server with TTL 2 min renewed every 60 s; on expiry another device may take over after user confirmation (automations) or automatically (nothing destructive).
- All timestamps stored as UTC instants plus IANA timezone where user-facing (aligns with Product Overview X.6).

### 9.6 Failure scenarios — required behaviour

| Scenario | Required behaviour |
| --- | --- |
| App killed during push | On restart, `sending` → `pending`; resend; server dedupes by `mutation_id` |
| Offline for 2 weeks | Outbox persists; on reconnect, push in batches, pull from cursor; if Space was deleted → items become "archived locally" |
| Removed from Space while offline | Push rejected `forbidden`; outbox items for that scope moved to "rejected" with export option; cache purged |
| Two devices edit same task description | Conflict card on the second device to sync; both versions stored |
| Server schema newer than client | `protocol_too_old` → cloud features paused with "update" prompt; Local Mode works |
| Client schema newer than server (rollback) | Client sends `schemaVersion`; server rejects unknown fields; client keeps them local |
| Clock wrong by hours | Server-assigned seq orders team data; HLC tolerates skew for personal; shared timers use server offset |
| Duplicate Realtime events after reconnect | De-dupe by `event_id` LRU cache (last 1,000) |
| Revoked device | Next request fails auth → app signs out cloud, keeps local data, explains |
| Supabase outage | Banner "Cloud unavailable", queue grows, nothing local breaks |

### 9.7 Build vs buy for the sync engine

| Option | Pros | Cons | Fit |
| --- | --- | --- | --- |
| **Custom thin engine** (outbox + RPC + change log) on your existing better-sqlite3/Drizzle DB | Full control of per-field consent, encryption and conflict UX; one local database; no extra vendor | You own correctness; more tests to write | **Recommended default** |
| **PowerSync** | Mature Postgres↔SQLite sync, works with Supabase Auth, has a Node.js SDK usable in the Electron main process ([PowerSync JS SDKs](https://github.com/powersync-ja/powersync-js)), free hosted tier ([Supabase partner listing](https://supabase.com/partners/catalog/powersync)) | Manages its own SQLite database (a second local DB beside yours); writes via PostgREST route are not atomic for multi-op transactions unless you use the Edge Function route ([PowerSync docs](https://docs.powersync.com/llms.txt)); Sync Streams govern downloads while RLS governs uploads, so rules are defined twice ([PowerSync RLS and Sync Streams](https://docs.powersync.com/integrations/supabase/rls-and-sync-streams)) | Strong candidate for the **team cache** only |
| Supabase Realtime Postgres Changes only | Simple | No offline queue, no cursor catch-up guarantees | Not sufficient alone |

**Action:** a 3-day spike in Phase 0: build "shared task list with offline edits" both ways, compare effort, correctness under the failure table above, and bundle size. Record in `docs/decisions/ADR-005-sync-engine.md`.

### 9.8 Client-side encryption design (R4, ADR required)

- Generate a random 256-bit **data key (DK)** on the first device.
- Derive a **key-encryption key** from a recovery passphrase (Argon2id) or generate a 24-word recovery key; wrap DK; store wrapped DK on server.
- Each device stores DK protected by `safeStorage` (Windows DPAPI-backed).
- New device: unlock with recovery key/passphrase or approve from an existing device (device-to-device transfer via a short code and an ephemeral key exchange).
- Encrypt fields with AES-256-GCM (or XChaCha20-Poly1305 via libsodium), per-record nonce, associated data = entity type + id + field.
- Lost all devices and recovery key → encrypted data cannot be recovered. UI must say this plainly before enabling.
- Get an independent review of this design before shipping.

---

## 10. Authentication design (Electron)

### 10.1 Sign-in flow (Google, GitHub, Microsoft)

```text
Renderer: click "Continue with Google"
  → IPC cloud:auth:startOAuth({provider})
Main:
  1. supabase-js client created in MAIN with flowType 'pkce' and a custom storage
     adapter backed by an encrypted file (safeStorage) — never localStorage.
  2. signInWithOAuth({ provider, options: { redirectTo: 'caughtyouslacking://auth/callback',
     skipBrowserRedirect: true } }) → returns URL; code verifier stored by the adapter.
  3. Store a random `state` nonce + timestamp in memory (5-minute validity).
  4. shell.openExternal(url)  — the system browser, not a BrowserWindow.
Browser: user signs in with Google → Supabase → redirect to caughtyouslacking://auth/callback?code=…
Windows: launches/activates the app with the URL in argv.
Main:
  5. app.requestSingleInstanceLock(); on 'second-instance' read argv URL
     (and 'open-url' on macOS for the future web/desktop parity).
  6. Validate scheme, host, path, parameters, state, and age (< 5 min); reject everything else.
  7. exchangeCodeForSession(code) → session.
  8. Register/refresh device row; load profile; emit cloud:status { signedIn: true } to renderer.
```

Supabase's Google docs describe this pattern for desktop: a browser-based `signInWithOAuth` with the user returned to the app by deep link ([Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)). Add `caughtyouslacking://auth/callback` to the redirect allow-list. Register the protocol in electron-builder (`protocols` in the NSIS config) and with `app.setAsDefaultProtocolClient`.

### 10.2 Email flows that work well on desktop

- **Sign-up/sign-in with email + password**: in-app form → `signUp` / `signInWithPassword` from main.
- **Email verification and password reset**: prefer a **6-digit email code** typed into the app (no deep link needed), or a link to a small web page on your domain that exchanges the token hash and then offers "Open CaughtYouSlacking". Email clients and browsers sometimes block custom-scheme links, so the code path is more reliable.
- **Magic link / OTP sign-in**: same 6-digit code UX.

### 10.3 Session handling

| Concern | Rule |
| --- | --- |
| Storage | Refresh token encrypted at rest with `safeStorage`; access token in memory |
| Refresh | `autoRefreshToken` in main; force refresh on resume from sleep and on network regained |
| Renderer | Receives `SessionSummary` only; never tokens |
| IPC guard | `withSession(handler)` rejects with `NOT_SIGNED_IN`; `withAal2(handler)` triggers MFA step-up UI |
| Sign out | Revoke refresh token server-side, close Realtime, clear cloud caches (optional), keep local data |
| Multiple accounts | One account per local profile (Module B) |
| Offline | Cached profile and shared cache readable; writes queue; no "you're logged out" while offline |
| Clock skew | Use server-provided expiry, not local clock, for refresh decisions |

### 10.4 MFA

- TOTP enrollment (QR + manual secret), verification, recovery codes (generated and stored hashed via Edge Function, or a second TOTP factor), disable with re-verification.
- Step-up required for: delete account, delete/transfer Space, change email/password, disable MFA, create Client Pulse link with hours, manage billing.
- Recommend (not force) MFA for Space owners; force it for the internal admin console.

### 10.5 Device management

- `devices` row per install, updated `last_seen_at` on refresh.
- Revoke device → Edge Function signs out that device's sessions; next call from that device gets 401 and the app shows "This device was signed out from another device".
- Show "new device signed in" email and an in-app notice on other devices.

---

## 11. Security, privacy and compliance

### 11.1 Data classification

| Class | Examples | Leaves device? | Who can read in cloud |
| --- | --- | --- | --- |
| L0 Secrets | Refresh tokens, OAuth tokens, pairing tokens, data key | Never (data key only wrapped) | Nobody |
| L1 Sensitive local | App/window/domain activity, raw focus history | Never by default; only inside an encrypted backup the user enables | Nobody (ciphertext) |
| L2 Private-synced | Tasks, missions, routines, settings (R4) | Only if personal sync is on | The user; operator infra only |
| L2e Private-encrypted | Journal, memories, mood, chosen descriptions | Only if sync on, encrypted | The user only |
| L3 Shared | Space tasks, goals, plan, rooms, consented fields | Yes, by design | Members per role and consent |
| L4 Public-by-link | Client Pulse content | Yes | Anyone with token + passcode |
| L5 Operational | Account email, device list, app version, error categories | Yes | User; operator (audited) |

### 11.2 Threat model (top items)

| Threat | Mitigation | Test |
| --- | --- | --- |
| Renderer compromise (XSS) steals tokens | Tokens only in main; CSP; contextIsolation; no remote content in privileged windows | Devtools script cannot obtain tokens |
| Malicious deep link | Strict parser, state check, single-use, time-bound, ignore unknown paths | Fuzz tests on URL parser |
| Cross-tenant data access | RLS default deny + helper functions + pgTAP tests per table | Test: user A cannot read B's Space for every table |
| Removed member keeps receiving | Short JWT, `member_removed` broadcast, hints-only Realtime payloads | Integration test with two clients |
| Invite token guessing | 128-bit tokens, hash storage, rate limits, expiry | Brute-force simulation |
| Account enumeration | Generic responses for sign-in, reset, invite, handle lookup | Response diff test |
| Harassment | No free text in rooms v1, block/mute/report, owner removal | Abuse scenario tests |
| Coercive sharing ("share or leave") | No admin capability to view personal activity; sharing initiated by the user | Policy + capability audit |
| Replay of mutations | Idempotency key + device binding | Duplicate push test |
| Service-role key leak | Never in app bundle; only in Edge Function secrets; CI secret scanning | Bundle scan in CI |
| Client Pulse leaks personal data | Pulse reads only `client_shares.fields`-whitelisted columns via Edge Function | Snapshot tests of Pulse payload |
| Malicious team template | Templates never contain commands or paths; launches still need local preview + confirmation | Template validation tests |
| Supply-chain (npm) | Lockfile, `npm audit` in CI, pinned versions, signed releases | CI gate |

### 11.3 Privacy dashboard additions

Add these categories to your X.4 privacy dashboard: account profile, devices, connections, Space memberships, consent grants, shared fields per Space, rooms history, check-ins, Client Pulse links, synced categories, encrypted categories, backups, cloud notifications. Each shows: purpose, where stored, who can see it, retention, how to export, how to delete.

### 11.4 Retention defaults (to approve)

| Data | Proposed retention |
| --- | --- |
| Room events (reactions, check-ins) | 30 days |
| Space activity feed | 180 days (Space setting: 30–365) |
| Soft-deleted Spaces/tasks | 30 days, then hard delete |
| Client Pulse view logs | 90 days |
| Audit log | 1 year |
| Deleted account | 30-day grace, then hard delete; backups age out per provider schedule |

### 11.5 Minors and legal (needs professional review)

Many students are under 18, so this matters a lot for you:

- India's DPDP Act defines a child as anyone under 18 and requires verifiable parental consent before processing a child's personal data; the Rules also bar tracking/behavioural monitoring of children and targeted advertising at them, with these obligations scheduled to commence on 13 May 2027 ([DSCI brief on DPDP Rules](https://www.dsci.in/files/content/knowledge-centre/2025/Insight-Brief-on-DPDP-Rules.pdf), [M&H Co. analysis](https://www.mhcolaw.com/insights/data-privacy-laws-for-businesses-handling-childrens-personal-data-in-india/221)).
- Verification can rely on identity/age details already held or on tokens from authorised entities such as DigiLocker ([DPDP Rule 10 text](https://www.dpdpa.com/dpdparules/rule10.html)).

**Recommendation:** launch cloud accounts for **18+ only** in R1–R2 (Local Mode stays available to everyone and never sends data to you). Design a parental-consent flow as a separate track with a lawyer before opening accounts to minors, and well before May 2027. Also review GDPR (EU), and regional rules for any market you target. I am not a lawyer; treat this as a checklist for professional advice.

---

## 12. UX plan

### 12.1 Navigation changes

| Area | Change |
| --- | --- |
| Left nav | Add **Together** (Rooms, Buddies) and **Spaces** sections; badge for invites/conflicts |
| Top bar | Account avatar menu; cloud status chip (Local mode / Synced / Pending / Offline / Conflict) |
| Daily Mission Board | Linked missions show a Space icon and live status |
| Focus Room (P0) | "Invite someone" and "Join a room" buttons; heads-down toggle when linked |
| Settings | New: Account, Devices, Sharing Center, Sync, Notifications (cloud), Local profiles & lock |
| Scout | New authored lines for social events (room joined, squad milestone, buddy check-in) |
| Tray | Join next scheduled room; switch profile; pause sharing (one click hides presence everywhere) |

### 12.2 Key screens to design

1. Sign-in / sign-up (with "Continue in Local Mode").
2. Attach local data wizard.
3. Account & security (MFA, devices).
4. Sharing Center grid + "What can X see?" preview.
5. Spaces home (list with type badges, unread, next room).
6. Create Space wizard (pick type → name → modules → invite).
7. Space → Tasks (list/board), task drawer, conflict card.
8. Space → Goals / Plan / Exams / Challenges.
9. Room lobby, room live view (timer ring, presence avatars, reactions bar, Scout campfire), room end.
10. Buddy home (goal cards, next check-in).
11. Client Pulse editor + public page.
12. Sync health page.
13. Offline and permission-denied states for every cloud screen.

### 12.3 Scout's role in social features

- Authored lines only, triggered by real events. Examples:
  - Room start: "Four of you are starting together. I'll keep the campfire warm."
  - Squad milestone: "Your squad finished 30 hours this week. That's teamwork."
  - Buddy check-in reminder: "Want to send Kabir your Sunday check-in?"
- Never: "Rahul hasn't focused today", "You're behind your team", or anything naming someone negatively.

### 12.4 Persona onboarding branches

At account creation, offer quick-start templates (all skippable):

| Persona | Quick start |
| --- | --- |
| Student | Create a Study Squad with an exam countdown; schedule a recurring study room |
| Developer | Create a Dev Team Space; connect GitHub; share a workspace template |
| Freelancer | Create a Client Project Space; set up Client Pulse |
| General | Invite a buddy; set one shared goal |

---

## 13. How P3 hooks into your existing P0–P2 features

P3 should touch P0–P2 code through **small, well-defined hooks**, not rewrites.

| Existing feature | Hook | P3 use |
| --- | --- | --- |
| P0.1 Profile & schedule | Read working days, quiet hours, timezone | Check-in scheduling, notifications, heads-down |
| P0.2 Tasks | Add optional `linked_space_task_id`; emit `task.updated` | Pull into my day, completion prompt |
| P0.3 Mission Board | Render linked-mission badge and live status | Team awareness on your own board |
| P0.4 Workspaces | Export/import template (logical apps) | Team Workspace Templates, personal sync |
| P0.5 Focus/breaks | Emit `focus.started/paused/ended` with optional `room_session_id` | Rooms, heads-down, session counts, challenges |
| P0.7 Recovery | No change (never shared) | — |
| P0.8 Scout | New authored line sets + event types | Social reactions |
| P0.10 Privacy/export | Add cloud categories; export includes Space contributions | Data portability |
| P1 Journal | Reflection at room end saved locally | Private reflection |
| P1 Rituals | Shared ritual = local ritual created on acceptance | Buddy shared routines |
| P1 Basecamp | Accept "co-op unlock" events | Co-op Basecamp |
| P1 Weekly review | Add "Together this week" section from local records + shared summaries | Reflection |
| P2 Automation | Lease check before execution; new triggers: room scheduled, Space task assigned | Multi-device safety, team automations |
| P2 Calendar | Busy/free only for heads-down; ICS/insert for scheduled rooms | Scheduling |
| P2 Analytics/export | Curated hours per project; invoice export | Freelancer pack |
| P2 Backup | Reused for "attach local data" and encrypted cloud backup | Safety |
| X.2 Notification center | New event types and channels | Cloud notifications |
| X.1 Command palette | Search Spaces, tasks, rooms | Navigation |

---

## 14. Roadmap — phases, sprints and releases

Sprints are 2 weeks. Each sprint ends with a demo, tests, and a Git tag.

### Phase 0 — Foundation and decisions (2–3 weeks)

| Sprint | Deliverables | Exit gate |
| --- | --- | --- |
| 0.1 | Run Prompt 00 audit; fix P0–P2 release-blocking bugs; X.3 security review of Electron surface | P0–P2 regression suite green |
| 0.2 | ADRs (Section 18); Supabase projects for dev/staging/prod; CLI migrations; pgTAP harness; CI (typecheck, unit, pgTAP, bundle secret scan); sync spike (custom vs PowerSync) | ADRs approved; CI green; spike result recorded |

### Release 1 — Accounts + Focus Rooms (7–9 weeks)

| Sprint | Deliverables |
| --- | --- |
| R1.1 | Module A part 1: email/password, email code verification, Google + GitHub OAuth (PKCE, deep link), session store, IPC guards, sign-out, SessionSummary in renderer |
| R1.2 | Module A part 2: Microsoft sign-in, MFA TOTP, devices, profile + avatar (Cloudinary signed upload), account deletion, security emails; Module B local profiles + app lock |
| R1.3 | Module C attach local data; Module D connections, invites (Edge Functions), blocks, Sharing Center v1 |
| R1.4 | Module H Focus Rooms: rooms, members, server-timed sprints, presence, reactions, Scout campfire, scheduled rooms, offline states |
| R1.5 (buffer) | Module P basics: report, rate limits, audit log; privacy dashboard additions; closed beta with 10–20 users |

**Release 1 exit gate:** auth bypass/replay/cross-account tests pass; cross-tenant pgTAP tests pass; rooms correct under late join and reconnect; Local Mode regression green.
**Validation checkpoint:** are rooms reused weekly by beta users? If not, interview users before continuing.

### Release 2 — Spaces + Team Sync (8–10 weeks)

| Sprint | Deliverables |
| --- | --- |
| R2.1 | Module E Spaces core: types/presets, invites, roles, settings, leave/delete, export; Realtime `space:<id>` |
| R2.2 | Sync Core: outbox, `sync_push`/`sync_pull` RPCs, per-Space sequence, cache tables, status chip, retry policy |
| R2.3 | Module F Team Tasks: list/board, assignees, subtasks, fractional ordering, activity feed, conflict cards, offline queue |
| R2.4 | Module G Pull into my day; Module I Buddies, goals, check-ins, Focus Pact; notifications (Module N) for assignments/check-ins |
| R2.5 | Comments + mentions (if moderation is ready), performance and chaos testing (offline/kill/clock skew), beta expansion |

**Release 2 exit gate:** all Section 9.6 failure scenarios pass for team data; role changes enforced immediately at DB level; no personal activity reachable by any Space role (capability audit).

### Release 3 — Persona packs + Web companion (8–10 weeks)

| Sprint | Deliverables |
| --- | --- |
| R3.1 | Module J Study Squad: plan checklist, exam countdown, cooperative challenges, co-op Basecamp |
| R3.2 | Module K Dev pack: heads-down, team quiet hours, async digest, blocker flag, team workspace templates |
| R3.3 | Module K GitHub linking; Module L Client Pulse + client actions + curated hours + invoice export |
| R3.4 | Module O Web companion v1 (Spaces + Rooms), PWA shell, email digests |
| R3.5 | Template gallery (paths stripped), accessibility pass on all new surfaces, public beta |

**Release 3 exit gate:** Pulse payload snapshot tests prove only whitelisted fields; web companion passes the same RLS test suite; accessibility checks pass.

### Release 4 — Personal Sync + Commercial (8–10 weeks)

| Sprint | Deliverables |
| --- | --- |
| R4.1 | Personal sync for tasks/projects/missions/settings (HLC, user scope, leases), device linking |
| R4.2 | Routines/automations/workspace templates sync with per-device path maps; Scout progress union |
| R4.3 | Client-side encryption (key manager, recovery key, device approval), encrypted journal/mood/descriptions; conflict review screen |
| R4.4 | Encrypted cloud backup + BYO-storage backup + restore drill; sync health page |
| R4.5 | Module Q entitlements/billing; Module R signed installer, auto-update with staged rollout/rollback, crash reporting opt-in; launch |

**Release 4 exit gate:** zero data loss across conflict, crash, upgrade and restore drills; independent review of encryption design; billing sandbox lifecycle tested; signed update + rollback tested on real Windows machines.

### Timeline overview

```text
Month:      1     2     3     4     5     6     7     8     9     10    11
Phase 0   ███
R1          ░████████
R2                    █████████
R3                              █████████
R4                                        █████████
Beta        ─────── closed ─────┼──── open ─────────┼── public launch
```

---

## 15. Testing and quality gates

### 15.1 Test layers

| Layer | Tool | Must cover |
| --- | --- | --- |
| Unit | Vitest | Mutation envelope validation, conflict rules, HLC, fractional index, deep-link parser, presence throttle, consent filter |
| Database | pgTAP (Supabase CLI) | Every table: owner/admin/member/guest/outsider/blocked × select/insert/update/delete; restrictive MFA policies; Realtime topic policies |
| Integration | Vitest + local Supabase | Push/pull round trips, idempotency, revocation, invite lifecycle, account deletion |
| Multi-client | Two Electron instances (Playwright for Electron) | Live board updates, conflicts, room timer sync, member removal |
| Chaos | Scripted | Kill during push, offline 1 week, clock skew ±3 h, network flapping, Supabase down |
| Security | Manual + scripts | Token extraction attempt from renderer, deep-link fuzzing, bundle secret scan, rate-limit checks |
| Performance | Scripted | 1,000 tasks in a Space renders < 200 ms from cache; 500-mutation backlog sync < 30 s; app idle CPU unchanged vs P2 |
| Regression | Existing P0–P2 suites | Must stay green with cloud code present, signed in and signed out |
| Real Windows | Manual checklist | Protocol registration, NSIS install/upgrade, Windows Hello lock, notifications, sleep/resume |

### 15.2 Definition of done for every P3 module

1. Migration (local and/or Supabase) + pgTAP tests.
2. Shared Zod contract.
3. Main-process service + guarded IPC + preload method.
4. Renderer UI with loading, empty, offline, error, permission-denied states.
5. Privacy: dashboard entry, export, deletion, consent checks.
6. Notifications and Scout lines where relevant.
7. Tests from 15.1 relevant to the module, actually run.
8. Docs: module page, privacy doc update, release notes.
9. Status reported with your Prompt Pack vocabulary (Implemented and verified / runtime-unverified / partial / missing / blocked).

---

## 16. Business model (options for your decision)

Structure only — pricing, tax and provider choices are yours.

| Plan | Includes |
| --- | --- |
| **Free** | Entire Local Mode (P0–P2); account; join unlimited rooms; create up to N rooms; 1 buddy; 1 small Space (e.g., up to 5 members) |
| **Plus (individual)** | Personal multi-device sync, encrypted backup, unlimited buddies/Spaces as member, larger Spaces as owner, Client Pulse, themes |
| **Student** | Plus at a verified student discount |
| **Team (per seat)** | Spaces above free size, guests/clients, GitHub integration, retention controls, team templates, priority support |

Principles: local data and exports are never locked; downgrade keeps everything readable; no paywall on safety features (block/report/MFA/export/delete). Consider regional pricing for India and other markets, UPI support for Indian users, and a merchant-of-record provider if you sell globally as a solo developer. Decide after Release 2 usage data.

---

## 17. Success metrics and key risks

### 17.1 Metrics (privacy-respecting, server aggregates or opt-in telemetry only)

| Goal | Metric |
| --- | --- |
| Activation | % of new accounts that complete a shared session or Space action within 7 days |
| Invites | Invites sent → accepted rate; time to first accepted invite |
| Rooms | Rooms with ≥ 2 sessions/week; median participants |
| Teams | Weekly active Spaces; tasks moved per active Space; Pull-into-my-day usage |
| Buddies | Check-in response rate; pairs active after 4 weeks |
| Freelancers | Pulse links created; client actions per link |
| Sync | Sync failure rate; conflicts per 1,000 mutations; data-loss incidents (target: zero) |
| Trust | Blocks/reports per 1,000 sessions; consent revocations; privacy support tickets |

Never optimize for minutes in app.

### 17.2 Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Team Spaces grows into a Jira clone | High | Cap features; integrate (GitHub/Linear) instead of rebuilding |
| Sync bug loses user data | Medium | Team sync first (server-authoritative), personal sync last; versions not silent merges; chaos tests |
| Windows-only blocks team adoption | High | Web companion in R3 |
| Minors and legal exposure | High for students | 18+ accounts at first; parental-consent track with legal review |
| Realtime limits/cost | Medium | One socket per app, hints-only payloads, room caps, check plan limits before launch |
| Moderation load for a solo developer | Medium | No free text in rooms; strong blocks; small admin console |
| Scope creep delays launch | High | Release gates and validation checkpoints; cut R3 scope before cutting quality |
| Vendor lock-in | Low–Medium | Plain Postgres schema, SQL migrations, ADR on portability |

---

## 18. Decisions to approve (with recommended defaults)

| # | Decision | Recommended default | Why |
| --- | --- | --- | --- |
| D1 | Account optional or mandatory? | **Optional**; Local Mode complete | Keeps existing users and your privacy promise; no re-platform |
| D2 | One Space primitive vs separate modules | **One Space with presets** | Less code, consistent UX |
| D3 | Team scope | **Shared tasks + goals + plan + rooms** | This is what makes teams work in sync |
| D4 | Backend | **Supabase** (Auth, Postgres, Realtime, Edge Functions) + Cloudinary for images | Single backend, matches your earlier plans |
| D5 | Sync engine | **Custom thin engine**, decided after a 3-day PowerSync spike | Control over consent/encryption/conflicts |
| D6 | Encryption | Client-side for journal, memories, mood, chosen descriptions; server encryption for the rest | Server must read shared data to enforce rules |
| D7 | Activity data in cloud | **Never synced**; only inside encrypted backup if user opts in | Core trust promise |
| D8 | Sign-in methods | Email/password, email code, Google, GitHub, Microsoft | Covers students, devs and freelancers |
| D9 | MFA | Optional; recommended for owners; required for admin console | Balance |
| D10 | Minimum age for accounts | **18+ at launch**; parental-consent flow later with legal review | DPDP child-data rules |
| D11 | Chat | Bounded reactions in rooms; task comments in Spaces from late R2 | Moderation load |
| D12 | Platforms | Windows desktop + **web companion in R3** | Teammates on other OSes |
| D13 | Room cap / Space cap | Rooms 8, Spaces 25 (Buddy 2) | Realtime limits, intimacy |
| D14 | Monetization timing | After R2 usage data; billing in R4 | Learn first |
| D15 | AI | Out of scope for P3; revisit as a separate opt-in decision | Scout stays deterministic |

---

## 19. Antigravity prompt map

This replaces P3.26–P3.31 in your Prompt Pack. Keep the Global Contract, but replace its "No cloud upload in P0–P2" line with: *"Cloud features live only in `src/main/cloud/**`, are optional, require a signed-in session, and never upload activity data, window titles, domains, journal, mood or secrets except as defined in the approved P3 sync matrix."*

| Prompt | Module(s) | Scope summary | Depends on |
| --- | --- | --- | --- |
| **P3.00** | ADRs | Write ADR-001 account policy, ADR-002 backend, ADR-003 data tiers & sync matrix, ADR-004 Space model, ADR-005 sync engine (with spike), ADR-006 encryption, ADR-007 realtime, ADR-008 minors, threat model | Prompt 00, X.3 |
| **P3.01** | Backend setup | Supabase dev/staging/prod, CLI migrations, pgTAP harness, CI gates, `shared/contracts` package, `src/main/cloud` skeleton with feature flag | P3.00 |
| **P3.02** | A (part 1) | Email/password + email code, Google/GitHub PKCE deep link, SecureSessionStore, IPC guards, SessionSummary | P3.01 |
| **P3.03** | A (part 2), B | Microsoft, MFA, devices, profile/avatar, account deletion, local profiles, app lock | P3.02 |
| **P3.04** | C, D | Attach local data, connections, invites, blocks, Sharing Center | P3.03 |
| **P3.05** | H | Focus Rooms with server time, presence throttle, reactions, Scout campfire, schedules | P3.04 |
| **P3.06** | P (basic), privacy | Reports, rate limits, audit log, privacy dashboard categories — **Release 1** | P3.05 |
| **P3.07** | E | Spaces core with presets, roles, Realtime topics, export | P3.06 |
| **P3.08** | Sync Core | Outbox, push/pull RPCs, per-scope sequence, cache, status UI, retry, failure tests | P3.07 |
| **P3.09** | F | Team Tasks & Board, conflicts, activity feed | P3.08 |
| **P3.10** | G, I, N | Pull into my day, Buddies/goals/check-ins/Focus Pact, cloud notifications — **Release 2** | P3.09 |
| **P3.11** | J | Study Squad pack | P3.10 |
| **P3.12** | K | Developer pack (heads-down, quiet hours, digest, blockers, templates, GitHub) | P3.10 |
| **P3.13** | L | Freelancer pack (Client Pulse, actions, curated hours, invoice export) | P3.10 |
| **P3.14** | O | Web companion + PWA + email digests — **Release 3** | P3.11–13 |
| **P3.15** | M (part 1) | Personal sync for core entities, HLC, leases, device linking | P3.14 |
| **P3.16** | M (part 2) | Encryption, encrypted backup, BYO backup, sync health, restore drills | P3.15 |
| **P3.17** | Q | Entitlements and billing | P3.16 |
| **P3.18** | R | Signed installer, auto-update, rollout/rollback, crash reports — **Release 4** | P3.17 |

### 19.1 Prompt template (use for every P3 prompt)

```text
[Paste Global Contract with the P3 cloud amendment]

MODULE: P3.xx — <name>
CONTEXT: P0–P2 are implemented and must keep working in Local Mode. Read docs/decisions/ADR-*.md and
docs/P3_Master_Plan.md sections <list> before coding.

GOAL: <one sentence>

IN SCOPE:
- <bullets copied from the module spec in Section 7>

OUT OF SCOPE:
- <explicit list, e.g. "no free-text chat", "no personal sync">

DATA:
- Local migrations: <tables/columns>   (additive, idempotent, tested from existing schema)
- Supabase migrations: <tables>, RLS policies, helper functions, pgTAP tests for every role

INTERFACES:
- Zod contracts in src/shared/contracts/<module>.ts
- Main service in src/main/cloud/<module>/
- Guarded IPC handlers (withSession / withAal2) + preload methods
- Renderer feature folder src/renderer/features/<module>/

PRIVACY RULES:
- <fields that may leave the device, and the consent each requires>
- Never send: app names, window titles, domains, journal, mood, secrets

ACCEPTANCE CRITERIA:
- <copied from Section 7>
- Local Mode regression suite green; signed-out app behaves exactly like P2

REPORT BACK:
- Files changed, migrations added, tests run with results, skipped checks and why,
  known limitations, next dependency. Use the status vocabulary.
```

---

## 20. Next steps — the first two weeks

1. **Approve or change the decisions in Section 18** (especially D1, D2, D5, D10).
2. Run **Prompt 00** and **X.3** on the current repository; fix any release-blocking P0–P2 issues.
3. Create Supabase **dev** and **staging** projects; install the Supabase CLI; commit an empty `supabase/` folder with a pgTAP smoke test in CI.
4. Register OAuth apps for Google and GitHub (dev redirect URLs), and the `caughtyouslacking://` protocol in electron-builder.
5. Run the **3-day sync spike** (custom vs PowerSync) on a toy "shared task list with offline edits".
6. Write ADR-001 to ADR-008 using this document; then start **P3.02**.
7. Recruit **10–20 beta users** now (classmates, developer friends, freelancer peers) so Release 1 has real people waiting for it.

---

## Appendix — references to re-check during implementation

- Supabase Realtime authorization: https://supabase.com/docs/guides/realtime/authorization
- Supabase Realtime limits: https://supabase.com/docs/guides/realtime/limits
- Supabase MFA: https://supabase.com/docs/guides/auth/auth-mfa
- Supabase TOTP MFA: https://supabase.com/docs/guides/auth/auth-mfa/totp
- Supabase Google sign-in (desktop deep link pattern): https://supabase.com/docs/guides/auth/social-sign-in/auth-google
- Supabase password auth and PKCE email flows: https://supabase.com/docs/guides/auth/passwords
- Supabase OAuth providers list: https://supabase.com/docs/guides/self-hosting/self-hosted-oauth
- PowerSync + Supabase guide: https://docs.powersync.com/integrations/supabase/guide
- PowerSync RLS and Sync Streams: https://docs.powersync.com/integrations/supabase/rls-and-sync-streams
- PowerSync JS SDKs (Electron main-process demo): https://github.com/powersync-ja/powersync-js
- DPDP Rules brief (DSCI): https://www.dsci.in/files/content/knowledge-centre/2025/Insight-Brief-on-DPDP-Rules.pdf
- DPDP Rule 10 text: https://www.dpdpa.com/dpdparules/rule10.html
- Children's data under DPDP (M&H Co.): https://www.mhcolaw.com/insights/data-privacy-laws-for-businesses-handling-childrens-personal-data-in-india/221

Provider limits, prices and legal requirements change; verify each before you commit to a design or launch date.
