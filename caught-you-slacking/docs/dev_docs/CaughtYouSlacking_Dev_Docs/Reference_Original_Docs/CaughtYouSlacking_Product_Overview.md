# CaughtYouSlacking — Detailed Product Overview

## 1. Product identity

**CaughtYouSlacking is a Windows-first personal productivity and accountability companion built around Scout, a supportive digital companion.** It helps people turn intentions into completed work by connecting planning, workspace preparation, timed focus, optional activity awareness, gentle recovery, reflection and progress recognition in one coherent desktop experience.

The product is designed for people who know what they need to do but sometimes struggle to begin, stay with a task, manage interruptions or return to work after losing focus. Its purpose is not to watch people, score their worth, or maximize screen time. It gives users a practical structure for doing meaningful work while keeping control of their data, environment and level of accountability.

The product's central loop is:

**Plan a mission → Prepare a workspace → Work with Scout → Recover from interruptions → Complete meaningful work → Reflect → Review progress.**

CaughtYouSlacking combines elements of a personal task planner, focus timer, workspace launcher, activity-awareness tool, recovery assistant, companion experience and productivity journal. It is not intended to replace specialist project-management systems. Its emphasis is the individual's day-to-day execution: what they intend to do, what environment they need, how they work, what interrupts them and how they get back on track.

## 2. The problem it solves

Many productivity tools help users collect tasks, but leave the hardest part to the user: translating a plan into a workable session and recovering when execution goes off course. Other tools provide a timer without understanding the task or work environment. Monitoring tools can reveal activity but often treat application usage as a proxy for productivity and can feel invasive.

CaughtYouSlacking addresses these gaps through a connected workflow:

- **Intention:** Help the user choose a small number of meaningful outcomes rather than face an unstructured task backlog.
- **Preparation:** Open the applications, project folders and work context needed for a particular kind of work.
- **Execution:** Give the user a defined focus period, visible progress and a reliable pause/resume lifecycle.
- **Awareness:** When explicitly enabled, understand which application is in the foreground and how long the user has been idle.
- **Recovery:** When a configured distraction condition occurs during a focus session, offer a gentle, actionable way back to work.
- **Reflection:** Help the user understand completed work, interruptions, focus sessions, breaks and patterns over time.
- **Companionship:** Use Scout to make the experience more human and consistent without generating pressure, shame or artificial urgency.

## 3. Who the product is for

### Developers and technical professionals

They can organize work by project, use coding workspaces, launch an IDE and terminal together, prepare project folders and documentation, and work through task-linked focus sessions. Browser and application awareness can help them notice unplanned context switching without capturing source code, keystrokes or page contents.

### Students and independent learners

They can plan study missions, prepare subject-specific workspaces, schedule focus and break periods, maintain rituals, reflect on study sessions and review consistency across a week. Future study groups can add shared focus without making personal activity data public by default.

### Freelancers and remote workers

They can organize client or project work, create repeatable work environments, manage deadlines, coordinate work blocks around calendar events and review where time went. The product supports personal accountability without becoming an employer surveillance system.

### People who benefit from supportive structure

Users who struggle with starting, sustaining or restarting work can use short missions, explicit check-ins, recovery choices, rituals and Scout's consistent interaction style. The app must remain configurable: users choose how much tracking, prompting and companion interaction they want.

## 4. Product principles and non-negotiable behaviour

1. **Scout is a companion, not a supervisor.** Scout encourages, guides and celebrates. It does not shame, threaten, punish or manipulate users.
2. **User control comes first.** Tracking, window-title capture, browser collection, reminders, protection and social sharing require clear user control and consent.
3. **Local-first by default.** P0–P2 data is stored locally. The current product does not require a CaughtYouSlacking cloud account or AI provider.
4. **No covert surveillance.** The monitor does not capture keystrokes, screenshots, clipboard contents, camera or microphone input. Browser awareness records domain-level information, not full URLs or page contents.
5. **Activity is not proof of productivity.** Foreground-app time and idle time are observations, not evidence of attention, quality or output.
6. **Unknown remains unknown.** Unlisted applications are unclassified until the user chooses a classification.
7. **Mood is user-reported.** Scout does not infer a user's emotional or psychological state from application activity.
8. **No punishment for missed days.** Missed sessions or days do not reduce Scout's affection, erase earned progress or create punitive streak mechanics.
9. **Reward meaningful progress, not screen time.** Recognition is linked to completed tasks, focus sessions, reflection and user-defined milestones rather than keeping the app open.
10. **Deterministic interactions in P0–P2.** Scout's dialogue and reactions are authored and rule-based. AI/LLM features are not part of the P0–P2 product direction.
11. **Permission before consequential actions.** Workspace launches, automation and protection behaviours must be previewed, authorized and reversible where practical.
12. **A feature is complete end-to-end.** Data model, migration, validated service logic, IPC, UI, privacy rules, error handling, tests and documentation must agree. A screen or database table alone is not a completed feature.

## 5. The main user experience

### 5.1 First launch and onboarding

The user creates a local profile and provides only the preferences needed to personalize the experience. Onboarding can capture a preferred name, user type (for example developer, student or freelancer), personal goal, working days and hours, break schedule, quiet hours, timezone, communication style and interaction frequency.

The user is told what activity awareness does before enabling it. Activity tracking begins disabled. Window-title capture is a separate opt-in and is also disabled by default. The user should be able to finish onboarding and use projects, tasks, focus timers and Scout without granting monitoring permission.

### 5.2 Daily planning and mission board

The user maintains projects and tasks, then chooses what matters today. Tasks support descriptions, priority, due dates, estimates, status and one level of subtasks. Projects can be archived and restored rather than permanently disappearing from the active list.

The Daily Mission Board turns a large backlog into a daily plan. It supports one primary mission and additional selected missions, with a bounded planning limit of up to 30 items. Unfinished work can be carried forward deliberately without duplicating existing missions. The board should make the next action obvious and allow the user to revise the plan when reality changes.

### 5.3 Workspaces and routines

A workspace is a prepared work context, not merely a list of links. Built-in workspace types include Coding, Study, Writing, Design, Deep Work and Freelance, with a Custom option. A workspace can associate applications, a project directory, a terminal, documentation links and application-classification overrides.

Before launching, the app presents a preview and asks for confirmation. It validates selected paths and reports failures. It must not execute arbitrary shell commands or close applications as part of ordinary workspace launching.

Routines represent repeatable sequences such as starting a workday, entering deep work, taking a break, reviewing missions or reflecting after a session. P0 routines provide structured focus/break/review steps. P2 expands this into scheduled and conditional automation.

### 5.4 Focus room and session lifecycle

A focus session is attached to a task or mission when appropriate. The user selects a duration and starts the session. The session can be paused, resumed, completed or ended early. Elapsed time must remain accurate through pause/resume and safe application restart. Timer expiry notifies the user; it does not silently mark the task or session complete.

Break sessions are first-class timed sessions. Starting a break pauses a running focus session, and the break itself can be started, paused, resumed, completed or cancelled. A user can reflect on a completed session and connect the outcome to the task.

### 5.5 Activity awareness and gentle accountability

When the user explicitly enables monitoring, a native Windows helper samples the foreground process and idle duration. The app groups these samples into activity segments, attributes them to the current focus context where possible and classifies applications as productive, distracting or unclassified according to user-editable rules.

Optional window-title capture can provide more context, but remains off unless separately enabled. Idle time is excluded from active foreground totals according to the configured threshold and reported separately.

The distraction engine only evaluates configured distraction conditions during an active focus session. A sustained distracting application can trigger one gentle reminder, subject to idle checks, threshold, snooze and cooldown. It must not repeatedly interrupt the user every polling cycle. The user can choose a recovery action such as returning to the task, taking a timed break, replanning, marking the application intentional, snoozing or dismissing the reminder. Each recovery outcome is recorded locally for later reflection.

### 5.6 Scout companion

Scout is the product's emotional and interaction layer. Scout appears within the main dashboard and can also appear in a separate floating, always-on-top companion window. The user can move, hide or disable the companion.

Scout changes expression in response to meaningful application events such as welcome, focus, productive activity, potential distraction, idle time, break and completion. It offers quick actions to navigate to missions, workspaces and focus. Its conversation paths are deterministic and authored, adapting to the user's selected personality and interaction-frequency settings.

Scout should feel consistent and warm, not like a chatbot that invents facts. It can acknowledge what the app actually knows: a session started, a task was completed, a user submitted a mood check-in or a ritual was completed. It must not claim to know the user's feelings unless the user has reported them.

### 5.7 Mood, energy and reflection

Users may explicitly record mood, energy, motivation, preferred support style and an optional note. These check-ins help contextualize the user's own reflection and Scout's support style. They are not inferred from activity and should be editable or deletable through local data controls.

Session reflections can capture what was accomplished, what interrupted the user and what should happen next. This turns a timer history into a useful record of work rather than a leaderboard of minutes.

### 5.8 Reports and personal insights

The daily report summarizes observed active application time, productive/distracting/unclassified distribution, idle time, focus and break time, started/completed sessions, mission outcomes, reminder/recovery events and most-used applications. The user can select a date and review the underlying context.

Reports must label observations carefully. They should never equate foreground-app duration with attention, output or quality. Later analytics expand this into project-level, task-level, workspace, routine and longer-term trends.

## 6. Product phases and feature scope

The phases describe product maturity. They are not a claim that every feature in the roadmap is already complete in the current ZIP.

# P0 — Complete Core Companion

**Purpose:** Deliver a reliable, useful daily work loop that works locally without cloud accounts or AI.

### Foundation and reliability

- Electron desktop shell with application window, system tray and native notifications.
- React and TypeScript renderer with a controlled preload/contextBridge API.
- Windows .NET/C# helper for foreground-process and idle-time observations.
- SQLite persistence, schema migrations and restart-safe state.
- Typed and validated IPC boundaries; renderer does not receive direct Node.js or database access.
- Error handling, lifecycle recovery, history deletion and local export.

### Profile and preferences

- Preferred name and user type.
- Personal goal and working schedule.
- Work days, work hours, break hours and quiet hours.
- Timezone and communication style.
- Scout interaction-frequency preferences.
- Activity-monitoring consent and separate window-title consent.

### Projects, tasks and daily missions

- Create/edit/archive/restore projects.
- Create/edit/delete tasks with descriptions, priorities, status, due dates and estimates.
- One-level subtasks and task history.
- One primary daily mission plus additional selected missions.
- Bounded daily planning, carry-forward and completed mission visibility.

### Workspaces and P0 routines

- Coding, Study, Writing, Design, Deep Work, Freelance and Custom workspace presets.
- Project/application selection and per-workspace application rules.
- Launch preview, path validation and explicit launch confirmation.
- Workspace run history.
- Built-in and custom routines containing focus, break, mission-review and reflection steps.

### Focus and breaks

- Start, pause, resume, complete and cancel focus sessions.
- Persisted elapsed time, restart recovery and duration extension.
- Timer-expiry notifications without automatic completion.
- Timed breaks with a complete lifecycle.
- Focus/break reflections and links to tasks or outcomes.

### Activity awareness and recovery

- Foreground-process sampling and idle-time measurement.
- Optional window-title capture.
- Productive, distracting and unclassified categories.
- Global and workspace-specific app rules.
- Activity segmentation and distraction thresholds/cooldowns.
- Recovery choices, snooze and intentional-app suppression.
- Auditable local recovery history.

### Scout, check-ins, reports and privacy

- Floating companion and deterministic quick interactions.
- Authored branching conversations and event-based expressions.
- Mood/energy/motivation check-ins supplied by the user.
- Daily reports and local JSON export.
- Immediate tracking pause, tracking indicator and history deletion.
- Clear permission and privacy controls.

**P0 completion outcome:** A user can plan a day, choose a task, prepare a workspace, work in focus sessions, take breaks, recover from interruptions, interact with Scout, reflect and review a local report without needing an account or network service.

# P1 — Personal Relationship and Companion Progression

**Purpose:** Make Scout a consistent personal companion with user-controlled local continuity, rituals and earned progression.

### Personality and relationship engine

- Selectable response styles such as supportive, curious, playful and cheeky.
- Interaction-frequency settings and welcome-back experiences.
- Relationship milestones based on meaningful user-approved progress.
- A relationship history that explains how milestones were earned.
- Existing working-hour and quiet-hour policies remain authoritative.
- Missed days do not damage the relationship.

### Local memory and journal

- User-authored memories, notes, daily journal entries and reflections.
- Entry types, title/body validation, pin/unpin, edit, delete and search.
- Achievement and ritual entries linked to actual events.
- Local persistence and explicit memory controls.
- No hidden psychological profile or automated extraction of sensitive personal facts.

### Daily rituals

- Optional morning intention, start-work check-in, break check-in and evening reflection.
- User-defined ritual steps and completion notes.
- Timestamps and journal achievements on completion.
- Scheduling, skip, snooze and quiet-hour behaviour.
- Rituals remain optional and should not create punitive streak pressure.

### Companion interaction and animation

- Petting, gestures and small interactions.
- More expression states and animation preferences.
- Optional sound effects and voice lines, with separate user controls.
- Voice must be a real, clearly disclosed speech feature before the UI represents it as active; a stored preference alone is not a voice engine.

### Adventure and Basecamp

- Scout's home/basecamp, locations, expeditions, collections and accessories.
- Progress-linked unlocks and visible eligibility conditions.
- Rewards connected to meaningful tasks, sessions, rituals and reflection—not raw monitoring time.
- User selection of environments and equipped items.

### Weekly review

- Seven-day summary of focus sessions/time, missions, recovery returns and rituals.
- Unfinished commitments and important outcomes.
- Reflection prompts and next-week planning.
- Only locally recorded events are used; missing records are not interpreted as inactivity.

### Accessibility and personalization

- Keyboard navigation and accessible labels.
- Reduced motion.
- High-contrast mode.
- Scalable text and companion.
- Preferences applied consistently across every major surface, not only the settings page.

**P1 completion outcome:** Scout has a dependable personality, user-authored local memory, useful rituals, transparent progression, weekly reflection and app-wide accessibility.

# P2 — Advanced Productivity and Integrations

**Purpose:** Connect the daily workflow to scheduled automation, richer workspaces, browsers, calendars, protection and deeper analytics while retaining user control and local-first operation.

### Routine and schedule automation

- One-time, daily, weekday, selected-weekday, weekly and interval schedules.
- Multi-step routines with conditional steps.
- Triggers based on time, task state, workspace state and focus-session state.
- Actions such as notification, focus-session creation and workspace launch.
- Permission confirmation for actions with system effects.
- Pause/resume, retry/backoff, cancellation, failure recovery and idempotent execution.
- Execution history, status, notifications, editing, duplication and templates.
- Clear behaviour when the app is closed; background execution must be explicitly designed rather than implied.

### Advanced workspace automation

- Multiple workspace profiles and ordered application groups.
- Application arguments, working directories and dependency checks.
- Multiple terminal profiles, project folders, browser and documentation shortcuts.
- Workspace-specific app rules, focus settings and routines.
- Launch confirmation, partial-failure reporting and recovery.
- Save/restore actual workspace state where supported by Windows APIs.
- Import/export, duplication, templates, analytics and execution history.

### Browser awareness and website control

- Optional Chrome and Edge Manifest V3 extensions.
- Explicit desktop-app pairing and user enablement.
- Domain-level tracking and active-time accounting.
- Productive, distracting, neutral and custom domain classifications.
- Global and workspace-specific domain rules.
- Website allowlists/blocklists and temporary exceptions.
- Focus-session awareness, website-protection profiles and activity reports.
- Permission management, disconnect and clear tracking indicators.
- Domain-level privacy: no full URL, page content, form contents, screenshots, keystrokes or clipboard capture.

### Calendar integrations

- Google Calendar and Microsoft Outlook/Graph authorization.
- User-managed provider application registration and OAuth/PKCE.
- Encrypted token storage, token refresh, connect/disconnect and sync status.
- Upcoming meeting visibility and meeting reminders.
- Busy/free time detection and calendar-aware planning.
- Focus block scheduling and suggested available focus windows.
- Task deadline synchronization and task/calendar association.
- Meeting-aware focus sessions and integration error handling.

### Advanced focus protection

- Optional website and application protection profiles.
- Application and website allowlists/blocklists.
- Workspace-specific protection rules.
- Scheduled protection periods and quiet periods.
- Temporary application and website exceptions.
- Break-time override, emergency override, pause/resume and expiry.
- Transparent enforcement status, override history and protection reports.
- No undisclosed process termination. Any strict blocking mode must be explicitly opt-in, explain its effect and provide a safe recovery/override path.

### Advanced analytics, export and backup

- Project-, task-, workspace-, focus-, routine-, application- and website-level analytics.
- Daily, weekly and monthly trends and comparisons.
- Productive/distracting/neutral time comparisons with careful interpretation.
- Estimated-versus-actual task time and estimate-accuracy analysis.
- Focus consistency, recovery, distraction, break and routine-completion trends.
- Custom date-range reports.
- CSV and PDF exports, complete data export and data portability.
- Database backup, restore validation, backup history and retention controls.
- Import with validation and conflict handling where safe.

### Product customization

- Themes and visual environments.
- Scout size, position, visibility, appearance, animations, expressions and accessories.
- Sound and notification styles, channels and frequency preferences.
- Basecamp and workspace themes.
- Custom focus, break and productivity presets.
- Reduced-motion, high-contrast and text-scale preferences.
- Named personalization profiles with save, apply, edit, import/export and delete.

**P2 completion outcome:** The user can automate repeatable work, prepare and restore environments, optionally understand browser activity, coordinate work with a calendar, apply transparent focus protection and use historical analytics to improve their working habits.

# P3 — Social, Cloud and Commercial Expansion

**Purpose:** Add collaboration and commercial operations without compromising local ownership, privacy or graceful offline use.

### Scout Together and shared focus rooms

- Invite friends through explicit invitations.
- Create private shared focus rooms.
- Show user-controlled presence such as focusing, on break or available.
- Allow optional check-ins and shared milestones.
- Keep task names, application activity and private notes hidden unless explicitly shared.
- Provide block, mute, leave and report controls.

### Accountability partners and shared goals

- Pair users through mutual consent.
- Define shared goals, check-in cadence and encouragement preferences.
- Share selected milestones and routine completion, not complete activity histories by default.
- Support private partner encouragement and shared routines.
- Provide controls to pause, end or revoke a partnership.

### Study groups and small teams

- Private groups with invitations and role controls.
- Group focus sessions and optional challenges.
- Shared milestones and group routines.
- Membership approval, removal, blocking and reporting.
- No public exposure of personal productivity records by default.

### Cloud accounts and synchronization

- Optional account authentication and device management.
- Encrypted cloud backup and multi-device synchronization.
- Defined conflict-resolution rules for tasks, journal entries, settings and history.
- Offline-first operation and visible sync state.
- Account export, account deletion and cloud-data deletion.
- Clear separation between local-only data and data selected for synchronization.

### Monetization and licensing

- A clearly defined free experience.
- Optional personal lifetime licence and/or recurring service plans.
- Transparent feature entitlements and offline licence behaviour.
- Secure activation, device limits, billing, cancellation, refunds and support.
- Subscription status must not hold locally stored user data hostage.
- Pricing and packaging are business decisions and should not be invented by an implementation agent.

### Commercial distribution and operations

- Signed Windows installers and update packages.
- Reliable update, rollback and recovery process.
- Release channels and version compatibility.
- Opt-in crash reporting with data minimization.
- Diagnostics export, help, support and feedback workflows.
- Privacy, security, support and release policies.

**P3 completion outcome:** Users can choose to collaborate, synchronize and pay for optional services while retaining clear privacy controls, local access and the ability to leave with their data.

## 7. Additional product capabilities recommended across all phases

These are cross-cutting usability and operational capabilities, rather than a separate replacement roadmap.

### Global search and command palette

Search projects, tasks, workspaces, routines, journal entries, app/domain rules and reports. Provide a keyboard shortcut, recent items and safe quick actions. Destructive actions require confirmation. Bulk changes need previews, validation and undo where practical.

### Unified notification center

Centralize notification history and per-event preferences for Scout, focus, breaks, routines, browser protection, calendar and system notifications. Support in-app/OS/sound channels, quiet hours, cooldowns, snooze and duplicate suppression. Do not expose private task or journal content in notification previews unless the user enables it.

### Privacy and data lifecycle dashboard

For each data category, explain purpose, collection state, storage location, retention, export inclusion and deletion behaviour. Include profile, tasks, sessions, activity, optional titles, journal, check-ins, browser domains, calendar metadata, automations, backups and future cloud/social data. Show consent and deletion results clearly.

### Security and local threat model

Review Electron window settings, navigation, preload exposure, IPC validation, file paths, process launching, native helper input, SQLite, secret storage, OAuth state/PKCE, local HTTP bridge, extension pairing, logs, updates and installer behaviour. Define trust boundaries and abuse cases; fix serious issues with regression tests.

### Diagnostics and reliability center

Show app version, OS version, database schema, monitor status, bridge status, calendar connection, scheduler status, last backup and recent sanitized errors. Support diagnostics export with a redaction preview. Use bounded local logs and avoid storing task/journal text or secrets in logs.

### Internationalization and time correctness

Centralize user-facing strings, locale-aware dates and numbers, 12/24-hour display, week start and IANA timezone handling. Test recurring automations, daily missions, weekly reviews, calendar events and daylight-saving transitions. Avoid ambiguous local timestamps as the sole identity of an event.

### Release qualification and migration safety

Test fresh install, every supported upgrade path, task/mission lifecycle, workspace launches, focus/break transitions, tracking consent, recovery cooldown, Scout, P1 memory/ritual/review, P2 automation/browser/calendar/protection/exports/backup and P3 sync/social/billing. Separate automated tests from real-Windows/provider/store/signing checks. Never mark a release complete when critical data-loss, privacy, security or migration failures remain.

## 8. Technical product architecture

The existing implementation is built around a Windows desktop application:

- **Desktop shell:** Electron.
- **Renderer:** React, TypeScript and Vite.
- **Native Windows integration:** .NET/C# helper using Windows APIs for foreground-process and idle-time information.
- **Persistence:** SQLite through better-sqlite3 and Drizzle schema/migrations.
- **Validation:** Zod for shared inputs and IPC boundaries.
- **Renderer security:** explicit preload/contextBridge API; no direct database or Node.js access in renderer code.
- **Testing:** Vitest unit and integration tests, with separate Windows runtime/build qualification.
- **Packaging:** Windows x64 installer using electron-builder/NSIS.
- **Browser integration:** separately installed Chrome/Edge extension communicating with a loopback-only desktop bridge.
- **Calendar integration:** Google and Microsoft OAuth flows configured with user-owned provider application registrations.

The core local data path is:

**Windows monitor → Electron main process/services → validated activity and event records → local SQLite → typed preload IPC → React UI and Scout.**

The renderer requests actions through the narrow preload API. It does not query SQLite directly. Workspace launching and system-level work are performed by main-process services after validation and user confirmation.

## 9. Data and privacy model

### Local data

P0–P2 user data is intended to remain in the local SQLite database under Electron's application data directory. This includes profile/preferences, tasks, projects, daily missions, workspaces, routines, focus/break sessions, activity segments, rules, Scout preferences/events, journal entries, check-ins, domain activity, automations, protection records, calendar event cache and personalization profiles.

### Activity collection

- Tracking is off on first launch.
- The user explicitly starts and stops monitoring.
- Foreground process name and timing are observed when enabled.
- Window-title capture is a separate opt-in.
- Idle periods are distinguished from active foreground duration.
- No keystroke contents, screenshots, clipboard, camera or microphone are collected by the monitor.
- Application classification is user-controlled; unknown applications remain unclassified.

### Browser collection

- Extension pairing and tracking are user initiated.
- Only host/domain and elapsed active time are sent to the desktop bridge.
- Full URLs, page contents, forms, keystrokes and clipboard contents are not collected.
- Website blocking requires the paired extension and desktop app to be running; the documented implementation fails open if the bridge is unavailable.

### Calendar and secrets

Calendar integrations require user-configured OAuth application IDs and permissions. Tokens are stored using Electron safeStorage in the existing implementation. Secrets and pairing tokens are intentionally excluded from ordinary JSON exports. Connection and synchronization status must be visible to the user.

### Future cloud and social data

P3 changes the data model by introducing optional network features. It must not silently convert local records into shared records. Every cloud or social data category needs explicit consent, purpose, retention, visibility and deletion rules. Local-only use must remain possible.

## 10. Current implementation versus product vision

The uploaded P2 source package is an integrated foundation, not a fully completed implementation of the entire roadmap.

### Present in the source package

- Electron/React/TypeScript desktop application and Windows monitor architecture.
- Local SQLite data model and services.
- Profile, projects/tasks, daily missions, workspaces, routines, focus sessions and breaks.
- Activity awareness, application classification, recovery prompts and daily reporting.
- Deterministic Scout companion, user check-ins and P1 foundations.
- P2 scheduled automations for a bounded set of actions.
- Multiple additional `.exe` applications attached to workspaces.
- Opt-in Chrome/Edge domain-awareness extension and website rules.
- Google and Microsoft calendar OAuth/synchronization foundation and manually initiated focus-block creation.
- Website protection and non-destructive application warnings.
- Date-range analytics, CSV/PDF export and SQLite backup/restore foundation.
- Named customization profiles with a limited set of settings.

### Known limitations in that package

- P1 relationship progression/history, full journal edit/search/review, scheduled ritual management, full animation/audio, earned adventure progression and app-wide accessibility are not complete.
- P2 automation does not yet have conditional/event triggers, full multi-step orchestration, runtime pause/resume or configurable retry/backoff. The scheduler runs only while the app process is alive, including tray mode.
- Workspace application groups are not full Windows desktop-state capture/restore and do not yet provide complete import/export or dependency graphs.
- Browser collection has no offline queue/replay or public extension-store publishing.
- Calendar integration does not yet provide full task synchronization, free/busy intelligence, automatic focus placement or all pagination/delta behaviour. Live OAuth requires provider setup.
- Application protection is warning-based, not strict application blocking. Website blocking requires the paired extension.
- Analytics does not yet include the full set of trend comparisons, estimate-accuracy/forecasting, backup scheduling/history UI or import conflict handling.
- Customization does not yet cover every Scout animation, position, accessory, notification or workspace detail.
- The source package's validation notes say full dependency-backed typechecking, Vitest, Electron build, native .NET publish, live OAuth, real browser enforcement and Windows installer validation were not completed in the packaging environment.
- P3 social, cloud sync, licensing, billing and commercial operations are roadmap capabilities, not implemented product functionality in this package.

## 11. What makes CaughtYouSlacking different

CaughtYouSlacking is differentiated by the way its parts work together:

- A task is not just a row in a list; it can become a daily mission, a focus session, a workspace launch and a reflection.
- A workspace is not just a bookmark collection; it prepares a repeatable work context.
- Activity awareness is not a surveillance dashboard; it is optional context for user-configured accountability rules.
- A distraction prompt is not a penalty; it offers a route back to the user's own intention.
- Scout is not an AI persona making unsupported claims; it is a deterministic companion that responds to real app events and explicit check-ins.
- Analytics are not productivity scores; they help users understand their own patterns and make better plans.
- Future collaboration is opt-in; personal activity is not automatically shared with partners, friends or teams.

## 12. Product success criteria

Success should be measured by whether users can reliably follow through on their own priorities—not by how long the app runs or how many alerts it sends.

Useful product-level measures include:

- Users can complete the full plan-to-focus-to-reflection loop without errors.
- Focus and break state survives pause/resume and restart safely.
- Recovery prompts are relevant, rate-limited and dismissible.
- Users understand and control tracking permissions.
- Data export, deletion, backup and restore preserve user trust.
- Workspaces and routines reduce repetitive setup work.
- Users can see useful trends without being told that screen time equals productivity.
- Scout interactions are perceived as supportive rather than intrusive.
- Accessibility, reliability and privacy remain consistent as features expand.

## 13. One-sentence definition

**CaughtYouSlacking is a local-first desktop productivity companion that helps developers, students and independent workers plan meaningful work, prepare the right environment, focus with gentle accountability, recover from interruptions and build sustainable work habits alongside Scout—a supportive, user-controlled digital friend.**
