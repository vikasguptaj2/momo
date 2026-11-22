# CaughtYouSlacking — Windows Application Architecture

**Version:** 1.0 (covers P0–P3)
**Platform:** Windows 10 (22H2) and Windows 11, **x64 only** (also called amd64 / x86_64). 32-bit x86 and native ARM64 builds are not targets (see Section 22.5).
**Stack:** Electron · electron-vite · React + TypeScript · better-sqlite3 + Drizzle · Zod · C#/.NET Windows monitor · Chrome/Edge MV3 extension + loopback bridge · Vitest · Playwright (Electron) · electron-builder (NSIS) · Supabase + Cloudinary (P3 only)

**What this is:** the target architecture for the whole desktop app: processes, windows, layers, modules, data, IPC, native integrations, security, privacy, lifecycle, performance, build and release, testing, and how P3 accounts/teams/sync plug in.
**What this is not:** proof of what your code does today. Run Prompt 00 (audit) and compare this document with your code. Where they differ, record an ADR and either change the code or change this document.

---

## Contents

1. Architecture goals
2. System context
3. Process and window model
4. Layered architecture inside the main process
5. Module catalogue
6. Domain event bus
7. IPC and preload contract
8. Data architecture (SQLite)
9. State machines
10. Core runtime subsystems
11. Native Windows monitor (.NET)
12. Browser extension and loopback bridge
13. Windows OS integration
14. Security architecture
15. Privacy architecture
16. Lifecycle: startup, shutdown, sleep, crash
17. Key end-to-end flows
18. Cloud architecture (P3)
19. Performance architecture and budgets
20. Observability and diagnostics
21. Error handling and resilience
22. Build, packaging and release
23. Testing architecture
24. Repository layout
25. Architecture rules and ADR index
26. Phase mapping
27. Open questions

---

## 1. Architecture goals

### 1.1 Quality attributes (in priority order)

| # | Attribute | What it means here | How we prove it |
| --- | --- | --- | --- |
| 1 | Privacy | Nothing is collected without opt-in; activity data never leaves the PC | Consent gates in code, privacy tests, network audit |
| 2 | Data safety | No data loss on upgrade, crash, restart, restore | Migration fixtures, crash tests, staged restore |
| 3 | Reliability | Timers, schedulers and the monitor survive sleep, reloads and crashes | State-machine tests, fake clock, soak tests |
| 4 | Security | Renderer is untrusted; secrets in OS storage; least privilege | Electron hardening checklist, IPC fuzzing, threat model |
| 5 | Responsiveness | Instant UI from local data; nothing blocks on the network | Perf budgets in CI |
| 6 | Low footprint | Runs all day without draining CPU/battery | Idle CPU and memory budgets |
| 7 | Offline-first | Every P0–P2 feature works with no network and no account | Offline end-to-end suite |
| 8 | Evolvability | P3 cloud features added without rewriting P0–P2 | Cloud isolated in `src/main/cloud/**`, event bus |
| 9 | Accessibility | WCAG 2.2 AA | axe in CI, keyboard-only journeys |

### 1.2 Architectural principles

1. **Main process is the brain; the renderer is a view.** All business logic, persistence, OS access and network calls live in main. React only renders state and sends typed commands.
2. **Local first.** SQLite on the user's PC is the source of truth for personal data. The cloud (P3) is optional and additive.
3. **One owner per capability.** One timer engine, one scheduler, one notification service, one monitor process, one database connection. No duplicates.
4. **Events, not imports, between modules.** Modules publish domain events; other modules subscribe. Cloud code subscribes; core code never imports cloud code.
5. **Validate at every trust boundary:** renderer → main (IPC), monitor → main (stdout), extension → bridge (HTTP), cloud → main (HTTPS/WSS), files → main (import/restore).
6. **Explicit over automatic.** Workspaces, routines that launch apps, task completion and calendar writes need user confirmation (unless the user explicitly allowed auto-run).
7. **Honest UX.** Never claim something ran in the background when the app was closed; never present foreground time as attention or output.

---

## 2. System context

```mermaid
flowchart LR
  user([User])
  subgraph PC[Windows PC]
    app[CaughtYouSlacking desktop app]
    os[(Windows OS<br/>shell, notifications,<br/>DPAPI, power, tray)]
    browser[Chrome / Edge<br/>+ CYS extension]
    apps[User apps<br/>VS Code, Word, Figma...]
  end
  google[Google Calendar API]
  ms[Microsoft Graph Calendar]
  supa[Supabase<br/>Auth, Postgres, Realtime,<br/>Edge Functions, Storage]
  cdn[Cloudinary<br/>avatars, logos]
  gh[GitHub API]
  web[Web companion / Client Pulse]

  user --> app
  app <--> os
  app -- launches with shell:false --> apps
  browser -- loopback 127.0.0.1 only --> app
  app -- OAuth, read-first --> google
  app -- OAuth, read-first --> ms
  app -. P3, optional account .-> supa
  app -. P3 signed upload .-> cdn
  supa -. P3 R3 .-> gh
  web -. P3 R3 .-> supa
```

| External system | Phase | Direction | Data sent | Required? |
| --- | --- | --- | --- | --- |
| Windows OS | P0 | Both | — | Yes |
| User apps | P0 | Out (launch) | Paths/args from workspace | No |
| Browser extension | P2 | In (loopback) | Hostname + duration only | No |
| Google / Microsoft calendar | P2 | Out | OAuth tokens; reads events | No |
| Supabase | P3 | Both | Only data allowed by the data-tier matrix (Section 15) | No |
| Cloudinary | P3 | Out | Avatar/logo images | No |
| GitHub | P3 R3 | Via Supabase Edge Functions | Repo/issue links | No |

---

## 3. Process and window model

### 3.1 Container diagram

```mermaid
flowchart TB
  subgraph Electron[Electron app]
    direction TB
    main[Main process<br/>Node.js<br/>services, DB, IPC, scheduler,<br/>OS integration, cloud P3]
    pre1[Preload: main window<br/>contextBridge API]
    pre2[Preload: Scout window]
    pre3[Preload: capture window]
    r1[Renderer: Main window<br/>React app]
    r2[Renderer: Floating Scout<br/>+ focus pill]
    r3[Renderer: Quick Capture]
    r1 --- pre1 --- main
    r2 --- pre2 --- main
    r3 --- pre3 --- main
  end
  db[(SQLite file<br/>%APPDATA%/CaughtYouSlacking/data/cys.db<br/>WAL mode)]
  mon[.NET WindowsMonitor.exe<br/>child process<br/>JSON lines on stdout]
  bridge[Loopback bridge<br/>HTTP server in main<br/>127.0.0.1:random]
  ext[MV3 extension<br/>service worker]
  main --> db
  main -- spawn, stdin control --> mon
  mon -- stdout samples --> main
  ext -- pairing token + JSON --> bridge
  bridge --- main
```

### 3.2 Processes

| Process | Count | Runtime | Responsibilities | Must never |
| --- | --- | --- | --- | --- |
| Main | 1 | Node.js (Electron) | Lifecycle, windows, tray, IPC handlers, services, SQLite, scheduler, timers, notifications, bridge server, OAuth, cloud (P3) | Run heavy CPU work for long on the event loop (offload to a worker/utility process) |
| Renderer — Main window | 1 | Chromium, sandboxed | Dashboard, missions, tasks, focus room, reports, settings, Spaces (P3) | Touch Node, fs, DB, tokens or network directly |
| Renderer — Floating Scout | 0–1 | Chromium, sandboxed | Scout character, quick actions, compact focus pill | Own its own timer state |
| Renderer — Quick Capture | 0–1 (on demand) | Chromium, sandboxed | Tiny capture window opened by the global hotkey | Persist anything itself |
| WindowsMonitor.exe | 0–1 | .NET 8 self-contained | Foreground process, idle time, optional window title | Network, keystrokes, screenshots, clipboard |
| Utility process (optional) | 0–1 | Electron utilityProcess | Heavy jobs: PDF export, report rollups over a year of data, backup checksum | Hold UI state |
| Extension service worker | per browser profile | Chrome/Edge | Hostname tracking, durable queue, blocking rules | Send full URLs or page content |

### 3.3 Window catalogue

| Window | Created | Key BrowserWindow options | Notes |
| --- | --- | --- | --- |
| Main | On launch (hidden if "start minimized") | `contextIsolation:true`, `nodeIntegration:false`, `sandbox:true`, `webSecurity:true`, `spellcheck` user setting, min 960×640 | Close button follows "close to tray" setting |
| Floating Scout | After onboarding, if enabled | `frame:false`, `transparent:true`, `resizable:false`, `skipTaskbar:true`, `alwaysOnTop` user toggle (`'floating'` level), `focusable` only on click | Position stored per display ID; clamp to work area on display change |
| Focus pill | Part of the Scout window (mode) | Same window, different layout | Shares state with Focus Room via main |
| Quick Capture | Global hotkey | `frame:false`, centered, `alwaysOnTop`, closes on blur/Esc | Pre-created hidden for speed (optional) |
| OAuth | Never | — | OAuth always uses the system browser |
| DB recovery | If integrity check fails | Minimal window, local HTML only | Offers restore from backup / export raw |

Every window: deny `window.open` (`setWindowOpenHandler` → `deny`, open allow-listed HTTPS links in the system browser), block `will-navigate` to anything except the app origin, and load only bundled files (`app://` custom protocol or `file://` from the asar).

### 3.4 Single state source

Main owns all state. Renderers subscribe to state streams over IPC (`focus:state`, `scout:state`, `tracking:status`, `cloud:status`). Both the Focus Room and the focus pill render the same `FocusSnapshot`, so they can never disagree.

---

## 4. Layered architecture inside the main process

### 4.1 Layers

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Interface layer                                                      │
│   ipc/handlers/*  (Zod-validated, sanitized output, error mapping)   │
│   bridge/http/*   (extension endpoints)                              │
│   os/adapters     (tray menu, global shortcut, protocol, power)      │
├──────────────────────────────────────────────────────────────────────┤
│ Application layer (use cases / services)                             │
│   FocusService, MissionService, WorkspaceService, RecoveryService... │
│   orchestrates domain + repositories + adapters, owns transactions   │
│   publishes domain events                                            │
├──────────────────────────────────────────────────────────────────────┤
│ Domain layer (pure TypeScript, no Electron/Node imports)             │
│   state machines, rules, calculations, value objects                 │
│   focusMachine, recoveryRules, classification, reportMath, timeUtil  │
├──────────────────────────────────────────────────────────────────────┤
│ Infrastructure layer                                                 │
│   repositories (Drizzle), MonitorProcess, BrowserBridge,             │
│   CalendarClients, Launcher (shell:false), SecretStore (safeStorage),│
│   Notifier (Electron Notification), Clock, Logger, cloud/** (P3)     │
└──────────────────────────────────────────────────────────────────────┘
```

### 4.2 Dependency rules (enforced with eslint-plugin-boundaries or dependency-cruiser)

| From → To | Allowed? |
| --- | --- |
| interface → application | Yes |
| application → domain, infrastructure interfaces | Yes |
| domain → anything with side effects (Electron, fs, DB, network) | No |
| infrastructure → domain types | Yes |
| any core module → `src/main/cloud/**` | No (cloud subscribes to events instead) |
| `src/main/cloud/**` → core application services | Only through published service interfaces and the event bus |
| renderer → main code | No (types from `src/shared/**` only) |

### 4.3 Composition root

`src/main/bootstrap/container.ts` builds every service once, in dependency order, and passes interfaces in (manual dependency injection, no framework). This makes tests easy: swap `Clock`, `MonitorProcess`, `Notifier`, `Launcher` with fakes.

```ts
// simplified
const clock = new SystemClock();                 // FakeClock in tests
const db = openDatabase(paths.db);               // one connection
const bus = new DomainEventBus(logger);
const repos = createRepositories(db);
const notifier = new NotificationService(repos.notifications, prefs, clock, bus);
const focus = new FocusService(repos.focus, clock, bus);
const activity = new ActivityService(repos.activity, new MonitorProcess(paths.monitor), consent, bus);
const recovery = new RecoveryService(repos.recovery, activity, focus, prefs, clock, bus);
const scout = new ScoutService(content, repos.relationship, prefs, bus);
const scheduler = new Scheduler(repos.jobs, clock, bus);
registerIpc({ focus, activity, recovery, scout, /* ... */ });
if (flags.cloud) await import('./cloud').then(m => m.start({ bus, repos, secretStore }));
```

---

## 5. Module catalogue

Each module owns its tables, services, IPC channels and events. "Owner" = the only service allowed to write its tables.

| Module | Phase | Owner service(s) | Main tables | IPC namespace | Publishes |
| --- | --- | --- | --- | --- | --- |
| App core & lifecycle | P0.0 | AppLifecycle, HealthService | `app_meta`, `schema_migrations` | `app:*` | `app.ready`, `app.suspending`, `app.resumed` |
| Profile & preferences | P0.1 | ProfileService, TimeUtil | `user_profile`, `settings` | `profile:*`, `settings:*` | `profile.updated` |
| Projects & tasks | P0.2 | ProjectService, TaskService | `projects`, `tasks`, `task_history`, `tags` | `projects:*`, `tasks:*` | `task.created/updated/completed/deleted` |
| Daily missions | P0.3 | MissionService | `daily_plan_items` | `missions:*` | `mission.planned/primaryChanged/carried` |
| Workspaces & routines | P0.4, P2.2 | WorkspaceService, RoutineService, Launcher | `workspace_presets`, `workspace_actions`, `workspace_runs`, `routines`, `routine_steps`, `routine_runs` | `workspaces:*`, `routines:*` | `workspace.launched`, `routine.step*` |
| Focus & breaks | P0.5 | FocusService, BreakService | `focus_sessions`, `focus_checkpoints`, `breaks` | `focus:*`, `breaks:*` | `focus.*`, `break.*` |
| Activity awareness | P0.6 | ActivityService, Segmenter, Classifier | `activity_segments`, `app_rules`, `consents` | `tracking:*`, `rules:*` | `activity.segmentClosed`, `tracking.statusChanged` |
| Recovery | P0.7 | RecoveryService | `recovery_events` | `recovery:*` | `recovery.prompted/resolved` |
| Scout companion | P0.8, P1.1, P1.4, P1.9 | ScoutService, ContentSelector, RelationshipService | `companion_state`, `relationship_events`, `scout_history` | `scout:*` | `scout.levelUp`, `scout.said` |
| Mood & reflection | P0.9 | CheckinService | `mood_checkins`, `session_reflections` | `checkins:*` | `checkin.recorded` |
| Reports & export | P0.10, P2.6 | ReportService, ExportService, RollupService | `daily_rollups`, `weekly_rollups` | `reports:*`, `export:*` | — |
| Onboarding | P0.11 | OnboardingService | `onboarding_state` | `onboarding:*` | `onboarding.completed` |
| Daily-flow boosters | P0.12 | JustStartService, CaptureService, BreadcrumbService | `breadcrumbs`, `inbox` flag on projects | `juststart:*`, `capture:*` | `capture.created` |
| Notifications | P0.13 | NotificationService | `notifications`, `notification_prefs` | `notifications:*` | — |
| Search & palette | P0.14 | SearchService | FTS5 virtual tables | `search:*`, `bulk:*` | — |
| Journal & memory | P1.2 | JournalService, MemoryService | `journal_entries`, `memories`, FTS | `journal:*`, `memory:*` | `memory.approved` |
| Rituals | P1.3 | RitualService (on Scheduler) | `rituals`, `ritual_runs` | `rituals:*` | `ritual.completed` |
| Basecamp | P1.5 | BasecampService | `basecamp_unlocks`, `basecamp_layout` | `basecamp:*` | `basecamp.unlocked` |
| Weekly review | P1.6 | WeeklyReviewService | `weekly_reviews` | `review:*` | `review.completed` |
| Adaptation Centre | P1.8 | InsightService | `insight_prefs`, `adaptation_log` | `insights:*` | — |
| Automation | P2.1 | Scheduler, TriggerService, ConditionEvaluator | `scheduled_jobs`, `automation_rules` | `automation:*` | `job.ran` |
| Browser awareness | P2.3 | BridgeServer, DomainService | `domain_segments`, `domain_rules`, `bridge_pairings` | `browser:*` | `domain.segmentClosed` |
| Calendar | P2.4 | CalendarService (Google, Microsoft adapters) | `calendar_accounts`, `calendar_events`, `calendar_sync_state` | `calendar:*` | `calendar.eventStarting` |
| Focus protection | P2.5 | ProtectionService | `protection_lists`, `override_log` | `protection:*` | `protection.override` |
| Backup & restore | P2.6 | BackupService, RestoreService | `backups` | `backup:*` | `backup.completed` |
| Customization | P2.7 | ThemeService, PresetService | `ui_layout`, `custom_profiles` | `customize:*` | — |
| Diagnostics | P2.8 | DiagnosticsService, PerfMonitor | `perf_samples` (bounded) | `diagnostics:*` | — |
| Privacy & lifecycle | P2.9 | PrivacyService, RetentionJob | uses all | `privacy:*` | `data.deleted` |
| i18n | P2.10 | I18nService | — | `i18n:*` | — |
| Cloud (P3) | P3 | see Section 18 | `account_binding`, `sync_outbox`, `sync_cursors`, `sync_conflicts`, `cloud_cache_*`, `device_path_map`, `execution_leases` | `auth:*`, `spaces:*`, `rooms:*`, `sync:*`, `sharing:*` | `cloud.status` |

---

## 6. Domain event bus

### 6.1 Purpose

Decouples modules. Scout, notifications, recovery, reports, relationship points and (later) the sync outbox all react to the same events without depending on each other.

### 6.2 Envelope

```ts
export type DomainEvent<T extends string = string, P = unknown> = {
  id: string;            // UUIDv7, used for idempotency in subscribers
  type: T;               // e.g. 'focus.completed'
  occurredAt: number;    // UTC epoch ms
  entityId?: string;     // stable uuid of the entity
  payload: P;            // Zod-validated, no free text unless needed
  source: 'user' | 'system' | 'scheduler' | 'cloud';
};
```

### 6.3 Rules

- In-process, synchronous dispatch **after** the DB transaction commits (`bus.publishAfterCommit(tx, event)`), so subscribers never see uncommitted data.
- Subscriber errors are caught and logged; one failing subscriber never breaks the publisher.
- Ordered per entity; no ordering guarantee across entities.
- Subscribers that create durable side effects (relationship points, outbox rows) use `event.id` as an idempotency key.
- Events that must survive restart (e.g., "routine step due") go to the Scheduler's job table, not the bus.

### 6.4 Core event list

`app.ready`, `app.suspending`, `app.resumed`, `profile.updated`, `task.created`, `task.updated`, `task.completed`, `task.deleted`, `mission.planned`, `mission.primaryChanged`, `workspace.launched`, `workspace.runFinished`, `focus.started`, `focus.paused`, `focus.resumed`, `focus.extended`, `focus.expired`, `focus.completed`, `focus.endedEarly`, `break.started`, `break.ended`, `tracking.statusChanged`, `activity.segmentClosed`, `activity.idleStarted`, `activity.idleEnded`, `recovery.prompted`, `recovery.resolved`, `checkin.recorded`, `reflection.saved`, `ritual.completed`, `review.completed`, `scout.levelUp`, `basecamp.unlocked`, `calendar.eventStarting`, `domain.segmentClosed`, `protection.override`, `backup.completed`, `data.deleted`, `cloud.status` (P3).

---

## 7. IPC and preload contract

### 7.1 Shape

- **Commands** (renderer → main, request/response): `ipcRenderer.invoke(channel, input)`; handled by `ipcMain.handle`.
- **Streams** (main → renderer, push): `webContents.send(channel, snapshot)`; renderer subscribes through a preload helper that returns an unsubscribe function.
- **No** generic `send(channel, ...)` exposed. The preload exposes named functions only.

### 7.2 Channel naming

`<module>:<verb>` for commands (`tasks:create`, `focus:pause`) and `<module>:state` for streams (`focus:state`, `tracking:status`).

### 7.3 Shared contract

```ts
// src/shared/contracts/tasks.ts
export const CreateTaskInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional(),
  projectId: z.string().uuid().nullable().optional(),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  dueAt: z.number().int().nullable().optional(),
  estimateMin: z.number().int().min(1).max(1440).nullable().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInput>;
export const TaskDto = z.object({ /* sanitized output only */ });
```

```ts
// src/main/ipc/defineHandler.ts
export function defineHandler<I extends z.ZodTypeAny, O extends z.ZodTypeAny>(
  channel: string, input: I, output: O,
  fn: (data: z.infer<I>, ctx: IpcContext) => Promise<z.infer<O>>,
  opts: { requireSession?: boolean; requireAal2?: boolean; flag?: string } = {},
) {
  ipcMain.handle(channel, async (event, raw) => {
    assertTrustedSender(event);                  // only our windows/frames
    const parsed = input.safeParse(raw);
    if (!parsed.success) return err('VALIDATION', parsed.error.flatten());
    try {
      const ctx = await buildContext(event, opts); // withSession() in P3
      const result = await fn(parsed.data, ctx);
      return ok(output.parse(result));
    } catch (e) { return mapError(e); }          // no stack traces to renderer
  });
}
```

```ts
// src/preload/index.ts
contextBridge.exposeInMainWorld('cys', {
  tasks: {
    create: (i: CreateTaskInput) => ipcRenderer.invoke('tasks:create', i),
    list:   (q: ListTasksQuery)  => ipcRenderer.invoke('tasks:list', q),
  },
  focus: {
    start: (i: StartFocusInput) => ipcRenderer.invoke('focus:start', i),
    pause: () => ipcRenderer.invoke('focus:pause'),
    onState: (cb: (s: FocusSnapshot) => void) => subscribe('focus:state', cb),
  },
  // ...one object per module; nothing generic
});
```

### 7.4 Result and error model

```ts
type Result<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; message: string; details?: unknown };
type ErrorCode = 'VALIDATION' | 'NOT_FOUND' | 'CONFLICT' | 'FORBIDDEN' | 'BUSY'
               | 'UNAVAILABLE' | 'UNAUTHENTICATED' | 'MFA_REQUIRED' | 'RATE_LIMITED' | 'INTERNAL';
```

### 7.5 IPC rules

- Validate sender (`event.senderFrame.url` belongs to the app origin, frame is the top frame).
- Max payload size per channel; arrays paginated (`limit ≤ 200`, keyset cursors).
- Renderer never sends `userId`, permissions or file paths that main trusts blindly; paths are chosen through main-owned dialogs (`dialog.showOpenDialog`) and stored as references.
- Streams send snapshots, throttled (timer stream 1 Hz while visible, 0.2 Hz when hidden).

---

## 8. Data architecture (SQLite)

### 8.1 Storage locations

| Item | Path (packaged) | Notes |
| --- | --- | --- |
| Database | `%APPDATA%\CaughtYouSlacking\data\cys.db` (+ `-wal`, `-shm`) | One per local profile (P3.03 local profiles → `profiles\<id>\cys.db`) |
| Backups | `%APPDATA%\CaughtYouSlacking\backups\` or user folder | Rotated, checksummed |
| Logs | `%APPDATA%\CaughtYouSlacking\logs\` | Rotating, redacted, max ~10 MB total |
| Secrets | DPAPI via Electron `safeStorage`, ciphertext in `secrets` table or file | Never plain text |
| Monitor binary | `resources\monitor\WindowsMonitor.exe` (outside asar) | Path verified before spawn |
| Content (Scout) | Inside asar | Validated at build |

Dev builds use a separate `CaughtYouSlacking-dev` folder so development never touches real data.

### 8.2 Connection settings

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;       -- FULL for backup/restore operations
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA temp_store = MEMORY;
PRAGMA wal_autocheckpoint = 1000;
```

- One better-sqlite3 connection in main (synchronous API, fast; keep each statement short).
- Long reads (year-long reports, exports) run in a utility process with its own read-only connection.
- `PRAGMA quick_check` at startup; full `integrity_check` before backup and after restore.
- `PRAGMA optimize` on shutdown; `VACUUM` only on user request or after large deletions.

### 8.3 Table groups

| Group | Tables | Classification |
| --- | --- | --- |
| Meta | `schema_migrations`, `app_meta`, `settings`, `feature_flags` | local_only |
| Profile | `user_profile`, `onboarding_state`, `consents` | personal_private |
| Work | `projects`, `tasks`, `task_history`, `tags`, `daily_plan_items`, `breadcrumbs` | personal_private (shareable when moved to a Space) |
| Workspaces | `workspace_presets`, `workspace_actions`, `workspace_runs`, `routines`, `routine_steps`, `routine_runs`, `automation_rules`, `scheduled_jobs` | personal_private; paths are device-scoped |
| Focus | `focus_sessions`, `focus_checkpoints`, `breaks`, `session_reflections` | personal_private |
| Activity | `activity_segments`, `app_rules`, `domain_segments`, `domain_rules`, `recovery_events`, `override_log` | **local_only** (never synced) |
| Wellbeing | `mood_checkins`, `journal_entries`, `memories` | **local_only by default** (R4 optional E2EE sync) |
| Scout | `companion_state`, `relationship_events`, `scout_history`, `basecamp_unlocks`, `basecamp_layout` | personal_private |
| Integrations | `calendar_accounts`, `calendar_events`, `calendar_sync_state`, `bridge_pairings` | local_only (tokens in safeStorage) |
| Reporting | `daily_rollups`, `weekly_rollups`, `weekly_reviews`, `insight_prefs`, `adaptation_log` | personal_private |
| System | `notifications`, `notification_prefs`, `backups`, `perf_samples`, `secrets` | local_only |
| Cloud (P3) | `account_binding`, `device_identity`, `sync_outbox`, `sync_cursors`, `sync_conflicts`, `cloud_cache_*`, `linked_missions`, `device_path_map`, `execution_leases` | local_only metadata |

The classification lives in code (`src/main/data/classification.ts`) and a test fails if any column is missing a tag (P2.11).

### 8.4 Common columns

| Column | Type | Rule |
| --- | --- | --- |
| `id` | INTEGER PK | Existing internal key; keep |
| `uuid` | TEXT UNIQUE | UUIDv7, generated in main; used by sync, export, events (added in P2.11 with backfill) |
| `created_at`, `updated_at` | INTEGER (UTC epoch ms) | Set by repository layer, not the renderer |
| `deleted_at` | INTEGER NULL | Soft delete for syncable tables; purge after retention |
| `local_date` | TEXT `YYYY-MM-DD` | Only where a local day matters (missions, rollups); computed with the profile timezone at write time, plus `tz` column |

### 8.5 Migrations

- Forward-only, additive, idempotent, numbered (`0001_init.sql` …) or Drizzle-generated plus hand-written data migrations.
- Each migration runs in a transaction; the runner records version + checksum in `schema_migrations`.
- Before any migration on an existing DB: automatic pre-migration backup (`backups/pre-migrate-<version>.db`).
- Fixtures for every shipped schema version in `tests/fixtures/db/`; CI upgrades each and compares row counts.
- Destructive changes (drop column) only via the "copy table" pattern after a full release cycle.

### 8.6 Search

FTS5 virtual tables (`tasks_fts`, `journal_fts`, `memories_fts`) kept in sync by triggers; queried in main by `SearchService`; ranked with `bm25`.

### 8.7 Retention defaults (user-editable, shown in the privacy dashboard)

| Data | Default |
| --- | --- |
| Raw activity segments | 90 days, then kept only as daily rollups |
| Domain segments | 90 days |
| Recovery events | 1 year |
| Notifications history | 30 days |
| Logs | 14 days / 10 MB |
| Perf samples | 7 days |
| Soft-deleted rows | 30 days |
| Backups | last 10 automatic + all manual |

### 8.8 Backup and restore

- Backup uses the SQLite online backup API (`db.backup()`), never a file copy of a live DB; writes a JSON manifest (app version, schema version, row counts, SHA-256).
- Restore: verify checksum → copy to staging → migrate staging → integrity check → show counts → confirm → close connection → atomic rename swap (keep `pre-restore` copy) → reopen → verify. Any failure rolls back.

---

## 9. State machines

Pure domain code in `src/main/domain/machines/`, fully unit-tested with a fake clock.

### 9.1 Focus session

```mermaid
stateDiagram-v2
  [*] --> running: start
  running --> paused: pause / suspend / break.started
  paused --> running: resume / break.ended(resume)
  running --> expired: plannedSeconds reached
  expired --> running: extend
  expired --> completed: user confirms done
  running --> completed: complete
  paused --> completed: complete
  running --> ended_early: end(reason)
  paused --> ended_early: end(reason)
  expired --> ended_early: end(reason)
  completed --> [*]
  ended_early --> [*]
  note right of paused
    restart recovery always lands here
    (recovered=true)
  end note
```

Rules: `accumulatedActiveMs` advances only in `running`, computed from a monotonic clock between checkpoints; checkpoint every 15 s and on every transition; a linked active break blocks `complete`/`end`; expiry never completes automatically; one active session at a time (partial unique index on `status IN ('running','paused','expired')`).

### 9.2 Break

`planned → active → (paused ↔ active) → completed | cancelled`. Starting a break pauses the linked focus session; ending it asks "Resume focus?".

### 9.3 Workspace run

`previewed → confirmed → launching → (succeeded | partially_failed | failed) → active → closed`. Each action records `ok | skipped | failed(code)`.

### 9.4 Routine / automation job

`scheduled → claimed(token) → running → (succeeded | failed | skipped | missed)`. Claim is a compare-and-set update; the same `(routine_id, scheduled_for)` can only be claimed once.

### 9.5 Tracking / monitor health

`off → starting → running ↔ paused(user) → error(backoff n) → running | stopped`. `off` is the default on fresh install.

### 9.6 Recovery prompt

`watching → candidate(distracting ≥ threshold) → prompted → resolved(action) → cooldown → watching`. Snoozed and intentional states suppress `candidate`.

### 9.7 Sync item (P3)

`pending → sending → acked | rejected | conflict → (resolved → pending)`.

---

## 10. Core runtime subsystems

### 10.1 Clock and time

- `Clock` interface: `now()` (UTC wall ms) and `monotonic()` (ms from `performance.now()`), injected everywhere. `FakeClock` in tests can jump wall time and advance monotonic time separately.
- `TimeUtil` (single module): `localDate(instant, tz)`, `isQuietHours`, `isWorkday`, `startOfLocalDay`, `weekRange(weekStart)`. Uses `Intl` / Temporal polyfill; DST tests for Asia/Kolkata, Europe/London, America/New_York.
- Wall-clock jumps (user changes time, NTP) are detected by comparing wall and monotonic deltas; durations always come from monotonic deltas.

### 10.2 Scheduler (the only one)

- Durable `scheduled_jobs` table: `id, kind, ref_id, scheduled_for, status, claim_token, claimed_at, attempts, result_json`.
- A single timer wakes at the next due job (no per-job `setInterval`), and on `app.resumed` / `app.ready`.
- Due job → claim (CAS) → run handler → record result. Idempotency key = `kind + ref_id + scheduled_for`.
- Missed jobs (app was closed) are marked `missed`, then shown in a "while you were away" summary (never silently back-run).
- Used by: rituals (P1.3), automations (P2.1), backups (P2.6), retention cleanup (P2.9), calendar sync (P2.4), digests (P3).
- In P3 personal sync, `execution_leases` makes sure only one device runs a given automation.

### 10.3 Notification service

```text
publisher (any module) ─► NotificationService.notify({category, dedupeKey, title, body, critical, actions})
   ├─ prefs check (category enabled, channel)
   ├─ quiet hours (TimeUtil) unless critical
   ├─ cooldown + dedupe (dedupeKey within window)
   ├─ privacy: body replaced with generic text unless previews on
   ├─ deliver: in-app (stream) | Windows toast (Electron Notification, AppUserModelID set) | sound
   └─ store history (30 days)
```

### 10.4 Activity pipeline

```mermaid
flowchart LR
  mon[WindowsMonitor.exe] -->|JSON line| parse[Line parser<br/>size limit, JSON.parse]
  parse --> validate[Zod sample schema<br/>bounds, clock sanity]
  validate --> consent{Tracking on?<br/>Titles allowed?}
  consent -- no --> drop[Drop, count]
  consent -- yes --> seg[Segmenter<br/>open/close on change,<br/>idle, focus, workspace, consent]
  seg --> cls[Classifier<br/>workspace override > global rule > unclassified]
  cls --> store[(activity_segments)]
  cls --> bus((event bus))
  bus --> rec[RecoveryService]
  bus --> rep[Rollups]
  bus --> scout[Scout]
```

- Sample cadence: 1 s from the monitor; segments written only on change and every 60 s checkpoint for the open segment (crash loses ≤ 60 s).
- Idle threshold from settings (default 120 s); idle time stored as its own segment type and excluded from active totals.
- Window titles stored only when the title consent is on; switching it off deletes the title column values going forward and offers to purge past titles.

### 10.5 Recovery engine

Pure rule function `shouldPrompt(state, now)` evaluated on each `activity.segmentUpdated` tick while focus is running. Conditions: tracking on, focus running, classification distracting, sustained ≥ threshold (default 3 min), not idle, not snoozed, not intentional for this session, quiet-hours policy, cooldown (default 10 min) elapsed. Outcome measured: did the user return to a productive/unclassified app within 5 minutes?

### 10.6 Workspace launcher

- `Launcher.launch(action)` uses `child_process.spawn(exe, args, { shell: false, cwd, detached: true, windowsHide: false })` and `shell.openExternal` only for allow-listed `https:` URLs; folders via `shell.openPath`.
- Pre-flight: path exists, is a file/dir as expected, extension in allow-list (`.exe`, `.lnk` resolved via `shell.readShortcutLink`), no UNC/device paths unless the user explicitly allowed them.
- Variables (`${projectDir}`) substituted by a safe templater; no environment expansion, no command strings.
- Never terminates user processes.

### 10.7 Scout engine

```text
Domain event ─► ScoutService
  ├─ gates: floating enabled, frequency, quiet hours, focus running (no chit-chat), mute
  ├─ ContentSelector(trigger, context{style, level, timeOfDay, memories}) → line + expression + actions
  │     deterministic, seedable, no-repeat window, style fallback
  ├─ RelationshipService (points from events, never decrease, daily cap)
  └─ emits scout:state snapshot → floating window + dashboard
```

Content files in `content/scout/*.json`, validated by Zod at build time (`npm run content:check`).

### 10.8 Reports and rollups

- `RollupService` maintains `daily_rollups` (per local date: focus seconds, sessions, missions done, breaks, recovery counts, category seconds, top apps) incrementally on events, plus a nightly rebuild job for the last 2 days to self-heal.
- Reports read rollups for ranges; drill-down reads raw tables with pagination.
- PDF/CSV export runs in the utility process.

### 10.9 Calendar service (P2.4)

- Adapters: `GoogleCalendarAdapter` (syncToken), `MicrosoftCalendarAdapter` (Graph delta). Common interface `listChanges(cursor) → {events, nextCursor, fullResyncRequired}`.
- OAuth: system browser + PKCE + loopback redirect `http://127.0.0.1:<port>/oauth/callback` (or the custom protocol), state check, tokens to safeStorage.
- Sync job via Scheduler every 15 min while running + on resume; backoff on 429/5xx; 410/invalid cursor → full resync.
- Stores start/end/busy; titles only if the title toggle is on.

---

## 11. Native Windows monitor (.NET)

### 11.1 Responsibilities

Report, once per second: foreground process (image name and path), process id, idle seconds and, only if enabled, the foreground window title. Nothing else.

### 11.2 Win32 APIs

| Need | API |
| --- | --- |
| Foreground window | `GetForegroundWindow` |
| Owning process | `GetWindowThreadProcessId` → `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` → `QueryFullProcessImageNameW` |
| Idle time | `GetLastInputInfo` + `Environment.TickCount64` |
| Title (opt-in) | `GetWindowTextW` (length-capped) |
| Lock/session state (optional) | `WTSRegisterSessionNotification` or rely on Electron `powerMonitor` |
| UWP apps | Resolve `ApplicationFrameHost.exe` child window to the real app process |

### 11.3 Protocol (stdout JSON lines, versioned)

```json
{"v":1,"type":"hello","monitorVersion":"1.4.0","os":"10.0.22631","pid":1234}
{"v":1,"type":"sample","ts":1763700000000,"proc":"Code.exe","path":"C:\\...\\Code.exe","pid":5678,"idleS":3,"title":null}
{"v":1,"type":"heartbeat","ts":1763700005000}
{"v":1,"type":"error","code":"ACCESS_DENIED","ts":1763700006000}
```

Control from main via stdin: `{"cmd":"setTitles","enabled":false}`, `{"cmd":"setInterval","ms":1000}`, `{"cmd":"stop"}`.

### 11.4 Lifecycle in main (`MonitorProcess`)

- Spawn only when tracking is on; a single instance guarded by a lock file + PID check (kill orphaned instance from a previous crash only if its path matches ours).
- Watchdog: no heartbeat for 10 s → restart. Backoff 1 s, 2 s, 4 s … max 60 s; after 5 failures in 10 min → `error` state + notification.
- Line size limit 4 KB; malformed lines counted and dropped.
- Version handshake: unsupported `v` → refuse and show "update required".
- Published self-contained, single-file, trimmed; Authenticode-signed (P3.18); path verified (inside `resources\monitor`) before spawn.

### 11.5 Why a separate process

Win32 calls are simpler and safer in .NET; a crash cannot take down the UI; it can be signed and reviewed in isolation; it has no network permissions in practice (no networking code; optional Windows Firewall rule not required).

---

## 12. Browser extension and loopback bridge

```mermaid
sequenceDiagram
  participant U as User
  participant A as App (main)
  participant E as Extension (service worker)
  U->>A: Settings → Browser → Pair
  A->>A: start bridge on 127.0.0.1:random, create one-time code (5 min)
  A-->>U: show code + port
  U->>E: paste code in extension popup
  E->>A: POST /pair {code, extensionId}
  A->>A: check code, Origin = chrome-extension://<id>
  A-->>E: {token} (store in chrome.storage.local)
  loop every domain change / 30 s
    E->>A: POST /events [hostname, start, end, eventId] (Bearer token)
    A->>A: validate, dedupe, consent check, store domain_segments
  end
  A-->>E: GET /policy → blocking rules during focus
  E->>E: declarativeNetRequest dynamic rules
```

| Concern | Design |
| --- | --- |
| Binding | `127.0.0.1` only, never `0.0.0.0`; random high port saved for the extension; port rediscovery via a small fixed list if needed |
| Auth | Pairing code → long random token (stored hashed in app, plaintext only in extension storage); rotate/revoke in settings |
| Origin | Require `Origin: chrome-extension://<known id>` (Chrome and Edge IDs allow-listed) |
| Input | JSON only, ≤ 64 KB, Zod schema, max 200 events per request, rate limit 10 req/s |
| Privacy | Hostname only (optionally eTLD+1); incognito disabled in the manifest (`"incognito": "not_allowed"`) |
| Offline app | Extension queues in `chrome.storage.local` (bounded 5,000 events), retries with backoff, dedupes by `eventId` |
| Blocking | Only during focus with protection on; block page with "Allow 5 min" / "This is for work" → override logged; **fail-open** when the app is unreachable |
| Versioning | `/hello` returns app and protocol version; mismatch → status "update extension" |

---

## 13. Windows OS integration

| Capability | Implementation | Notes |
| --- | --- | --- |
| Single instance | `app.requestSingleInstanceLock()`; `second-instance` focuses the main window and forwards argv (deep links, P3) | Quit immediately if lock not acquired |
| Tray | `Tray` with context menu: Open, Just Start, Start/Pause focus, Take break, Pause tracking, Show/Hide Scout, Quit; icon shows tracking/focus state | Tooltip shows remaining time |
| Close behaviour | Setting: close to tray (default) or quit; first close shows a one-time hint | |
| Start at login | `app.setLoginItemSettings({ openAtLogin, args:['--hidden'] })`; off by default | |
| Notifications | Electron `Notification`; `app.setAppUserModelId('com.caughtyouslacking.app')` so toasts work and are grouped | Toast actions mapped to IPC commands |
| Global hotkey | `globalShortcut.register` (Quick Capture, Just Start); conflict detection and user-defined keys | Unregister on quit |
| Power & lock | `powerMonitor` `suspend`/`resume`/`lock-screen`/`unlock-screen` → pause focus, close segments, run missed-job check | Also `on-battery` to reduce animation |
| Displays & DPI | `screen` events `display-added/removed/metrics-changed` → clamp floating Scout; per-monitor DPI aware by default | |
| Deep links (P3) | `app.setAsDefaultProtocolClient('caughtyouslacking')`; registry entries by the NSIS installer | Validate every URL strictly |
| Secrets | `safeStorage` (DPAPI, user-scoped) | Check `isEncryptionAvailable()` and degrade safely |
| App lock (P3.03) | PIN (Argon2id hash) or Windows Hello via a small native helper / `@electron/...` module wrapping `UserConsentVerifier` | Optional |
| File dialogs | `dialog.showOpenDialog` from main only | |
| Taskbar | Progress bar for focus (`win.setProgressBar`), overlay icon for state, jump list (Just Start, New task) | |
| Do Not Disturb | Respect Windows Focus Assist by default where detectable; never bypass OS DND | |
| Installer | NSIS per-user install to `%LOCALAPPDATA%\Programs\CaughtYouSlacking` (no admin) | Uninstaller offers "keep my data" (default) |

---

## 14. Security architecture

### 14.1 Trust boundaries

```mermaid
flowchart LR
  subgraph T0[Trusted: main process]
    M[Services + DB + secrets]
  end
  subgraph T1[Untrusted: renderers]
    R[React UI]
  end
  subgraph T2[Semi-trusted local processes]
    N[.NET monitor]
    X[Browser extension]
  end
  subgraph T3[Untrusted inputs]
    F[Imported files / backups]
    D[Deep links]
    C[Cloud responses]
  end
  R -- IPC: validate everything --> M
  N -- stdout: schema + bounds --> M
  X -- loopback HTTP: token + origin + schema --> M
  F -- schema + size + checksum --> M
  D -- strict parser + state --> M
  C -- Zod + RLS server-side --> M
```

### 14.2 Electron hardening checklist

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`, no `enableRemoteModule`.
- Strict CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://res.cloudinary.com; connect-src 'self'; object-src 'none'; frame-ancestors 'none'` (renderer never connects to the network directly, so `connect-src` stays `'self'`).
- Custom `app://` protocol with `registerSchemesAsPrivileged` (`standard`, `secure`) instead of `file://` where practical.
- `setWindowOpenHandler` deny; `will-navigate` / `will-redirect` blocked; `shell.openExternal` only for `https:` and `mailto:` after validation.
- `session.setPermissionRequestHandler` denies all (camera, mic, geolocation, notifications from web content).
- Electron Fuses: `RunAsNode` off, `EnableNodeOptionsEnvironmentVariable` off, `EnableNodeCliInspectArguments` off, `EnableEmbeddedAsarIntegrityValidation` on, `OnlyLoadAppFromAsar` on, `EnableCookieEncryption` on.
- DevTools disabled in production builds.
- Keep Electron updated (security releases) — pinned and checked in CI.

### 14.3 Secrets

| Secret | Store | Visible to renderer? |
| --- | --- | --- |
| Calendar OAuth refresh tokens | safeStorage ciphertext | No |
| Bridge pairing token (hash) | DB | No |
| Supabase refresh token (P3) | safeStorage | No (renderer gets `SessionSummary`) |
| Supabase access token (P3) | Memory only | No |
| E2EE data key (P3 R4) | Wrapped by device key (safeStorage) | No |
| App-lock PIN | Argon2id hash | No |

### 14.4 Top threats and mitigations (local)

| Threat | Mitigation |
| --- | --- |
| XSS in renderer leads to OS access | Sandbox + isolation + CSP + narrow preload, no HTML injection (`dangerouslySetInnerHTML` banned by lint) |
| Malicious workspace import runs commands | `shell:false`, schema validation, paths reviewed by user, confirmation before launch |
| Another local process talks to the bridge | Token + origin check + loopback only + rate limit |
| Fake monitor binary | Path check, signature check (P3.18), version handshake |
| Tampered backup | Checksum + schema validation + staging restore |
| Secrets in logs or diagnostics | Central redacting logger; tests that grep logs for fixtures |
| Deep-link injection (P3) | Strict URL parser, allow-listed paths, state/PKCE verification, one-time use |

---

## 15. Privacy architecture

### 15.1 Consent gates (in main, not UI)

| Gate | Default | Controls |
| --- | --- | --- |
| `consent.tracking` | Off | Monitor spawn, segment writes |
| `consent.windowTitles` | Off | Title field from monitor and in DB |
| `consent.browser` | Off | Bridge accepts events |
| `consent.calendarTitles` | Off | Event titles stored |
| `prefs.notificationPreviews` | Off | Task/journal text in toasts |
| `cloud.enabled` + signed in (P3) | Off | Any cloud request |
| Per-field share grants (P3) | Off | What Space members can see |

Each gate change writes a `consents` row (what, value, when) shown in the privacy dashboard.

### 15.2 Data tiers (shared with P3)

| Tier | Examples | Leaves the PC? |
| --- | --- | --- |
| local_only | Activity segments, window titles, domains, recovery events, mood, journal, memories, secrets, absolute paths, diagnostics | Never (journal/mood only via optional E2EE personal sync in R4, user opt-in) |
| personal_private | Tasks, projects, missions, workspaces (templates), routines, settings, focus totals | Only with personal sync on (R4) |
| shareable | Items the user puts in a Space; focus status if the user allows | Only to members of that Space |

### 15.3 Redaction

A single `redact()` used by the logger, diagnostics bundle and crash reports removes: task/journal/memory text, window titles, domains, file paths (→ `<path>`), emails (→ masked), tokens (regex + known prefixes).

---

## 16. Lifecycle: startup, shutdown, sleep, crash

### 16.1 Startup sequence

```mermaid
sequenceDiagram
  participant OS as Windows
  participant M as Main
  participant DB as SQLite
  participant W as Windows/Renderers
  OS->>M: launch (maybe --hidden or deep link)
  M->>M: single-instance lock (else forward argv and exit)
  M->>M: set AppUserModelID, register protocol, fuses already applied
  M->>DB: open, pragmas, quick_check
  alt integrity failure
    M->>W: open DB recovery window
  else ok
    M->>DB: pre-migration backup (if pending) → migrate
    M->>M: build container (services, bus, scheduler)
    M->>M: recover state: focus/break → paused(recovered), routine current step, open segments closed
    M->>W: create main window (show unless --hidden), tray
    M->>W: create floating Scout (if enabled)
    M->>M: start monitor only if tracking consent on
    M->>M: start bridge only if browser consent on
    M->>M: scheduler: mark missed jobs, arm next timer
    M->>M: P3: if cloud flag and session → refresh token, connect realtime, start sync
    M-->>W: app.ready → Scout welcome-back / Return Ramp check
  end
```

Target: main window interactive < 2.5 s cold; monitor/bridge/cloud start **after** first paint.

### 16.2 Shutdown

`before-quit` → stop accepting IPC commands → checkpoint focus session (status stays as-is, restored paused next time) → close open activity segment → stop monitor (`{"cmd":"stop"}`, kill after 2 s) → stop bridge → flush sync outbox attempt (≤ 2 s, P3) → unregister shortcuts → `PRAGMA optimize` → close DB → quit.

### 16.3 Sleep / lock / resume

- `suspend`/`lock-screen`: pause focus (`reason: 'system_suspend'`), close segment, stop sampling.
- `resume`/`unlock-screen`: ask "Continue your session?" (Scout + toast), restart sampling, scheduler checks missed jobs, calendar and cloud catch up.

### 16.4 Crash handling

| Failure | Behaviour |
| --- | --- |
| Renderer crash (`render-process-gone`) | Log reason, recreate window, restore route; state comes from main so nothing is lost |
| Floating Scout crash | Recreate silently up to 3 times/10 min, then disable with a notice |
| Monitor crash | Watchdog with backoff (Section 11.4) |
| Main crash | On next start: focus/break recovered paused; segment checkpoints limit loss to ≤ 60 s; outbox rows durable; optional crash report (P3.18, opt-in) |
| DB locked/busy | busy_timeout; retry once; show "busy" error code |
| Disk full | Writes fail with a clear banner; backups paused; never partial migrations (transactional) |

---

## 17. Key end-to-end flows

### 17.1 Just Start

```mermaid
sequenceDiagram
  participant R as Renderer
  participant JS as JustStartService
  participant MS as MissionService
  participant WS as WorkspaceService
  participant FS as FocusService
  R->>JS: juststart:preview
  JS->>MS: primary mission for today
  JS->>WS: launch plan for linked workspace (validate paths)
  JS-->>R: preview {mission, actions[], starterMinutes:10}
  R->>JS: juststart:confirm(previewId)
  JS->>WS: launch (shell:false) → per-action results
  JS->>FS: start(taskId, 10 min, starter=true)
  FS-->>R: focus:state stream
  Note over FS,R: on expiry ask "Keep going?" (never auto-extend)
```

### 17.2 Distraction → recovery

```mermaid
sequenceDiagram
  participant MON as Monitor
  participant AS as ActivityService
  participant RS as RecoveryService
  participant SC as ScoutService
  participant NS as NotificationService
  MON->>AS: samples (YouTube in browser / game.exe)
  AS->>AS: segment classified distracting
  AS-->>RS: activity.segmentUpdated
  RS->>RS: shouldPrompt? (threshold, idle, cooldown, snooze, quiet hours)
  RS-->>SC: recovery.prompted
  SC-->>NS: gentle prompt with actions
  NS-->>User: toast / Scout bubble
  User->>RS: "Back to task" | "Break" | "Replan" | "Intentional" | "Snooze" | "Dismiss"
  RS->>RS: record action, start cooldown, measure return within 5 min
```

### 17.3 P3 sign-in (system browser + PKCE + deep link)

```mermaid
sequenceDiagram
  participant R as Renderer
  participant A as cloud/auth (main)
  participant B as System browser
  participant S as Supabase Auth
  R->>A: auth:signInWithProvider('google')
  A->>A: create code_verifier + state, store in memory (5 min)
  A->>B: shell.openExternal(authorize URL, redirect=caughtyouslacking://auth/callback)
  B->>S: user signs in
  S-->>B: redirect to caughtyouslacking://auth/callback?code&state
  B->>A: Windows starts 2nd instance → second-instance argv (or open-url)
  A->>A: validate URL, state, one-time use
  A->>S: exchange code + verifier
  S-->>A: access + refresh tokens
  A->>A: refresh → safeStorage, access → memory, register device
  A-->>R: SessionSummary (no tokens)
```

### 17.4 P3 team sync (push/pull)

Local change → one SQLite transaction writes the cache row + `sync_outbox` row → pusher batches (≤ 100 ops / 256 KB) → `sync_push` RPC (idempotent by `mutation_id`, per-Space `change_seq` under a row lock) → acks stored → Realtime `changed {seq}` hint → other clients `sync_pull(afterSeq)` → apply in one transaction → `cloud:status` stream updates the chip. Details in the P3 Master Plan, Section 9.

---

## 18. Cloud architecture (P3)

### 18.1 Placement

```text
src/main/cloud/
├── index.ts              start/stop; only loaded when cloud.enabled
├── auth/                 AuthService, DeepLinkHandler, SecureSessionStore, MfaService, DeviceService
├── api/                  SupabaseClientFactory (main only), rpc wrappers, error mapping, retry
├── realtime/             ChannelManager (one socket, many channels), PresenceThrottle, Deduper
├── sync/                 Outbox, Pusher, Puller, ConflictService, CursorStore, LeaseService, HLC
├── spaces/               SpacesService, SpaceTasksService, GoalsService, PlanService
├── rooms/                RoomsService, ServerClock (offset from server time)
├── sharing/              ConsentService, VisibilityService, SharingCenter
├── notifications/        CloudNotificationBridge → NotificationService
├── crypto/               KeyManager, FieldCipher (R4)
├── billing/              EntitlementService (R4)
└── integrations/github/  (R3)
```

### 18.2 Rules

1. Core modules never import cloud; cloud subscribes to events (`task.updated` for linked tasks, `focus.started` for room status) and calls published service interfaces.
2. All cloud IPC handlers use `defineHandler(..., { requireSession: true, flag: 'cloud.spaces' })`; sensitive ones `requireAal2`.
3. The renderer reads Space data from `cloud_cache_*` tables via normal IPC queries; cloud status arrives on `cloud:status`.
4. Realtime carries hints only; data is always pulled through RLS-protected RPCs.
5. One WebSocket per app; presence updates throttled (about 1 per 10 s per channel), within published Realtime limits — currently 200 concurrent connections and 100 messages/s on Free, 500 and 500 on Pro, with presence at 20/50 messages/s ([Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits)).
6. Private channels authorized by RLS policies on `realtime.messages` ([Supabase Realtime authorization](https://supabase.com/docs/guides/realtime/authorization)); MFA-sensitive actions check the `aal2` claim ([Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa)).
7. Network failure never blocks local features; the cloud layer degrades to "Offline (n pending)".

### 18.3 Backend (summary)

Supabase Auth (email/password, email OTP, Google, GitHub, Microsoft, TOTP MFA), Postgres with RLS on every table, `sync_push`/`sync_pull` RPCs, Realtime private channels `space:<id>`, `room:<id>`, `user:<id>`, Edge Functions (invites, Client Pulse, Cloudinary signing, account deletion, digests, GitHub webhooks, entitlements), Storage for encrypted backups (R4). Full schema in the P3 Master Plan, Section 8.

---

## 19. Performance architecture and budgets

| Metric | Budget | How |
| --- | --- | --- |
| Cold start to interactive | < 2.5 s (mid-range x64 PC, SSD) | Lazy-load routes, defer monitor/bridge/cloud, V8 snapshot not required |
| Warm show from tray | < 300 ms | Keep main window hidden, not destroyed |
| Idle CPU (all windows hidden, tracking on) | < 1% | Monitor 1 Hz, no polling timers in renderer, throttle streams when hidden |
| Main process memory | < 200 MB typical | One DB connection, bounded caches |
| Floating Scout | < 1% CPU idle, < 80 MB | CSS/sprite animation, pause when hidden, reduced motion |
| IPC round trip p95 | < 30 ms | Small payloads, pagination |
| Local query p95 | < 50 ms on 1-year fixture | Indexes, rollups, FTS |
| Search | < 100 ms on 5,000 tasks | FTS5 |
| Timer drift | 0 s over 8 h (accumulated) | Monotonic clock + checkpoints |
| Monitor sample to segment | < 50 ms | Synchronous small writes |
| Sync (P3) change visible to teammate | p95 < 3 s online | Realtime hint + pull |

Indexes to start with: `tasks(project_id, status, updated_at)`, `daily_plan_items(local_date, sort_order)`, `focus_sessions(status)` partial, `focus_sessions(started_at)`, `activity_segments(started_at)`, `activity_segments(local_date, category)`, `scheduled_jobs(status, scheduled_for)`, `sync_outbox(state, next_attempt_at)`.

A synthetic data generator (`scripts/gen-fixture.ts`) creates a year of realistic data for perf tests.

---

## 20. Observability and diagnostics

- **Logger:** structured JSON lines (`level, ts, module, event, data`), redacted, rotating (5 × 2 MB), separate dev verbosity.
- **Health model:** `HealthService` aggregates `db`, `monitor`, `bridge`, `calendar`, `scheduler`, `cloud` → `ok | degraded | error` with reasons; shown in Settings → Diagnostics and in the tray tooltip when degraded.
- **Perf sampler:** startup timings, IPC latency histogram, slow queries (> 50 ms), event-loop lag; stored 7 days locally.
- **Diagnostic bundle:** versions, OS, health, last 500 redacted log lines, perf summary; preview before copy/save; never auto-sent.
- **Crash reports (P3.18):** opt-in, Electron `crashReporter` to a chosen backend, redacted, with a preview.
- **No product analytics by default.** If ever added, opt-in and aggregated only.

---

## 21. Error handling and resilience

| Area | Strategy |
| --- | --- |
| IPC | `Result` type, stable error codes, friendly messages, no stack traces |
| Transactions | Every multi-row change in one SQLite transaction; events published after commit |
| Idempotency | UUIDv7 ids for events/jobs/mutations; unique indexes enforce once-only |
| Retries | Exponential backoff with jitter for monitor restarts, calendar, bridge clients, sync; classified errors (network, auth, forbidden, validation, conflict) |
| Fail-safe defaults | Tracking off, blocking fail-open, notifications conservative, cloud off |
| Degraded modes | Missing monitor → app works without awareness; no notifications permission → in-app only; no safeStorage → disable features needing secrets with a clear message |
| User-visible status | Health chips for tracking, extension, calendar, sync; never silent failure |
| Global handlers | `process.on('uncaughtException' / 'unhandledRejection')` log + keep running when safe; fatal errors show a restart dialog |

---

## 22. Build, packaging and release

### 22.1 Build pipeline

```mermaid
flowchart LR
  src[Source] --> lint[ESLint + boundaries + tsc]
  lint --> unit[Vitest unit + domain]
  unit --> integ[Integration: DB fixtures, IPC, fake monitor]
  integ --> content[Scout content validator]
  content --> build[electron-vite build<br/>main, preload, renderer]
  build --> dotnet[dotnet publish WindowsMonitor<br/>win-x64, self-contained, single-file]
  dotnet --> ext[Extension build + zip]
  ext --> pack[electron-builder NSIS<br/>asar, fuses, resources/monitor]
  pack --> sign[Code signing<br/>app, monitor, installer]
  sign --> e2e[Playwright Electron e2e<br/>on Windows runner]
  e2e --> rel[Publish: beta / stable channel]
```

### 22.2 Packaging details

- `electron-builder` target `nsis` (per-user, `oneClick: false` optional, `allowToChangeInstallationDirectory`), `asar: true`, `asarUnpack` for `better-sqlite3` native module.
- Native modules rebuilt for the Electron ABI (`electron-builder install-app-deps` / `@electron/rebuild`).
- Architecture: **x64 only** (Section 22.5).
- `extraResources`: `monitor/WindowsMonitor.exe`, extension zip (for side-load instructions), licenses.
- Fuses applied with `@electron/fuses` in `afterPack`.
- Protocol `caughtyouslacking://` registered by the installer (P3).
- Uninstaller: remove app files; keep `%APPDATA%\CaughtYouSlacking` unless the user ticks "Delete my data".

### 22.3 Updates and release (P3.18, can start earlier)

- `electron-updater` with a generic HTTPS feed or GitHub Releases; signature verification; staged rollout (beta → 10% stable → 100%).
- Pre-update backup of the DB; migrations backward-safe for one version so rollback works.
- Code signing: Authenticode (Azure Trusted Signing or an OV/EV certificate) for the app, monitor and installer.
- Extension published to Chrome Web Store and Edge Add-ons; versions compatible across one app version.

### 22.4 Versioning

SemVer for the app; `monitor protocol v`, `bridge protocol v`, `export schema v`, `backup schema v`, `sync protocol v` versioned independently and checked at runtime.

### 22.5 Target architecture: x64 only

The app is built, tested and shipped for **Windows x64** (amd64 / x86_64). Everything in the pipeline must agree on that one architecture.

| Component | x64 setting |
| --- | --- |
| Electron | x64 Electron binary (`--arch=x64`); `process.arch === 'x64'` asserted at startup in dev builds |
| Node / npm on the build machine | x64 Node.js, so native modules compile for x64 |
| better-sqlite3 (native module) | Rebuilt against the Electron ABI for `win32-x64` (`@electron/rebuild --arch x64` or `electron-builder install-app-deps --arch x64`); `asarUnpack` the `.node` file |
| Other native modules (if any, e.g. Windows Hello helper) | x64 build only; CI fails if any `.node` file is not x64 (check the PE header machine type `0x8664`) |
| .NET monitor | `dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:PublishTrimmed=true`; `<PlatformTarget>x64</PlatformTarget>` in the `.csproj` |
| Win32 interop in the monitor | 64-bit structs and pointers (`IntPtr`/`nint`), `GetWindowLongPtr` not `GetWindowLong`, `QueryFullProcessImageNameW` works for both 32-bit and 64-bit target processes |
| electron-builder | `win.target: [{ target: nsis, arch: [x64] }]`; artifact name includes `x64`, e.g. `CaughtYouSlacking-Setup-1.4.0-x64.exe` |
| NSIS installer | Installs into the 64-bit Programs folder; per-user `%LOCALAPPDATA%\Programs\CaughtYouSlacking`; aborts with a clear message on a 32-bit Windows (`${If} ${RunningX64}` check) |
| Auto-update feed | `latest.yml` for the x64 artifact only; updater never offers another architecture |
| CI runners | `windows-latest` (x64) for build, packaging, signing and Electron end-to-end tests |
| Browser extension | Architecture-independent (JavaScript); tested on x64 Chrome and Edge |
| Supabase / web (P3) | Not affected |

```yaml
# electron-builder.yml (relevant part)
win:
  target:
    - target: nsis
      arch: [x64]
  artifactName: "${productName}-Setup-${version}-${arch}.${ext}"
nsis:
  oneClick: false
  perMachine: false
  allowToChangeInstallationDirectory: true
asarUnpack:
  - "**/node_modules/better-sqlite3/**"
extraResources:
  - from: native/WindowsMonitor/bin/Release/net8.0/win-x64/publish/WindowsMonitor.exe
    to: monitor/WindowsMonitor.exe
```

```json
// package.json scripts (relevant part)
{
  "postinstall": "electron-builder install-app-deps --arch x64",
  "build:monitor": "dotnet publish native/WindowsMonitor -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true",
  "dist:win": "npm run build && npm run build:monitor && electron-builder --win --x64"
}
```

**Runtime guard.** On startup, main checks `process.arch === 'x64'` and that `WindowsMonitor.exe` is a 64-bit PE file before spawning it. If either check fails (for example, a wrong build was copied in), the app shows "This build is for 64-bit Windows" and keeps running without the monitor instead of crashing.

**What is not supported:** 32-bit Windows (x86/ia32) and native ARM64 builds. Windows on ARM PCs may be able to run the x64 build under Microsoft's emulation, but that is not tested or promised; the monitor's foreground and idle readings must be verified there before anyone claims support.

---

## 23. Testing architecture

| Level | Tooling | What |
| --- | --- | --- |
| Domain unit | Vitest + FakeClock | State machines, recovery rules, classification, report math, TimeUtil (DST) |
| Service integration | Vitest + temp SQLite | Services with real repositories, events, transactions |
| Migration | Vitest + fixtures per schema version | Upgrade, row counts, idempotency |
| IPC contract | Vitest + mocked `ipcMain` | Validation, error mapping, fuzzing (fast-check) |
| Monitor | .NET xUnit + fake stdout in Node | Parser, protocol, watchdog |
| Bridge | Supertest-style HTTP tests | Pairing, origin, token, limits |
| Content | Build script | Scout catalogue validation |
| Accessibility | axe-core in Playwright | Every route |
| End-to-end | Playwright `_electron` on a Windows CI runner | P0/P1/P2 journeys, restart mid-session |
| Performance | Fixture generator + timing assertions | Budgets in Section 19 |
| P3 database | pgTAP + Supabase CLI | RLS for every policy, cross-tenant tests |
| P3 sync | Multi-client simulation | Convergence, offline, duplicate, out-of-order |
| Manual | Checklists in `docs/qa/` | Sleep/resume, multi-display, DPI, real browsers |

Test doubles live in `tests/fakes/`: `FakeClock`, `FakeMonitorProcess`, `FakeNotifier`, `FakeLauncher`, `FakeSecretStore`, `FakeCalendarAdapter`, `FakeSupabase` (P3).

---

## 24. Repository layout

```text
caught-you-slacking/
├── src/
│   ├── main/
│   │   ├── index.ts                     # entry: lock, app events, bootstrap
│   │   ├── bootstrap/
│   │   │   ├── container.ts             # composition root
│   │   │   ├── lifecycle.ts             # startup/shutdown/suspend/resume
│   │   │   └── paths.ts                 # userData, db, backups, logs, monitor
│   │   ├── windows/
│   │   │   ├── mainWindow.ts
│   │   │   ├── scoutWindow.ts
│   │   │   ├── captureWindow.ts
│   │   │   └── security.ts              # webPreferences, CSP, navigation guards
│   │   ├── os/
│   │   │   ├── tray.ts
│   │   │   ├── shortcuts.ts
│   │   │   ├── power.ts
│   │   │   ├── protocol.ts              # app:// and caughtyouslacking:// (P3)
│   │   │   └── taskbar.ts
│   │   ├── ipc/
│   │   │   ├── defineHandler.ts
│   │   │   ├── errors.ts
│   │   │   └── handlers/{profile,tasks,missions,workspaces,focus,tracking,...}.ts
│   │   ├── domain/                      # pure TS
│   │   │   ├── machines/{focus,break,routine,recovery}.ts
│   │   │   ├── rules/{classification,recovery,insights}.ts
│   │   │   ├── time/timeUtil.ts
│   │   │   └── reports/math.ts
│   │   ├── services/                    # application layer, one folder per module
│   │   │   ├── profile/  tasks/  missions/  workspaces/  routines/  focus/
│   │   │   ├── activity/ recovery/ scout/ checkins/ reports/ onboarding/
│   │   │   ├── notifications/ search/ journal/ rituals/ basecamp/ review/
│   │   │   ├── insights/ automation/ browser/ calendar/ protection/
│   │   │   ├── backup/ customize/ diagnostics/ privacy/ i18n/
│   │   ├── infra/
│   │   │   ├── db/{connection.ts, schema/*.ts, migrations/, repositories/}
│   │   │   ├── events/bus.ts
│   │   │   ├── scheduler/scheduler.ts
│   │   │   ├── monitor/MonitorProcess.ts
│   │   │   ├── bridge/BridgeServer.ts
│   │   │   ├── launcher/Launcher.ts
│   │   │   ├── secrets/SecretStore.ts
│   │   │   ├── clock/Clock.ts
│   │   │   ├── log/logger.ts + redact.ts
│   │   │   └── utility/worker.ts        # utilityProcess jobs
│   │   ├── data/classification.ts       # data tier registry
│   │   ├── flags/featureFlags.ts
│   │   └── cloud/                       # P3 only (Section 18)
│   ├── preload/
│   │   ├── main.ts  scout.ts  capture.ts
│   ├── renderer/
│   │   ├── main/                        # main window app
│   │   │   ├── app/ (router, providers, layout)
│   │   │   ├── features/{dashboard,missions,tasks,focus,workspaces,reports,scout,
│   │   │   │            journal,basecamp,review,insights,settings,privacy,
│   │   │   │            account,spaces,rooms,sharing,sync}/
│   │   │   ├── components/ (design system)
│   │   │   ├── hooks/ (useIpcQuery, useStream)
│   │   │   └── i18n/
│   │   ├── scout/                       # floating window app
│   │   └── capture/
│   └── shared/
│       ├── contracts/                   # Zod schemas + DTO types (IPC, events, export, sync)
│       ├── constants/
│       └── types/
├── native/
│   └── WindowsMonitor/                  # .NET 8 project + tests
├── extension/                           # MV3 (Chrome + Edge)
│   ├── src/{background.ts, popup/, blockpage/}
│   └── manifest.json
├── content/
│   └── scout/*.json                     # dialogue catalogue
├── supabase/                            # P3: migrations, functions, tests, seed
├── apps/web/                            # P3 R3 web companion
├── tests/
│   ├── fakes/  fixtures/db/  e2e/  perf/
├── scripts/                             # gen-fixture, content-check, release
├── docs/
│   ├── ARCHITECTURE.md (this file)  DATABASE.md  PRIVACY.md  PERFORMANCE.md
│   ├── adr/  phases/  security/  qa/
├── electron.vite.config.ts
├── electron-builder.yml
└── package.json
```

If your current repository differs, do **not** move everything at once. Adopt this layout module by module when you touch a module (the "strangler" approach), and record the decision in an ADR.

---

## 25. Architecture rules and ADR index

### 25.1 Rules (checked in code review and CI)

1. No Node/Electron imports in `src/renderer/**` or `src/main/domain/**`.
2. No `ipcRenderer` exposed directly; no generic invoke.
3. Every IPC handler uses `defineHandler` with Zod input and output.
4. Only the owner service writes its tables.
5. One scheduler, one timer engine, one notification service, one monitor process.
6. All instants stored as UTC ms; local dates only through `TimeUtil`.
7. Every new column has a data-tier classification.
8. No `shell: true`, no `exec` with strings, no `eval`, no `dangerouslySetInnerHTML`.
9. No network access outside `infra/calendar`, `infra/updater` and `cloud/**`.
10. Core modules never import `cloud/**`.
11. Migrations are additive and tested against fixtures.
12. User-visible text goes through i18n keys (from P2.10).

### 25.2 ADR index (create in `docs/adr/`)

| ADR | Decision |
| --- | --- |
| ADR-L01 | Main process owns logic and data; renderer is a view |
| ADR-L02 | SQLite + better-sqlite3 + Drizzle, single connection, WAL |
| ADR-L03 | Separate .NET monitor process, JSON-lines protocol v1 |
| ADR-L04 | Loopback bridge for the browser extension with pairing token |
| ADR-L05 | In-process domain event bus, publish after commit |
| ADR-L06 | Single durable scheduler; automations run only while the app runs |
| ADR-L07 | UUIDv7 stable ids alongside integer PKs |
| ADR-L08 | Data tiers and classification registry |
| ADR-L09 | Per-user NSIS installer, data kept on uninstall by default |
| ADR-L10 | Utility process for heavy reports/exports |
| ADR-001…009 | P3 decisions (account policy, Supabase, data tiers, Spaces, sync engine, conflicts, encryption, realtime, minors) — see the P3 Master Plan |

---

## 26. Phase mapping

| Architecture element | P0 | P1 | P2 | P3 |
| --- | --- | --- | --- | --- |
| Process/window model, security baseline | Build | — | Harden (fuses, threat model) | Deep links |
| Layering, composition root, event bus | Build (minimum) | Extend | Formalize (P2.11) | Cloud subscribes |
| SQLite, migrations, backups | Build + fixtures | Journal/FTS | Staged restore, retention | Sync tables |
| Timer engine, scheduler | Timer | Rituals on scheduler | Durable jobs, triggers | Leases |
| Monitor + activity pipeline | Build | — | Perf | Never synced |
| Notification service | Build (P0.13) | Rituals | Automation | Cloud notifications |
| Scout engine | Deterministic | Content system, relationship | i18n | Social line sets |
| Browser bridge, calendar | — | — | Build | — |
| Diagnostics, perf budgets | Minimal | — | Full (P2.8) | Crash reports |
| Cloud module | — | — | Empty folder + hooks | Build |
| Signing, auto-update | Unsigned dev builds | — | Signed recommended | Required (P3.18) |

---

## 27. Open questions

1. **Current code vs this layout:** confirm with the Prompt 00 audit; decide module-by-module migration.
2. **Monitor sampling:** keep 1 Hz polling or switch to `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)` with idle polling at a lower rate (less CPU, more precise)? Recommended: event hook + 5 s idle poll, measured first.
3. **Windows Hello for app lock:** native helper vs community module — needs a short spike.
4. **Other architectures:** out of scope. The product ships x64 only (Section 22.5). Revisit native ARM64 only if real users ask for it; it would need ARM64 builds of Electron, better-sqlite3 and the .NET monitor plus a separate test matrix.
5. **Microsoft Store (MSIX) distribution:** possible later; affects auto-update and protocol registration.
6. **Code-signing route:** Azure Trusted Signing vs OV/EV certificate (cost and SmartScreen reputation).
7. **Calendar redirect:** loopback HTTP vs custom protocol for P2 OAuth — pick one and reuse it for P3.

---

### Related documents

- `CaughtYouSlacking_P3_Master_Plan.md` — P3 product, schema, sync and auth details.
- `prompts/` — Antigravity Prompt Pack v2 (P0–P3), which implements this architecture step by step.
