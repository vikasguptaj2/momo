# A first session with Scout

![Today in a test profile](previews/Today.png)

## Run on Windows

Use the `caught-you-slacking` directory under the Git root. Install Node 22.12 or later, npm 10 or later, .NET Framework 4.8 with English speech components and the .NET 10 SDK. Use `npm ci` for a clean dependency install. Run `npm run native:publish` to build the activity helper. The regular development and production build commands compile Scout’s speech helper.

Follow [account setup](ACCOUNTS.md) for the two public values in this directory’s `.env`. Run `npm run dev` to develop or `npm run build` followed by `npm run preview` to run the compiled app. Restart development or rebuild after changing public values.

A fresh profile needs email confirmation and sign-in. The app can reopen a previously verified profile offline. An earlier device profile stays on this computer with its existing work. Switching profiles restarts the app. Signing in does not copy old device records to the new account.

[Personal cloud deployment](PERSONAL_CLOUD.md) explains the SQL migration, sync scope and deployment of the avatar function. The separate `supabase/functions/.env` is for local function tooling. Set those values in the hosted function’s secret store when deploying it. Keep all private keys out of the desktop build.

## Try the work loop

Setup takes one screen. Choose a name, a first task and an optional starter workspace. **Preferences and privacy** lets you set a goal, quick focus time and communication style. Skipping setup keeps tracking off. Choosing a workspace takes you to its settings for review.

![First session and privacy choices](previews/Setup.png)

1. In **Today**, type “Add a task called Sketch the first draft”. Ask “What should I work on?” to hear why Scout suggests a particular task.
2. Say or type “Start my study workspace”. Select a project, focus length and optional resources. The app can also run just the timer.
3. Choose **Review launch**. Check each target and confirm. Changing the configuration requires a fresh review. Resources that already opened stay open if you cancel during launch.
4. Tell Scout “I’m distracted” or “Take a break”. Try “Next step: Check the index” before switching context. “Resume work” returns to the paused session. “Continue yesterday’s work” can retrieve the last workspace when there is no active session. Review the resources before reopening them.
5. Finish the timer and ask “How did I perform today?” for focus minutes and completed priorities.

![Workspace review with a timer only](previews/Review.png)

## Voice and privacy

![The floating Scout window](previews/Scout.png)

Ask “How long should I focus?” to compare your usual focus time with a suggestion based on completed sessions. The duration rule needs at least eight completed sessions and a difference of at least ten minutes from your default. Hiding the insight or disabling adaptation suppresses the suggestion. Asking leaves the setting unchanged.

Open **Desktop Scout** with Alt+C. Click Scout to chat or drag the grip to reposition the character. **Scout → Chat & voice** lists installed English recognition locales separately from the microphone and reply voice. Select Indian English (en-IN) if installed. If no compatible recognizer is installed, typing still works.

Try “Add a task” first. Place the caret after the suggested command or select text to replace. Tap the microphone or hold Alt+M in the focused chat. Wait for the recording indicator before speaking. Release M or tap stop. Recording ends automatically after 20 seconds. Escape cancels input or stops speech. Check the result and use **Undo dictation** to return to the prior text. Long drafts stay editable. Shorten them to 500 characters or fewer and explicitly press Send or Enter. **Perk up** and the 4 key trigger a gesture only.

“Focus for twenty minutes” and “Remind me in ten minutes to check my notes” work as commands. Number words in task names and notes stay intact. The two study-workspace aliases “Study workspace shuru karo” and “स्टडी वर्कस्पेस शुरू करो” follow the same review path as the English command. These are text-command examples. Windows English recognition has no guarantee of transcribing other languages correctly.

Speech uses installed Windows English recognition and synthesis. Audio is processed locally in memory. The current conversation uses authored commands and context. It has no hosted language model. “Remember that I prefer quiet mornings” asks for approval before saving. Review, edit or remove entries in **Scout → Journal & preferences**. Only approved, mentionable entries can be recalled through chat.

Automatic backups for signed-in accounts are encrypted and tied to the Windows profile and account. The active SQLite file, older device backups and explicit SQLite exports can contain readable personal records. Protect exported files. Work imports require a preview and a verified safety backup. They cannot install launch rules or grant Scout memory permissions.

## Validation and release

Run these commands from the application directory.

```powershell
npm run typecheck
npm test -- --maxWorkers=1
npm run build
powershell.exe -NoProfile -NonInteractive -File scripts/check-voice.ps1
node scripts/smoke-account.cjs --capture
node scripts/measure-startup-v2.mjs --hold-ms=60000
```

The smoke test uses three temporary offline profiles and a timer-only workspace. It checks the account gate, an older database, an unfinished setup draft and the transition from a workspace into focus and back. The performance probe runs the core application with a disposable database, without the floating window, tray and browser bridge. Its results do not measure the complete companion or speech workload.

See the [offline speech checks](OFFLINE_SPEECH.md) for the current behavior, test coverage and outstanding hardware measurements.

### Earlier Windows baseline from December 17, 2026

The production build and all three Electron scenarios passed on Windows x64. The full suite passed 737 tests across 56 files before the final setup screen change. The subsequent focused run passed 54 tests covering onboarding, Scout, imports and query performance. Windows recognition was checked with synthesized speech. No live microphone input or hosted user data was used.

Three runs of the final core build used an Intel Core i3-1115G4 with 7.75 GB of memory. Each temporary database produced a first launch and a second launch. The disposable profile shows setup because it has no completed onboarding record. This does not time a hosted sign-in or an established user's day view.

| Measurement | Result | Proposed target |
|---|---|---|
| First launch | 1.31–3.01 s, median 2.89 s | Under 2.5 s |
| Second launch | 1.52–4.71 s, median 1.62 s | Under 2 s |
| App working set at interactivity | 407–462 MB | Under 250 MB |
| Sampled idle CPU | 0.57% in one 45-second sampling window | Under 1% |
| Slowest analytics query | 11.3 ms over 15 queries with 29,200 activity samples | Under 50 ms |

Startup time varied considerably across runs. Memory remains above target. Repeat on target hardware with an initialized account, the desktop character and real integrations enabled before treating these as release measurements.

Before shipping, verify hosted email delivery, two users on multiple devices, session revocation, Cloudinary media operations, live microphone behavior and real app launch and restore on target hardware. Check the installer signature and update path independently. Shared rooms, partner accounts and general-purpose AI conversation remain future work.
