import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_WIDGETS,
  ROLE_CUSTOMIZATION_PRESETS,
  contrastRatio,
  getAccentForeground,
  resolveTheme,
  validateDashboardLayout
} from './customization_presets.js';

describe('P2.7 customization primitives', () => {
  it('defines all five role presets with workspace, ritual, duration and Scout defaults', () => {
    expect(ROLE_CUSTOMIZATION_PRESETS.map(preset => preset.id)).toEqual([
      'student', 'developer', 'freelancer', 'writer-designer', 'general'
    ]);
    for (const preset of ROLE_CUSTOMIZATION_PRESETS) {
      expect(preset.focusMinutes).toBeGreaterThan(0);
      expect(preset.breakMinutes).toBeGreaterThan(0);
      expect(preset.workspaceSuggestion.length).toBeGreaterThan(0);
      expect(preset.workspaceKind).toBeTruthy();
      expect(preset.ritualSuggestions.length).toBeGreaterThan(0);
      expect(preset.scoutAppearance.length).toBeGreaterThan(0);
    }
  });

  it('chooses accessible foreground text for all preset accents', () => {
    for (const accent of ['#000000', '#ffffff', '#6366f1', '#10b981', '#ed784b', '#d6a84b']) {
      const foreground = getAccentForeground(accent);
      expect(contrastRatio(accent, foreground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps high-contrast theme emphasis colours at WCAG AAA contrast', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeGreaterThanOrEqual(7);
    expect(contrastRatio('#000000', '#ffd700')).toBeGreaterThanOrEqual(7);
    expect(contrastRatio('#b00000', '#ffffff')).toBeGreaterThanOrEqual(7);
  });

  it('resolves system, legacy midnight and explicit high contrast modes predictably', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('midnight', false)).toBe('dark');
    expect(resolveTheme('high-contrast', false)).toBe('high-contrast');
  });

  it('persists exactly the known dashboard widgets in a user supplied order', () => {
    const reversed = [...DASHBOARD_WIDGETS].reverse().map(id => ({ id, visible: id !== 'scout' }));
    expect(validateDashboardLayout(reversed)).toEqual(reversed);
  });

  it('rejects duplicate widgets, unknown ids, malformed flags and an empty visible dashboard', () => {
    expect(() => validateDashboardLayout([{ id: 'focus', visible: true }, { id: 'focus', visible: false }])).toThrow();
    expect(() => validateDashboardLayout([{ id: 'secret', visible: true }])).toThrow();
    expect(() => validateDashboardLayout([{ id: 'focus', visible: 'yes' }])).toThrow();
    expect(() => validateDashboardLayout(DASHBOARD_WIDGETS.map(id => ({ id, visible: false })))).toThrow(/at least one/i);
  });
});
