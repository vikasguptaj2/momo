import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { P2Service } from './p2.js';
import {
  validateCustomizationInput,
  resolveEffectiveCustomization,
  generateCustomizationPreview,
  clampScoutPositionToDisplay,
  exportCustomizationPackage,
  importCustomizationPackage,
  DEFAULT_CUSTOMIZATION_CONFIG
} from '../engines/customization_engine.js';
import type { P2CustomizationConfig, P2CustomizationInput, ScoutPosition } from '../../shared/types.js';

describe('P2.25 Customization & Personalization', () => {
  let storage: Storage | undefined;
  let p2: P2Service;
  const vault = { encrypt: (s: string) => s, decrypt: (s: string) => s };

  beforeEach(() => {
    storage = new Storage(':memory:');
    p2 = new P2Service(storage.raw, vault, storage);
  });

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  describe('Validation & Guardrails', () => {
    it('validates and clamps ranges for Scout scale, focus duration, and break duration', () => {
      const valid = validateCustomizationInput({
        scoutScale: 120,
        focusMinutes: 45,
        breakMinutes: 15,
        accentColor: '#3b82f6'
      });
      expect(valid.scoutScale).toBe(120);
      expect(valid.focusMinutes).toBe(45);
      expect(valid.breakMinutes).toBe(15);
      expect(valid.accentColor).toBe('#3b82f6');
    });

    it('clamps out-of-range Scout scale (70% - 160%) and durations', () => {
      const clamped = validateCustomizationInput({
        scoutScale: 300, // Should clamp to 160
        focusMinutes: 1000, // Should clamp to 240
        breakMinutes: -5 // Should clamp to 1
      });
      expect(clamped.scoutScale).toBe(160);
      expect(clamped.focusMinutes).toBe(240);
      expect(clamped.breakMinutes).toBe(1);
    });

    it('rejects unsupported environment themes', () => {
      expect(() => {
        validateCustomizationInput({ theme: 'neon-cyberpunk' as any });
      }).toThrow(/Unsupported theme/);
    });

    it('enforces strict voice consent guardrail', () => {
      // Voice enabled without explicit consent must throw
      expect(() => {
        validateCustomizationInput({
          voiceEnabled: true,
          voiceConsented: false
        });
      }).toThrow(/Voice synthesis requires explicit user consent/);

      // Voice enabled with consent succeeds
      const approved = validateCustomizationInput({
        voiceEnabled: true,
        voiceConsented: true
      });
      expect(approved.voiceEnabled).toBe(true);
      expect(approved.voiceConsented).toBe(true);
    });

    it('integrates with reduced motion and clamps animation intensity to none', () => {
      const config = validateCustomizationInput({
        reducedMotion: true,
        scoutAnimationIntensity: 'full'
      });
      expect(config.reducedMotion).toBe(true);
      expect(config.scoutAnimationIntensity).toBe('none');
    });
  });

  describe('Deterministic Precedence Hierarchy', () => {
    it('resolves precedence: Workspace Override > Active Profile > Global Defaults', () => {
      const globalDefaults: Partial<P2CustomizationConfig> = {
        theme: 'midnight',
        scoutScale: 100,
        focusMinutes: 25,
        breakMinutes: 5
      };

      const profileConfig: Partial<P2CustomizationConfig> = {
        theme: 'forest',
        scoutScale: 110,
        focusMinutes: 50,
        breakMinutes: 10
      };

      const workspaceOverride: Partial<P2CustomizationConfig> = {
        theme: 'nord',
        focusMinutes: 90
      };

      // 1. With workspace override active
      const resWithWs = resolveEffectiveCustomization(globalDefaults, profileConfig, workspaceOverride);
      expect(resWithWs.source).toBe('workspace');
      expect(resWithWs.effective.theme).toBe('nord'); // from workspace
      expect(resWithWs.effective.focusMinutes).toBe(90); // from workspace
      expect(resWithWs.effective.scoutScale).toBe(110); // inherited from profile
      expect(resWithWs.effective.breakMinutes).toBe(10); // inherited from profile

      // 2. With profile only
      const resProfileOnly = resolveEffectiveCustomization(globalDefaults, profileConfig);
      expect(resProfileOnly.source).toBe('profile');
      expect(resProfileOnly.effective.theme).toBe('forest');
      expect(resProfileOnly.effective.focusMinutes).toBe(50);
      expect(resProfileOnly.effective.breakMinutes).toBe(10);

      // 3. Defaults only
      const resDefault = resolveEffectiveCustomization(globalDefaults, null);
      expect(resDefault.source).toBe('default');
      expect(resDefault.effective.theme).toBe('midnight');
      expect(resDefault.effective.focusMinutes).toBe(25);
    });

    it('flags unsupported options for the current display or speech synthesis environment', () => {
      const res = resolveEffectiveCustomization(
        {},
        { voiceEnabled: true, voiceConsented: true, scoutScale: 150 },
        undefined,
        { hasSpeechSynthesis: false, displayResolution: { width: 1024, height: 768 } }
      );

      expect(res.unsupportedOptions.length).toBeGreaterThan(0);
      expect(res.effective.voiceEnabled).toBe(false); // Forced false due to missing engine
      expect(res.unsupportedOptions.some(o => o.includes('Local speech engine is not detected'))).toBe(true);
      expect(res.unsupportedOptions.some(o => o.includes('Compact display'))).toBe(true);
    });
  });

  describe('Diff Preview Generation', () => {
    it('generates structured property diffs between current and target profile', () => {
      const current = { ...DEFAULT_CUSTOMIZATION_CONFIG, theme: 'midnight' as const, scoutScale: 100, focusMinutes: 25 };
      const target = { ...DEFAULT_CUSTOMIZATION_CONFIG, theme: 'warm' as const, scoutScale: 125, focusMinutes: 60 };

      const preview = generateCustomizationPreview(current, target, 'warm-profile', 'Warm Sunset');
      expect(preview.targetProfileId).toBe('warm-profile');
      expect(preview.targetProfileName).toBe('Warm Sunset');
      expect(preview.summary.totalChanges).toBe(3);

      const themeDiff = preview.diffs.find(d => d.key === 'theme');
      expect(themeDiff?.currentValue).toBe('midnight');
      expect(themeDiff?.targetValue).toBe('warm');

      const scaleDiff = preview.diffs.find(d => d.key === 'scoutScale');
      expect(scaleDiff?.currentValue).toBe(100);
      expect(scaleDiff?.targetValue).toBe(125);

      const focusDiff = preview.diffs.find(d => d.key === 'focusMinutes');
      expect(focusDiff?.currentValue).toBe(25);
      expect(focusDiff?.targetValue).toBe(60);
    });
  });

  describe('Scout Placement & Multi-Monitor Clamping', () => {
    const mockDisplays = [
      { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
      { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } }
    ];

    it('preserves valid positions within secondary monitor work area', () => {
      const position: ScoutPosition = { x: 2100, y: 200, displayId: 2, relativeX: 0.1, relativeY: 0.1 };
      const clamped = clampScoutPositionToDisplay(position, mockDisplays, 340, 390);

      expect(clamped.isClamped).toBe(false);
      expect(clamped.position.x).toBe(2100);
      expect(clamped.position.y).toBe(200);
      expect(clamped.targetDisplayId).toBe(2);
    });

    it('safely clamps position within workArea if window would hang off edge', () => {
      const offEdge: ScoutPosition = { x: 1800, y: 900, displayId: 1 };
      const clamped = clampScoutPositionToDisplay(offEdge, mockDisplays, 340, 390);

      expect(clamped.isClamped).toBe(true);
      expect(clamped.position.x).toBeLessThanOrEqual(1920 - 340);
      expect(clamped.position.y).toBeLessThanOrEqual(1040 - 390);
    });

    it('safely relocates Scout to primary monitor if secondary monitor is disconnected', () => {
      const savedOnMonitor2: ScoutPosition = { x: 2500, y: 400, displayId: 2, relativeX: 0.8, relativeY: 0.8 };
      // Monitor 2 disconnected: only monitor 1 remains
      const singleMonitor = [mockDisplays[0]!];

      const clamped = clampScoutPositionToDisplay(savedOnMonitor2, singleMonitor, 340, 390);
      expect(clamped.isClamped).toBe(true);
      expect(clamped.targetDisplayId).toBe(1);
      expect(clamped.errorNote).toMatch(/disconnected or unavailable/);
      expect(clamped.position.x).toBeGreaterThanOrEqual(0);
      expect(clamped.position.x).toBeLessThanOrEqual(1920 - 340);
    });
  });

  describe('Versioned Profile Export & Import', () => {
    it('exports a versioned JSON package and imports it back with schema validation', () => {
      const original = p2.saveCustomization({
        name: 'Deep Studio',
        theme: 'forest',
        accentColor: '#10b981',
        scoutScale: 115,
        focusMinutes: 60,
        breakMinutes: 12,
        soundLibrary: 'wooden'
      });

      const jsonStr = p2.exportCustomization(original.id);
      expect(jsonStr).toContain('"formatVersion": "1.0.0"');
      expect(jsonStr).toContain('"app": "CaughtYouSlacking"');

      // Import under a different name
      const parsed = JSON.parse(jsonStr);
      parsed.profile.name = 'Imported Deep Studio';

      const imported = p2.importCustomization(JSON.stringify(parsed));
      expect(imported.name).toBe('Imported Deep Studio');
      expect(imported.config.theme).toBe('forest');
      expect(imported.config.accentColor).toBe('#10b981');
      expect(imported.config.scoutScale).toBe(115);
      expect(imported.config.focusMinutes).toBe(60);
      expect(imported.config.soundLibrary).toBe('wooden');
    });

    it('rejects corrupt or invalid customization import packages', () => {
      expect(() => {
        p2.importCustomization('invalid json string');
      }).toThrow();

      expect(() => {
        p2.importCustomization(JSON.stringify({ formatVersion: '99.0.0' }));
      }).toThrow(/Invalid customization profile package/);
    });

    it('rejects oversized imports and unrecognized fields instead of silently importing extras', () => {
      expect(() => p2.importCustomization(' '.repeat(65_537))).toThrow(/64 KB limit/);
      expect(() => p2.importCustomization(JSON.stringify({
        formatVersion: '1.0.0',
        profile: { name: 'Unsafe', config: { theme: 'dark', cloudToken: 'must not be imported' } }
      }))).toThrow(/unsupported settings field/i);
    });
  });

  describe('Profile Persistence & CRUD across Restart', () => {
    it('creates, renames, duplicates, activates, and deletes profiles', () => {
      // 1. Create
      const created = p2.saveCustomization({
        name: 'Flow Focus',
        theme: 'lavender',
        scoutScale: 90,
        focusMinutes: 40,
        breakMinutes: 8
      });
      expect(created.id).toBeDefined();
      expect(created.name).toBe('Flow Focus');

      // 2. Activate & verify persistence
      p2.activateCustomization(created.id);
      const active = p2.getActiveCustomization();
      expect(active).not.toBeNull();
      expect(active?.id).toBe(created.id);
      expect(active?.config.theme).toBe('lavender');

      // 3. Rename
      const renamed = p2.renameCustomization(created.id, 'Super Flow');
      expect(renamed.name).toBe('Super Flow');

      // 4. Duplicate
      const dup = p2.duplicateCustomization(created.id);
      expect(dup.id).not.toBe(created.id);
      expect(dup.name).toBe('Super Flow (Copy)');
      expect(dup.config.theme).toBe('lavender');

      // 5. Delete and verify active profile is cleanly unset
      p2.deleteCustomization(created.id);
      const remainingActive = p2.getActiveCustomization();
      expect(remainingActive).toBeNull();
    });

    it('resolves effective customization using persisted records from storage', () => {
      // Set profile preferences in database
      storage?.raw.exec("CREATE TABLE IF NOT EXISTS scout_preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
      storage?.raw.prepare("UPDATE user_profile SET default_focus_minutes=35, default_break_minutes=7").run();
      storage?.raw.prepare("INSERT INTO scout_preferences(key, value) VALUES('reducedMotion', 'true') ON CONFLICT(key) DO UPDATE SET value='true'").run();

      const eff = p2.getEffectiveCustomization();
      expect(eff.effective.focusMinutes).toBe(35);
      expect(eff.effective.breakMinutes).toBe(7);
      expect(eff.effective.reducedMotion).toBe(true);
    });
  });
});
