# CaughtYouSlacking — P2 implementation package

This package extends the supplied P1 project in place. It preserves the original P0/P1 screens, services, database tables, companion assets, and existing workflows. The original project files are all retained; 11 existing integration files were modified to wire P2 into the existing app, and new P2 service, renderer, test, and browser-extension files were added.

## Implemented in this package

- **P2.18:** local scheduler for one-time, daily, weekday, weekly, and interval automations; notification, focus-session, and workspace actions; explicit permission gate for focus/workspace actions; execution history and duplicate-run claiming.
- **P2.19:** multiple additional `.exe` applications per existing workspace preset; ordered launches; configured arguments and working directory; `shell: false`; per-application launch results.
- **P2.20:** opt-in Chrome/Edge Manifest V3 extension; paired loopback bridge; domain-only activity capture; category and workspace rules; website block rules and temporary domain exceptions.
- **P2.21:** Google Calendar and Microsoft Graph OAuth/PKCE connection flows; encrypted token storage using Electron `safeStorage`; token refresh; cached upcoming events; periodic synchronization; user-initiated focus-block creation.
- **P2.22:** protection profiles; website enforcement through the extension; non-destructive app warnings; temporary website exceptions. No process termination is included.
- **P2.23:** date-range analytics; CSV export; PDF export; SQLite online backup; validated staged restore with pre-restore backup on next app launch.
- **P2.24:** saved personalization profiles for theme, Scout scale/visibility, reduced motion, sound preference, focus duration, and break duration.

## Deliberate boundaries / remaining work

This is an integrated P2 implementation foundation, **not a claim that every requested P1/P2 requirement is complete**. See `caught-you-slacking/docs/P2_IMPLEMENTATION_STATUS.md` for a module-by-module list of implemented and outstanding requirements.

Notable remaining work includes conditional/event-trigger automation, richer retry/pause/resume execution, a separate scheduler that survives an explicit app quit, advanced workspace state restore/import/export, browser offline queue and public store publishing, complete calendar pagination/delta and task synchronization, strict application blocking, wider analytics comparisons and backup management UI, and deeper customization controls. The original P1 source is retained, but P1 completion items identified in the prior audit are not implemented in this package.

## Build and run

Requirements: Windows 10/11 x64 for the existing monitor and `.exe` workspace-launch feature; Node.js 22.12+; npm 10+; .NET SDK for the native monitor publish step.

```powershell
cd caught-you-slacking
npm install
npm run dev
```

Validation:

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

`npm run dist:win` publishes the existing .NET monitor, builds Electron, then packages the NSIS installer. A prebuilt installer is not included in this source package.

## Browser extension setup

1. Start CaughtYouSlacking and open **Advanced productivity → Browser awareness**.
2. Copy the pairing token from that screen.
3. Open `chrome://extensions` or `edge://extensions`, enable Developer mode, and choose **Load unpacked**.
4. Select `caught-you-slacking/browser-extension`.
5. Open the extension popup, paste the token, and enable tracking explicitly.

The extension records domain-level activity only. Tracking is off until enabled. Website blocking works only while the app and paired extension are running; the bridge fails open if it cannot reach the desktop app.

## Calendar setup

Live calendar OAuth requires user-owned provider application registrations:

- Google: configure a Google OAuth desktop client ID and enable the Calendar API. Redirect URI: `http://127.0.0.1:47831/oauth/google`.
- Microsoft: configure a Microsoft Entra application for mobile/desktop public-client flow with delegated `User.Read`, `Calendars.ReadWrite`, and `offline_access` permissions. Redirect URI: `http://localhost:47831/oauth/microsoft`.

Enter the client ID (and Microsoft tenant when needed) in the P2 Calendar screen. No provider secrets or user credentials are included in this package.

## Validation completed in this environment

- All 81 files from the supplied project archive are present in the implementation tree.
- 70 existing source/project files remain byte-for-byte unchanged; 11 original integration files were modified to connect the P2 layer.
- TypeScript/TSX syntax transpilation: 36 files, zero syntax diagnostics.
- Browser extension scripts: `node --check` passed.
- Browser extension manifest: valid JSON and Manifest V3.
- P2 SQL DDL: executed against SQLite successfully; all 13 P2 tables were created.

## Validation not completed

Dependency installation timed out in this environment. Therefore a semantic TypeScript typecheck, Vitest run, Electron application build, native .NET publish, live OAuth round-trip, actual Chrome/Edge enforcement test, and Windows installer build were **not** completed. Complete these checks on a Windows 10/11 development machine before production use.
