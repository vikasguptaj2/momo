import type { P2CustomizationInput, ScoutAppearance, ThemeMode } from './types.js';

export const DASHBOARD_WIDGETS = ['focus', 'scout', 'stats', 'milestones', 'activity', 'intentions'] as const;
export type DashboardWidgetId = typeof DASHBOARD_WIDGETS[number];
export interface DashboardLayoutItem { id: DashboardWidgetId; visible: boolean }

export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayoutItem[] = DASHBOARD_WIDGETS.map(id => ({ id, visible: true }));

export function validateDashboardLayout(value: unknown): DashboardLayoutItem[] {
  if (!Array.isArray(value) || value.length !== DASHBOARD_WIDGETS.length) {
    throw new Error('Dashboard layout must contain every supported widget exactly once.');
  }
  const ids = new Set<string>();
  const layout = value.map((entry): DashboardLayoutItem => {
    if (!entry || typeof entry !== 'object') throw new Error('Dashboard layout item is invalid.');
    const candidate = entry as Record<string, unknown>;
    if (typeof candidate.id !== 'string' || !DASHBOARD_WIDGETS.includes(candidate.id as DashboardWidgetId)) {
      throw new Error('Dashboard layout contains an unsupported widget.');
    }
    if (ids.has(candidate.id)) throw new Error('Dashboard layout contains duplicate widgets.');
    if (typeof candidate.visible !== 'boolean') throw new Error('Dashboard widget visibility must be true or false.');
    ids.add(candidate.id);
    return { id: candidate.id as DashboardWidgetId, visible: candidate.visible };
  });
  if (ids.size !== DASHBOARD_WIDGETS.length) throw new Error('Dashboard layout is missing a supported widget.');
  if (!layout.some(item => item.visible)) throw new Error('At least one dashboard widget must remain visible.');
  return layout;
}

export type RoleCustomizationPresetId = 'student' | 'developer' | 'freelancer' | 'writer-designer' | 'general';
export interface RoleCustomizationPreset {
  id: RoleCustomizationPresetId;
  name: string;
  description: string;
  focusMinutes: number;
  breakMinutes: number;
  theme: ThemeMode;
  accentColor: string;
  scoutAppearance: ScoutAppearance;
  scoutIdleAnimation: 'gentle' | 'playful' | 'minimal' | 'off';
  workspaceKind: 'coding' | 'study' | 'writing' | 'design' | 'deep-work' | 'freelance';
  workspaceSuggestion: string;
  ritualSuggestions: string[];
  customDurations: Array<{ id: string; name: string; focusMinutes: number; breakMinutes: number; isDefault: boolean }>;
}

const durations = (items: Array<[string, string, number, number]>) => items.map(([id, name, focusMinutes, breakMinutes]) => ({
  id, name, focusMinutes, breakMinutes, isDefault: true
}));

export const ROLE_CUSTOMIZATION_PRESETS: RoleCustomizationPreset[] = [
  {
    id: 'student', name: 'Student', description: 'Study blocks with planned resets and a calm study companion.',
    focusMinutes: 35, breakMinutes: 10, theme: 'system', accentColor: '#2764c5', scoutAppearance: 'owl', scoutIdleAnimation: 'gentle',
    workspaceKind: 'study', workspaceSuggestion: 'A study workspace with no machine-specific paths yet; choose your apps and materials after applying.',
    ritualSuggestions: ['Choose one learning goal', 'Set out notes and references', 'Close with a quick recall review'],
    customDurations: durations([['review', 'Review', 20, 5], ['class-block', 'Class block', 45, 10], ['deep-study', 'Deep study', 60, 15]])
  },
  {
    id: 'developer', name: 'Developer', description: 'Long build sessions with room for tests, reviews, and breaks.',
    focusMinutes: 50, breakMinutes: 10, theme: 'dark', accentColor: '#16804a', scoutAppearance: 'robot', scoutIdleAnimation: 'minimal',
    workspaceKind: 'coding', workspaceSuggestion: 'A build workspace with no machine-specific paths yet; choose your editor, terminal, and repository after applying.',
    ritualSuggestions: ['Pick the next smallest code change', 'Run checks before context switching', 'Record a handoff note'],
    customDurations: durations([['quick-fix', 'Quick fix', 25, 5], ['build-sprint', 'Build sprint', 50, 10], ['deep-build', 'Deep build', 90, 20]])
  },
  {
    id: 'freelancer', name: 'Freelancer', description: 'Flexible client blocks with a clear start and handoff.',
    focusMinutes: 45, breakMinutes: 10, theme: 'light', accentColor: '#8a3f20', scoutAppearance: 'fox', scoutIdleAnimation: 'gentle',
    workspaceKind: 'freelance', workspaceSuggestion: 'A client workspace with no machine-specific paths yet; add your project and tools after applying.',
    ritualSuggestions: ['Choose the client outcome for this block', 'Check the delivery checklist', 'Write the next handoff'],
    customDurations: durations([['client-admin', 'Client admin', 25, 5], ['client-work', 'Client work', 45, 10], ['delivery', 'Delivery sprint', 75, 15]])
  },
  {
    id: 'writer-designer', name: 'Writer / Designer', description: 'Quiet creation blocks with gentle reminders to step back.',
    focusMinutes: 45, breakMinutes: 12, theme: 'warm', accentColor: '#8d3f23', scoutAppearance: 'classic', scoutIdleAnimation: 'gentle',
    workspaceKind: 'design', workspaceSuggestion: 'A creation workspace with no machine-specific paths yet; add your canvas and reference folders after applying.',
    ritualSuggestions: ['Set a tiny creative intention', 'Gather only the needed references', 'Save a stopping point'],
    customDurations: durations([['sketch', 'Sketch', 20, 5], ['create', 'Create', 45, 12], ['polish', 'Polish', 60, 15]])
  },
  {
    id: 'general', name: 'General', description: 'A balanced starting point for everyday projects and routines.',
    focusMinutes: 25, breakMinutes: 5, theme: 'system', accentColor: '#345d96', scoutAppearance: 'classic', scoutIdleAnimation: 'gentle',
    workspaceKind: 'deep-work', workspaceSuggestion: 'A balanced workspace with no machine-specific paths yet; choose a project and reference after applying.',
    ritualSuggestions: ['Pick one priority', 'Take a comfortable break', 'Note what you finished'],
    customDurations: durations([['quick', 'Quick sprint', 15, 3], ['pomodoro', 'Pomodoro', 25, 5], ['deep-work', 'Deep work', 50, 10]])
  }
];

export function getRoleCustomizationPreset(id: string): RoleCustomizationPreset {
  const preset = ROLE_CUSTOMIZATION_PRESETS.find(item => item.id === id);
  if (!preset) throw new Error('Unsupported role customization preset.');
  return structuredClone(preset);
}

function toRgb(hex: string): [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Color must be a six-digit hex value.');
  return [1, 3, 5].map(index => Number.parseInt(hex.slice(index, index + 2), 16) / 255) as [number, number, number];
}

function luminance(hex: string): number {
  const channels = toRgb(hex).map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
}

export function contrastRatio(first: string, second: string): number {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

/** Chooses black or white text for accent-filled controls to meet WCAG AA. */
export function getAccentForeground(accent: string): '#000000' | '#ffffff' {
  const black = contrastRatio(accent, '#000000');
  const white = contrastRatio(accent, '#ffffff');
  return black >= white ? '#000000' : '#ffffff';
}

export function resolveTheme(mode: ThemeMode, systemDark: boolean): 'light' | 'dark' | 'high-contrast' | 'warm' | 'forest' | 'lavender' | 'nord' {
  if (mode === 'system') return systemDark ? 'dark' : 'light';
  if (mode === 'midnight') return 'dark';
  return mode;
}

export function toCustomizationInput(preset: RoleCustomizationPreset): P2CustomizationInput {
  return {
    name: preset.name,
    theme: preset.theme,
    accentColor: preset.accentColor,
    focusMinutes: preset.focusMinutes,
    breakMinutes: preset.breakMinutes,
    scoutAppearance: preset.scoutAppearance,
    scoutIdleAnimation: preset.scoutIdleAnimation,
    customDurations: preset.customDurations,
    rolePresetId: preset.id,
    workspaceSuggestion: preset.workspaceSuggestion,
    ritualSuggestions: preset.ritualSuggestions
  };
}
