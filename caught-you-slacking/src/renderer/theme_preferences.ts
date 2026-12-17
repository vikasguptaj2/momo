import { getAccentForeground, resolveTheme } from '../shared/customization_presets.js';
import type { ThemeMode } from '../shared/types.js';

export function applyThemePreferences(config: Record<string, unknown> = {}, preferenceHighContrast = false): void {
  const root = document.documentElement;
  const mode = typeof config.theme === 'string' ? config.theme as ThemeMode : 'system';
  const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  const resolved = resolveTheme(mode, systemDark);
  root.dataset.cysTheme = resolved;
  root.dataset.cysThemeMode = mode;
  const osHighContrast = Boolean(
    window.matchMedia?.('(forced-colors: active)').matches ||
    window.matchMedia?.('(prefers-contrast: more)').matches
  );
  root.dataset.cysHighContrast = String(mode === 'high-contrast' || Boolean(config.highContrast) || preferenceHighContrast || osHighContrast);
  if (typeof config.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(config.accentColor)) {
    root.style.setProperty('--cys-accent', config.accentColor);
    root.style.setProperty('--cys-accent-foreground', getAccentForeground(config.accentColor));
  } else {
    root.style.removeProperty('--cys-accent');
    root.style.removeProperty('--cys-accent-foreground');
  }
}
