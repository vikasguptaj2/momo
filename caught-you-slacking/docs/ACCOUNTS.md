# Desktop account setup

## Before building

1. Use the Supabase project that owns this desktop deployment. Configure [email and password authentication](https://supabase.com/docs/guides/auth/passwords), require email confirmation and set the site URL to a trusted confirmation landing page. Users confirm in their browser, then return to Scout and sign in.
2. In the desktop project's ignored `.env`, set `MAIN_VITE_SUPABASE_URL` to the hosted project origin and `MAIN_VITE_SUPABASE_PUBLISHABLE_KEY` to its `sb_publishable_` key. The main build embeds these two **public** values. Keep elevated keys and Cloudinary signing credentials in the backend.
3. Build with `npm run build` after changing either value. A build with missing configuration shows setup instructions to a new user. It still opens an existing device profile. A project with email autoconfirm enabled cannot be used to register or sign in.
4. Deploy the account-owned sync schema and media function separately before enabling those services. Registration needs only Supabase Auth.

## Storage and security

- A clean installation exposes only the account IPC handler. The work database, browser bridge, activity monitor, Scout window and schedulers start after the gate opens.
- The Electron main process calls [Supabase Auth](https://github.com/supabase/auth/blob/master/openapi.yaml) directly. It checks the verified email and user ID with the authenticated user endpoint. Passwords are sent for sign-up and sign-in and never persisted by the app. Tokens are excluded from the renderer API and SQLite backups.
- The desktop session cache uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) under the Windows user. A previously verified session opens offline. Network failure retains the local replica. A rejected refresh locks access. Signing out invalidates the local cache before requesting revocation of the current server session. Remote revocation is best effort when disconnected.
- Each hosted project and user ID pair has its own browser storage partition, SQLite database, automatic backup folder and restore staging area. A profile change restarts the process. A restore requires the matching account binding. The original device database remains separate, with no automatic upload or ownership transfer.
- Anyone with access to an unlocked Windows profile can use the active session and inspect local SQLite files. Use separate Windows logins for separate people. On shared computers, sign out before leaving and protect the disk and any exported files.

## Verification

Run `npm test -- src/main/accounts.test.ts src/main/database/account_storage.test.ts src/main/database/storage.test.ts` with the Node build of better-sqlite3. Tests simulate the Auth HTTP interface and OS protection and exercise real SQLite databases in temporary directories.

After an Electron build, run `node scripts/smoke-account.cjs --capture`. It launches the built app in fresh temporary profiles to check the locked state, a migrated device profile, and companion isolation. Omit `--capture` to skip saving PNG previews.

Release testing requires a configured staging project. Use two confirmed test users, disconnect the network, restart, edit a task and then reconnect. Check that signing out returns to the account screen and the other user sees only their own data. Also check rejected verification, revoked refresh tokens, restore from a matching backup and denial of another profile’s backup.
