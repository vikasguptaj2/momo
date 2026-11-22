import { describe, expect, it, vi } from 'vitest';
import { ActivityService } from './activity.js';
import type { Storage } from '../database/storage.js';
import type { SettingsService } from './settings.js';
import type { FocusService } from './focus.js';
import type { ActivitySample } from '../../shared/types.js';

function createHarness(options?: {
  trackingEnabled?: boolean;
  captureWindowTitles?: boolean;
  idleThresholdSeconds?: number;
  initialRules?: Array<{ app_name: string; category: string }>;
  currentFocus?: { id: string; status: 'running' | 'paused' | 'completed'; workspaceRunId?: string | null } | null;
  workspaceRules?: Array<{ app_name: string; category: string }>;
}) {
  const segments: Array<{ appName: string; windowTitle: string | null; category: string; durationSeconds: number; focusSessionId: string | null }> = [];
  const idleSegments: Array<{ startedAt: string; endedAt: string; durationSeconds: number }> = [];
  const rules = options?.initialRules ?? [
    { app_name: 'code.exe', category: 'productive' },
    { app_name: 'instagram.exe', category: 'distracting' }
  ];
  const workspaceRules = options?.workspaceRules ?? [];
  let focusState = options?.currentFocus !== undefined ? options.currentFocus : null;

  const raw = {
    prepare(sql: string) {
      if (sql.startsWith('SELECT app_name, category FROM app_rules')) return { all: () => rules };
      if (sql.includes('workspace_app_rules')) return { all: () => workspaceRules };
      if (sql.includes('p2_protection_rules')) return { all: () => [] };
      if (sql.includes('user_profile')) return { get: () => undefined };
      if (sql.startsWith('INSERT INTO activity_segments')) {
        return {
          run: (...values: unknown[]) => segments.push({
            appName: String(values[1]),
            windowTitle: values[2] as string | null,
            category: String(values[3]),
            durationSeconds: Number(values[6]),
            focusSessionId: values[7] as string | null
          })
        };
      }
      if (sql.startsWith('INSERT INTO idle_segments')) {
        return {
          run: (...values: unknown[]) => idleSegments.push({
            startedAt: String(values[1]),
            endedAt: String(values[2]),
            durationSeconds: Number(values[3])
          })
        };
      }
      if (sql.startsWith('INSERT INTO distraction_events')) return { run: vi.fn() };
      throw new Error(`Unexpected SQL in activity test: ${sql}`);
    }
  };
  const storage = { raw } as unknown as Storage;
  const settingsState = {
    trackingEnabled: options?.trackingEnabled ?? true,
    captureWindowTitles: options?.captureWindowTitles ?? false,
    showCompanion: true,
    distractionThresholdSeconds: 10,
    reminderCooldownSeconds: 60,
    idleThresholdSeconds: options?.idleThresholdSeconds ?? 60
  };
  const settings = {
    get: () => settingsState,
    update: (patch: Partial<typeof settingsState>) => Object.assign(settingsState, patch)
  } as unknown as SettingsService;
  const focus = {
    current: () => focusState
  } as unknown as FocusService;
  const service = new ActivityService(storage, settings, focus, vi.fn(), vi.fn(), vi.fn());
  return {
    service,
    segments,
    idleSegments,
    settings,
    setFocus: (f: typeof focusState) => { focusState = f; }
  };
}

function sample(timestamp: number, processName: string, idleSeconds = 0, windowTitle = 'Sensitive window title'): ActivitySample {
  return { type: 'sample', timestamp: new Date(timestamp).toISOString(), processName, windowTitle, idleSeconds };
}

describe('activity aggregation', () => {
  it('credits poll intervals to the app observed before a process switch', () => {
    const { service, segments } = createHarness();
    const start = Date.now() - 60_000;
    service.sample(sample(start, 'Code.exe'));
    service.sample(sample(start + 1_000, 'Code.exe'));
    service.sample(sample(start + 2_000, 'Instagram.exe'));
    service.sample(sample(start + 3_000, 'Instagram.exe'));
    service.sample(sample(start + 4_000, 'Instagram.exe', 60));

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ appName: 'code.exe', category: 'productive', durationSeconds: 2 });
    expect(segments[1]).toMatchObject({ appName: 'instagram.exe', category: 'distracting', durationSeconds: 2 });
  });

  it('records extended idle only after the configured threshold is crossed', () => {
    const { service, idleSegments } = createHarness();
    const start = Date.now() - 120_000;
    service.sample(sample(start, 'Code.exe'));
    service.sample(sample(start + 1_000, 'Code.exe'));
    service.sample(sample(start + 61_000, 'Code.exe', 60));
    service.sample(sample(start + 76_000, 'Code.exe', 75));
    service.sample(sample(start + 80_000, 'Code.exe', 0));

    expect(idleSegments.reduce((sum, item) => sum + item.durationSeconds, 0)).toBe(19);
  });

  it('does not persist window titles when title capture is disabled', () => {
    const { service, segments } = createHarness({ captureWindowTitles: false });
    const start = Date.now() - 5_000;
    service.sample(sample(start, 'Code.exe'));
    service.sample(sample(start + 1_000, 'Code.exe'));
    service.sample(sample(start + 2_000, 'Notepad.exe', 60));

    expect(segments[0]?.windowTitle).toBeNull();
  });

  it('persists window titles when title capture is explicitly enabled', () => {
    const { service, segments } = createHarness({ captureWindowTitles: true });
    const start = Date.now() - 5_000;
    service.sample(sample(start, 'Code.exe', 0, 'src/main/services/activity.ts - CaughtYouSlacking'));
    service.sample(sample(start + 1_000, 'Code.exe', 0, 'src/main/services/activity.ts - CaughtYouSlacking'));
    service.sample(sample(start + 2_000, 'Notepad.exe', 60));

    expect(segments[0]?.windowTitle).toBe('src/main/services/activity.ts - CaughtYouSlacking');
  });

  it('drops samples when tracking is off by default', () => {
    const { service, segments } = createHarness({ trackingEnabled: false });
    const start = Date.now() - 10_000;
    service.sample(sample(start, 'Code.exe'));
    service.sample(sample(start + 1_000, 'Code.exe'));
    service.sample(sample(start + 2_000, 'Code.exe'));
    service.flush();

    expect(segments).toHaveLength(0);
  });

  it('safely closes the active interval when tracking is paused or reset', () => {
    const { service, segments } = createHarness();
    const start = Date.now() - 10_000;
    service.sample(sample(start, 'Code.exe'));
    service.sample(sample(start + 2_000, 'Code.exe'));

    // Pause / reset tracking
    service.reset();

    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ appName: 'code.exe', durationSeconds: 2 });
  });

  it('classifies unknown applications as unclassified without guessing', () => {
    const { service, segments } = createHarness();
    const start = Date.now() - 10_000;
    service.sample(sample(start, 'MysteriousApp.exe'));
    service.sample(sample(start + 2_000, 'MysteriousApp.exe'));
    service.flush();

    expect(segments).toHaveLength(1);
    expect(segments[0]?.category).toBe('unclassified');
  });

  it('closes active interval on focus session switch and attributes focusSessionId correctly', () => {
    const { service, segments, setFocus } = createHarness();
    const start = Date.now() - 30_000;

    // 1. Session 1 running
    setFocus({ id: 'focus-session-1', status: 'running' });
    service.sample(sample(start, 'Code.exe'));
    service.sample(sample(start + 2_000, 'Code.exe'));

    // 2. Session switches to Session 2
    setFocus({ id: 'focus-session-2', status: 'running' });
    service.sample(sample(start + 3_000, 'Code.exe'));
    service.sample(sample(start + 5_000, 'Code.exe'));

    // 3. Focus session ends (status null)
    setFocus(null);
    service.sample(sample(start + 6_000, 'Code.exe'));
    service.sample(sample(start + 8_000, 'Code.exe'));
    service.flush();

    expect(segments).toHaveLength(3);
    expect(segments[0]).toMatchObject({ appName: 'code.exe', focusSessionId: 'focus-session-1' });
    expect(segments[1]).toMatchObject({ appName: 'code.exe', focusSessionId: 'focus-session-2' });
    expect(segments[2]).toMatchObject({ appName: 'code.exe', focusSessionId: null });
  });

  it('applies workspace app rules and overrides global rules while workspace run is active', () => {
    const { service, segments, setFocus } = createHarness({
      initialRules: [{ app_name: 'slack.exe', category: 'productive' }],
      workspaceRules: [{ app_name: 'slack.exe', category: 'distracting' }],
      currentFocus: { id: 'focus-1', status: 'running', workspaceRunId: 'workspace-run-alpha' }
    });
    const start = Date.now() - 20_000;

    // Sample slack during active workspace run -> must be distracting
    service.sample(sample(start, 'Slack.exe'));
    service.sample(sample(start + 2_000, 'Slack.exe'));

    // Switch focus session out of workspace
    setFocus({ id: 'focus-2', status: 'running', workspaceRunId: null });
    service.sample(sample(start + 3_000, 'Slack.exe'));
    service.sample(sample(start + 5_000, 'Slack.exe'));
    service.flush();

    expect(segments).toHaveLength(2);
    expect(segments[0]?.category).toBe('distracting');
    expect(segments[1]?.category).toBe('productive');
  });

  it('ignores duplicate samples at identical timestamps without double-counting elapsed duration', () => {
    const { service, segments } = createHarness();
    const start = Date.now() - 10_000;

    service.sample(sample(start, 'Code.exe'));
    // Duplicate samples with same timestamp
    service.sample(sample(start, 'Code.exe'));
    service.sample(sample(start, 'Code.exe'));
    service.sample(sample(start + 2_000, 'Code.exe'));
    service.flush();

    expect(segments).toHaveLength(1);
    expect(segments[0]?.durationSeconds).toBe(2);
  });
});
