# Build validation report

Validation performed for this source bundle:

- TypeScript/TSX syntax transpilation with the globally available TypeScript compiler: 36 source files, zero syntax diagnostics.
- Browser extension JavaScript: both `.js` files passed `node --check`.
- Browser extension manifest: JSON parse passed.
- P2 SQL schema: executed successfully against an in-memory SQLite database; all 13 P2 tables were created, `scheduled_at` was present, and a one-time automation row was inserted and read back successfully.
- P2 service unit tests are included in `src/main/services/p2.test.ts`.

Not completed in this environment:

- Full semantic TypeScript typecheck (`npm run typecheck`). The command was attempted and stopped with `TS2688: Cannot find type definition file for 'node'` because dependencies were not installed in the working environment.
- Vitest suite (`npm test` / `npm run test:p2`).
- Electron renderer/main build (`npm run build`).
- Native .NET monitor publish.
- Google and Microsoft OAuth round-trip against real developer registrations.
- Chrome and Edge end-user extension installation and dynamic-rule verification.
- Windows x64 NSIS installer build and clean-machine upgrade/restore tests.

Dependency installation did not complete before the environment command timeout. The archive therefore contains source code and setup instructions, not a tested or prebuilt Windows installer. On a Windows 10/11 x64 development machine with Node.js 22.12+ and npm 10+, run:

```powershell
npm install
npm run typecheck
npm test
npm run test:p2
npm run build
npm run dist:win
```

`dist:win` also requires the .NET SDK version specified by `native/README.md` to publish the existing Windows activity monitor. Treat successful typechecking, tests, build, native publishing, OAuth provider testing, and extension verification as release gates.
