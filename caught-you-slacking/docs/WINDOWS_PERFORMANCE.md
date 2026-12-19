# Scout on Windows with 8 GB of RAM

**The median time to edit Today fell from 2.83 to 1.40 seconds on first launch and from 3.18 to 2.39 seconds on repeat.** Repeat startup remains unreliable. One AC repeat took 14.08 seconds, including 13.17 seconds before navigation committed. The application still exceeds the working-set target.

The five completed AC pairs per workload form the primary comparison. The evidence files retain 121 launch records across the primary runs, diagnostics and retries, including six failures. See the [goals](#documented-goals), [desktop workload](#idle-and-desktop-workload), [failures](#failures-and-follow-up-runs) and [verification results](#verification).

## Scope and reproduction

Both the original checkout and GitHub main pointed to [80bd7ac](https://github.com/vikasguptaj2/momo/commit/80bd7acebe36f90d79d05fb556da258958554ad3) before this local pass. Use the inner `caught-you-slacking` project. The older source at the Git root is separate. The test machine ran Windows 10.0.26300 x64 on Balanced, with an Intel Core i3-1115G4 at 3 GHz, four logical CPUs and 7,933 MiB usable RAM. Node was 24.19.0, Electron 45.4.1 and .NET SDK 10.0.405. The primary comparison ran on December 18, 2026. Additional desktop and pressure runs followed on December 19. No forced cache flush, priority adjustment or power-plan change.

Use `npm ci` if dependencies are missing. These checks used the existing installation. Run the Node checks before rebuilding SQLite for Electron. Build once per version and keep production output fixed for its entire series. To compare with the reference, use the profiling scripts with an unchanged reference production build and then with the local build. The old binary does not emit the added pre-snapshot marker, so the test launcher also times handler entry on both versions.

```powershell
npm audit --omit=dev
npm run typecheck
npm test -- --maxWorkers=1
npm run test:performance -- --maxWorkers=1
npm run validate:content
npm run native:publish
npm run build
powershell.exe -NoProfile -NonInteractive -File scripts/check-voice.ps1 -Runs 5
node scripts/smoke-account.cjs
node scripts/measure-startup-v2.mjs --hold-ms=60000
```

Run each measurement serially on an unlocked desktop. Leave the windows unobscured and allow the driver to close them. The helper requires the Windows .NET Framework 64-bit compiler. Each profile command prints one JSON line per process and a machine summary. Pipe to `Tee-Object` with a unique local filename for each series. Keep failed observations separate from any retry.

```powershell
node scripts/measure-startup-v2.mjs --profile=locked --pairs=1 --idle-windows=0
node scripts/measure-startup-v2.mjs --profile=core --pairs=5 --idle-windows=0
node scripts/measure-startup-v2.mjs --profile=returning --pairs=5 --idle-windows=0
node scripts/measure-startup-v2.mjs --profile=core --pairs=5 --idle-windows=3
node scripts/measure-startup-v2.mjs --profile=desktop --pairs=3 --idle-windows=3
```

For a supplementary returning pair use `--pairs=1` with no idle dwell. Desktop retries use equal pair and idle counts, one or two. The graphics comparison alternated the first two commands across five rounds on the original build. Software rendering is a test-only switch. A single default traced pair was repeated on the new build.

```powershell
node scripts/measure-startup-v2.mjs --profile=returning --trace-startup-costs
node scripts/measure-startup-v2.mjs --profile=returning --trace-startup-costs --compare-software
node scripts/measure-startup-v2.mjs --profile=desktop --idle-windows=1 --trace-startup-costs --compare-software
```

## What was measured

* **Core** uses the original hidden setup workload on a disposable database and starts a second process with the same profile. F denotes the first launch on a profile and R its repeat. Neither implies a cold OS cache. Core omits the tray, companion and bridge. A hidden Chromium frame can take about a second.
* **Locked** has no local profile or account. This build exposed a developer setup disclosure. The driver opened and closed it. When configured the driver edits and restores the email field instead. It never signs in.
* **Returning** starts from the first local schema, 180 tasks (30 open) and 720 closed sessions. The first process also exercises migrations. Today is shown without taking focus. After the edit, measure the first usable chat, navigate to Workspaces and wait for an enabled confirmation control. Stop there and verify that no session started. That final assertion adds a dashboard read.
* **Desktop** includes visible Today, the tray, floating Scout and native presence. After idle, the driver expands and collapses chat ten times, then hides and reopens the companion. The first cycle exercises dictation. Chromium supplies fake audio, the real editor and reservation path run, and a mock provider supplies a fixed draft. Stop must leave an editable draft with Send enabled. Cancel, reserve again, cancel again and check worker count. Nothing is sent.
* The driver owns a temporary user-data root with a nonce marker and isolated browser storage. No account file, activity capture or window titles are used. The test launcher blocks network fetches, HTTP(S) page requests, bridge listeners, external launches and notifications. These controls stay in the test harness. No user records, credentials, audio, transcripts or personal paths enter the measurement files.

### Reading the data

The [launch log](performance/launches.csv) retains individual results, free RAM, IPC and SQL counts and failures. The [memory log](performance/memory.csv) covers process groups, idle and recording samples. The [companion log](performance/companion.csv) contains every completed open and collapse with first and last activity counts. Blank fields are unavailable or inapplicable. Times are milliseconds unless marked otherwise. Cells with two values show **median / maximum**. Even-count medians average the middle two values.

Launch zero is just before spawn. Parent and child share a monotonic clock. Entry is before requiring the production bundle, moduleLoaded is its return, and profileGate observes account IPC registration. FromMain fields use the app's internal module marker. Renderer process creation is estimated from Windows creation time. FromNav fields use the renderer navigation origin. Commit is the main-frame navigation callback. Preload is receipt of the added preload signal. File completions are grouped by resource type. File resource timing may be unavailable under `file:`. Commit to DOM includes preload, parsing and early script work together. File completion alone cannot isolate evaluation CPU.

The React handler records the interactive signal before diagnostics. The legacy clock ends when the parent receives the ready message after diagnostics. Snapshot duration includes SQLite integrity, provider state and metrics. The integrity pragma is a subset. A second explicit diagnostic read after input supplies internal phases and an independent integrity check. Handler durations cover synchronous work. IPC counts span the whole run. SQL count comes from the post-input diagnostic read.

After load the driver waits for an enabled, visible, nonzero-width control and another frame as a meaningful-paint proxy. It edits via the native setter and an input event, verifies the value on the next frame, then restores it. Today must also enable Send. This catches a spinner or a control without a responsive editor. It includes frame scheduling and potentially snapshot work. Renderer marks are translated using the reply timestamp, with some IPC delivery uncertainty. A frame is a proxy for scanout, especially with hidden setup. Chat and review timings end at usable layout and exclude driver round trips.

### Series and limitations

* **before** is the original series that began on battery. **AC** pools the plugged-in reference `ac` and one additional `ac-supp` returning pair. **after** is the new plugged-in build. The primary AC comparison uses five completed pairs per scenario without idle dwells. Paired summaries require both launches to succeed. The incomplete AC pair is in the log. Including its successful first launch gives a reference first-edit median of 2,706.5 ms across six starts.
* **before** and **after-idle** core used three repeat idle dwells. The initial reference started on battery. A focused test overlapped part of the second original core idle interval. Power changed during baseline collection. Desktop results span more than one power state and day. Background load, memory pressure and cache state varied. The application changes were built together. Phase costs, counts and the separate graphics experiment provide evidence, but the product timings do not identify each change's independent effect.
* **q1** is a pilot. **trace**, **software**, **gpuTrial**, **post-trace** and **pressure** are separate experiments. Slow launches stay in their respective series.

## Launch results

### Original probe

| Version | First | Repeat | UI signal first / repeat | Snapshot first / repeat | Repeat WS MiB | Idle |
|---|---:|---:|---:|---:|---:|---:|
| Reference | 32008 | 9652 | — | — | 380.1 | 0.87% |
| Local | 1160 | 1084 | 1152 / 1074 | 7.26 / 8.57 | 373.5 | 0.44% |

These are single pairs separated in time and system load. The new repeat took 777 ms from the internal app marker to React with integrity OK. The legacy 60 s hold yielded four samples over 45 s each time. The unchanged optional `--assert-budget` checks a single repeat under 2,500 ms and eligible sampled CPU under 1%. The new single observation satisfies those numbers. The flag was not used in these commands. It does not check the documented repeat goal of 2,000 ms, first median goal or working-set budget.

### Launch pairs

WS and private memory are MiB at verified input, later than the legacy snapshot. Core tests the setup nickname. Returning tests the Today editor.

| Series | Scenario | Pass | n | Legacy | Control | Edit | WS | Private |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| before | core | first | 5 | 2638 / 5279 | 3239 / 5241 | 4255 / 5279 | 417.74 / 424.45 | 257.36 / 259.86 |
| after-idle | core | first | 5 | 1072 / 2035 | 1374 / 2932 | 2363 / 3950 | 380.52 / 400.21 | 242.33 / 246.71 |
| AC | core | first | 5 | 1599 / 3301 | 2528 / 4229 | 3543 / 5245 | 417.89 / 423.53 | 257.48 / 259.47 |
| after | core | first | 5 | 2275 / 3807 | 2258 / 3794 | 3251 / 4793 | 397.91 / 435.75 | 244.25 / 246.86 |
| before | core | repeat | 5 | 2259 / 3821 | 2482 / 3802 | 3503 / 4807 | 415.8 / 419.71 | 223.45 / 224.37 |
| after-idle | core | repeat | 5 | 2914 / 4648 | 2891 / 4634 | 3906 / 5635 | 391.96 / 397.64 | 207.51 / 209.18 |
| AC | core | repeat | 5 | 1785 / 2967 | 2730 / 2951 | 3059 / 3748 | 411.93 / 416.54 | 221.38 / 225.48 |
| after | core | repeat | 5 | 1172 / 4413 | 1158 / 4403 | 2172 / 5420 | 390.43 / 397.55 | 205.69 / 210.79 |
| before | returning | first | 5 | 3614 / 4510 | 3560 / 4503 | 3610 / 4513 | 405.43 / 409.66 | 245.98 / 246.84 |
| AC | returning | first | 5 | 2828 / 4938 | 2805 / 4935 | 2829 / 4968 | 406.32 / 411.19 | 249.96 / 283.05 |
| after | returning | first | 5 | 1397 / 2224 | 1383 / 2209 | 1397 / 2226 | 386.04 / 392.43 | 230.53 / 238.14 |
| before | returning | repeat | 5 | 6006 / 13960 | 6002 / 13947 | 6022 / 13959 | 409.57 / 451.86 | 215.37 / 216.14 |
| AC | returning | repeat | 5 | 3174 / 8168 | 3169 / 8164 | 3184 / 8174 | 411.3 / 495.98 | 214.38 / 216.73 |
| after | returning | repeat | 5 | 2385 / 14075 | 2373 / 14059 | 2392 / 14076 | 383.71 / 389.03 | 199.45 / 202.21 |

The developer setup disclosure in locked mode responded in 20,488 ms in the initial run, 6,997 ms in the AC reference and 9,625 ms in the new build. These are individual observations. The last spent 9,057 ms before commit. No configured email login was timed.

### Startup work and first use

| Series | Scenario | n | Require | Nav to commit | Commit to DOM | Diagnostics | Integrity | SQL count | Dashboard ms | Settings calls |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| AC | core | 10 | 337.5 / 390 | 679.5 / 2238 | 92.5 / 127 | 10.5 / 19 | 2 / 2 | 337 / 368 | 14 / 22 | 1 / 1 |
| after | core | 10 | 104 / 141 | 559 / 1731 | 82 / 126 | 6.5 / 10 | 2 / 4 | 228 / 259 | 13 / 24 | 0 / 0 |
| AC | returning | 10 | 366.5 / 443 | 1833 / 7007 | 85.5 / 98 | 18 / 96 | 5.5 / 10 | 354 / 393 | 27 / 31 | 1 / 1 |
| after | returning | 10 | 129 / 154 | 467.5 / 13169 | 81 / 116 | 14.5 / 20 | 7 / 11 | 255 / 284 | 21.5 / 44 | 0 / 0 |

Median module loading fell by 233.5 ms in core and 237.5 ms in returning over the ten paired AC launches each. SQL count medians dropped by 109 and 99 respectively through the post-input snapshot. This includes eliminating broad P2 data loading in diagnostics. Some of the savings occur after React's signal. The redundant settings request disappeared. The maximum initial dashboard handler cost rose from 31 to 44 ms on returning despite the lower median.

| Series | Pass | n | Chat | Navigate | Open review | Navigate + review |
|---|---:|---:|---:|---:|---:|---:|
| AC | first | 5 | 77 / 138.4 | 528.1 / 580.1 | 75.3 / 118.3 | 646.4 / 665 |
| after | first | 5 | 53.9 / 78.1 | 430.2 / 448.6 | 54.5 / 118.2 | 495.4 / 548.4 |
| AC | repeat | 5 | 50.5 / 102.4 | 441.3 / 502.6 | 52.9 / 103.5 | 499.9 / 585.9 |
| after | repeat | 5 | 50.4 / 57.6 | 428.2 / 469.5 | 75 / 137.1 | 534.8 / 550.9 |

First-launch chat improved by 23.1 ms at the median. Repeat chat was almost unchanged. Combined workspace review improved by 151 ms on first launch. On repeat the median increased 34.9 ms. Confirmation remained explicit.

### Documented goals

| Goal | AC reference | Local AC | Result |
|---|---:|---:|---|
| First median below 2.5 s, core edit | 3.543 s | 3.251 s | Miss |
| Repeat median below 2 s, core edit | 3.059 s | 2.172 s | Miss |
| First median below 2.5 s, Today edit | 2.829 s | 1.397 s | Pass |
| Repeat median below 2 s, Today edit | 3.184 s | 2.392 s | Miss |
| Core WS below 250 MB at interactivity | 411.93 MiB repeat | 390.43 MiB repeat | Miss under either unit convention |
| Core settled CPU below 1% | 0.23% median | 0.12% median | All six windows below target |

The two new AC core **legacy** medians, 2,275 and 1,172 ms, meet the timing goals on that earlier marker. The first legacy median worsened from 1,599 ms. The additional core dwell series had a repeat legacy median of 2,914 ms. On the stricter edit check, the AC core repeat maximum rose from 3,748 to 5,420 ms. Neither marker establishes reliable fast startup.

## Investigating the long stall

The supplied review gave a 5,977 ms first median and 4,059 ms repeat median with repeat observations 4,059, 1,739 and 17,133 ms. The reported window-to-DOM interval was 16,294 − 158 = 16,136 ms on the slow sample. These are historical observations. The 32,008 ms local reference legacy first launch had no detailed trace. Its repeat reported window creation at 249 ms and DOM at 8,802 ms on the main clock.

* The original core pilot began with 686 MiB free. Navigation began at 1,640 ms. HTML response end was +520 ms from navigation. Commit arrived at 18,239 ms, preload at 18,261 ms, DOM at 18,402 ms and React at 18,719 ms. Legacy receipt was 18,746 ms and the edit succeeded at 19,725 ms. **16,599 ms elapsed between navigation and commit** followed by 163 ms to DOM. Initial dashboard work cost 26 ms and integrity took 5 ms.
* The original locked run started with 490 MiB free. Module loading took 6,193 ms with a 6,313 ms main-loop overrun. HTML ended at +66 ms, commit came 11,599 ms after navigation and DOM followed 331 ms later. This happened without the productivity database, backups or companion. Original returning 4R had a 12,432 ms navigation gap and 13,959 ms input time.
* In default trace 2R, OS renderer creation was estimated at 738 ms, navigation 769 ms and HTML completion +43 ms. The Tab process first appeared in the 7,774 ms poll with 85 ms cumulative CPU. Commit was 7,858 ms, DOM 7,925 ms and input 8,151 ms. Browser CPU advanced about 196 ms between the 907 and 7,774 ms polls. An OS process can exist before Electron lists it.
* Local returning 1R took 14,076 ms with 742 MiB free at launch. The renderer creation estimate was 522 ms, navigation 581 ms and HTML end +39 ms. The main-frame completion callback was at 602 ms. Commit arrived at 13,750 ms, both scripts completed at 13,761 ms and DOM at 13,814 ms. First contentful paint was +13,392 ms from navigation. Main-loop overrun peaked at 130 ms. The AC repeat maximum **increased from 8,174 to 14,076 ms**. Most of the delay precedes commit.
* In local hidden core 4R, DOM was ready at 2,334 ms and the initial dashboard finished by 2,412 ms. The two-frame React signal arrived at 4,407 ms. Edit was observed at 5,420 ms. The second-scale gaps are consistent with hidden-frame throttling. Background throttling stays enabled during measurement.
* Desktop retry 1F on December 19 took 24,549 ms to edit. Entry was at 3,009 ms, navigation at 5,191 ms, commit at 23,808 ms and DOM at 24,096 ms. The 18,617 ms pre-commit wait is a further regression risk.

### Graphics and loading experiments

The alternating original-build experiment pooled ten launches per setting (five pairs). Default versus software median / maximum input was 2,054 / 8,151 versus 2,196 / 11,902 ms. Median WS was 410.38 versus 354.37 MiB and private commit 233.41 versus 150.18 MiB. Median combined workspace review improved from 503.05 to 295.35 ms in software. An 8,776 ms software navigation stall and slower input argue against forcing a graphics change. An additional software desktop run is separate in the logs.

Zod and the Drizzle SQLite adapter loaded 95 and 109 modules in a representative original process. Their two timed calls together cost 225–346 ms across the ten default traced starts. The original main bundle was 912,785 bytes with SHA-256 `FE84B5ED26FB9E5A5AACAB35DB5B80AA1E616F9CE73AF35963897C9B22A2E641`. Bundling both JS dependencies grew the main file to 1,260,121 bytes, SHA-256 `DA3589661A02D131E906D03AD12D311CD648C7816EB2B8DAB4D221A2C6B3F27C`. Neither external load appeared in either new traced launch. Native SQLite stays external. No new runtime dependency was added.

### System pressure

On December 19 a separate five-pair returning series sampled Windows system counters. It ran on the local build and is excluded from the primary AC comparison. The [73 machine counter samples](performance/pressure.csv) are aligned to the first spawn. The [process samples](performance/processes.csv) cover the optional graphics and pressure traces. They include only group, working set, cumulative CPU and elapsed time. There are no process names, commands or file paths.

| Run | Free at spawn MiB | Nav to commit ms | Samples ending in gap | Page reads/s median / max | Avg disk read ms median / max | Processor queue median / max |
|---|---:|---:|---:|---:|---:|---:|
| 1F | 665 | 5459 | 5 | 1260.9 / 3901.2 | 0.15 / 0.17 | 52 / 104 |
| 2F | 822 | 2258 | 2 | 2440.8 / 3405.8 | 0.12 / 0.12 | 43.5 / 60 |
| 2R | 770 | 6233 | 6 | 1006.4 / 2817.2 | 0.21 / 0.31 | 19 / 27 |
| 3R | 841 | 3667 | 4 | 265.65 / 317 | 0.20 / 0.50 | 29 / 36 |

All four waits exceeding two seconds in this series occurred below 900 MiB free. The median was 4,563 ms for those four and 595 ms for the other six. This is an exploratory split chosen after measurement. A previous AC reference pair also had a long delay above 900 MiB. The queue was elevated on both slow and some fast starts. During 2R, the browser working set fell from 112 to 89 MiB as the renderer was waiting. System page reads varied substantially even among slow starts. This supports investigating scheduling and memory pressure. It does not establish a memory threshold, an individual process's fault rate or a disk, security or graphics driver cause.

For this extra trace use the same five returning pairs with `--trace-startup-costs`. Sample the following machine-wide counters at one-second intervals in a parallel PowerShell job. Start it four seconds before the driver and stop it two seconds after. Keep only numeric readings. The wrapper timestamps each child spawn so counter sample end times can be aligned with the launch-relative navigation and commit fields. The counter interval can straddle the boundary. Some short waits have no sample.

```powershell
Get-Counter -Counter '\Memory\Page Reads/sec','\PhysicalDisk(_Total)\Avg. Disk sec/Read','\Memory\Available MBytes','\System\Processor Queue Length' -Continuous -SampleInterval 1
```

```powershell
node -e "const c=require('node:child_process'),spawn=c.spawn;c.spawn=(...args)=>{console.log('CLOCK '+Date.now());return spawn(...args)};import('./scripts/measure-startup-v2.mjs')" probe --profile=returning --pairs=5 --trace-startup-costs
```

## Idle and desktop workload

Memory uses MiB (1,048,576 bytes), including the legacy probe's MB-labelled fields. Electron working sets and private bytes come from `app.getAppMetrics()`. Windows process counters provide native working sets, private commit and cumulative CPU. The native group includes the app-spawned presence helper and any other live tracked children. The sampler itself is excluded. Working sets double-count shared pages across processes and can shrink under pressure. Private commit can exceed resident memory.

After a 15 s settle the profiler samples cumulative CPU about every five seconds for at least 60 s. Divide the change in kernel plus user time by the actual interval and four logical CPUs. A missing counter or changed process identity invalidates that group's CPU. Processes that exist only between samples can be missed. Zeroes are rounded to two decimals. WS and private values below are from the end of the window.

| Run | Seconds | Samples | CPU Electron | Helper | Total | WS Electron | Helper | Total | Private total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| core before 1R | 60.008 | 13 | 0.15 | 0 | 0.15 | 274.67 | 0 | 274.67 | 203.05 |
| core before 2R | 60.017 | 13 | 0.23 | 0 | 0.23 | 266.99 | 0 | 266.99 | 207.71 |
| core before 3R | 60.013 | 13 | 0.27 | 0 | 0.27 | 291.92 | 0 | 291.92 | 203.66 |
| core after-idle 1R | 60.017 | 13 | 0.12 | 0 | 0.12 | 268.02 | 0 | 268.02 | 195.91 |
| core after-idle 2R | 60.013 | 13 | 0.14 | 0 | 0.14 | 178.49 | 0 | 178.49 | 185.13 |
| core after-idle 3R | 60.006 | 13 | 0.08 | 0 | 0.08 | 156.75 | 0 | 156.75 | 195.78 |
| desktop ac 1F | 60.012 | 13 | 0.24 | 0.01 | 0.25 | 168.3 | 14.25 | 182.54 | 288.04 |
| desktop before 2F | 60.010 | 13 | 0.14 | 0 | 0.14 | 311.59 | 14.23 | 325.82 | 290.55 |
| desktop extra 1F | 60.009 | 13 | 0.21 | 0 | 0.21 | 248.95 | 14.3 | 263.25 | 293.39 |
| desktop after 2F | 60.002 | 13 | 0.21 | 0 | 0.21 | 291.23 | 14.05 | 305.29 | 281.77 |
| desktop after-retry 1F | 60.006 | 13 | 0.18 | 0 | 0.18 | 184.36 | 15.4 | 199.76 | 288.09 |
| desktop after-retry2 1F | 60.010 | 13 | 0.23 | 0 | 0.23 | 220.79 | 9.07 | 229.86 | 285.46 |
| desktop after 1F (failed) | 60.015 | 13 | — | — | — | 123.07 | 0 | 123.07 | 239.26 |
| desktop after 3F (failed) | 60.015 | 13 | 1.5 | 0 | 1.5 | 273.8 | 14.39 | 288.2 | 340.16 |
| desktop before 3F (failed) | 60.017 | 13 | — | — | — | 306.04 | 0 | 306.04 | 261.61 |
| desktop after-retry 2F (failed) | 60.007 | 13 | — | 0.01 | — | 549.85 | 15.84 | 565.69 | 454.43 |

Across the three completed desktop runs per build the median CPU was 0.21% both times. The additional failed expansion run still recorded **1.50%**, above the idle goal. The input test stayed visible for the desktop workload. Setup made six dashboard reads across the original startup and dwell, one in each new run. The active Today refresh cadence was retained.

### Memory through the desktop lifecycle

Each memory cell is **Electron / native / total** in MiB. The input mark is the successful Today edit. The recording peak is the largest of four samples about 250 ms apart. Release is sampled one second after the final cancellation. Short peaks can be missed. The native observer starts lazily after the first Electron input sample. Native readings in that first sample lagged by about 0.60–4.24 s across these runs. Treat the input totals as approximate. See the counter lag and private commit columns in the raw files.

| Desktop | Input ms | At input | Compact | Expanded | Peak rec. | Draft | +1 s | Fold | 10 folds | Hidden | Reopen |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ac 1F | 2419 | 414.8/15.9/430.6 | 530.5/15.9/546.3 | 204.1/14.3/218.4 | 327.1/14.3/341.3 | 325.5/14.3/339.7 | 332.4/14.3/346.6 | 332.7/14.3/347.0 | 348.2/14.3/362.5 | 348.7/14.3/363.0 | 349.0/14.3/363.3 |
| before 2F | 2735 | 392.4/15.9/408.3 | 396.6/14.3/410.9 | 326.5/14.2/340.8 | 453.7/14.2/467.9 | 454.7/14.2/468.9 | 458.5/14.2/472.7 | 459.4/14.2/473.6 | 475.2/14.2/489.5 | 473.1/14.2/487.3 | 472.9/14.2/487.1 |
| extra 1F | 1441 | 412.6/15.9/428.5 | 542.3/15.9/558.2 | 271.2/14.3/285.5 | 344.6/14.3/358.9 | 344.8/14.3/359.1 | 359.0/14.3/373.3 | 356.7/14.3/371.0 | 370.9/14.3/385.1 | 370.3/14.3/384.6 | 362.2/14.3/376.5 |
| after 2F | 2893 | 390.8/15.6/406.4 | 425.6/13.5/439.1 | 311.6/14.1/325.6 | 409.6/14.1/423.6 | 404.4/14.0/418.4 | 408.8/14.0/422.8 | 409.5/14.0/423.5 | 426.7/14.0/440.7 | 426.3/14.0/440.2 | 426.9/14.0/440.9 |
| after-retry 1F | 24549 | 346.5/16.5/363.1 | 240.6/15.7/256.3 | 202.8/15.4/218.2 | 325.3/15.4/340.7 | 326.6/15.4/342.0 | 331.8/15.4/347.2 | 332.4/15.4/347.8 | 348.9/15.4/364.3 | 348.1/15.4/363.5 | 346.6/15.9/362.5 |
| after-retry2 1F | 1358 | 397.7/17.6/415.3 | 336.6/15.9/352.4 | 240.3/9.1/249.4 | 367.8/9.1/376.8 | 368.5/9.1/377.6 | 373.1/9.1/382.2 | 373.8/9.1/382.9 | 389.9/9.1/399.0 | 388.4/9.1/397.4 | 284.3/9.1/293.3 |

The first three rows are the original build. The last three are the local build. Among complete runs, median desktop edit time increased from 2,419 to 2,893 ms, with a new maximum of 24,549 ms. Input WS medians were 428.47 and 406.37 MiB, private commit 265.53 and 252.57 MiB, and end-of-idle WS 263.25 and 229.86 MiB. Sampled recording peaks rose from 358.85 to 376.84 MiB at the median. Post-release medians rose from 373.30 to 382.18 MiB. Releasing a microphone reservation does not imply Chromium immediately returns all allocated pages to Windows.

### Ten chat cycles and simulated dictation

Reserve runs from clicking the mic to the active recording control. Stop ends at an editable synthetic draft with Send enabled. Retry measures a new reservation after cancellation. All times below are from completed synthetic UI exercises. Native recognition is measured separately.

| Desktop | First open | Median open | Median fold | Reserve | Stop | Retry | State reads | Workers left |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| ac 1F | 65.8 | 6.15 | 4.45 | 714.5 | 21 | 85.3 | 22 | 0 |
| before 2F | 73.6 | 12.1 | 7.15 | 864.3 | 27.4 | 70.6 | 22 | 0 |
| extra 1F | 74.4 | 11.35 | 9.3 | 1459.2 | 32.1 | 124.9 | 23 | 0 |
| after 2F | 84 | 6.85 | 5.3 | 537.9 | 26.7 | 80.3 | 11 | 0 |
| after-retry 1F | 72.5 | 6.8 | 4.6 | 704.4 | 27.1 | 66.5 | 11 | 0 |
| after-retry2 1F | 109 | 6.45 | 5.8 | 532.9 | 49.7 | 115.4 | 11 | 0 |

The median first expansion rose from 73.6 to 84 ms. The reserve median fell from 864.3 to 537.9 ms. Stop-to-draft medians were 27.4 and 27.1 ms, with the maximum rising to 49.7 ms. State reads fell from 22–23 to 11. The first and tenth folds each had two windows, one native helper and one tracked timer. Newly observed global listeners remained at one in the original and zero in the new build. This instrumentation starts after idle and counts non-once, non-signal window and document registrations. It cannot see preload or Chromium internals. Summed WS still grew by a median 16.55 MiB between folds one and ten on the new build, versus 15.51 MiB before. A ten-cycle check cannot rule out a long-term leak.

### Failures and follow-up runs

| Series | Scenario | Pair | Pass | Failure stage | Free MiB | Legacy | Input |
|---|---:|---:|---:|---:|---:|---:|---:|
| ac | returning | 2 | repeat | control | 1063 | 1768 | — |
| after | desktop | 1 | first | activity | 985 | — | 2114 |
| after | desktop | 3 | first | expand | 1046 | — | 2575 |
| before | desktop | 1 | first | idle-109 | 1139 | — | — |
| before | desktop | 3 | first | activity | 852 | — | 2458 |
| after-retry | desktop | 2 | first | incomplete-counters | 963 | — | 2696 |

The original AC 2R reported legacy readiness without passing the control check. An extra pair completed both edits. One original desktop attempt stopped during idle without a full report. Another original run and the first local run lost the companion before exercise. The local close was observed 37,203 ms after spawn. The third local run failed during expansion. The evidence does not establish why those windows changed state. In the second December 19 retry the ten-cycle exercise passed but the Electron process count changed from five to seven during idle. Total CPU is unavailable. Its sampled idle WS peaked at **702.11 MiB**, ending at 565.69 MiB. A separate retry supplied the third complete local window. Failed observations are preserved independently and excluded from completed-workload medians.

## Engineering changes

The main process chooses the account partition and installs session protections before creating the sandboxed window. Renderer creation overlaps storage and service initialization. Navigation waits for the guarded IPC handlers. Locked profiles stay outside productivity services. The probe switch is restricted to unpackaged temporary launches. The original readiness log and budget checks remain. A separate pre-snapshot marker and duration make the overhead visible. Diagnostics select connected calendar providers without materializing unrelated P2 data. Startup preference writes keep validation and avoid rebuilding journal state.

The dashboard response reuses the settings already read by the handler. Simultaneous updates share a refresh with a trailing read for changes during the request. Setup and hidden windows skip the 15 s poll. Today refreshes on visibility, dashboard events and while visible. Empty calendar sync no longer broadcasts a refresh. Scheduled backups, recovery checkpoints, automation, deadlines, reminders, tray and companion startup retain their normal schedules. Locked and core runs reproduced the long stall without the full desktop workload, so deferring those guarantees was not justified.

Floating Scout keeps event subscriptions stable, releases battery listeners and message timeouts, and avoids repeated companion-state reads on collapse. Sound, reduced motion and quiet-hour settings still refresh on collapse. The visible UI, offline speech engine and account data format are unchanged.

## Verification

| Check | Result |
|---|---|
| TypeScript and production dependency audit | Passed. Audit reported zero known vulnerabilities at test time. |
| Vitest, single worker | 801 passed in 64 files. Two new test mocks failed on the first run. The browser mock now supplies valid navigation entries and the scheduler fixture supplies its Node-safe status. Nine focused tests and the full suite then passed. |
| Performance tests | 15 passed in four files on rerun. The first dedicated run failed at 116.05 ms for the annual activity aggregate against the unchanged 50 ms limit. Four isolated reruns passed. The query plan uses the existing covering index `idx_activity_totals` without a temporary group sort. The spike remains unexplained. |
| Content | 19 passed. |
| Native publish and Windows production build | Passed for Windows x64. SQLite rebuilt after Node tests. The Electron build is unpackaged. |
| Electron smoke | Locked, local and setup passed. Includes database denial while locked, setup draft restoration, a recovered paused timer with 112 accumulated seconds, workspace confirmation, pause and resume, and dictation controls. |
| Unmeasured | Physical microphone and real-speaker accuracy, Indian English recognizer availability, Hindi and Hinglish, live account and two-device sync, external application launches, live browser activity and signed installer validation. No credentials changed and no services deployed. |

### Windows recognition

System.Speech used the installed en-US recognizer and synthetic audio. The timer covers helper launch, pipe I/O, recognition and exit. It excludes synthesis, a physical microphone, UI reservation and draft rendering. Both phrase-order tests passed five times each. The reported final transcript for each case substituted “RE” for “Read”. Accuracy remains imperfect. These measurements are independent of the mocked UI timings.

| PCM bytes | Raw helper ms | Median | Maximum |
|---|---|---:|---:|
| 210880 | 1056, 1044, 1418, 1396, 1226 | 1226 | 1418 |
| 640000, 20 s including 7 s initial silence | 1543, 1846, 1653, 1172, 1100 | 1543 | 1846 |

The helper output's p95 is nearest rank, ceiling of 0.95 × 5, equal to the maximum. Five observations give little information about the tail.

## Summary and next priority

Bundling JS dependencies, overlapping renderer creation with initialization and removing duplicate reads reduced median Today first and repeat edit time by 1,432 and 792 ms respectively on AC. The new core polling and companion lifecycle checks show less repeated work. The 2 s repeat goal and 250 MB working-set goal remain unmet. The slowest repeat and desktop launch regressed, and repeat workspace review and median recording WS increased. The separate analytics spike and incomplete desktop runs also need attention.

**Next priority** is one controlled Windows trace of the pre-commit wait. Align per-process hard faults, scheduler waits and disk I/O for the disposable renderer with the existing navigation and commit markers under comparable AC conditions and several levels of free RAM. Windows Performance Recorder was present, but this session was unelevated. No system-wide event trace was collected on the personal desktop. Use an isolated test session for that capture and keep it local. Current evidence cannot distinguish a blocked renderer from competition for memory or CPU.
