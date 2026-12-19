import { existsSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const requireLocal = createRequire(join(process.cwd(), 'package.json'));
const { options, verify, fixture } = requireLocal('./scripts/profile-windows.cjs');

it('requires an explicit scenario and rejects invalid sampling counts and mixed budget modes', () => {
  expect(options(['--profile=core', '--pairs=5', '--idle-windows=3']))
    .toEqual({ mode: 'core', pairs: 5, windows: 3 });
  for (const args of [
    [], ['--profile=unknown'], ['--profile=core', '--pairs=11'], ['--profile=desktop', '--pairs=0'],
    ['--profile=returning', '--pairs=1.5'], ['--profile=core', '--idle-windows=-1'],
    ['--profile=core', '--pairs=5', '--idle-windows=4'], ['--profile=desktop', '--idle-windows=2'],
    ['--profile=locked', '--idle-windows=1'], ['--profile=core', '--assert-budget']
  ]) expect(() => options(args)).toThrow();
});

it('keeps locked and fresh setup profiles independent, with no account, database or shared marker', () => {
  const locked = fixture('locked');
  try {
    const setup = fixture('core');
    try {
      for (const profile of [locked, setup]) {
        expect(readdirSync(profile.root)).toEqual(['.scout-disposable']);
        expect(() => verify(profile.root, profile.nonce)).not.toThrow();
      }
      expect(() => verify(locked.root, setup.nonce)).toThrow();
    } finally { setup.dispose(); }
    expect(existsSync(setup.root)).toBe(false);
    expect(existsSync(locked.root)).toBe(true);
  } finally { locked.dispose(); }
  expect(existsSync(locked.root)).toBe(false);
});

it('refuses to launch or delete a fixture with a replaced marker or account file', () => {
  const profile = fixture('core');
  const marker = join(profile.root, '.scout-disposable');
  const account = join(profile.root, 'account.bin');
  try {
    writeFileSync(marker, 'wrong marker');
    try {
      expect(() => verify(profile.root, profile.nonce)).toThrow();
      expect(() => profile.dispose()).toThrow();
    } finally { writeFileSync(marker, profile.nonce); }
    writeFileSync(account, 'fixture', { flag: 'wx' });
    try {
      expect(() => verify(profile.root, profile.nonce)).toThrow();
      expect(() => profile.dispose()).toThrow();
      expect(existsSync(account)).toBe(true);
    } finally { unlinkSync(account); }
  } finally { profile.dispose(); }
});

it.each(['returning', 'desktop'])('seeds %s with completed history and tracking off', mode => {
  const profile = fixture(mode);
  try {
    const { DatabaseSync } = requireLocal('node:sqlite');
    const db = new DatabaseSync(join(profile.root, 'caught-you-slacking.sqlite'), { readOnly: true });
    try {
      const settings = db.prepare('SELECT key, value FROM user_settings').all();
      expect(Object.fromEntries(settings.map(({ key, value }: { key: string; value: string }) => [key, JSON.parse(value)])))
        .toMatchObject({ onboardingCompleted: true, trackingEnabled: false, captureWindowTitles: false, showCompanion: mode === 'desktop' });
      expect(db.prepare('SELECT COUNT(*) AS tasks FROM tasks').get().tasks).toBe(180);
      expect(db.prepare('SELECT COUNT(*) AS sessions FROM focus_sessions').get().sessions).toBe(720);
      expect(db.prepare(`SELECT COUNT(*) AS unsafe FROM focus_sessions f
        LEFT JOIN tasks t ON f.task_id = t.id
        WHERE t.id IS NULL OR f.status != 'completed' OR f.ended_at IS NULL OR f.resumed_at IS NOT NULL`).get().unsafe).toBe(0);
    } finally { db.close(); }
  } finally { profile.dispose(); }
});
