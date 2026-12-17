import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { P2Service } from './p2.js';
import { ReadinessService, getSanitizedDiagnosticErrors, recordDiagnosticsError } from './readiness.js';

describe('P2.8 diagnostics privacy', () => {
  let storage: Storage | undefined;

  afterEach(() => { storage?.close(); storage = undefined; });

  it('keeps error source and kind while dropping private messages, tokens and paths', () => {
    const secretMessage = 'PRIVATE_TASK_TITLE Bearer oauth-secret-value C:\\Users\\Vikas\\Documents\\journal.md';
    recordDiagnosticsError('Calendar sync scheduler', new Error(secretMessage));
    const errors = getSanitizedDiagnosticErrors(1);
    expect(errors[0]).toMatchObject({ source: 'Calendar sync scheduler', kind: 'Error', detail: 'redacted' });
    expect(JSON.stringify(errors)).not.toContain('PRIVATE_TASK_TITLE');
    expect(JSON.stringify(errors)).not.toContain('oauth-secret-value');
    expect(JSON.stringify(errors)).not.toContain('journal.md');
  });

  it('exports a bundle preview with versions and health signals but no absolute paths or error details', () => {
    storage = new Storage(':memory:');
    const p2 = new P2Service(storage.raw, { encrypt: value => value, decrypt: value => value }, storage);
    recordDiagnosticsError('Monitor scheduler', new Error('PRIVATE_WINDOW_TITLE C:\\Users\\Vikas\\AppData\\secret.sqlite Bearer hidden-token'));
    const readiness = new ReadinessService(
      storage,
      { get: () => ({ trackingEnabled: false, captureWindowTitles: false }) } as never,
      { getStatus: () => 'stopped', getLastError: () => 'PRIVATE_WINDOW_TITLE' } as never,
      p2,
      47831,
      true,
      () => ({ port: 47831, host: '127.0.0.1', bound: true, paired: false, tokenPreview: 'none', trackingEnabled: false, lastReceivedAt: null, lastBrowser: null, totalEventsToday: 0, portConflict: false, lastError: 'PRIVATE_WINDOW_TITLE' })
    );
    readiness.setSchedulerStatusProvider(() => ({ focus: true, automations: true }));
    const bundle = readiness.getDiagnosticBundle();
    const parsed = JSON.parse(bundle);

    expect(parsed.formatVersion).toBe(1);
    expect(parsed.diagnostics.runtime.node).toBe(process.version);
    expect(parsed.diagnostics.database).toHaveProperty('integrity');
    expect(parsed.diagnostics.scheduler).toEqual({ focus: true, automations: true });
    expect(bundle).not.toContain('PRIVATE_WINDOW_TITLE');
    expect(bundle).not.toContain('hidden-token');
    expect(bundle).not.toContain('C:\\Users\\Vikas');
    expect(readiness.getSanitizedReport()).not.toContain(storage.filePath);
  });
});
