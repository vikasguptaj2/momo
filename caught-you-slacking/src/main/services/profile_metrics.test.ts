import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const requireLocal = createRequire(join(process.cwd(), 'package.json'));
const { memory, summarizeIdle, createMetrics } = requireLocal('./scripts/profile-metrics.cjs');

const MiB = 1024 ** 2;
function frame(time: number, created = 'fixture') {
  const rows = [
    { pid: 1, created: 'app', type: 'electron', ticks: time * 2000, ws: 20 * MiB, commit: 12 * MiB },
    { pid: 2, created: 'renderer', type: 'electron', ticks: time * 3000, ws: 30 * MiB, commit: 25 * MiB },
    { pid: 3, created, type: 'presence', ticks: time * 1000, ws: 7 * MiB, commit: 5 * MiB },
    { pid: 4, created: 'voice', type: 'others', ticks: time * 400, ws: 2 * MiB, commit: 1 * MiB }
  ];
  return { time, rows, snapshot: memory('idle', rows) };
}

it('sums working sets and private memory independently, without adding subtotals twice or exposing PIDs', () => {
  const { snapshot } = frame(0);
  expect(snapshot.electron).toEqual({ count: 2, wsMiB: 50, privateMiB: 37 });
  expect(snapshot.native).toEqual({ count: 2, wsMiB: 9, privateMiB: 6 });
  expect(snapshot.total).toEqual({ count: 4, wsMiB: 59, privateMiB: 43 });
  expect(JSON.stringify(snapshot)).not.toMatch(/pid|created|fixture|ticks/);
  expect(memory('idle', [{ type: 'electron', ws: 1024 }]).total.privateMiB).toBeNull();
});

it('normalizes cumulative CPU by logical CPUs and actual elapsed time, including uneven intervals', () => {
  const report = summarizeIdle([frame(500), frame(2500), frame(65000)], 4);
  expect(report.samples).toBe(3);
  expect(report.durationMs).toBe(64500);
  expect(report.cpuPercent).toEqual({ electron: 12.5, native: 3.5, presence: 2.5, others: 1, total: 16 });
  expect(() => summarizeIdle([frame(100), frame(100)], 4)).toThrow(/interval/);
});

it('reports gaps as unavailable, never as a reliable zero or reused PID', () => {
  const report = summarizeIdle([frame(1), frame(100, 'new')], 4);
  expect(report.cpuPercent).toEqual({ electron: 12.5, native: null, presence: null, others: 1, total: null });
  const gap = frame(50);
  gap.rows.pop();
  expect(summarizeIdle([frame(1), gap, frame(100)], 4).cpuPercent.total).toBeNull();
});

it('can capture Electron interactivity with no worker and restores child tracking after errors', async () => {
  const proc = requireLocal('node:child_process');
  const original = proc.spawn;
  const app = { getAppMetrics: () => [{ pid: 1, memory: { workingSetSize: 2048, privateBytes: 1024 } }] };
  const sampler = createMetrics(app, 'invalid');
  try {
    const sample = await sampler.sample('interactive');
    expect(sample.total).toEqual({ count: 1, wsMiB: 2, privateMiB: 1 });
    expect(sampler.getHelperCount()).toBe(0);
    await expect(sampler.idle(1)).rejects.toThrow(/Invalid sampler/);
  } finally { await sampler.close(); }
  expect(proc.spawn).toBe(original);
});
