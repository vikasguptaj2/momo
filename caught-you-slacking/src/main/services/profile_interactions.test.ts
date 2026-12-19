import { createRequire } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const controls = createRequire(join(process.cwd(), 'package.json'))('./scripts/profile-interactions.cjs');

function verifyInput(enabled: boolean) {
  let now = 0, frames = 0, text = '';
  const input = new class {
    tagName = 'TEXTAREA';
    get value() { return text; }
    set value(value: string) { text = value; }
    get disabled() { return frames < 3; }
    isConnected = true;
    focus() {}
    checkVisibility() { return true; }
    getBoundingClientRect() { return { width: 120 }; }
    dispatchEvent() {}
  }();
  const control = runInNewContext('(' + controls.checkControl + ')("returning")', {
    Event, document: { querySelector: (selector: string) =>
      selector.includes('chat-send') ? (enabled && text) : frames < 2 ? null : input },
    performance: {
      now: () => now, getEntriesByName: () => [],
      getEntriesByType: (type: string) => type === 'navigation' ? [{ responseEnd: 12 }] : []
    },
    requestAnimationFrame: (next: () => void) => { now+=16; ++frames; next(); }
  });
  return { control, draft: () => text };
}

it('ignores the blank gate and disabled fields, waits for a frame and verifies a reversible edit', async () => {
  const { control, draft } = verifyInput(true);
  await expect(control).resolves.toMatchObject({ visible: 64, accepted: 80, kind: 'TEXTAREA' });
  expect(draft()).toBe('');
});

it('does not count an unresponsive React editor as interactive', async () => {
  await expect(verifyInput(false).control).rejects.toThrow('control');
});

it('refuses to enable simulated audio after Electron starts', () => {
  const appendSwitch = vi.fn();
  expect(() => controls.install({ isReady: () => true, commandLine: { appendSwitch } })).toThrow(/before Chromium/);
  expect(appendSwitch).not.toHaveBeenCalled();
});

// Execute the exact interaction code sent to the disposable renderer. It must
// wait for a usable control and inspect confirmation without clicking it.
function scenario(canConfirm: boolean) {
  let page = 'Today';
  let now = 0;
  const button = (textContent: string, duration: number) => ({
    textContent, getClientRects: () => [1],
    click: () => { now += duration; page = textContent; }
  });
  const confirm = { ...button('Confirm and start', 0), click: vi.fn(), disabled: !canConfirm };
  const document = {
    querySelectorAll(selector: string) {
      if (selector === '.side-rail nav button') return [button('Scout', 3), button('Workspaces', 7)];
      if (selector === '.workbench button' && page === 'Workspaces') return [button('Review launch', 5)];
      if (selector === '.ws-sheet button' && page === 'Review launch') return [confirm];
      return [];
    },
    querySelector(selector: string) {
      if (selector === '.voice-settings' && page === 'Scout') return { textContent: 'Test English' };
      if (selector === '.scout-form textarea:enabled') return { getClientRects: () => [1] };
      if (selector === '.workbench h1') return { textContent: 'Review your session' };
      if (selector === '.ws-sheet') return { textContent: 'Only your focus timer will start' };
      return null;
    }
  };
  const main = { webContents: { executeJavaScript: (code: string) => runInNewContext(code, {
    document, performance: { now: () => now },
    MutationObserver: class { observe() {} disconnect() {} },
    clearTimeout, setTimeout: (expire: () => void) => setTimeout(expire, 0),
    window: { cys: { getDashboard: async () => ({ activeSession: null }) } }
  }) } };
  return { confirm, result: controls.exercise({ mode: 'returning', main, mock: { lists: 0 } }) };
}

it('times layout of chat and workspace review separately and stops before launch', async () => {
  const { result, confirm } = scenario(true);
  await expect(result).resolves.toEqual({ chatMs: 3, workspaceMs: 7, reviewMs: 5, workspaceReviewMs: 12 });
  expect(confirm.click).not.toHaveBeenCalled();
});

it('a stalled workspace preview cannot be reported as a successful launch review', async () => {
  const { result, confirm } = scenario(false);
  await expect(result).rejects.toThrow(/Timed out waiting for review/);
  expect(confirm.click).not.toHaveBeenCalled();
});
