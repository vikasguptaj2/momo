# CaughtYouSlacking — Complete Product Implementation Plan

**Version:** 1.0 — Product and architecture proposal  
**Scope:** Revised P0, P1, P2, P3 and production platform foundation  
**Status:** Proposed for product approval; not an implementation prompt  
**Core stack:** Electron, React, TypeScript, C#/.NET Windows monitor, SQLite/Drizzle, Supabase, Cloudinary

---

## 1. Executive product decision

CaughtYouSlacking will become an **account-based, cloud-backed, offline-capable personal productivity and collaboration application**.

Every customer signs in using Google or email/password. Supabase is the cloud system of record for the customer's account-owned product data. The existing SQLite database becomes the durable local working replica/cache and offline command queue. The two stores represent the same logical records; features must not be arbitrarily split into unrelated local-only and cloud-only product databases.

The desktop application must remain responsive while offline. Local actions are committed immediately to SQLite and queued for synchronization. When connected, the sync engine reconciles those changes with Supabase, downloads remote changes and resolves conflicts using explicit policies. The cloud is authoritative for cross-device and shared state; the local replica provides low-latency interaction and offline continuity.

Cloudinary stores user-uploaded media such as avatars, team logos and user-selected backgrounds. It does not store tasks, performance events, journal text or other structured product data.

### Product promise

**CaughtYouSlacking helps people start, sustain and resume meaningful work—alone or alongside others—through a personal companion, connected productivity workflows and useful, privacy-respecting insights.**

Scout remains supportive, deterministic and non-shaming. The product is not employee-monitoring software and must not become a system for judging users by screen time.

### Important product-policy change

This proposal intentionally revises the earlier local-only P0–P2 policy. Authentication is now required to enter the main application, and account-owned product records are cloud-backed and locally replicated. Activity monitoring remains separately permissioned. A user account is not consent to collect every possible signal: the application must explain and obtain consent for foreground-app and browser-domain monitoring, and window-title capture remains a separate, off-by-default decision.

---

## 2. Product principles and non-negotiable rules

1. **Account required:** no guest or anonymous access to the main product. First activation requires successful online authentication. Previously authenticated users can work offline under a defined cached-session policy.
2. **Unified account data:** projects, tasks, missions, focus/break sessions, routines, workspaces, Scout state, reflections, performance records and user preferences use one account-owned data model and synchronization pipeline.
3. **One logical record:** a local SQLite row and its Supabase row are replicas of the same entity, identified by a stable UUID. They are not separate records with separate meaning.
4. **Cloud is the cross-device authority:** Supabase is authoritative for account identity, cloud version, permissions and shared/team resources. SQLite provides instant local writes, cached reads and durable offline operations.
5. **Offline-capable:** a network outage must not lose work. Pending changes remain queued and visible until acknowledged or conflicted.
6. **Personalization is explainable:** the application can adapt from explicit preferences and measured product events, but users can inspect, correct, reset and disable derived recommendations.
7. **No covert surveillance:** no keystrokes, screenshots, clipboard contents, camera/microphone capture, full webpage content or full browser URLs. Foreground-app and domain tracking remain explicit opt-ins. Window-title capture is separate and off by default; do not upload it as a default performance signal.
8. **No punitive productivity scores:** missed sessions, inactivity, breaks and absences never reduce Scout affection, earned rewards or user standing.
9. **No unrestricted admin access:** product operators can see operational account information and permitted/aggregated product analytics, not private journal entries, task descriptions, raw app history or personal notes by default.
10. **Security is server-enforced:** renderer visibility is not authorization. Supabase RLS and server-side functions enforce remote access; Electron main-process guards protect privileged local operations.
11. **Secrets are never synchronized as ordinary data:** refresh tokens, OAuth tokens, browser pairing secrets, Cloudinary API secrets, encryption keys and device credentials use appropriate secure storage or provider-side secret storage.
12. **Measure before optimizing:** establish performance baselines and improve demonstrated bottlenecks rather than introducing premature services, partitions or caches.

---

## 3. Complete target architecture

### 3.1 Application architecture

```text
React + TypeScript Renderer
  ├── Dashboard / Missions / Projects / Tasks
  ├── Scout / Journal / Rituals / Basecamp
  ├── Focus / Breaks / Recovery
  ├── Workspaces / Routines / Automation
  ├── Browser / Calendar / Protection
  ├── Analytics / Profile / Personalization
  └── Together / Partners / Groups / Team Spaces
          │
          ▼
Narrow typed contextBridge / preload API
          │
          ▼
Electron Main Process
  ├── Authentication and session service
  ├── Authorization-aware IPC command handlers
  ├── Domain services and validation
  ├── Local SQLite/Drizzle repository
  ├── Transactional sync outbox/inbox
  ├── Sync coordinator and retry worker
  ├── Performance event aggregator
  ├── Personalization/rules engine
  ├── Realtime connection manager
  ├── Cloudinary upload authorization client
  └── Diagnostics and update services
          │
          ├──────── Local durable store ─────── SQLite + Drizzle
          │                                      cache + outbox + cursors
          │
          ├──────── Cloud data/API ──────────── Supabase Auth
          │                                      Supabase Postgres + RLS
          │                                      Edge Functions
          │                                      Realtime Broadcast/Presence
          │
          ├──────── Media ───────────────────── Cloudinary
          │
          └──────── Windows monitoring ──────── Existing C#/.NET helper
                                                 explicit opt-in only
```

### 3.2 Responsibilities

| Component | Responsibility | Must not do |
|---|---|---|
| React renderer | UI, interaction, view state | Direct DB, Node, filesystem, shell or token access |
| Preload | Narrow typed API | Expose raw `ipcRenderer` or arbitrary IPC |
| Electron main | Auth, privileged commands, local repositories, sync coordination | Trust renderer-supplied user IDs or permission claims |
| SQLite/Drizzle | Local replica, immediate writes, offline queue, cache | Become an independently diverging second product database |
| Supabase Auth | Identity, Google, email, verification, recovery, MFA, sessions | Store app-specific authorization in user-editable metadata |
| Supabase Postgres | Cloud records, account profiles, permissions, shared data, aggregates | Accept unrestricted client writes without RLS and validation |
| Edge Functions | Privileged workflows, invitations, signed upload authorization, deletion orchestration | Expose service-role secrets to clients |
| Supabase Realtime | Authorized presence and transient broadcasts | Become the sole durable source of truth |
| Cloudinary | User-generated visual media | Store structured user performance or personal text |
| .NET helper | Opt-in Windows foreground/idle observation | Capture keystrokes, screenshots or clipboard |

### 3.3 Cloud/local responsibility model

For ordinary account-owned records, data is synchronized in both directions:

- New local mutation: commit to SQLite and enqueue in the same transaction.
- Connected state: send queued changes in bounded batches.
- Server acknowledgement: record server revision and clear acknowledged outbox items.
- Remote update: fetch by cursor/version and update the local replica.
- UI: read from the local repository for responsiveness and display sync status separately.

The exceptions are **not product-feature silos**. They are security or machine-specific items:

- OS-backed secrets and private keys stay in Windows/OS secure storage.
- Machine-specific executable paths, monitor geometry, installed-app detection and per-device integration tokens are device-scoped; sync only a portable logical template where useful.
- High-frequency sensor samples are first aggregated locally and uploaded as compact, useful events/segments rather than streamed once per second.
- Temporary caches and transient runtime buffers may be local and disposable.

No user-facing P0–P2 feature should silently have a different account data model just because it was originally built on SQLite.

---

## 4. Unified data and synchronization model

### 4.1 Record identity and common fields

Every synchronized entity should have a stable identity and synchronization metadata. A common shape is:

- `id`: UUIDv7 or another stable UUID generated on the client.
- `user_id`: immutable Supabase account owner.
- `device_id`: registered device that created/last changed the entity.
- `created_at`, `updated_at`: UTC instants.
- `version`: server or entity revision.
- `schema_version`: payload/entity schema version.
- `deleted_at`: tombstone for synchronized deletion.
- `sync_state`: local-only status such as pending, synced, conflict or failed.
- `last_synced_at`: local synchronization metadata.

Do not trust a renderer-provided `user_id`. The main process obtains identity from the validated active session, and the server independently derives ownership from the authenticated JWT.

### 4.2 Change envelope

Every mutation entering the sync pipeline should be represented by a validated envelope containing:

- `mutation_id` (idempotency key)
- `entity_type`
- `entity_id`
- `operation` (create/update/delete)
- `base_version`
- `device_id`
- `occurred_at`
- `schema_version`
- `payload` (typed and bounded)

Use normalized columns for core entities. Use `jsonb` only for genuinely variable payloads such as versioned event attributes, not as a replacement for a relational schema.

### 4.3 Sync workflow

1. UI issues a typed command through preload.
2. Main process validates the command, session state and account context.
3. One SQLite transaction writes the entity and its outbox mutation.
4. UI receives local success immediately; if cloud acknowledgement is pending, show a subtle syncing indicator.
5. Sync worker groups compatible mutations by size/count/time and submits them with idempotency keys.
6. Server verifies JWT, ownership, RLS and entity rules, commits a transaction and returns acknowledgements/revisions.
7. Client marks acknowledged mutations and persists the server cursor.
8. Remote changes are fetched by cursor; conflict logic is applied; local replicas update transactionally.
9. Realtime messages notify the client that something changed; the client still fetches authoritative records by cursor/version.
10. Failed operations use bounded exponential backoff with jitter, retry classification and a visible failed/conflict state.

### 4.4 Conflict policy

| Data type | Policy |
|---|---|
| Immutable performance events | Append-only; deduplicate by event ID |
| Focus/break session events | Append-only event history; reconcile session state with validated transition rules |
| Simple preferences | Last-writer-wins with revision and updated timestamp |
| Project/task status/priority/assignee | Optimistic concurrency; explicit merge for incompatible concurrent changes |
| Task/journal descriptions and notes | Preserve both conflicting versions and ask user to resolve; never silently discard text |
| Daily primary mission | Resolve per local date; concurrent primary selections require clear deterministic handling or user resolution |
| Workspace templates | Versioned merge; device-specific paths never overwrite another device's paths |
| Routine schedules/automation | Versioned configuration; one designated execution device/lease prevents duplicate execution |
| Team resources/tasks | Server-authoritative membership-scoped mutation and versioned conflict handling |
| Deletes | Tombstone, undo window where applicable, then retention-based cleanup |

Do not apply generic last-write-wins to every record.

### 4.5 Efficient performance-data ingestion

Do not upload a raw sample every second. This increases write volume, storage cost and query load without proportionate user value.

Recommended initial strategy:

- Monitor samples are processed locally at the current bounded sampling cadence.
- Open/close activity segments when foreground application, idle state, workspace, focus context or consent changes.
- Store compact interval records with start/end, app identity/category and permitted domain data.
- Flush batches on a configurable cadence (initial target: every 30–60 seconds), at a bounded batch size, on app shutdown and when the device returns online.
- Use compression only after measuring payload size and CPU impact.
- Store raw event history for a defined retention period; create daily/weekly/monthly rollups for long-term trend analysis.
- Retention duration must be a documented product setting and visible to the user; proposed initial defaults require product approval.
- Never treat observed foreground time as proof of attention, effort, output or mental state.

### 4.6 Database performance

Start with:

- Composite indexes aligned with real queries, such as `(user_id, occurred_at)`, `(user_id, project_id, updated_at)` and membership lookup indexes.
- Pagination/keyset cursors for history and activity feeds.
- Aggregate tables for dashboard queries rather than repeatedly scanning every raw event.
- Select only required columns and avoid unbounded client queries.
- Transactional batch writes and bounded connection use.
- RLS policy performance tests and query-plan inspection.
- Monitoring of Supabase compute, database size, egress, storage and Realtime connections.

Do not partition tables or introduce extra queues/services until volume and query plans demonstrate the need. Partitioning is a later scaling decision, not a default architecture tax.

---

## 5. User information, performance profile and personalization

This is a first-class product subsystem, not just a signup form.

### 5.1 Three distinct types of user information

**A. Explicit profile information:** information the user deliberately enters, reviews and edits.

**B. Measured product performance:** records created by actual product workflows, subject to the corresponding tracking consent.

**C. Derived personalization insights:** transparent calculations based on explicit preferences and measured history. They are recommendations, not diagnoses or hidden personality labels.

Never silently transform ordinary notes, activity or journal content into profile facts.

### 5.2 User profile model

| Profile area | Example fields | Why it is useful |
|---|---|---|
| Account identity | User ID, verified email, auth providers, display name | Account access and account settings |
| Public identity (optional) | Handle, avatar, short bio, discoverability | Social features; hidden by default |
| Locale | Language, country/region at coarse level, timezone, date format, week start, 12/24-hour preference | Correct schedules and interface localization |
| Work context | User-selected role: developer, student, freelancer, writer/designer, general/custom | Appropriate onboarding and templates |
| Work setup | Main operating system, selected tools/categories, projects/work types | Relevant workspace suggestions; installed executable paths remain device-specific |
| Goals | Current goals, preferred outcomes, optional goal horizon | Mission and review customization |
| Work schedule | Working days, start/end windows, quiet hours, preferred work windows | Scheduling and notification decisions |
| Focus preferences | Preferred session length, break length, long-break frequency, flexible/fixed mode | Initial timer defaults and recommendations |
| Support preferences | Scout tone, interaction frequency, encouragement style, notification intensity | Personal companion behaviour |
| Accessibility | Reduced motion, text scale, contrast, keyboard preferences, sound/visual alternatives | Accessible rendering and interactions |
| Privacy/consent | Activity tracking, browser domain awareness, optional window title capture, performance sync, analytics/telemetry | Enforce user choices consistently |
| Integrations | Connected provider names, scopes, connection state, last sync | Integration status; tokens remain in OS secure storage |
| Personalization controls | Use performance history, show suggestions, reset learned preferences | User control over adaptation |
| User-approved memory | Explicitly saved preferences/facts with source and timestamp | Scout can remember user-approved context |

Do not ask for exact date of birth, health diagnoses, mental-health status, religion, political views, sexual orientation, precise location or other sensitive data unless a separately approved, necessary product/legal requirement exists. For social eligibility, use a carefully reviewed age-gating design and obtain legal advice before admitting minors.

### 5.3 Performance profile

The application should build a useful, reviewable record from actual activity in the product:

- Tasks created, completed, reopened, postponed and carried forward.
- Planned versus actual task duration where users provide estimates and complete sessions.
- Focus sessions: start, pause, resume, end, duration and outcome.
- Break sessions: type, planned/actual duration and completion.
- Recovery events: prompt reason category, user-selected action and whether the user resumed a session.
- Workspace launches: requested apps, launch success/failure and launch duration. Do not upload local executable paths.
- Routine/automation runs: schedule, step outcomes, retries and failure categories.
- Browser domain intervals only when browser tracking is enabled; domain-level data only, not full URLs or page content.
- Foreground app intervals only when activity tracking is enabled; window titles remain separate and off by default.
- Calendar busy/free metadata and planning outcomes only under the user's calendar permission and the approved retention policy.
- Scout interactions: user-selected preferences, milestones and explicit feedback; do not infer emotional state.
- Ritual and reflection completions, with private note content separately protected.

### 5.4 Derived insights

Calculate useful insights such as:

- Typical actual duration by task category/project.
- Estimate accuracy and confidence band.
- Focus-session lengths the user most often completes.
- Preferred focus windows by local time/day, when enough records exist.
- Workspace launch reliability.
- Routine completion and failure trends.
- Break patterns.
- Recovery return rate and approximate time to resume.
- Task carry-forward patterns.
- Product features the user actually uses.

Every insight must show its basis, period and confidence/coverage. Require a minimum data threshold before offering a recommendation. Let users dismiss, correct, reset or disable insights. Do not label a user lazy, productive, inattentive, disordered or psychologically defined.

### 5.5 Personalization engine

Use a deterministic rules engine first:

- If a user consistently completes shorter sessions, suggest a shorter default while retaining manual control.
- If a chosen workspace repeatedly fails to launch, show a setup repair recommendation.
- If estimates differ consistently from actual task duration, suggest an editable estimate adjustment.
- If the user prefers low interaction, reduce Scout prompts.
- If a calendar window is busy, do not propose a focus block there.
- If a user returns after an absence, offer a gentle restart rather than a punishment or forced catch-up.

Recommendations must include a “Why am I seeing this?” explanation and controls to accept, edit, dismiss, reset or opt out.

### 5.6 User memory

Provide a dedicated memory area in which a user can explicitly save things such as:

- “I prefer short focus sessions when starting a difficult task.”
- “My main coding workspace is for Project Orion.”
- “I prefer concise, practical reminders.”
- “Do not interrupt me during my morning study block.”

Each memory has an owner, source (user-entered or user-approved), created/updated time, category, visibility and deletion state. Scout may use only user-approved memories. Sensitive notes should be encrypted at the client before cloud storage if the chosen encryption design supports the intended use.

---

## 6. What the product owner/admin may see

There are two different products here and they must not be mixed:

1. **Personalization for the individual user:** the application uses that user's full permitted profile and performance history to adapt their own experience.
2. **Product intelligence for the application owner:** the owner learns which features work, where users struggle and what reliability issues need fixing.

Recommended owner/admin visibility:

- Account status, signup date, verified state, auth provider and account/device count.
- App version, OS version and installation/update health.
- Subscription/entitlement and support-case status when implemented.
- Integration connection state and error categories, not secret tokens.
- Consent state and permitted telemetry status.
- Aggregated feature adoption, onboarding completion, time-to-first-focus, workspace launch failure rates, retention and crash/error categories.
- User-submitted diagnostics or a specific performance report the user chooses to share with support.

Do **not** give administrators unrestricted access to:

- Private task titles/descriptions.
- Journal and memory contents.
- Mood/energy notes.
- Window titles, raw application history or browser domains.
- Personal calendar event titles/details.
- Private focus-session notes.

If a user needs support, let them preview and deliberately share a sanitized diagnostic or selected record. Product analytics should be aggregated or explicitly opt-in and must never become an employee-monitoring dashboard.

---

## 7. Revised P0 — Core product and account-backed foundation

P0 remains the daily productivity loop, but every account-owned record is now cloud-backed and locally replicated.

### P0.0 — Platform, identity and secure application lifecycle

- Required signup/login entry gate before the main app.
- Google OAuth using system browser and authorization code + PKCE deep-link return.
- Email/password signup and login, email verification, resend verification, password recovery and reset, change email/password, logout.
- Optional MFA/TOTP and recovery workflow.
- Main-process owned session state; no refresh token in renderer/localStorage.
- Use Electron's asynchronous `safeStorage` APIs on supported platforms, detect temporary unavailability and handle key rotation/re-encryption.
- Restrictive BrowserWindow settings, typed preload, validated IPC and safe navigation.
- Main-process auth guard for protected commands; server-side JWT and RLS for remote calls.
- Session refresh, revocation, invalid-session handling and device list.
- Define offline grace after a successful online sign-in. Recommended starting policy: local read/write continues for a bounded grace period (initial proposal: 7 days since last successful online validation); after grace expires, require reconnection for account validation while preserving local export and recovery. The exact rule must be decided and tested, not hidden in code.
- Honest security limitation: no desktop app can make local files tamper-proof against a person with full control of the Windows account. Signing, DPAPI-backed storage, application integrity and server authorization raise the bar but do not remove that limit.

### P0.1 — User profile and onboarding

- Account profile and work-context questionnaire described in Section 5.
- Ask only useful questions; progressive onboarding rather than a very long signup form.
- Let users skip optional personalization fields and complete them later.
- Explain what each data category is used for.
- Profile dashboard with edit/export/delete controls.
- User schedule, timezone, working days, quiet hours, accessibility and Scout preferences.

### P0.2 — Projects, tasks, subtasks and history

- Project/task CRUD, archive/restore, one-level subtasks, priority, deadlines, estimates and ordering.
- Task activity history and safe deletion snapshots.
- Search, filters and scalable list rendering.
- Each entity has stable UUID and account ownership; all changes write locally then sync.

### P0.3 — Daily Mission Board

- One primary mission per local date, additional missions, 30-item cap (or revised approved cap), order, progress and carry-forward.
- Explicit timezone handling and conflict policy for multiple devices choosing primary missions.
- Pull in linked team tasks only after P3 Team Spaces exists; personal mission remains a local/account-owned link to a team-owned resource.

### P0.4 — Workspaces and routines

- Starter templates, custom workspaces, application groups, project references, documentation links and launch preview.
- User's portable workspace template syncs; device-specific executable paths, environment values and installed-app references map separately per device.
- Safe shell:false process launch, explicit confirmation and launch history.
- Basic manual routines; advanced scheduler remains P2.

### P0.5 — Focus and break engine

- Focus/break lifecycle, task linkage, planned versus actual durations, pause/resume, safe restart recovery and event history.
- Session data syncs by stable IDs. Concurrent session state requires explicit device ownership/lease rules to prevent two devices writing the same active session.
- Focus completion never automatically marks a task complete.

### P0.6 — Activity awareness

- Existing Windows foreground/idle monitor, explicit opt-in and visible tracking state.
- Domain-only browser awareness separately opted in.
- Window-title capture remains a separate opt-in and off by default; never collect it for default profile analytics.
- Create compact interval records; upload only permitted data in batches.
- No keystrokes, screenshots, clipboard or page content.

### P0.7 — Recovery/accountability

- Thresholds, cooldowns, quiet-hour rules, snooze, dismiss, intentional-allow and break/replan actions.
- Store prompt category and chosen outcome; do not create punitive scores.

### P0.8 — Scout companion

- Deterministic authored responses, states, expressions and action workflows.
- Use user profile/preferences and approved memory to personalize tone and prompt frequency.
- Floating companion and compact focus pill share one state model, not duplicate timers/windows.

### P0.9 — Mood, energy and reflection

- Explicit self-report only; no inference from activity.
- Separate structured metrics from private note text.
- Note text is protected more strongly; optional client-side encryption policy is defined before sync.

### P0.10 — Reports, privacy and data lifecycle

- Daily/weekly reports from synchronized events/aggregates.
- Category-level retention, export, delete and consent controls.
- Explain foreground time as observed app usage, not output or attention.

### Additional P0 workflow improvements

- **Just Start:** select/recommend primary mission, prepare workspace and start a 10-minute starter session with user confirmation.
- **Global Quick Capture:** user-invoked hotkey and a local/cloud-synced inbox for tasks and thoughts; never keylogging.
- **Work Breadcrumbs:** user-authored “where I stopped / next action” note linked to a task/session/workspace.
- **Return Ramp:** gentle restart after absence; no loss of Scout progress.
- **Global command palette and search.**
- **Unified notification center** with deduplication, quiet hours and privacy-safe previews.

---

## 8. Revised P1 — Scout, memory and user adaptation

### P1.1 — Relationship and progression

- Personality choices, authored dialogue, milestones and achievements.
- Progress records sync through the unified model.
- Never punish missed days or reward raw screen time.

### P1.2 — Journal, memories and personal notes

- Create, edit, search, pin, tag, filter and delete.
- User-approved memories are distinct from ordinary notes.
- Cloud copies use client-side encryption for sensitive text after a reviewed key lifecycle is approved.

### P1.3 — Daily rituals

- Custom steps, schedules, reminders, snooze/skip, history and weekly summary.
- Timezone-safe and idempotent across devices.

### P1.4 — Companion animation, gesture and sound

- Animation/state map, reduced motion, optional sounds and genuine voice capability only when a real engine exists.
- User-created images/media may use Cloudinary; built-in Scout art remains packaged with the app.

### P1.5 — Adventure and Basecamp

- Environments, cosmetics, collections and deterministic earned unlocks.
- User inventory and selections sync; bundled art remains in the installer.
- Do not build a live-service cosmetic economy in the initial release.

### P1.6 — Weekly review

- Accurate date ranges, completed work, task outcomes, focus/break patterns, recovery and user-selected self-report data.
- Next-week plan and carry-forward choices.

### P1.7 — Accessibility and app-wide personalization

- Keyboard, screen reader, high contrast, text scale, reduced motion, sound and focus states across all views.
- Preferences sync where they represent user preference; device-specific placement and display capabilities remain device-scoped.

### P1.8 — Profile and adaptation centre

A dedicated UI that shows:
- What the app knows because the user entered it.
- What the app measured from actual use.
- What the app calculated as a pattern or suggestion.
- Why a recommendation appears.
- How to correct, reset or turn it off.

---

## 9. Revised P2 — Advanced productivity and performance intelligence

### P2.1 — Advanced routine automation

- One-time/recurring schedules, time/workspace/task/focus triggers, condition builder, multi-step workflow, retries, pause/resume, recovery and execution history.
- Durable job/step claims, idempotency and device execution leases.
- Must not claim background execution when the app is closed unless a consented and tested Windows service/startup mechanism exists.

### P2.2 — Advanced workspace automation

- Profiles, launch groups, sequential launch, dependencies, per-device application mappings, import/export, templates, recovery and analytics.
- Distinguish configuration restore from true OS window/session restore. Do not promise unreliable state restoration.

### P2.3 — Browser awareness and website control

- Chrome and Edge MV3 extensions, authenticated loopback bridge, durable event queue, domain-only activity, classification, rules, temporary exceptions and transparent blocking.
- Domain usage aggregates sync only under explicit browser-awareness consent.
- No full URL, query string, webpage title or content collection.

### P2.4 — Calendar and external integrations

- Google and Microsoft calendar support with PKCE, encrypted provider credentials, selected calendars, pagination/delta sync and meeting-aware suggestions.
- Provider tokens stay in OS secure storage and are never included in account sync payloads.
- Optional read-only ICS feed can be an alternative source; protect feed URLs as credentials.
- Sync the minimum required event metadata, not full private event details unless required and consented.

### P2.5 — Advanced focus protection

- Profiles, schedules, app/site allowlists/blocklists, workspace/focus rules, exceptions, emergency/break overrides, pause/resume, expiry and audit history.
- Strict application blocking remains opt-in, transparent and non-destructive by default.

### P2.6 — Advanced analytics and data portability

- Project/task/workspace/focus/routine/recovery/break/application/domain trends.
- Estimate accuracy with adequate sample size and confidence.
- Daily/weekly/monthly aggregates and custom date ranges.
- CSV/PDF/JSON export, validated import, backup/restore and retention.
- Query rollups rather than scanning raw activity for every dashboard view.

### P2.7 — Customization

- Scout position/size/appearance/accessories/animation/sound.
- App themes, workspace accents, focus/break presets and notification controls.
- Cloudinary for user-uploaded avatars, custom backgrounds and user-generated visual media; packaged app assets remain local installer resources.

### P2.8 — Product intelligence and reliability instrumentation

- Local diagnostics and performance measurements for app startup, renderer responsiveness, database latency, sync queue age, query duration, extension health, monitor health and crash categories.
- Opt-in product analytics for feature adoption and onboarding outcomes.
- Avoid collecting private content and raw task/journal/window-title data in owner-facing telemetry.

---

## 10. Revised P3 — Accounts, collaboration, teams and sync expansion

Because P0–P2 now use a cloud-backed synchronized model, P3's old “personal sync first appears in P3.29” is revised. The sync engine and account data foundation are moved earlier. P3 focuses on collaboration and enhanced multi-device continuity.

### P3.0 — Account and cloud data platform (pulled forward)

- Supabase Auth with Google and email/password.
- Email confirmation, password recovery, change email/password, MFA, identity linking, session and device management, account deletion.
- Main-process session ownership, deep-link state/PKCE validation and OS-secure token persistence.
- Supabase Postgres schemas, RLS, grants, migrations, Edge Functions, development/staging/production separation.
- Account profile, device registry, consent records and user profile.
- Cloud/local unified data schema and migration from existing SQLite installations.

### P3.1 — Sharing Center and connections

- Invite by expiring single-use link/code.
- Accept, decline, block, mute, revoke and remove connection.
- Per-recipient/per-resource/per-field permissions.
- “What can this person see now?” preview and consent history.
- Revocation propagation to database queries, active Realtime channels and cached shared data.

### P3.2 — Scout Together / Focus Rooms

- Invite-only rooms (initial cap 8), shared server-timed sprints, join-late/reconnect support, presence, hidden mode and bounded preset reactions.
- Durable state in Postgres; Broadcast/Presence for transient updates.
- No free-text chat in first release.

### P3.3 — Scout Buddies / Accountability Partners

- Mutual consent, shared goals, milestones, check-in cadence, quiet hours, authored encouragement and revocation.
- Each field is explicitly shared; no private task/activity data leaks.

### P3.4 — Study Squads

- Private group, roles, study plans, topic checklist, exam countdown, cooperative goals and resources.
- Completion visibility is member-controlled.

### P3.5 — Team Spaces

- Small teams (initially 2–15), team-owned projects/tasks, assignees, due dates, priorities, one-level subtasks, structured activity feed and controlled realtime.
- Server-authoritative shared resources and durable offline edit queue.
- “Pull into my day” creates a linked personal mission; personal sessions remain private unless deliberately shared.
- No personal activity dashboards for owners/admins.
- Begin with structured task events rather than free-text chat; add comments only after moderation/support is ready.

### P3.6 — Client Pulse

- Read-only, expiring, revocable, optionally passcode-protected project status page.
- User chooses milestones, next deliverable, deadlines and optional summarized hours.
- No access to private tasks, personal work history or app activity.

### P3.7 — Trust & Safety operations

- Report queue, block controls, invitation/spam rate limits, account suspension/appeal process, audited admin actions and limited support tools.
- Admin access is scoped; no unrestricted viewing of private personal records.
- Legal review for age/region requirements before social features open to minors.

### P3.8 — Advanced personal sync, encryption and backup

- Multi-device conflict review, client-side encryption/key recovery for sensitive fields, device revocation, backup and restore drills, schema-version negotiation and cloud deletion.
- Because basic cloud sync has already been introduced for P0–P2, this module hardens it rather than creating a second sync architecture.

### P3.9 — Licensing and entitlements

- Provider-agnostic entitlement service, signed licence/entitlement verification, activation/device limits, sandbox purchase flow, cancellation/refund/chargeback lifecycle and offline grace period.
- Account identity, team membership and paid entitlement remain separate concepts.
- Expiry never locks local user data or export.

### P3.10 — Commercial distribution and support

- Signed Windows installer, secure updater, staged release, rollback, migration recovery, extension distribution, diagnostics, support and opt-in crash reports with redaction.

---

## 11. Supabase data model (logical areas)

Use normalized relational tables for durable entities. Use append-only event/segment tables for performance facts, and rollup tables for analytics. Exact names and keys must be decided after the code audit and migration design.

### Identity and profile

- `profiles`
- `profile_preferences`
- `work_context_profiles`
- `user_schedules`
- `accessibility_preferences`
- `personalization_settings`
- `user_memories` (sensitive fields encrypted as approved)
- `devices`
- `consent_records`
- `user_media_assets`

### P0 core product

- `projects`, `tasks`, `task_subtasks`, `task_history`
- `daily_missions`
- `workspace_profiles`, `workspace_app_entries`, `workspace_runs`
- `routines`, `routine_steps`, `routine_runs`, `routine_step_runs`
- `focus_sessions`, `break_sessions`, `session_events`, `session_reflections`
- `recovery_events`
- `notification_preferences`, `notification_history`

### P1 Scout and personalization

- `scout_profiles`, `scout_milestones`, `scout_events`
- `journal_entries`, `user_approved_memories`
- `rituals`, `ritual_runs`
- `adventure_items`, `user_inventory`, `equipped_items`
- `weekly_reviews`
- `derived_user_insights` (with algorithm version, data coverage and expiry)

### P2 activity, automation and analytics

- `activity_segments`
- `domain_activity_segments`
- `application_rules`, `domain_rules`
- `automation_definitions`, `automation_runs`, `automation_step_runs`
- `protection_profiles`, `protection_events`, `protection_exceptions`
- `calendar_event_metadata`, `focus_blocks` (minimal fields)
- `user_daily_metrics`, `project_daily_metrics`, `workspace_daily_metrics`, `focus_time_buckets`
- `backup_records`, `export_records` where metadata is useful

### P3 collaboration

- `connections`, `blocks`, `invitations`, `consent_grants`
- `rooms`, `room_members`, `room_sessions`, `room_events`
- `partnerships`, `shared_goals`, `goal_milestones`, `checkins`
- `study_groups`, `group_members`, `group_plans`, `group_resources`, `group_challenges`
- `teams`, `team_members`, `team_projects`, `team_tasks`, `team_task_assignees`, `team_task_events`
- `client_shares`, `reports`, `admin_audit_events`, `entitlements`

### Performance event model

Use a validated common event envelope, but do not store every core business entity as generic JSON. Keep task/session/workspace state relational. Events should capture transitions and measurable facts, with bounded typed payloads. Use `jsonb` for optional/variable event attributes only.

---

## 12. Security and authorization requirements

### Supabase

- Enable RLS on every exposed table and set explicit table grants as well as policies.
- Default deny. Add explicit `SELECT`, `INSERT`, `UPDATE`, `DELETE` policies as appropriate.
- Use owner checks based on `auth.uid()` and membership/role checks for shared resources.
- UPDATE policies need both `USING` and `WITH CHECK` so a user cannot reassign ownership.
- Never ship the service-role key or Cloudinary API secret in the desktop application.
- Never use user-editable `user_metadata` as authorization claims.
- Treat views, RPCs, triggers and functions as security-sensitive; prefer `SECURITY INVOKER`. Use `SECURITY DEFINER` only where required, with fixed search path, schema-qualified names, restricted execution and explicit identity checks.
- Test RLS with allow and deny cases for every role, including cross-account attempts.
- Use private Realtime channels and policies for both Broadcast and Presence; test existing connection revocation.
- Do not rely on UI checks for membership or role enforcement.

### Electron

- Main process owns session refresh and token access.
- Use asynchronous `safeStorage` APIs where supported; detect unavailable/temporary storage and avoid plaintext fallback for secrets.
- Tokens never enter renderer localStorage, logs, crash reports or exports.
- Validate deep-link scheme, state, nonce/PKCE verifier, callback origin/path and single-use code handling.
- Every privileged IPC method validates schema, account context and operation permissions.
- Keep context isolation enabled and Node integration disabled in renderer.
- Do not expose arbitrary IPC or generic filesystem operations.

### Cloudinary

- Upload signatures generated only server-side by an authorized Edge Function or backend.
- Enforce file types, size, dimensions, resource type, folder/public-ID namespace and per-user ownership.
- Store media ownership/metadata in Supabase.
- Use authenticated delivery for private user assets where the product requires member-restricted access; understand that authenticated assets need signed delivery and pre-generated derived versions.
- Do not assume hiding a URL is authorization. Re-check membership/ownership before issuing delivery credentials.
- Delete or revoke associated assets on account/team deletion according to retention policy.

### Desktop limitation

No local account gate can make data tamper-proof against a person who controls the Windows user account and application files. The goal is to prevent normal UI/IPC bypasses, protect credentials, enforce all remote access on the server and make tampering materially harder—not to claim impossible security.

---

## 13. Production performance plan

### Desktop responsiveness

- Renderer never performs long database scans, image processing or analytics aggregation on the UI thread.
- Use bounded worker/utility processes for expensive operations when profiling justifies them.
- Keep IPC payloads small, typed and paginated.
- Virtualize only large lists where measurements show need.
- Debounce search and settings writes; do not debounce critical task/session commits in a way that risks data loss.
- Use SQLite WAL mode where appropriate, prepared statements, transactions and indexes.
- Keep Electron windows/listeners/monitor process lifecycle idempotent.

### Cloud performance

- Batch outbox writes; do not issue one HTTP request per event.
- Add indexes based on actual query patterns and RLS predicates.
- Use keyset pagination for large event/history tables.
- Precompute daily/weekly/monthly rollups.
- Realtime is for live collaboration notification, not a firehose of personal activity samples.
- Monitor compute, connections, database size, storage, egress and Realtime connection/message usage.
- Load test before raising database compute size. Do not pre-scale by guesswork.

### Media performance

- Resize/crop on upload using approved transformations.
- Generate thumbnail and display variants.
- Lazy-load and cache images.
- Use local bundled fallback assets for Scout and default themes.
- Do not upload/re-fetch bundled art at runtime.

### Reliability targets to approve

Establish measured baselines first. Suggested initial goals for normal-sized accounts:

- App shell usable quickly after authenticated startup; target and percentile to be set from Windows measurements.
- Local task/focus state changes visible without waiting for cloud acknowledgement.
- Sync queue normally drains shortly after connectivity returns.
- No duplicate task/session/routine/room event after retry or reconnect.
- No lost acknowledged mutation.
- No critical data-loss incident in migration, restore or update testing.
- Performance dashboards query aggregates, not unbounded raw history.

Do not publish invented performance claims. Measure p50/p95 startup, IPC latency, local query latency, sync lag, queue depth, error rate and dashboard load time.

---

## 14. Full implementation sequence and gates

The sequence below is dependency-based. It is not a calendar estimate.

### Stage 0 — Product decisions and repository audit

**Work:**
- Run a read-only audit on the current repo and current P0–P2 state.
- Map every feature to database, service, IPC, UI, test and runtime proof.
- Inventory all existing SQLite tables, migrations and identifiers.
- Define mandatory-auth decision, cloud data classification, user profile fields, event taxonomy, retention, consent and admin visibility.
- Create architecture decision records (ADRs) for cloud/local authority, sync, account profile, encryption, analytics and Cloudinary.

**Exit gate:** approved data map, threat model, migration plan, baseline performance report and no unresolved ownership ambiguity.

### Stage 1 — Backend environments and identity

**Work:**
- Separate development, staging and production Supabase projects/configuration.
- Configure Google OAuth, email/password, verification, SMTP, recovery, MFA, redirect/deep-link allowlists and rate limits.
- Implement Electron auth service, PKCE callback and secure session persistence.
- Create profiles/devices/consent schemas and RLS tests.
- Implement main-process account gate and protected IPC.

**Exit gate:** signup, login, Google callback, verification, reset, refresh, logout, revoked session and direct IPC rejection all tested on Windows.

### Stage 2 — Unified database and sync engine

**Work:**
- Define cloud schema corresponding to P0–P2 entities.
- Add stable IDs and account ownership to local schema via forward-only migrations.
- Implement local repositories, transactional outbox, inbox/cursor, idempotent mutation APIs, retry/backoff and conflict queue.
- Add pull sync, batch push, deletion tombstones and schema-version negotiation.
- Test offline creation/edit/delete, restart, repeated delivery, two devices, conflicts and recovery.
- Add visible sync status and failed/conflict resolution UI.

**Exit gate:** reliable end-to-end sync for a pilot vertical slice (profile + tasks + focus sessions), then expand only after it passes cross-device and offline tests.

### Stage 3 — Profile, performance events and personalization

**Work:**
- Implement complete profile centre and progressive onboarding.
- Define performance event taxonomy and data dictionary.
- Implement consented app/domain segment aggregation and batch ingestion.
- Build daily metric rollups and explainable personalization rules.
- Add user memory, correction, reset, export and deletion controls.
- Add owner product-intelligence dashboard with privacy-limited and aggregated data.

**Exit gate:** user can inspect what is known, why suggestions appear, and disable/reset them; event accuracy and data access tests pass.

### Stage 4 — Re-platform and finalize P0 on unified data

**Work:**
- Migrate projects/tasks, daily missions, workspaces, routines, focus/breaks, recovery, Scout, reflections and reports to the unified cloud-backed/local-replica pattern.
- Add Just Start, Global Quick Capture, Work Breadcrumbs, Return Ramp and command palette.
- Preserve current workflows and user data through migration.

**Exit gate:** complete core daily loop works online and offline, cross-device records converge and existing databases upgrade without loss.

### Stage 5 — Finalize P1

**Work:**
- Scout relationship/progression, journal/memory, rituals, animations/sounds, Basecamp, weekly reviews, accessibility and profile-driven personalization.
- Protect sensitive free-text fields with approved encryption policy.

**Exit gate:** P1 workflows persist, sync and recover; Scout remains deterministic/non-punitive; accessibility applies globally.

### Stage 6 — Finalize P2

**Work:**
- Durable automation scheduler and execution leases.
- Workspace launch/dependency/recovery capabilities.
- Browser extension secure queue and domain awareness.
- Calendar integrations and meeting-aware planning.
- Transparent focus protection.
- Analytics, backup/restore, export/import and customization.
- Cloudinary for approved user-uploaded media.

**Exit gate:** P2 feature matrix complete; integrations tested on real Windows, Chrome/Edge and provider registrations; all analytics use defined data and caveats.

### Stage 7 — P0–P2 release qualification

**Work:**
- Full threat model and RLS audit.
- Fresh install and every supported schema upgrade.
- Offline/online and two-device sync stress tests.
- Account/device revocation tests.
- Export/delete/restore drills.
- Windows signing, installer, update and rollback tests.
- Diagnostics, redaction and support process.
- Private beta with independent users.

**Exit gate:** no critical/high unresolved security or data-loss defects; production build can be installed, used, upgraded and recovered by testers without developer intervention.

### Stage 8 — P3 sharing and connections

**Work:**
- Connections, invitations, blocks, consent grants, Sharing Center and revocation.
- Focus Rooms with private Realtime channels.
- Moderation/report tooling before public availability.

**Exit gate:** cross-account isolation, invite abuse, blocked-user, hidden presence and revoked channel access tests pass.

### Stage 9 — P3 partners, groups and Team Spaces

**Work:**
- Scout Buddies.
- Study Squads.
- Team Spaces and server-authoritative tasks.
- Linked personal missions.
- Client Pulse read-only external page.
- Optional thin web participant only after Windows room usage proves demand.

**Exit gate:** role/permission tests, offline edit queue, conflict resolution, consent revocation and group deletion tests pass.

### Stage 10 — P3 enhanced sync, billing and commercial operations

**Work:**
- Stronger multi-device encryption/key recovery and backup/restore.
- Licence/entitlement provider and sandbox payment lifecycle.
- Signed installer, auto-update, support and production operational dashboards.

**Exit gate:** encryption recovery drills, billing lifecycle tests, signed update/rollback and support procedures verified.

---

## 15. Required testing strategy

### Unit tests

- Profile validation and personalization rules.
- Event aggregation and time accounting.
- Conflict resolution policies.
- Outbox retry/idempotency.
- Focus/session state transitions.
- Permissions and consent evaluation.
- Data export schemas and retention.

### Integration tests

- Supabase Auth lifecycle and refresh.
- RLS allow/deny for every table/action/role.
- Edge Function JWT/ownership checks.
- Local SQLite transaction + outbox atomicity.
- Cloud acknowledgement and cursor pull.
- Two-device concurrent edits.
- Realtime channel access and revocation.
- Cloudinary signed upload, ownership and deletion.

### End-to-end Windows tests

- New signup, Google login, email verification and password reset.
- Restart with valid, expired, revoked and offline sessions.
- P0–P2 core workflows online and offline.
- Activity tracking opt-in/out and domain-only browser tracking.
- Focus/workspace/routine restart recovery.
- Two-device sync and conflict UI.
- Room invites, synchronized focus sessions and revoke/block.
- Install, upgrade, update rollback and restore.

### Security tests

- Cross-account reads/writes.
- Forged deep links and replayed OAuth callbacks.
- Direct IPC without valid session.
- Expired/revoked access token.
- Service-role/API secret leakage scan.
- RLS and grant bypass checks.
- Realtime removed-member subscription.
- Malicious upload type/size/name/path.
- Consent revocation and account deletion.

### Performance tests

- Startup p50/p95.
- Renderer main-thread responsiveness.
- SQLite query and transaction latency.
- Sync queue throughput and drain time.
- Database query plans and index effectiveness.
- Realtime connection/message behaviour.
- Activity event batch size and upload frequency.
- Large task lists, event history and analytics periods.

---

## 16. Release acceptance criteria

The application is not complete merely because all roadmap screens exist.

### Product completion

- Every P0–P2 feature has a verified end-to-end workflow.
- Profile and performance data are useful, explainable and controllable.
- Scout personalization is grounded in explicit preferences and measured history.
- User can see sync status and recover conflicts.
- Data export, account deletion and retention behave as documented.

### Data correctness

- No acknowledged mutation is silently lost.
- Retries do not duplicate tasks, events, sessions, routines or payments.
- Multi-device conflicts never silently erase meaningful text.
- Migrations preserve existing local records.
- Restores validate before replacing live data.

### Security and trust

- Main-process and server-side authorization are enforced.
- Supabase RLS tests pass for all account/team scopes.
- No privileged secrets ship in the application.
- User consent is explicit and revocable.
- Owner/admin tools cannot browse private user content by default.

### Performance and reliability

- Measured startup, query, IPC and sync targets meet approved thresholds.
- Long-running work does not block the renderer.
- Offline workflows remain usable.
- Background workers, monitor and sync loops do not duplicate or leak.
- Production install/update/rollback is validated on supported Windows versions.

---

## 17. Product-owner analytics dashboard

Build a separate, privacy-limited owner dashboard for product improvement.

Suggested views:

- New accounts, verified accounts and active device counts.
- Onboarding completion and time-to-first-mission/focus.
- Feature adoption rates by module.
- Focus session lifecycle and recovery outcome aggregates.
- Workspace launch success/failure categories.
- Sync queue age, failure rate and conflict rate.
- Browser extension and calendar connection health categories.
- Crash/error rates by app version and OS version.
- Subscription/entitlement status after monetization exists.
- User feedback, support tickets and voluntarily shared diagnostic reports.

Do not expose private task text, journal contents, mood notes, window titles, raw browser history or personal performance records to the owner dashboard. If individual support inspection is ever needed, require user-initiated sharing of a narrowly scoped diagnostic or record, with an audit log.

---

## 18. Decisions to approve before implementation

The following are the recommended defaults for this proposal:

| Decision | Recommended default |
|---|---|
| Account | Mandatory Google or email/password login before entering main app |
| First login | Online verification required |
| Offline use | Cached account profile and local replica available for bounded grace; exact expiry policy approved before coding |
| Cloud data | Supabase holds all approved account-owned product records and performance history |
| Local data | SQLite mirrors those records and queues offline mutations; not a separate feature-specific data universe |
| Activity monitoring | Explicit opt-in; app/domain segments can sync after consent; no keystrokes/screenshots/clipboard/full URLs |
| Window titles | Separate opt-in and off by default; exclude from owner analytics and default sync |
| Personalization | Explicit profile + measured performance + explainable derived insights |
| Memory | User-approved memories only; sensitive text encryption design required |
| Owner visibility | Operational details and aggregated analytics; no unrestricted personal content access |
| Cloudinary | User-uploaded media only; signed uploads; authenticated access for restricted assets |
| AI | Excluded from P0–P2 unless separately approved later; Scout remains deterministic |
| Team collaboration | Sharing is per resource, per person and per field; off by default |
| Personal sync | Unified sync engine introduced before P0–P2 cloud migration; advanced encryption/recovery hardened later |
| Monetization | Separate entitlement/licensing layer; account identity does not imply paid access |

---

## 19. What changes in the previous roadmap

1. The former rule “no cloud upload in P0–P2” is retired by this proposal.
2. Supabase Auth and the unified data/sync platform move forward, before revising P0–P2 implementation.
3. P0–P2 entities become cloud-backed and locally replicated through one synchronization system.
4. User profile, measured performance and explainable personalization become first-class features spanning P0–P2.
5. P3.29 no longer introduces basic personal sync; its scope becomes advanced multi-device encryption, key recovery and backup hardening.
6. Cloudinary is not required for every P3 module; it is introduced when user-uploaded media is implemented.
7. Focus Rooms, partners, groups and Team Spaces remain P3 collaboration modules, implemented only after account authorization and trust/safety foundations.
8. The old product overview, privacy statement, roadmap, module registry, database documentation and Antigravity prompts must be updated to this approved architecture before implementation begins.

---

## 20. Final recommendation

Approve the **unified cloud-backed, offline-capable architecture** as the target direction, subject to approval of the data/consent model and offline-session policy.

Do not begin P3 social features immediately. First build the identity, unified data, synchronization, profile and performance foundations; then revise and complete P0, P1 and P2 against the new architecture; then qualify the complete application on Windows. Only after that should Focus Rooms, partners, groups and Team Spaces be built.

The result should be one coherent product:

- One account identity.
- One canonical logical data model.
- One cloud/local synchronization engine.
- One detailed, user-controllable profile.
- One measurable performance history.
- One deterministic personalization system.
- One permission model for all future collaboration.

This is the foundation for scaling CaughtYouSlacking without creating fragmented data, duplicated services or a privacy model that contradicts the product.

---

## Technical references to validate during implementation

These links are starting points, not substitutes for checking current provider behaviour during implementation:

- Supabase Auth sessions: https://supabase.com/docs/guides/auth/sessions
- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Realtime authorization: https://supabase.com/docs/guides/realtime/authorization
- Supabase Realtime getting started: https://supabase.com/docs/guides/realtime/getting-started
- Supabase query optimization: https://supabase.com/docs/guides/database/query-optimization
- Supabase compute usage: https://supabase.com/docs/guides/platform/manage-your-usage/compute
- Electron safeStorage: https://www.electronjs.org/docs/latest/api/safe-storage
- Cloudinary signed uploads: https://cloudinary.com/documentation/upload_images
- Cloudinary media access control: https://cloudinary.com/documentation/control_access_to_media
