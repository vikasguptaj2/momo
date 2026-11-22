# P2 implementation status — build handoff

This document describes the P2 functionality included in this source tree. It is deliberately explicit about the boundary between implemented code and requirements that remain outstanding. The source is not yet a fully feature-complete implementation of every item in P2.18–P2.24, and the P1 completion items in the original specification are not included in this change set.

## Preservation guarantees

- Existing P0/P1 source files, screens, services, and SQLite tables are retained.
- P2 tables use the `p2_` prefix and are initialized with `CREATE TABLE IF NOT EXISTS`; the existing database is not reset.
- The existing workspace launcher and routine service remain the source of truth. P2 adds application-group entries and scheduled automation around them.
- No application is forcibly terminated. Application protection rules only create non-destructive warnings.
- Browser collection is opt-in and records host/domain plus elapsed active time, not full URLs, page content, form contents, screenshots, keystrokes, or clipboard data.
- Calendar OAuth tokens are encrypted with Electron `safeStorage` before being written to SQLite. Tokens and the pairing token are intentionally omitted from JSON data exports.


## Scope and preservation statement

This package preserves the source files and existing P0/P1 functionality from the supplied project and adds a partial P2 implementation foundation. It does **not** claim that every P1 or P2 requirement in the product brief is complete. The remaining P1 completion work and P2 gaps below are intentional release blockers, not silently omitted features. No existing P0/P1 feature was intentionally removed.

P1 was not reimplemented in this package; its current source is retained. Refer to the original P1 implementation documentation and the previous missing-feature inventory for unfinished P1 items (relationship progression/history, complete journal editing/search/review, scheduled ritual management, interactive animation/audio, adventure/reward unlock progression, full weekly reflection/planning, and globally applied accessibility).

## Implemented P2 capabilities

### P2.18 — Routine / schedule automation

- Create, edit, duplicate, enable/disable, delete, and list one-time, daily, weekday, selected-weekday, and interval schedules. One-time schedules include a local date/time picker.
- Supported actions: notification, focus session, and existing workspace launch.
- Non-notification actions require an explicit permission checkbox and are checked again when executed.
- Due schedules are claimed in a SQLite transaction to avoid duplicate execution across overlapping timer ticks.
- Execution history stores running/completed/failed states and result/error details.
- The scheduler polls while the desktop app process is alive (including its Windows tray mode).

Not implemented: conditional-expression builder, task/workspace/focus event triggers, routine-step orchestration, pause/resume of a running workflow, configurable retries/backoff, and a separate background service that runs after the user explicitly quits the app.

### P2.19 — Workspace application groups

- Attach multiple additional `.exe` applications to existing workspace presets.
- Configure label, arguments, working directory, and launch order.
- Browse for an executable using the native file picker.
- Launch the additional applications in sequence with `shell: false` and record per-app success/failure results.
- Existing primary IDE/terminal/documentation launch flow is preserved.

Not implemented: dependency graphs, full live OS window-state snapshot/restore, workspace state import/export, custom template marketplace, and richer execution analytics.

### P2.20 — Browser awareness

- A Chrome/Edge Manifest V3 extension is included under `browser-extension/`.
- Pairing is user initiated with a local token shown in the desktop P2 Browser tab.
- The extension tracks active-tab domains and elapsed time and posts them to a loopback-only desktop HTTP bridge.
- Domain classifications support productive/distracting/neutral categories and optional workspace scope.
- Website rules can be used to block domains while an enabled website-protection profile is active.
- Temporary website exceptions expire automatically.
- Dynamic rules fail open and are cleared if the desktop bridge is unavailable.

Not implemented: full-page or URL tracking (intentionally excluded), offline event queue/replay, per-browser independent profiles, and public Chrome Web Store / Edge Add-ons publishing.

### P2.21 — Calendar integrations

- Google Calendar and Microsoft Outlook/Graph OAuth authorization-code flow with PKCE.
- Loopback callback listener on port `47831`.
- Google redirect: `http://127.0.0.1:47831/oauth/google`.
- Microsoft redirect: `http://localhost:47831/oauth/microsoft`.
- Encrypted token persistence, token refresh, connect/disconnect, manual and periodic synchronization, cached upcoming events, and user-initiated focus-block creation.
- The app attempts sync at startup and every 15 minutes while running.

Not implemented: task-to-calendar two-way synchronization, task import, calendar-driven reminders, free/busy suggestions, automatic focus-block placement, complete pagination/delta synchronization, and multi-calendar selection UI. Live OAuth cannot work until the user registers provider application IDs and enables the required APIs/permissions.

### P2.22 — Focus protection

- Protection profiles can be created, enabled/disabled, and deleted.
- Website rules are enforced by the paired extension using Chrome/Edge declarative network request rules.
- Temporary allowed-domain exceptions override block rules until expiry.
- Application protection rules create a distraction warning during focus sessions.
- Strict process termination is intentionally not implemented.

Not implemented: application process prevention/termination, scheduled protection periods, profile activation automation, automatic expiry of full profiles, detailed override history, and strict-mode emergency override workflows.

### P2.23 — Analytics and export

- Date-range analytics for focus, breaks, tasks, task time, projects, applications, websites, workspaces, and automation execution.
- CSV analytics export and PDF report export.
- SQLite online backup through better-sqlite3's backup API.
- Restore workflow validates SQLite integrity and minimum app tables, stages the restore for next launch, and preserves the previous DB as a pre-restore backup.
- The existing JSON export now includes non-secret P2 domain, activity, automation, workspace, protection, calendar-event, and customization records.

Not implemented: comprehensive chart library/dashboard, daily/weekly/monthly comparisons, estimate-accuracy ratios and forecast models, automated retention policy, backup scheduling/history UI, and JSON/CSV import with conflict resolution. Encrypted OAuth credentials and browser pairing secrets are excluded from JSON exports by design.

### P2.24 — Customization

- Save, load, apply, and delete named personalization profiles.
- Supported themes: midnight, warm, forest, lavender.
- Profiles control Scout size/visibility, reduced motion, sound preference, focus duration, and break duration.
- Active profiles are applied on startup and when selected.

Not implemented: full companion drag-position and multi-monitor persistence, complete character/accessory editor, independently configurable animation/sound libraries, per-event notification matrix, profile import/export, and global design-system replacement for every existing P0/P1 component.

## Installation and first run

Requirements:

- Windows 10/11 x64 for the existing native monitor and `.exe` workspace launcher.
- Node.js 22.12+ and npm 10+.
- .NET SDK required by the existing `native/WindowsMonitor.csproj` publishing step (see `native/README.md`).

```powershell
npm install
npm run dev
```

Build checks:

```powershell
npm run typecheck
npm test
npm run test:p2
npm run build
```

Windows installer:

```powershell
npm run dist:win
```

`dist:win` publishes the native monitor, builds Electron, then invokes electron-builder for the NSIS installer. The browser extension is bundled into the packaged app's resources as `browser-extension/` for separate installation into Chrome/Edge.

## Browser extension setup

1. Start CaughtYouSlacking and open **Advanced productivity → Browser awareness**.
2. Copy the pairing token shown in the app.
3. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
4. Enable Developer mode and choose **Load unpacked**.
5. Select this repository's `browser-extension` directory. In a packaged install, use the `resources/browser-extension` directory beneath the application install resources.
6. Open the extension popup, paste the pairing token, and explicitly enable tracking.
7. Use the website rules and protection profile screens in the desktop app to classify and, when desired, block domains.

The extension requests broad host access because it must read the active tab's hostname. Tracking starts disabled. Only domain-level metadata and duration are sent to the desktop app. If the app bridge cannot be reached, extension-added block rules are removed (fail-open behaviour).

## Calendar provider setup

### Google Calendar

- Create an OAuth client with application type **Desktop app**.
- Enable Google Calendar API for the Google Cloud project.
- Paste the OAuth client ID into the Google Calendar section in the P2 screen.
- Register/use the exact redirect URI shown in the UI: `http://127.0.0.1:47831/oauth/google`.
- The implementation uses the system browser and loopback IP redirect flow for a desktop app.

### Microsoft Outlook

- Register an application in Microsoft Entra ID.
- Add the **Mobile and desktop applications** platform and enable public-client flows.
- Configure the system-browser localhost redirect: `http://localhost:47831/oauth/microsoft` (Microsoft's desktop guidance describes `http://localhost` for system-browser clients).
- Ensure the app registration permits the delegated `User.Read`, `Calendars.ReadWrite`, and `offline_access` scopes.
- Paste the application/client ID and tenant into the P2 screen.

Provider setup details can change. Consult the current provider documentation before registering a production application:

- Google desktop OAuth: https://developers.google.com/identity/protocols/oauth2/native-app
- Microsoft desktop app registration: https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-registration

## Runtime notes and known integration limits

- The automation scheduler is in-process. Keep the application running (window may be hidden to the Windows tray) for schedules to execute. Choosing **Quit** stops it.
- The local integration bridge listens on `127.0.0.1:47831`. If the port is already occupied, browser pairing and OAuth callbacks will be unavailable until the conflict is resolved.
- The calendar OAuth flows, refresh and provider APIs require real provider credentials and live network access. They have not been validated against customer-owned Google/Microsoft applications in this environment.
- Workspace application groups currently launch Windows `.exe` files only.
- Browser blocking requires the extension to be installed, paired, and enabled.
- App warnings depend on existing foreground application tracking being enabled.
- No P2 code introduces a cloud backend or uploads local productivity data to a CaughtYouSlacking server.

## Validation status

See `BUILD_VALIDATION.md` in the project root. The P2 schema was exercised against Python's SQLite engine, TypeScript files were syntax-transpiled, JavaScript extension files passed `node --check`, and the extension manifest parsed. Full dependency-backed type checking, Vitest, Electron build, native publishing, OAuth provider testing, and Windows installer validation require a dependency-installed Windows environment and remain release gates.
