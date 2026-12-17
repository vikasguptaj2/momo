import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { seedYearPerformanceFixture } from '../engines/performance_fixture.js';
import { P2Service } from './p2.js';

describe('P2.8 analytics query budget', () => {
  let storage: Storage;
  let p2: P2Service;

  beforeEach(() => {
    storage = new Storage(':memory:');
    p2 = new P2Service(storage.raw, { encrypt: value => value, decrypt: value => value }, storage);
  });

  afterEach(() => storage.close());

  it('keeps every query under 50ms on a generated one-year dataset', () => {
    const fixture = seedYearPerformanceFixture(storage.raw);
    expect(fixture.days).toBeGreaterThanOrEqual(365);
    expect(fixture.activitySamples).toBeGreaterThan(25_000);
    storage.resetQueryPerformanceSnapshot();

    const analytics = p2.getAnalytics({ days: 365 });
    const measurements = storage.getQueryPerformanceSnapshot();
    if (process.env.CYS_PRINT_PERF === '1') console.info(`[CYS_QUERY_BUDGET] ${JSON.stringify({ fixture, measurements })}`);
    expect(analytics).toBeDefined();
    expect(measurements.sampleCount).toBeGreaterThan(8);
    expect(measurements.over50Ms, `slow query samples: ${JSON.stringify(measurements)}`).toBe(0);
    expect(measurements.maxMs, `query timings: ${JSON.stringify(measurements)}`).toBeLessThan(50);
  }, 30_000);
});
