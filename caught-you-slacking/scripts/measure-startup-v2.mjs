import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

if (process.platform !== 'win32') {
  console.error('The Electron startup probe currently requires Windows.');
  process.exit(2);
}

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const electronExe = join(projectRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const mainEntry = join(projectRoot, 'out', 'main', 'index.js');
const holdArg = process.argv.find(arg => arg.startsWith('--hold-ms='));
const holdMs = Math.max(0, Math.min(120_000, holdArg ? Number(holdArg.split('=')[1]) || 0 : 60_000));
const assertBudget = process.argv.includes('--assert-budget');
if (process.argv.some(arg => arg.startsWith('--profile='))) {
  const { default: profiler } = await import('./profile-windows.cjs');
  await profiler.run(process.argv.slice(2));
  process.exit(process.exitCode ?? 0);
}
const parentTemp = resolve(tmpdir());
const profilePath = mkdtempSync(join(parentTemp, 'cys-perf-probe-'));
let child;

async function stopProbeProcess() {
  if (!child || child.exitCode !== null || !child.pid) return;
  spawnSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
  await Promise.race([once(child, 'exit'), new Promise(resolvePromise => setTimeout(resolvePromise, 5000))]);
}

async function runProbe(runHoldMs) {
  const startedAt = performance.now();
  let readyResult = null;
  let uiSignalMs = null;
  let idleResult = null;
  let exited = false;
  let exitCode = null;
  let buffered = '';

  const resultPromise = new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    const timeout = setTimeout(() => finish(new Error('Startup probe timed out before diagnostics completed.')), Math.max(90_000, runHoldMs + 60_000));
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      error ? rejectPromise(error) : resolvePromise({ ready: readyResult, idle: idleResult });
    };
    const finishWhenComplete = () => {
      if (!exited) return;
      if (!readyResult) finish(new Error(`Electron exited before the UI became interactive (code ${exitCode ?? 'unknown'}).`));
      else if (runHoldMs > 0 && !idleResult) finish(new Error('Electron exited before idle metrics were captured.'));
      else finish();
    };

    const env = { ...process.env, CYS_PERF_PROBE: '1', CYS_PERF_PROBE_HOLD_MS: String(runHoldMs), CYS_DIAGNOSTICS_USER_DATA: profilePath };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.ELECTRON_RENDERER_URL;
    child = spawn(electronExe, [mainEntry, '--user-data-dir=' + profilePath], {
      cwd: projectRoot,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      env
    });
    child.once('error', error => finish(new Error(`Could not start the Electron probe (${error.name}).`)));
    child.once('exit', code => { exited = true; exitCode = code; finishWhenComplete(); });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      buffered += chunk;
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop() ?? '';
      for (const line of lines) {
        if (line === '[CYS_PERF_PROBE_UI]') uiSignalMs ??= Math.round(performance.now() - startedAt);
        if (line.startsWith('[CYS_PERF_PROBE_READY] ')) {
          try {
            readyResult = { uiSignalMs, elapsedMs: Math.round(performance.now() - startedAt), diagnostics: JSON.parse(line.slice('[CYS_PERF_PROBE_READY] '.length)) };
            finishWhenComplete();
          } catch { finish(new Error('Startup probe emitted invalid readiness JSON.')); }
        } else if (line.startsWith('[CYS_PERF_PROBE_IDLE] ')) {
          try {
            idleResult = JSON.parse(line.slice('[CYS_PERF_PROBE_IDLE] '.length));
            finishWhenComplete();
          } catch { finish(new Error('Startup probe emitted invalid idle metrics JSON.')); }
        }
      }
    });
  });

  try { return await resultPromise; }
  catch (error) { await stopProbeProcess(); throw error; }
}

try {
  if (!isAbsolute(electronExe) || !isAbsolute(mainEntry)) throw new Error('Resolved Electron paths are invalid.');
  const firstRun = await runProbe(0);
  const steadyRun = await runProbe(holdMs);
  const report = {
    probe: 'Windows Electron process launch to renderer-reported interactive state',
    profile: 'temporary user data profile; first run initializes it, second run measures an existing local database; removed after exit',
    integrations: 'loopback bridge and tray/companion windows disabled to avoid connecting to a live installation',
    firstRunProcessToInteractiveMs: firstRun.ready.elapsedMs,
    steadyStateProcessToInteractiveMs: steadyRun.ready.elapsedMs,
    firstUiSignalMs: firstRun.ready.uiSignalMs,
    repeatUiSignalMs: steadyRun.ready.uiSignalMs,
    firstSnapshotMs: firstRun.ready.diagnostics.snapshotMs ?? null,
    repeatSnapshotMs: steadyRun.ready.diagnostics.snapshotMs ?? null,
    thresholdsMs: { legacyRepeatBudget: 2500, documentedFirstGoal: 2500, documentedRepeatGoal: 2000 },
    mainModuleToInteractiveMs: steadyRun.ready.diagnostics.startup.mainModuleToInteractiveMs,
    mainStartupPhasesMs: steadyRun.ready.diagnostics.startup.phases,
    mainMemoryMbAtInteractive: steadyRun.ready.diagnostics.processes.mainMemoryMb,
    appWorkingSetMbAtInteractive: steadyRun.ready.diagnostics.processes.appWorkingSetMb,
    databaseIntegrity: steadyRun.ready.diagnostics.database.integrity,
    idleHoldMs: holdMs,
    idleSampleCount: steadyRun.idle?.processes.sampleCount ?? 0,
    idleSampleWindowSeconds: steadyRun.idle?.processes.sampleWindowSeconds ?? 0,
    idleAverageCpuPercent: steadyRun.idle?.processes.sampledCpuPercent ?? null,
    idleCpuByProcessType: steadyRun.idle?.processes.sampledCpuByProcessType ?? {},
    machine: { platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model ?? 'unknown', logicalCpuCount: cpus().length, physicalMemoryGb: Number((totalmem() / (1024 ** 3)).toFixed(2)) }
  };
  console.log(JSON.stringify(report, null, 2));
  if (assertBudget) {
    const failures = [];
    if (report.steadyStateProcessToInteractiveMs >= 2500) failures.push(`steady startup ${report.steadyStateProcessToInteractiveMs}ms is not below 2500ms`);
    if (holdMs >= 45_000 && report.idleSampleWindowSeconds >= 45 && report.idleAverageCpuPercent !== null && report.idleAverageCpuPercent >= 1) failures.push(`idle average CPU ${report.idleAverageCpuPercent}% is not below 1%`);
    if (failures.length) {
      console.error(`Performance budget failed: ${failures.join('; ')}`);
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Startup probe failed.');
  process.exitCode = 1;
  await stopProbeProcess();
} finally {
  const resolvedProfile = resolve(profilePath);
  const parentPrefix = parentTemp.endsWith(sep) ? parentTemp : `${parentTemp}${sep}`;
  if (resolvedProfile.startsWith(parentPrefix) && resolvedProfile.includes(`${sep}cys-perf-probe-`)) {
    try { rmSync(resolvedProfile, { recursive: true, force: true }); } catch { console.error('Could not remove the isolated temporary probe profile.'); }
  }
}
