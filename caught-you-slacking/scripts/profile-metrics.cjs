'use strict';
// Only required by the disposable Windows profiler. Keep PID, process creation
// time and command arguments out of the report. Memory is summed per process,
// including shared pages in each working set. Private memory is private commit.
const processes = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { cpus, freemem, tmpdir } = require('node:os');
const { basename, dirname, join, resolve } = require('node:path');
const { createInterface } = require('node:readline');
const { setTimeout: delay } = require('node:timers/promises');

function buildSampler() {
  const root = resolve(tmpdir());
  const folder = mkdtempSync(join(root, 'cys-metrics-'));
  if (dirname(folder) !== root) throw new Error('Invalid metrics directory');
  const exe = join(folder, 'counters.exe');
  const cleanup = () => rmSync(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  const csc = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const compiled = processes.spawnSync(csc, ['/nologo', '/optimize+', '/out:' + exe, join(__dirname, 'profile-metrics.cs')],
    { windowsHide: true, timeout: 60000 });
  if (compiled.status !== 0) {
    cleanup();
    throw new Error('Could not compile Windows counters with .NET Framework.');
  }
  return { exe, cleanup };
}

// One stdio worker per measured process, only when native memory or CPU is
// needed. Never start PowerShell, a compiler or a subprocess on every sample.
function startCounter(spawn, exe) {
  if (dirname(dirname(exe)) !== resolve(tmpdir()) || !/^cys-metrics-\w{6}$/.test(basename(dirname(exe))) ||
      basename(exe) !== 'counters.exe') throw new Error('Invalid sampler target');
  const worker = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const pending = [];
  let failed = false;
  const fail = () => {
    failed = true;
    for (const task of pending.splice(0)) task.reject(new Error('Counter worker failed'));
  };
  worker.on('error', fail);
  worker.stdin.on('error', fail);
  const done = new Promise(resolve => worker.once('close', () => { fail(); resolve(); }));
  const lines = createInterface({ input: worker.stdout });
  lines.on('line', line => {
    const task = pending.shift();
    if (!task) return;
    const [clock, ...entries] = line.split(' ');
    const rows = new Map();
    for (const entry of entries) {
      const [pid, created, ticks, ws, commit] = entry.split(',');
      rows.set(+pid, { created, ticks: +ticks, ws: +ws, commit: +commit });
    }
    task.resolve({ time: +clock / 10000, rows });
  });
  return {
    read: ids => new Promise((resolve, reject) => {
      if (failed) return reject(new Error('Counter worker unavailable'));
      const timeout = setTimeout(() => { fail(); worker.kill(); }, 15000);
      pending.push({
        resolve: result => { clearTimeout(timeout); resolve(result); },
        reject: err => { clearTimeout(timeout); reject(err); }
      });
      worker.stdin.write(ids.join(' ') + '\n');
    }),
    async close() {
      const timeout = setTimeout(() => worker.kill(), 2000);
      worker.stdin.end();
      await done;
      clearTimeout(timeout);
    }
  };
}

const rounded = n => Number.isFinite(n) ? +n.toFixed(2) : null;
const mib = bytes => rounded(bytes / 1048576);
const groups = { electron: ['electron'], presence: ['presence'], others: ['others'],
  native: ['presence', 'others'], total: ['electron', 'presence', 'others'] };

function memory(label, rows) {
  const snapshot = { label, freeMiB: mib(freemem()) };
  for (const [key, types] of Object.entries(groups)) {
    const members = rows.filter(row => types.includes(row.type));
    snapshot[key] = {
      count: members.length,
      wsMiB: mib(members.reduce((n, row) => n + row.ws, 0)),
      privateMiB: mib(members.reduce((n, row) => n + row.commit, 0))
    };
  }
  return snapshot;
}

// A process that exited between samples has no reliable final cumulative
// counter. Mark its group's CPU unavailable instead of reporting a false zero.
function summarizeIdle(frames, logicalCPUs) {
  const first = frames[0], last = frames.at(-1);
  const durationMs = last.time - first.time;
  if (durationMs <= 0 || logicalCPUs < 1) throw new Error('Invalid measurement interval');
  const cpuPercent = {};
  for (const [key, types] of Object.entries(groups)) {
    const members = frame => frame.rows.filter(row => types.includes(row.type));
    const start = members(first);
    let elapsed = 0;
    for (const frame of frames) {
      const current = members(frame);
      if (current.length !== start.length) elapsed = NaN;
      for (const row of current) {
        const initial = start.find(r => r.pid === row.pid && r.created === row.created && r.type === row.type);
        if (!initial || !Number.isFinite(row.ticks) || row.ticks < initial.ticks) elapsed = NaN;
        else if (frame === last) elapsed += row.ticks - initial.ticks;
      }
    }
    cpuPercent[key] = rounded(elapsed / 10000 / durationMs * 100 / logicalCPUs);
  }
  const peak = frames.reduce((a, b) => b.snapshot.total.wsMiB > a.snapshot.total.wsMiB ? b : a);
  return { durationMs: rounded(durationMs), samples: frames.length, logicalCPUs, cpuPercent,
    start: first.snapshot, end: last.snapshot, peak: peak.snapshot };
}

function createMetrics(app, exe) {
  const helpers = new Map();
  const spawn = processes.spawn;
  let counter;
  processes.spawn = function (file, args, ...rest) {
    const child = spawn(file, args, ...rest);
    if (child.pid) {
      const pid = child.pid;
      helpers.set(pid, args?.[0] === 'presence' ? 'presence' : 'others');
      child.once('exit', () => helpers.delete(pid));
    }
    return child;
  };
  async function frame(label, cpu = false) {
    const started = performance.now();
    const electron = app.getAppMetrics();
    const rows = electron.map(({ pid, memory }) => ({
      pid, type: 'electron', ws: memory.workingSetSize * 1024, commit: memory.privateBytes * 1024
    }));
    for (const [pid, type] of helpers) {
      if (!rows.some(row => row.pid === pid)) rows.push({ pid, type });
    }
    let time;
    if (cpu || helpers.size) {
      counter ??= startCounter(spawn, exe);
      const ids = rows.filter(r => cpu || r.type !== 'electron').map(r => r.pid);
      const result = await counter.read(ids);
      time = result.time;
      for (const row of rows) {
        const info = result.rows.get(row.pid);
        if (!info) continue;
        row.created = info.created;
        row.ticks = info.ticks;
        if (row.type !== 'electron') {
          row.ws = info.ws;
          row.commit = info.commit;
        }
      }
    }
    const snapshot = memory(label, rows);
    snapshot.counterLagMs = rounded(performance.now() - started);
    return { time, rows, snapshot };
  }
  return {
    sample: async label => (await frame(label)).snapshot,
    getHelperCount: () => helpers.size,
    async idle(ms) {
      if (!Number.isFinite(ms) || ms <= 0) throw new Error('Invalid idle duration');
      const frames = [await frame('idle', true)];
      let remaining = ms;
      while (remaining > 0) {
        await delay(Math.min(5000, Math.ceil(remaining)));
        const next = await frame('idle', true);
        frames.push(next);
        remaining = ms - (next.time - frames[0].time);
      }
      return summarizeIdle(frames, cpus().length);
    },
    async close() {
      processes.spawn = spawn;
      await counter?.close();
    }
  };
}

module.exports = { buildSampler, createMetrics, memory, summarizeIdle };
