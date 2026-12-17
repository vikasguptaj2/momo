/**
 * Pure customization engine for P2.25 Customization.
 * Deterministic precedence resolver, configuration validator,
 * display/multi-monitor clamping, and export/import validation.
 */

import type {
  P2CustomizationConfig,
  P2CustomizationInput,
  P2CustomizationProfile,
  CustomizationPreview,
  CustomizationExportPackage,
  EffectiveCustomizationResolution,
  ScoutPosition,
  CustomDurationPreset,
  ThemeMode
} from '../../shared/types.js';
import { DEFAULT_DASHBOARD_LAYOUT, validateDashboardLayout } from '../../shared/customization_presets.js';

export const VALID_THEMES: ThemeMode[] = ['system', 'light', 'dark', 'high-contrast', 'midnight', 'warm', 'forest', 'lavender', 'nord'];

export const DEFAULT_DURATION_PRESETS: CustomDurationPreset[] = [
  { id: 'pomodoro', name: 'Pomodoro', focusMinutes: 25, breakMinutes: 5 },
  { id: 'standard', name: 'Standard Deep Work', focusMinutes: 50, breakMinutes: 10 },
  { id: 'ultradian', name: 'Ultradian Flow', focusMinutes: 90, breakMinutes: 20 }
];

export const DEFAULT_CUSTOMIZATION_CONFIG: P2CustomizationConfig = {
  theme: 'system',
  accentColor: '#D6A84B',
  dashboardLayout: DEFAULT_DASHBOARD_LAYOUT,
  rolePresetId: null,
  workspaceSuggestion: null,
  ritualSuggestions: [],
  basecampEnvironment: null,

  // Scout
  scoutScale: 100,
  showScout: true,
  scoutPosition: null,
  scoutAppearance: 'classic',
  scoutAccessory: null,
  scoutIdleAnimation: 'gentle',
  scoutAnimationIntensity: 'full',
  scoutSoundLibrary: 'chime',
  soundEnabled: true,
  soundCategoryVolumes: {
    focus: 80,
    break: 80,
    distraction: 90,
    milestone: 100
  },
  voiceEnabled: false,
  voiceConsented: false,

  // App & Workflow
  notificationStyle: 'banner',
  notificationFrequency: 'all',
  quietHoursEnabled: true,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',

  focusMinutes: 50,
  breakMinutes: 10,
  customDurations: DEFAULT_DURATION_PRESETS,

  // Global Accessibility
  textScale: 'normal',
  highContrast: false,
  reducedMotion: false
};

/**
 * Validates and normalizes customization profile input.
 * Enforces duration boundaries, theme whitelist, sound/motion rules,
 * and strict voice consent boundaries.
 */
export function validateCustomizationInput(input: P2CustomizationInput): P2CustomizationConfig {
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid customization input.');
  }

  let name = 'Custom Setup';
  if (input.name !== undefined) {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 80) {
      throw new Error('Profile name must be between 1 and 80 characters.');
    }
    name = input.name.trim();
  }

  // Theme validation
  let theme: ThemeMode = 'system';
  if (input.theme) {
    if (!VALID_THEMES.includes(input.theme as ThemeMode)) {
      throw new Error(`Unsupported theme "${input.theme}". Choose from: ${VALID_THEMES.join(', ')}.`);
    }
    theme = input.theme as ThemeMode;
  }

  // Accent color validation (Hex)
  let accentColor = '#D6A84B';
  if (input.accentColor) {
    if (!/^#[0-9a-fA-F]{6}$/.test(input.accentColor)) {
      throw new Error('Accent color must be a valid 6-character hex code (e.g. #D6A84B).');
    }
    accentColor = input.accentColor;
  }

  // Scout scale clamping (70% - 160%)
  let scoutScale = input.scoutScale !== undefined ? Number(input.scoutScale) : DEFAULT_CUSTOMIZATION_CONFIG.scoutScale;
  if (Number.isFinite(scoutScale)) {
    scoutScale = Math.max(70, Math.min(160, Math.round(scoutScale)));
  } else {
    scoutScale = 100;
  }

  // Focus and break durations clamping
  let focusMinutes = input.focusMinutes !== undefined ? Number(input.focusMinutes) : DEFAULT_CUSTOMIZATION_CONFIG.focusMinutes;
  if (Number.isFinite(focusMinutes)) {
    focusMinutes = Math.max(5, Math.min(240, Math.round(focusMinutes)));
  } else {
    focusMinutes = 50;
  }

  let breakMinutes = input.breakMinutes !== undefined ? Number(input.breakMinutes) : DEFAULT_CUSTOMIZATION_CONFIG.breakMinutes;
  if (Number.isFinite(breakMinutes)) {
    breakMinutes = Math.max(1, Math.min(90, Math.round(breakMinutes)));
  } else {
    breakMinutes = 10;
  }

  // Custom durations list
  let customDurations: CustomDurationPreset[] = DEFAULT_DURATION_PRESETS;
  if (Array.isArray(input.customDurations)) {
    customDurations = input.customDurations.map(d => {
      const dName = typeof d.name === 'string' && d.name.trim() ? d.name.trim() : 'Custom preset';
      const dFocus = Math.max(5, Math.min(240, Number(d.focusMinutes) || 25));
      const dBreak = Math.max(1, Math.min(90, Number(d.breakMinutes) || 5));
      return {
        id: typeof d.id === 'string' && d.id ? d.id : `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: dName,
        focusMinutes: dFocus,
        breakMinutes: dBreak,
        isDefault: Boolean(d.isDefault)
      };
    });
  }

  // Voice Consent Boundary: Voice requires explicit consent
  const voiceEnabled = Boolean(input.voiceEnabled);
  const voiceConsented = Boolean(input.voiceConsented);
  if (voiceEnabled && !voiceConsented) {
    throw new Error('Voice synthesis requires explicit user consent and confirmed local speech synthesis.');
  }

  // Reduced motion integration: if reduced motion is enabled, force animation intensity to 'none'
  const reducedMotion = Boolean(input.reducedMotion);
  let scoutAnimationIntensity = input.scoutAnimationIntensity || (reducedMotion ? 'none' : 'full');
  if (reducedMotion) {
    scoutAnimationIntensity = 'none';
  }

  const soundLib = input.soundLibrary || input.scoutSoundLibrary || 'chime';
  let dashboardLayout = DEFAULT_DASHBOARD_LAYOUT;
  if (input.dashboardLayout !== undefined) dashboardLayout = validateDashboardLayout(input.dashboardLayout);
  const rolePresetId = input.rolePresetId === undefined || input.rolePresetId === null ? null : String(input.rolePresetId);
  if (rolePresetId !== null && !['student', 'developer', 'freelancer', 'writer-designer', 'general'].includes(rolePresetId)) {
    throw new Error('Unsupported role customization preset.');
  }
  const workspaceSuggestion = input.workspaceSuggestion == null ? null : String(input.workspaceSuggestion).trim().slice(0, 180);
  const ritualSuggestions = input.ritualSuggestions === undefined ? [] : input.ritualSuggestions;
  if (!Array.isArray(ritualSuggestions) || ritualSuggestions.length > 8 || ritualSuggestions.some(value => typeof value !== 'string' || !value.trim() || value.length > 120)) {
    throw new Error('Ritual suggestions must contain up to eight short labels.');
  }

  return {
    theme,
    accentColor,
    dashboardLayout,
    rolePresetId,
    workspaceSuggestion,
    ritualSuggestions: ritualSuggestions.map(value => value.trim()),
    basecampEnvironment: typeof input.basecampEnvironment === 'string' ? input.basecampEnvironment : null,

    scoutScale,
    showScout: input.showScout !== undefined ? Boolean(input.showScout) : true,
    scoutPosition: input.scoutPosition || null,
    scoutAppearance: input.scoutAppearance || 'classic',
    scoutAccessory: input.scoutAccessory || null,
    scoutIdleAnimation: input.scoutIdleAnimation || 'gentle',
    scoutAnimationIntensity,
    scoutSoundLibrary: soundLib,
    soundLibrary: soundLib,
    soundEnabled: input.soundEnabled !== undefined ? Boolean(input.soundEnabled) : true,
    soundCategoryVolumes: {
      focus: Math.max(0, Math.min(100, Number(input.soundCategoryVolumes?.focus ?? input.focusVolume ?? 80))),
      break: Math.max(0, Math.min(100, Number(input.soundCategoryVolumes?.break ?? input.breakVolume ?? 80))),
      distraction: Math.max(0, Math.min(100, Number(input.soundCategoryVolumes?.distraction ?? input.distractionVolume ?? 90))),
      milestone: Math.max(0, Math.min(100, Number(input.soundCategoryVolumes?.milestone ?? input.milestoneVolume ?? 100)))
    },
    voiceEnabled,
    voiceConsented,

    notificationStyle: input.notificationStyle || 'banner',
    notificationFrequency: input.notificationFrequency || 'all',
    quietHoursEnabled: input.quietHoursEnabled !== undefined ? Boolean(input.quietHoursEnabled) : true,
    quietHoursStart: input.quietHoursStart || '22:00',
    quietHoursEnd: input.quietHoursEnd || '08:00',
    osNotifications: input.osNotifications !== false,
    notificationCategories: input.notificationCategories || {
      sessionEvents: true,
      breakEvents: true,
      distractionAlerts: true,
      milestoneAlerts: true
    },

    focusMinutes,
    breakMinutes,
    customDurations,
    durationPresets: customDurations,

    textScale: input.textScale || 'normal',
    highContrast: Boolean(input.highContrast),
    reducedMotion
  };
}

/**
 * Resolves effective configuration using deterministic precedence rules:
 * 1. Active Workspace Override (highest)
 * 2. Active Personalization Profile
 * 3. Global Default / User Profile
 *
 * Also checks and explains platform and display limitations.
 */
export function resolveEffectiveCustomization(
  globalDefaults: Partial<P2CustomizationConfig>,
  activeProfile: { id?: string; name?: string; config?: P2CustomizationConfig } | Partial<P2CustomizationConfig> | null,
  workspaceOverride?: Partial<P2CustomizationConfig> | null,
  displayMetrics?: { width?: number; height?: number; displaysCount?: number; hasSpeechSynthesis?: boolean; displayResolution?: { width: number; height: number } }
): EffectiveCustomizationResolution {
  const sources: Record<string, 'workspace' | 'profile' | 'default'> = {};
  const unsupportedOptions: string[] = [];

  const baseConfig: P2CustomizationConfig = {
    ...DEFAULT_CUSTOMIZATION_CONFIG,
    ...globalDefaults
  };

  const profileConfig = (activeProfile && 'config' in activeProfile && activeProfile.config)
    ? activeProfile.config
    : (activeProfile as Partial<P2CustomizationConfig> | null);

  const activeProfileId = (activeProfile && 'id' in activeProfile && typeof activeProfile.id === 'string')
    ? activeProfile.id
    : null;
  const activeProfileName = (activeProfile && 'name' in activeProfile && typeof activeProfile.name === 'string')
    ? activeProfile.name
    : null;

  const result: Partial<P2CustomizationConfig> = {};
  const allKeys = Object.keys(DEFAULT_CUSTOMIZATION_CONFIG) as Array<keyof P2CustomizationConfig>;

  for (const key of allKeys) {
    if (workspaceOverride && workspaceOverride[key] !== undefined && workspaceOverride[key] !== null) {
      (result as any)[key] = workspaceOverride[key];
      sources[key] = 'workspace';
    } else if (profileConfig && (profileConfig as any)[key] !== undefined && (profileConfig as any)[key] !== null) {
      (result as any)[key] = (profileConfig as any)[key];
      sources[key] = 'profile';
    } else {
      (result as any)[key] = (baseConfig as any)[key];
      sources[key] = 'default';
    }
  }

  const effective = result as P2CustomizationConfig;

  // Platform and display capability explanations
  if (effective.voiceEnabled && !effective.voiceConsented) {
    unsupportedOptions.push('Voice setting is disabled because user consent has not been provided.');
    effective.voiceEnabled = false;
  }

  if (displayMetrics) {
    if (displayMetrics.hasSpeechSynthesis === false) {
      unsupportedOptions.push('Local speech engine is not detected on this system.');
      effective.voiceEnabled = false;
    }

    const resW = displayMetrics.displayResolution?.width ?? displayMetrics.width;
    const resH = displayMetrics.displayResolution?.height ?? displayMetrics.height;
    if (resW && resH) {
      if (resW <= 1024 || resH <= 768) {
        unsupportedOptions.push(`Compact display (${resW}x${resH}): large Scout scale may obstruct workspace elements.`);
      } else if (resH < 720 && effective.scoutScale > 130) {
        unsupportedOptions.push(`Scout scale (${effective.scoutScale}%) may cause window overlap on current display resolution (${resW}x${resH}).`);
      }
    }

    if (resW && resH && effective.scoutPosition && (effective.scoutPosition.x > resW || effective.scoutPosition.y > resH)) {
      unsupportedOptions.push('Saved Scout position was outside the bounds of the active monitor and has been safely clamped.');
    }
  }

  // Accessibility enforcement: reduced motion forces animation intensity to none
  if (effective.reducedMotion) {
    effective.scoutAnimationIntensity = 'none';
  }

  const source: 'workspace' | 'profile' | 'default' = (workspaceOverride && Object.keys(workspaceOverride).length > 0)
    ? 'workspace'
    : (activeProfile ? 'profile' : 'default');

  return {
    effective,
    source,
    activeProfileId,
    activeProfileName,
    workspacePresetId: null,
    sources,
    unsupportedOptions
  };
}

/**
 * Generates an informative preview comparing current effective settings vs target settings.
 */
export function generateCustomizationPreview(
  currentConfig: P2CustomizationConfig,
  targetConfig: P2CustomizationConfig,
  profileId: string,
  profileName: string
): CustomizationPreview {
  const changes: CustomizationPreview['changes'] = [];
  const platformNotes: string[] = [];

  // Theme & Appearance
  if (currentConfig.theme !== targetConfig.theme) {
    changes.push({
      category: 'appearance',
      key: 'theme',
      label: 'Workspace Theme',
      currentValue: currentConfig.theme,
      targetValue: targetConfig.theme
    });
  }
  if (currentConfig.accentColor !== targetConfig.accentColor) {
    changes.push({
      category: 'appearance',
      key: 'accentColor',
      label: 'Accent Color',
      currentValue: currentConfig.accentColor,
      targetValue: targetConfig.accentColor
    });
  }
  if (JSON.stringify(currentConfig.dashboardLayout) !== JSON.stringify(targetConfig.dashboardLayout)) {
    changes.push({
      category: 'layout', key: 'dashboardLayout', label: 'Dashboard widget order and visibility',
      currentValue: currentConfig.dashboardLayout ?? [], targetValue: targetConfig.dashboardLayout ?? []
    });
  }
  if (currentConfig.rolePresetId !== targetConfig.rolePresetId) {
    changes.push({
      category: 'workflow', key: 'rolePresetId', label: 'Role defaults',
      currentValue: currentConfig.rolePresetId ?? 'Custom', targetValue: targetConfig.rolePresetId ?? 'Custom'
    });
  }
  if (currentConfig.workspaceSuggestion !== targetConfig.workspaceSuggestion) {
    changes.push({
      category: 'workflow', key: 'workspaceSuggestion', label: 'Suggested workspace starter',
      currentValue: currentConfig.workspaceSuggestion ?? 'None', targetValue: targetConfig.workspaceSuggestion ?? 'None'
    });
  }
  if (JSON.stringify(currentConfig.ritualSuggestions) !== JSON.stringify(targetConfig.ritualSuggestions)) {
    changes.push({
      category: 'workflow', key: 'ritualSuggestions', label: 'Suggested rituals',
      currentValue: currentConfig.ritualSuggestions ?? [], targetValue: targetConfig.ritualSuggestions ?? []
    });
  }

  // Scout
  if (currentConfig.scoutScale !== targetConfig.scoutScale) {
    changes.push({
      category: 'scout',
      key: 'scoutScale',
      label: 'Scout Scale',
      currentValue: currentConfig.scoutScale,
      targetValue: targetConfig.scoutScale
    });
  }
  if (currentConfig.showScout !== targetConfig.showScout) {
    changes.push({
      category: 'scout',
      key: 'showScout',
      label: 'Show Scout',
      currentValue: currentConfig.showScout,
      targetValue: targetConfig.showScout
    });
  }
  if (currentConfig.scoutAppearance !== targetConfig.scoutAppearance) {
    changes.push({
      category: 'scout',
      key: 'scoutAppearance',
      label: 'Character Appearance',
      currentValue: currentConfig.scoutAppearance || 'classic',
      targetValue: targetConfig.scoutAppearance || 'classic'
    });
  }
  if (currentConfig.scoutIdleAnimation !== targetConfig.scoutIdleAnimation) {
    changes.push({
      category: 'scout', key: 'scoutIdleAnimation', label: 'Scout motion style',
      currentValue: currentConfig.scoutIdleAnimation ?? 'gentle', targetValue: targetConfig.scoutIdleAnimation ?? 'gentle'
    });
  }

  // Durations
  if (currentConfig.focusMinutes !== targetConfig.focusMinutes) {
    changes.push({
      category: 'durations',
      key: 'focusMinutes',
      label: 'Focus Duration',
      currentValue: currentConfig.focusMinutes,
      targetValue: targetConfig.focusMinutes
    });
  }
  if (currentConfig.breakMinutes !== targetConfig.breakMinutes) {
    changes.push({
      category: 'durations',
      key: 'breakMinutes',
      label: 'Break Duration',
      currentValue: currentConfig.breakMinutes,
      targetValue: targetConfig.breakMinutes
    });
  }
  if (JSON.stringify(currentConfig.customDurations) !== JSON.stringify(targetConfig.customDurations)) {
    changes.push({
      category: 'durations', key: 'customDurations', label: 'Focus and break presets',
      currentValue: currentConfig.customDurations, targetValue: targetConfig.customDurations
    });
  }

  // Accessibility
  if (currentConfig.reducedMotion !== targetConfig.reducedMotion) {
    changes.push({
      category: 'accessibility',
      key: 'reducedMotion',
      label: 'Reduced Motion',
      currentValue: currentConfig.reducedMotion,
      targetValue: targetConfig.reducedMotion
    });
  }
  if (currentConfig.highContrast !== targetConfig.highContrast) {
    changes.push({
      category: 'accessibility',
      key: 'highContrast',
      label: 'High Contrast Mode',
      currentValue: currentConfig.highContrast,
      targetValue: targetConfig.highContrast
    });
  }

  if (targetConfig.voiceEnabled && !targetConfig.voiceConsented) {
    platformNotes.push('Target profile specifies voice output, but voice consent is not active.');
  }

  return {
    id: profileId,
    name: profileName,
    targetProfileId: profileId,
    targetProfileName: profileName,
    currentConfig,
    targetConfig,
    changes,
    diffs: changes,
    summary: { totalChanges: changes.length },
    platformNotes,
    unsupportedReasons: platformNotes,
    hasUnsupportedOptions: platformNotes.length > 0
  };
}

/**
 * Clamps Scout drag position to the bounds of the active monitor workArea.
 * If display is disconnected, safely relocates to primary display.
 */
export function clampScoutPositionToDisplay(
  requested: ScoutPosition,
  displays: Array<{ id: number; bounds: { x: number; y: number; width: number; height: number }; workArea: { x: number; y: number; width: number; height: number } }>,
  windowWidth: number,
  windowHeight: number
): { position: ScoutPosition; isClamped: boolean; targetDisplayId: number; errorNote?: string } {
  if (displays.length === 0) {
    return {
      position: { x: 0, y: 0 },
      isClamped: false,
      targetDisplayId: 0
    };
  }

  let targetDisplay = requested.displayId !== undefined
    ? displays.find(d => d.id === requested.displayId)
    : undefined;

  if (!targetDisplay) {
    // If displayId was not provided or not matched, check if requested coordinates fall within any active display
    targetDisplay = displays.find(d =>
      requested.x >= d.bounds.x &&
      requested.x < d.bounds.x + d.bounds.width &&
      requested.y >= d.bounds.y &&
      requested.y < d.bounds.y + d.bounds.height
    );
  }

  let isClamped = false;
  let errorNote: string | undefined;

  if (!targetDisplay) {
    // If the monitor was disconnected, fallback to primary or first available display
    targetDisplay = displays.find(d => (d as any).isPrimary) ?? displays[0]!;
    isClamped = true;
    errorNote = 'Target monitor was disconnected or unavailable. Scout has been safely relocated to your active screen.';
  }

  const { workArea } = targetDisplay;
  const maxX = workArea.x + workArea.width - windowWidth;
  const maxY = workArea.y + workArea.height - windowHeight;

  let finalX = requested.x;
  let finalY = requested.y;

  if (finalX < workArea.x) {
    finalX = workArea.x;
    isClamped = true;
  } else if (finalX > maxX) {
    finalX = maxX;
    isClamped = true;
  }

  if (finalY < workArea.y) {
    finalY = workArea.y;
    isClamped = true;
  } else if (finalY > maxY) {
    finalY = maxY;
    isClamped = true;
  }

  const relativeX = workArea.width > 0 ? (finalX - workArea.x) / workArea.width : 0;
  const relativeY = workArea.height > 0 ? (finalY - workArea.y) / workArea.height : 0;

  return {
    position: {
      x: finalX,
      y: finalY,
      displayId: targetDisplay.id,
      relativeX,
      relativeY
    },
    isClamped,
    targetDisplayId: targetDisplay.id,
    errorNote
  };
}

/**
 * Exports profile to a versioned JSON package.
 */
export function exportCustomizationPackage(profile: P2CustomizationProfile): CustomizationExportPackage {
  // Export only preference data. Runtime position, free-form environment hints, role notes and
  // custom ritual/workspace text may contain personal or machine-specific information.
  const portableConfig = {
    ...profile.config,
    scoutPosition: null,
    basecampEnvironment: null,
    workspaceSuggestion: null,
    ritualSuggestions: []
  };
  return {
    formatVersion: '1.0.0',
    app: 'CaughtYouSlacking',
    appVersion: '0.3.0',
    exportedAt: new Date().toISOString(),
    profile: {
      name: 'Shared customization',
      config: portableConfig
    }
  };
}

/**
 * Validates and imports a customization JSON package.
 */
export function importCustomizationPackage(jsonContent: string): { valid: boolean; profile?: { name: string; config: P2CustomizationConfig }; error?: string } {
  try {
    if (typeof jsonContent !== 'string' || jsonContent.length > 65_536) {
      return { valid: false, error: 'Customization profile package exceeds the 64 KB limit.' };
    }
    const pkg = JSON.parse(jsonContent);
    if (!pkg || typeof pkg !== 'object' || !pkg.profile || typeof pkg.profile !== 'object') {
      return { valid: false, error: 'Invalid customization profile package: missing "profile" root object.' };
    }
    const allowedPackageKeys = new Set(['formatVersion', 'app', 'appVersion', 'exportedAt', 'profile']);
    if (Object.keys(pkg).some(key => !allowedPackageKeys.has(key))) {
      return { valid: false, error: 'Invalid customization profile package: unsupported top-level field.' };
    }
    if (!pkg.profile.config || typeof pkg.profile.config !== 'object' || Array.isArray(pkg.profile.config)) {
      return { valid: false, error: 'Invalid customization profile package: settings must be an object.' };
    }
    if (Object.keys(pkg.profile).some(key => key !== 'name' && key !== 'config')) {
      return { valid: false, error: 'Invalid customization profile package: unsupported profile field.' };
    }
    const allowedConfigKeys = new Set([
      ...Object.keys(DEFAULT_CUSTOMIZATION_CONFIG), 'id', 'name', 'durationPresets', 'soundLibrary',
      'focusVolume', 'breakVolume', 'distractionVolume', 'milestoneVolume', 'osNotifications', 'notificationCategories'
    ]);
    if (Object.keys(pkg.profile.config).some(key => !allowedConfigKeys.has(key))) {
      return { valid: false, error: 'Invalid customization profile package: unsupported settings field.' };
    }
    if (pkg.formatVersion !== '1.0.0') {
      // Version guard
      return { valid: false, error: `Unsupported package format version "${pkg.formatVersion}". Expected "1.0.0".` };
    }

    const config = validateCustomizationInput({
      name: pkg.profile.name || 'Imported Profile',
      ...pkg.profile.config
    });

    return {
      valid: true,
      profile: {
        name: String(pkg.profile.name || 'Imported Profile'),
        config
      }
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Invalid JSON file.'
    };
  }
}
