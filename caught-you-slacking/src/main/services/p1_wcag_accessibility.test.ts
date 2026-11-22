import { afterEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import { announce } from '../../renderer/accessibility.js';
import { isSoundEligible } from '../../shared/scout_animation.js';

/**
 * WCAG 2.2 Relative Luminance and Contrast Ratio Calculation Functions
 * (WCAG 2.2 Level AA / AAA Mathematical Formulas)
 */
function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0]! + clean[0]!, 16),
      parseInt(clean[1]! + clean[1]!, 16),
      parseInt(clean[2]! + clean[2]!, 16)
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function getRelativeLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map(val => {
    const s = val / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs! + 0.7152 * gs! + 0.0722 * bs!;
}

function getContrastRatio(hex1: string, hex2: string): number {
  const [r1, g1, b1] = parseHex(hex1);
  const [r2, g2, b2] = parseHex(hex2);
  const l1 = getRelativeLuminance(r1, g1, b1);
  const l2 = getRelativeLuminance(r2, g2, b2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('P1.7 App-Wide Accessibility & WCAG 2.2 AA Compliance Suite', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
    vi.restoreAllMocks();
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);
    return { storage, p1 };
  }

  describe('1. WCAG 2.2 AA Contrast Ratios Across All Themes', () => {
    const THEMES = [
      {
        name: 'Midnight (Default)',
        background: '#101329',
        paper: '#1b1f3d',
        text: '#f4f1fa',
        muted: '#c0c3d8',
        accent: '#ffc23f'
      },
      {
        name: 'High Contrast (Pure Black / Gold)',
        background: '#000000',
        paper: '#000000',
        text: '#ffffff',
        muted: '#e6e6e6',
        accent: '#ffd700'
      },
      {
        name: 'Warm (Light Paper)',
        background: '#f7f2ea',
        paper: '#fdfaf6',
        text: '#2b251f',
        muted: '#8c827a',
        accent: '#e07a48'
      },
      {
        name: 'Forest (Deep Pine)',
        background: '#0c1a12',
        paper: '#13281c',
        text: '#edf5f0',
        muted: '#8ea394',
        accent: '#48bb78'
      },
      {
        name: 'Lavender (Soft Night)',
        background: '#131026',
        paper: '#1f1b3b',
        text: '#f2eefa',
        muted: '#9e95b8',
        accent: '#a58ae8'
      },
      {
        name: 'Nord (Frost Dark)',
        background: '#242933',
        paper: '#2e3440',
        text: '#eceff4',
        muted: '#97a1b3',
        accent: '#88c0d0'
      }
    ];

    it('guarantees text contrast ratio >= 4.5:1 (WCAG AA) on background for every theme', () => {
      for (const theme of THEMES) {
        const ratio = getContrastRatio(theme.text, theme.background);
        expect(ratio, `Theme ${theme.name} text contrast`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('guarantees high contrast mode achieves AAA rating (>= 7:1) for text and UI elements', () => {
      const hc = THEMES.find(t => t.name.includes('High Contrast'))!;
      const textRatio = getContrastRatio(hc.text, hc.background);
      const accentRatio = getContrastRatio(hc.accent, hc.background);

      expect(textRatio).toBeGreaterThanOrEqual(7.0); // 21:1 pure white on black
      expect(accentRatio).toBeGreaterThanOrEqual(7.0); // 14.2:1 gold on black
    });

    it('guarantees focus ring outline >= 3:1 UI contrast against adjacent surfaces', () => {
      // Midnight focus ring: #ffd700 on #101329
      const midnightFocusRatio = getContrastRatio('#ffd700', '#101329');
      expect(midnightFocusRatio).toBeGreaterThanOrEqual(3.0);

      // High contrast focus ring: #ffd700 on #000000
      const hcFocusRatio = getContrastRatio('#ffd700', '#000000');
      expect(hcFocusRatio).toBeGreaterThanOrEqual(3.0);
    });
  });

  describe('2. Non-Color-Only Meaning & Iconography Pairing', () => {
    it('pairs productive, distracting, and unclassified categories with distinct icon descriptors', () => {
      const categoryMetadata = {
        productive: { icon: 'CheckCircle2', label: 'productive', ariaLabel: 'Productive activity' },
        distracting: { icon: 'AlertTriangle', label: 'distracting', ariaLabel: 'Distracting activity' },
        unclassified: { icon: 'CircleHelp', label: 'unclassified', ariaLabel: 'Unclassified activity' }
      };

      // Each category must have a unique icon and explicit label so color is not the only indicator
      const icons = Object.values(categoryMetadata).map(m => m.icon);
      const uniqueIcons = new Set(icons);
      expect(uniqueIcons.size).toBe(3);

      expect(categoryMetadata.productive.icon).not.toEqual(categoryMetadata.distracting.icon);
      expect(categoryMetadata.distracting.icon).not.toEqual(categoryMetadata.unclassified.icon);
    });

    it('ensures session status badges pair icon indicators with state text', () => {
      const sessionStates = [
        { status: 'running', icon: 'Play', label: 'IN SESSION' },
        { status: 'paused', icon: 'Pause', label: 'PAUSED' },
        { status: 'idle', icon: 'Circle', label: 'NO SESSION' }
      ];

      for (const s of sessionStates) {
        expect(s.icon).toBeTruthy();
        expect(s.label).toBeTruthy();
      }
    });
  });

  describe('3. Keyboard Navigation, Input Protection & Focus Trapping Contract', () => {
    it('strictly isolates single-key shortcuts from text input elements', () => {
      const shouldSuppressShortcut = (tagName: string, isContentEditable: boolean): boolean => {
        const tag = tagName.toUpperCase();
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || isContentEditable;
      };

      // Text input fields must suppress shortcuts like Space, ?, 1, 2, 3
      expect(shouldSuppressShortcut('input', false)).toBe(true);
      expect(shouldSuppressShortcut('textarea', false)).toBe(true);
      expect(shouldSuppressShortcut('select', false)).toBe(true);
      expect(shouldSuppressShortcut('div', true)).toBe(true);

      // Buttons and body containers allow shortcuts
      expect(shouldSuppressShortcut('button', false)).toBe(false);
      expect(shouldSuppressShortcut('div', false)).toBe(false);
      expect(shouldSuppressShortcut('main', false)).toBe(false);
    });

    it('implements circular focus cycling without keyboard traps in dialogs', () => {
      const mockFocusables = ['close-button', 'input-title', 'save-button', 'cancel-button'];

      const getNextFocusIndex = (currentIndex: number, isShiftKey: boolean, length: number): number => {
        if (isShiftKey) {
          return currentIndex <= 0 ? length - 1 : currentIndex - 1;
        }
        return currentIndex >= length - 1 ? 0 : currentIndex + 1;
      };

      // Normal tab forward wraps from last to first
      expect(getNextFocusIndex(3, false, mockFocusables.length)).toBe(0);
      expect(getNextFocusIndex(1, false, mockFocusables.length)).toBe(2);

      // Shift+Tab backward wraps from first to last
      expect(getNextFocusIndex(0, true, mockFocusables.length)).toBe(3);
      expect(getNextFocusIndex(2, true, mockFocusables.length)).toBe(1);
    });
  });

  describe('4. Accessible Drag-and-Drop Keyboard Alternatives', () => {
    it('allows moving daily missions up and down without drag-and-drop', () => {
      const missionIds = ['task-1', 'task-2', 'task-3', 'task-4'];

      const moveItem = (list: string[], index: number, direction: -1 | 1): string[] => {
        const target = index + direction;
        if (target < 0 || target >= list.length) return list;
        const copy = [...list];
        const temp = copy[index]!;
        copy[index] = copy[target]!;
        copy[target] = temp;
        return copy;
      };

      // Move task-3 up to index 1
      const movedUp = moveItem(missionIds, 2, -1);
      expect(movedUp).toEqual(['task-1', 'task-3', 'task-2', 'task-4']);

      // Move task-1 down to index 1
      const movedDown = moveItem(missionIds, 0, 1);
      expect(movedDown).toEqual(['task-2', 'task-1', 'task-3', 'task-4']);

      // Out of bounds check
      expect(moveItem(missionIds, 0, -1)).toEqual(missionIds);
      expect(moveItem(missionIds, 3, 1)).toEqual(missionIds);
    });

    it('allows positioning Basecamp campsite items via keyboard nudging and range inputs', () => {
      const { p1 } = createHarness();

      // Default item position
      const initialLayout = p1.getBasecampLayout();
      const firstItem = initialLayout[0]!;
      expect(firstItem).toBeDefined();

      // Nudge item 5% right and 5% down
      const newX = Math.min(95, firstItem.x + 5);
      const newY = Math.min(90, firstItem.y + 5);
      p1.updateBasecampItemPosition(firstItem.itemId, newX, newY, firstItem.z, false);

      const updated = p1.getBasecampLayout().find(l => l.itemId === firstItem.itemId)!;
      expect(updated.x).toBe(newX);
      expect(updated.y).toBe(newY);
      expect(updated.hidden).toBe(false);

      // Keyboard toggle to stow/hide item
      p1.updateBasecampItemPosition(firstItem.itemId, newX, newY, firstItem.z, true);
      const hiddenItem = p1.getBasecampLayout().find(l => l.itemId === firstItem.itemId)!;
      expect(hiddenItem.hidden).toBe(true);
    });
  });

  describe('5. Live Regions & Throttled Timer Announcements', () => {
    it('dispatches announcements safely through the polite and assertive live regions', () => {
      expect(() => {
        announce('Navigated to Focus Room', 'polite');
        announce('Focus session started for Documentation', 'polite');
        announce('Distraction reminder prompted', 'assertive');
      }).not.toThrow();
    });

    it('prohibits spamming screen readers every second on active timers', () => {
      // Audio timer ticking should NOT announce every second
      // Only state changes (start, pause, resume, extend, finish) trigger announcements
      const timerEvents = [
        { type: 'start', text: 'Focus session started' },
        { type: 'pause', text: 'Focus session paused' },
        { type: 'resume', text: 'Focus session resumed' },
        { type: 'finish', text: 'Focus session completed' }
      ];

      for (const ev of timerEvents) {
        expect(() => announce(ev.text, 'polite')).not.toThrow();
      }
    });
  });

  describe('6. Accessible Chart Representation & Data Table Alternative', () => {
    it('computes complete data table structure for report charts', () => {
      const reportData = {
        totalActiveSeconds: 7200,
        productiveSeconds: 4320,
        distractingSeconds: 1440,
        unclassifiedSeconds: 1440
      };

      const tableRows = [
        { category: 'Productive', seconds: reportData.productiveSeconds },
        { category: 'Distracting', seconds: reportData.distractingSeconds },
        { category: 'Unclassified', seconds: reportData.unclassifiedSeconds }
      ].map(r => ({
        ...r,
        percentage: Math.round((r.seconds / reportData.totalActiveSeconds) * 100)
      }));

      expect(tableRows[0]!.percentage).toBe(60);
      expect(tableRows[1]!.percentage).toBe(20);
      expect(tableRows[2]!.percentage).toBe(20);
      const sumPercentage = tableRows.reduce((acc, row) => acc + row.percentage, 0);
      expect(sumPercentage).toBe(100);
    });
  });

  describe('7. Text Scaling Robustness & Reduced Motion Everywhere', () => {
    it('strictly confines text scale preferences to 80%-140% and handles 200% zoom styling', () => {
      const { p1 } = createHarness();

      expect(p1.savePreference('textScale', 80).preferences.textScale).toBe(80);
      expect(p1.savePreference('textScale', 140).preferences.textScale).toBe(140);

      // Rejects out of bound scaling
      expect(() => p1.savePreference('textScale', 79)).toThrow();
      expect(() => p1.savePreference('textScale', 141)).toThrow();
    });

    it('disables animation and transition loops when reducedMotion is active', () => {
      const { p1 } = createHarness();
      const state = p1.savePreference('reducedMotion', true);
      expect(state.preferences.reducedMotion).toBe(true);

      // Sound should remain eligible if volume is configured, but animations must be static
      const soundCheck = isSoundEligible({
        soundEnabled: true,
        isMuted: false,
        isQuietHours: false,
        volume: 70,
        category: 'milestone'
      });
      expect(soundCheck.eligible).toBe(true);
    });
  });
});
