# Performance and diagnostics baseline

For the December measurements, verified input timings and desktop workload, see the [Windows performance report](WINDOWS_PERFORMANCE.md). This page preserves the earlier single-run baseline.

**Measured:** 2026-11-22  
**Application:** CaughtYouSlacking 0.3.0, Windows Electron build  
**Host:** Windows x64, 11th Gen Intel Core i3-1115G4, 4 logical CPUs, 7.75 GiB RAM

## Budgets

| Metric | Goal | Latest measurement | Result |
|---|---:|---:|---|
| Existing-profile process launch to interactive | < 2,500 ms | 2,272 ms | Pass, one run; 228 ms margin |
| Fresh-profile first launch to interactive | < 2,500 ms | 3,971 ms | Miss |
| Sampled idle app CPU | < 1% | 0.68% average | Pass, 4 samples over 45 seconds |
| Any query on a one-year analytics fixture | < 50 ms | 39.35 ms max/p95; zero over budget | Pass |
| Main process memory | Document | 129.1 MB RSS | Recorded |
| Whole Electron app working set | Document | 348.2 MB | Recorded |

The startup target is met for an initialized local database in this single measurement. First-run startup exceeds the target, and the steady result is close enough to 2.5 seconds that additional Windows machines and repeat runs are needed before treating it as a reliable budget. The host is documented for context and is not assumed to represent every mid-range PC.

## Measurement method

`scripts/measure-startup-v2.mjs` launches the built Electron application twice using a generated directory under the OS temporary directory. The first launch initializes the isolated SQLite profile; the second launch measures a fresh process against that initialized database. The app reports interactivity after dashboard/settings data loads and two animation frames. The script removes only its generated temporary profile after both app processes exit.

During the probe, the main window stays hidden and the tray, companion window, and loopback browser bridge are disabled. This avoids opening UI or colliding with a live installation. The database, migrations, core services, renderer data load, local schedulers, and application metric sampler still start. The process-to-interactive time includes Electron process startup; the diagnostic snapshot also records main-module-to-interactive and startup phases.

CPU samples come from Electron `app.getAppMetrics()` every 15 seconds. The reported 0.68% is an average over four samples and a 45-second observed span after the UI became interactive. It represents a quiet app with no active focus session, no user input, and no enabled monitor/browser/calendar integration. Backup or sync activity and normal user activity can raise it.

Memory reports main-process Node RSS and Electron's sum of reported process working sets. Electron process working-set totals include browser, renderer, GPU, and helper processes and should not be compared directly with main-process RSS.

The query budget test creates an in-memory synthetic 365-day database with 29,200 activity samples, 730 focus sessions, 730 breaks, 1,825 browser events, and additional synthetic tasks/workspaces/distraction/recovery rows. It resets query counters after seeding, runs the 365-day analytics query, and fails if any measured SQLite statement reaches 50 ms. Only timing aggregates and safe table labels are retained; SQL text and bound values are not recorded.

## Reproduce

Build and measure startup/CPU (this command enforces the steady startup and adequately sampled CPU budgets):

```powershell
npm run perf:measure
```

Run the one-year query, profile, and diagnostics privacy regression tests:

```powershell
npm run test:performance -- --maxWorkers=1
```

To print the exact one-year fixture and query timing snapshot:

```powershell
$env:CYS_PRINT_PERF='1'
npm exec vitest -- run src/main/services/performance_budget.test.ts --reporter=verbose
```

## Diagnostics privacy

The JSON bundle is versioned and previewed before save/copy. It contains versions, coarse statuses, resource metrics, database size/integrity/schema, scheduler booleans, safe table labels, and sanitized error metadata. It excludes database/helper paths, task and journal content, window titles, browser domains, OAuth/session values, and raw error messages. Query metrics never store SQL text or parameters.

## Current follow-up

- Reduce first-run startup below 2.5 seconds and increase steady-state margin.
- Repeat measurements across several clean and initialized runs on at least one more Windows PC.
- Keep a perf check in Windows CI; do not gate generic virtualized runners on the local machine's 2.5-second/1% measurements without a stable benchmark host.
- Recheck the one-year query budget with larger and contended fixtures; current maximum is 39.35 ms.
