# Build Validation & Testing Guide

This document records the verification procedures, automated test suites, and manual acceptance tests for CaughtYouSlacking.

## 1. Automated Verification Commands

All automated quality checks can be executed from the application root (`caught-you-slacking`):

### 1. TypeScript Static Typecheck
```powershell
npm run typecheck
```
- **Configuration**: Uses `tsconfig.json` with `strict: true` and `noUncheckedIndexedAccess: true`.
- **Scope**: Validates all main process services, preload bridge API types, shared types, and React renderer components.

### 2. Unit & Integration Test Suites
```powershell
npm test
```
- **Test Runner**: Vitest (`v3.2.7`) with in-memory SQLite instances for rapid, isolated execution.
- **Coverage**:
  - `src/main/database/storage.test.ts`: Clean database initialization, versioned migrations (`schema_migrations`), snapshot upgrade data preservation, and PRAGMA integrity validation.
  - `src/main/services/readiness.test.ts`: Non-blocking system readiness checks, OS compatibility evaluation, and zero-leak privacy guarantees in sanitized diagnostic markdown reports.
  - `src/main/services/monitor.test.ts`: Stream parsing, bounded memory buffer (<64KB overflow reset), Zod schema validation, malformed line resilience, and stop disposal.
  - `src/main/ipc_validation.test.ts`: Strict Zod schema enforcement across task inputs, profiles, focus timers, breaks, and workspace configs.
  - `src/main/services/breaks.test.ts`: Timed break lifecycle, focus pause linking, and duration bounds.
  - `src/main/services/activity.test.ts`: Segment aggregation, process switch attribution, idle threshold detection.
  - `src/main/services/p2.test.ts`: Local productivity automations, domain normalizations, and website protection rules.
  - `src/main/services/profile_schedule.test.ts`: P0.1 profile CRUD, persistence across restarts, schedule validation, timezone/DST handling, overnight quiet-hour boundaries, and companion/notification preference gating.

### 3. P2-Specific Test Suite
```powershell
npm run test:p2
```
- Runs tests specific to P2 extensions, local loopback bridge, and calendar block mock flows.

### 4. Production Application Build
```powershell
npm run build
```
- Compiles the React frontend using Vite (`vite build`).
- Transpiles main, preload, and shared code using TypeScript compiler (`tsc -p tsconfig.node.json`).
- Outputs distribution-ready bundles to `dist/`.

### 5. Windows Native Helper Publish
```powershell
dotnet publish native/WindowsMonitor.csproj -c Release -r win-x64 --self-contained false -o resources/windows-monitor
```
- Compiles the .NET 10 Win32 foreground window and idle tracker.
- Generates `WindowsMonitor.exe` in `resources/windows-monitor`.

---

## 2. Acceptance Criteria Verification Checklist (P0.0)

| Requirement | Verification Status | Implementation Mechanism |
|---|---|---|
| **Clean install privacy defaults** | Verified | Default `trackingEnabled: false`, `captureWindowTitles: false` in `schema.ts` and `Storage` migration v1. |
| **Single instance lifecycle lock** | Verified | `app.requestSingleInstanceLock()` prevents multiple processes, focuses existing window on second launch. |
| **Safe restart recovery for focus/breaks** | Verified | `FocusService.recoverInterruptedSession()` & `BreakService.recoverInterruptedBreak()` restore state as `paused` and cap offline time to <= 15s. |
| **Renderer process crash recovery** | Verified | `webContents.on('render-process-gone')` alerts user and reloads interface safely. |
| **Sleep / resume lifecycle** | Verified | `powerMonitor.on('suspend')` pauses tracking and flushes current activity segment to prevent false time accumulation. |
| **Bounded native monitor stream** | Verified | Line buffer resets if > 64KB without newline. Zod schema bounds process name (<=260 chars), title (<=2048 chars), and idle seconds. |
| **Restrictive BrowserWindow security** | Verified | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP via `onHeadersReceived`, window-open navigation denied. |
| **Privileged IPC schema validation** | Verified | All IPC handlers reject unexpected channels, invalid types, oversized values, or unvalidated file paths. |
| **Versioned SQLite migrations** | Verified | Managed through `schema_migrations`, transactional upgrades, zero data loss verified with unit tests. |
| **Sanitized non-blocking readiness** | Verified | `ReadinessService` inspects OS, database, monitor, and outputs a zero-leak markdown report with no personal data. |
