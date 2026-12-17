import { describe, it, expect } from 'vitest';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasDeviceProfile, Storage } from './storage.js';

describe('desktop account storage boundaries', () => {
  it('retains legacy data, scopes automatic backups, refuses cross-profile restores and reopens a confirmed backup', async () => {
    const root = mkdtempSync(join(tmpdir(), 'cys-account-storage-'));
    const localPath = join(root, 'caught-you-slacking.sqlite');
    const vault = {
      isEncryptionAvailable: () => true,
      encryptString: (value: string) => Buffer.from(value),
      decryptString: (value: Buffer) => value.toString()
    };
    const a = { directory: join(root, 'accounts', 'a'), replica: 'a', vault };
    const b = { directory: join(root, 'accounts', 'b'), replica: 'b', vault };
    const opened: Storage[] = [];
    function open(profile?: typeof a) {
      const db = new Storage(profile ? undefined : localPath, profile);
      opened.push(db);
      return db;
    }
    const save = (db: Storage, value: string) => db.raw.prepare("UPDATE user_profile SET preferred_name=?").run(value);
    const read = (db: Storage) => db.raw.prepare("SELECT preferred_name FROM user_profile").pluck().get();
    try {
      expect(hasDeviceProfile(root)).toBe(false);
      writeFileSync(localPath, '');
      expect(hasDeviceProfile(root)).toBe(false);
      const local = open();
      save(local, 'Device');
      local.close();
      expect(hasDeviceProfile(root)).toBe(true);
      const first = open(a);
      save(first, 'First');
      const backup = await first.createBackup();
      expect(backup.filePath).toContain(join(a.directory, 'backups'));
      expect(first.listBackups()).toHaveLength(1);
      expect(first.verifyBackup(localPath)).toMatchObject({ valid: false, integrity: 'wrong_profile' });
      const second = open(b);
      save(second, 'Second');
      expect(second.listBackups()).toHaveLength(0);
      expect(backup.fileName).toMatch(/\.bak$/);
      expect(first.verifyBackup(backup.filePath).valid).toBe(true);
      expect(() => second.stageRestore(backup.filePath)).toThrow(/Cannot unlock/);
      const damaged = join(a.directory, 'damaged.bak');
      const bytes = readFileSync(backup.filePath);
      expect(bytes.includes('SQLite format 3')).toBe(false);
      bytes[bytes.length - 1] = bytes.at(-1)! ^ 1;
      writeFileSync(damaged, bytes);
      expect(first.verifyBackup(damaged).valid).toBe(false);
      expect(() => first.stageRestore(damaged)).toThrow(/Cannot unlock/);
      expect(readdirSync(a.directory).filter(f => f.startsWith('recovery-'))).toHaveLength(0);
      const plain = await first.createBackup(join(a.directory, 'explicit.sqlite'));
      expect(() => new Storage(plain.filePath, b)).toThrow(/different profile/);
      expect(() => new Storage(plain.filePath)).toThrow(/different profile/);
      expect(open().verifyBackup(backup.filePath).valid).toBe(false);
      const review = first.stageRestore(backup.filePath);
      expect(() => second.confirmRestore(review.stagedPath)).toThrow(/review candidate/);
      first.confirmRestore(review.stagedPath);
      save(first, 'Changed after backup');
      first.close();
      second.close();
      copyFileSync(plain.filePath, join(b.directory, 'restore-pending.sqlite'));
      expect(read(open(b))).toBe('Second');
      expect(read(open(a))).toBe('First');
      expect(read(open())).toBe('Device');
    } finally {
      for (const handle of opened) handle.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
