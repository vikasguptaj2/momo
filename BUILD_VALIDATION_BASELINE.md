# P1 source bundle validation

- Archive structure and package JSON: checked.
- TypeScript/TSX transpile syntax across `src`: passed (no syntax diagnostics).
- Existing P0 files retained; P1 added through isolated SQLite tables, IPC handlers, preload methods and a renderer page.
- Runtime `npm run typecheck`, Vitest, Electron build, native module rebuild and Windows NSIS installer: **not run in this environment** because dependencies were not installed successfully and Windows packaging requires the target Windows toolchain.

Run on Windows from `caught-you-slacking`:

```powershell
npm install
npm run typecheck
npm test
npm run build
npm run dist:win
```

The Windows installer should be tested against a copy of an existing P0 user-data database before release. Do not delete `%APPDATA%` application data during this test; P1 tables are created idempotently at startup and should leave existing P0 tables intact.
