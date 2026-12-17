# Offline dictation on Windows

Scout uses the English recognizers that Windows exposes to System.Speech. It checks the selected recognizer before opening the microphone. The selector shows the locale and engine name. Choose en-IN when Windows lists it. If Windows has no compatible provider, the chat remains usable with the keyboard. The app installs no speech model and has no cloud transcription fallback.

## How to use it

In Today, Chat & voice or floating Scout, put the caret in the draft or select text to replace. Tap the mic or hold Alt+M in the focused window. Wait for **Listening** before speaking. Tap stop or release M. Escape cancels recording or transcription. A short press that ends before the mic is ready leaves the draft alone.

The result is editable. **Undo dictation** restores the previous draft. Text over the 500-character limit stays in the field until you shorten it. Send or Enter submits the message. Memory and workspace launch each have a separate approval step. If floating Scout asks to open a workspace while the main window is dictating, finish dictation first, then resend the workspace request.

## Resource and privacy boundaries

- Only one window can reserve the mic. The main process checks the sender, frame, unlocked profile and operation ID. Discovery and reply playback run separately. A microphone reservation stops playback. Spoken replies start disabled.
- Capture loads the packaged AudioWorklet on demand. It accumulates up to 320,000 mono samples at 16 kHz and transfers one PCM16 buffer of at most 640,000 bytes. No capture callback runs on the UI thread for every audio block.
- The app passes PCM to the fixed Windows helper over a pipe. It collects ordered phrases through end-of-stream. A native timeout and a parent process timeout bound hung jobs. Audio and unsent text stay out of the sync queue. See [privacy and local recovery](PRIVACY.md).
- Only installed engine and voice lists are cached for up to a minute. No dictation worker waits in the background. The separate fullscreen presence check does not open the mic.

## Repeatable checks

Follow [Windows setup and validation](SCOUT_DESKTOP.md#validation-and-release). Run these after building from the active app directory.

```powershell
powershell.exe -NoProfile -NonInteractive -File scripts/check-voice.ps1 -Runs 5
node scripts/smoke-account.cjs
node scripts/measure-startup-v2.mjs --hold-ms=60000
```

The native check uses in-memory speech synthesis, a 1.5-second pause and a second clip padded to 20 seconds with seven seconds of initial silence. It checks **task** and **chapter** in order. If Windows lacks matching components, the script reports a skip. Each timing includes a new helper process, pipe transfer, recognition and exit. The p95 uses nearest rank. Five runs give a small sample whose p95 is the slowest observation.

The Electron smoke test uses temporary offline profiles, Chromium synthetic audio and controlled helper replies. It exercises both windows, the packaged worklet, microphone permission requests, busy handling, Escape, blur, selection, overflow, undo and explicit submission. The en-IN option and mixed-script transcript in this fixture are synthetic. The native and UI checks exercise different portions of the path.

## Verified on Windows x64, December 18, 2026

TypeScript, the native monitor publish, the Electron production build and the full suite passed. The suite ran 783 tests in 60 files with one worker. All three Electron scenarios passed using offline temporary profiles. The synthetic mic checks confirmed that the main and floating windows cannot acquire each other's reservation, and that sending a workspace request from one window leaves the other's recording intact.

The installed en-US recognizer originally stopped after “Add a task”. With the updated helper the result included “Add a task RE chapter three”. Both phrases survived, but “Read” was still wrong. Timings on the i3-1115G4 cover the helper only.

| Synthetic audio | Launches | Median | p95 |
|---|---:|---:|---:|
| 210,880 bytes, two phrases | 5 | 802 ms | 1,223 ms |
| 640,000 bytes, long initial silence and two phrases | 5 | 1,271 ms | 1,474 ms |

The worklet test supplied uneven blocks through the 20-second limit and observed one transferable buffer. The 15-query analytics fixture with 29,200 activity samples peaked at 15 ms. Neither test measures live microphone latency.

A separate local check used Windows key protection, synthetic account records and three Electron processes in sequence. The other account could not open the backup. Restore and rollback both recovered the intended values. The automated failure tests substitute the key vault and exercise real encryption and SQLite. Replication tests delivered a task behind an extended timer to another SQLite replica through a simulated transport.

### Core application probe

Three disposable profiles on the 7.75 GB laptop each launched twice. These timings include process startup and the setup screen. They exclude floating Scout, the tray, the browser bridge, sign-in and speech. The system had limited free physical memory and the runs varied considerably.

| First launch | Repeat launch | Working set at repeat interactivity |
|---:|---:|---:|
| 5.977 s | 4.059 s | 301.4 MB |
| 6.595 s | 1.739 s | 399.7 MB |
| 4.833 s | 17.133 s | 258.9 MB |

First and repeat medians were 5.977 s and 4.059 s. Both medians and every working set exceeded the [proposed targets](SCOUT_DESKTOP.md#earlier-windows-baseline-from-december-17-2026). On the slowest repeat, the window was created 158 ms after the main module loaded and the renderer DOM was ready at 16,294 ms. The delay needs profiling on a controlled machine.

Idle animation now settles on sign-in, setup and the open chat card. The first pair included a 60-second hold with four samples across 45 seconds, averaging 0.62% CPU. An earlier single probe before the idle change measured 1.56%. The different system loads and small sample do not establish a repeatable improvement.

## Hardware acceptance still required

1. Test mic tap, focused Alt+M, a very short utterance, natural pauses and 20 seconds on the laptop mic and a headset. Deny permission, unplug the device, close a window, suspend, sign out and restart during capture and transcription. Check the OS mic indicator and previous draft after each interruption.
2. With consent, compare the same Indian English, Hindi and Hinglish clips in quiet and noisy conditions. Record locale, expected script, word and character errors, missing phrases and manual edits. Score exact command and argument matches separately. Text aliases do not imply Hindi speech support.
3. Measure start to mic-ready and release to editable draft separately for cold and repeated use. Report sample counts, medians and p95. Include CPU and working set across all Electron processes, the character, tray, monitor and speech helpers while idle, capturing, transcribing and after release.
4. Repeat offline in a verified profile. Inspect speech network activity separately from account activity and check for residual audio and transcript files after forced interruption. Exercise the actual Windows device, hosted sync on two physical machines, power-loss recovery and installer updates independently.
