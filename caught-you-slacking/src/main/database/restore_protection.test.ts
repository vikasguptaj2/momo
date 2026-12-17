import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Storage, applyStagedRestore } from './storage.js';
import { withUnlockedBackup } from './protected_backup.js';

function profile() {
  // Substitute only the OS key wrapping. Exercise AES, SQLite and disk writes for real.
  const directory = mkdtempSync(join(tmpdir(), 'cys-protected-restore-'));
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(text),
    decryptString: (bytes: Buffer) => bytes.toString()
  };
  const account = { directory, vault, replica: randomUUID() };
  const handles: Storage[] = [];
  const open = () => {
    const store = new Storage(undefined, account);
    handles.push(store);
    return store;
  };
  cleanup.push(() => {
    for (const handle of handles) handle.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { account, directory, open };
}

const cleanup: Array<() => void> = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const fn of cleanup.splice(0)) fn();
});
const setName = (db: Storage, name: string) => db.raw.prepare('UPDATE user_profile SET preferred_name=?').run(name);
const readName = (db: Database.Database) => db.prepare('SELECT preferred_name FROM user_profile').pluck().get();
const assertSealed = (file: string) => {
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 4).toString()).toBe('CYS1');
  expect(bytes.includes('SQLite format 3')).toBe(false);
  expect(bytes.includes('Private before restore')).toBe(false);
};
const scratch = (directory: string) => readdirSync(directory).filter(f => /^(recovery-|restore-|.*\.(restore|rollback)-)/.test(f));

describe('protected account restores', () => {
  it('keeps review, confirmation and rollback sealed and can restore the rollback', async () => {
    const { open, directory } = profile();
    const db = open();
    setName(db, 'Original');
    const backup = await db.createBackup();
    setName(db, 'Private before restore');
    const review = db.stageRestore(backup.filePath);
    assertSealed(review.stagedPath);
    expect(db.verifyBackup(review.stagedPath).valid).toBe(true);
    const pending = db.confirmRestore(review.stagedPath);
    expect(existsSync(review.stagedPath)).toBe(false);
    assertSealed(pending.stagedPath);
    db.close();
    const restored = open();
    expect(readName(restored.raw)).toBe('Original');
    expect(scratch(directory)).toEqual([]);
    const rollback = restored.listBackups().find(b => b.fileName.includes('pre-restore-'))!;
    assertSealed(rollback.filePath);
    await restored.createBackup(undefined, 1);
    expect(restored.verifyBackup(rollback.filePath)).toMatchObject({ valid: true, checksumVerified: true });
    restored.confirmRestore(restored.stageRestore(rollback.filePath).stagedPath);
    restored.close();
    expect(readName(open().raw)).toBe('Private before restore');
  });

  it('protects staging for explicit SQLite exports and clears review and confirmation on cancellation', async () => {
    const { open, directory } = profile();
    const db = open();
    const backup = await db.createBackup(join(directory, 'explicit.sqlite'));
    const review = db.stageRestore(backup.filePath);
    assertSealed(review.stagedPath);
    expect(db.cancelStagedRestore()).toBe(true);
    expect(scratch(directory)).toEqual([]);
    db.confirmRestore(db.stageRestore(backup.filePath).stagedPath);
    expect(db.cancelStagedRestore()).toBe(true);
    expect(scratch(directory)).toEqual([]);
    expect(db.verifyBackup(backup.filePath).valid).toBe(true);
  });

  it('cleans interrupted scratch, abandoned reviews and sidecars without touching unrelated files', async () => {
    const { open, directory } = profile();
    const db = open();
    const backup = await db.createBackup();
    db.stageRestore(backup.filePath);
    db.close();
    const orphaned = [
      'recovery-' + randomUUID() + '.tmp', 'restore-candidate-' + randomUUID() + '.sqlite',
      'caught-you-slacking.sqlite.restore-' + randomUUID() + '.tmp',
      'caught-you-slacking.sqlite.rollback-' + randomUUID() + '.tmp',
      'restore-pending.sqlite.tmp', 'restore-review.sqlite'
    ];
    for (const name of orphaned) for (const suffix of ['', '-wal', '-shm', '-journal']) {
      writeFileSync(join(directory, name + suffix), 'stale');
    }
    writeFileSync(join(directory, 'recovery-personal.tmp'), 'keep');
    const reopened = open();
    expect(reopened.verifyBackup(backup.filePath).valid).toBe(true);
    expect(scratch(directory)).toEqual(['recovery-personal.tmp']);
  });

  it('keeps the live database if rollback encryption fails and never falls back to plaintext', async () => {
    const { open, directory, account } = profile();
    const db = open();
    const backup = await db.createBackup();
    db.confirmRestore(db.stageRestore(backup.filePath).stagedPath);
    setName(db, 'Private before restore');
    db.close();
    vi.spyOn(account.vault, 'encryptString').mockImplementation(() => { throw new Error('OS failed'); });
    const next = open();
    expect(readName(next.raw)).toBe('Private before restore');
    expect(readdirSync(directory).filter(name => name.includes('pre-restore'))).toEqual([]);
    for (const retained of next.listBackups()) assertSealed(retained.filePath);
    expect(next.verifyBackup(backup.filePath).valid).toBe(true);
  });

  it('rejects a different valid backup substituted after review or confirmation', async () => {
    const { open } = profile();
    const db = open();
    setName(db, 'Unreviewed');
    const other = await db.createBackup();
    setName(db, 'Reviewed');
    const intended = await db.createBackup();
    setName(db, 'Current');
    const review = db.stageRestore(intended.filePath);
    copyFileSync(other.filePath, review.stagedPath);
    copyFileSync(other.filePath + '.sha256', review.stagedPath + '.sha256');
    expect(() => db.confirmRestore(review.stagedPath)).toThrow(/review candidate/);
    const pending = db.confirmRestore(db.stageRestore(intended.filePath).stagedPath);
    db.close();
    const confirmation = readFileSync(pending.stagedPath + '.sha256', 'utf8');
    const otherDigest = readFileSync(other.filePath + '.sha256', 'utf8').slice(0, 64);
    copyFileSync(other.filePath, pending.stagedPath);
    writeFileSync(pending.stagedPath + '.sha256', otherDigest + confirmation.slice(64));
    const current = open();
    expect(readName(current.raw)).toBe('Current');
    expect(existsSync(pending.stagedPath)).toBe(false);
    const preserved = current.listBackups().find(b => b.fileName.startsWith('restore-retry-'))!;
    assertSealed(preserved.filePath);
    expect(current.verifyBackup(preserved.filePath).valid).toBe(true);
  });

  it('refuses to replace the live file if the new rollback key cannot be recovered', async () => {
    const { account, open, directory } = profile();
    const db = open();
    const backup = await db.createBackup();
    db.confirmRestore(db.stageRestore(backup.filePath).stagedPath);
    setName(db, 'Private before restore');
    db.close();
    vi.spyOn(account.vault, 'encryptString').mockReturnValue(Buffer.from('invalid wrapped key'));
    const current = open();
    expect(readName(current.raw)).toBe('Private before restore');
    expect(current.verifyBackup(backup.filePath).valid).toBe(true);
    expect(scratch(directory)).toEqual([]);
  });

  it('authenticates the preserved copy when post-swap validation fails', async () => {
    const { account, open, directory } = profile();
    const db = open();
    const backup = await db.createBackup();
    const pending = db.confirmRestore(db.stageRestore(backup.filePath).stagedPath);
    setName(db, 'Private before restore');
    db.close();
    expect(() => applyStagedRestore(pending.stagedPath, db.filePath, () => ({ valid: false }), account)).toThrow(/rolled back/i);
    const live = new Database(db.filePath, { readonly: true });
    try { expect(readName(live)).toBe('Private before restore'); } finally { live.close(); }
    const rollback = db.listBackups().find(b => b.fileName.includes('pre-restore-'))!;
    assertSealed(rollback.filePath);
    withUnlockedBackup(account, rollback.filePath, path => expect(db.verifyBackup(path).valid).toBe(true));
    expect(scratch(directory).filter(path => !path.startsWith('restore-pending.'))).toEqual([]);
  });

  it('seals legacy staged restores for explicit re-review and preserves historical rollback copies', async () => {
    const { open, directory } = profile();
    const db = open();
    setName(db, 'Previous version');
    const plain = await db.createBackup(join(directory, 'restore-pending.sqlite'));
    const legacy = db.filePath + '.pre-restore-2026-12-17T01-02-03.456Z-11223344.bak';
    copyFileSync(plain.filePath, legacy);
    const digest = createHash('sha256').update(readFileSync(legacy)).digest('hex');
    writeFileSync(legacy + '.sha256', digest);
    setName(db, 'Private before restore');
    db.close();
    const upgraded = open();
    expect(readName(upgraded.raw)).toBe('Private before restore');
    expect(existsSync(plain.filePath)).toBe(false);
    expect(existsSync(legacy)).toBe(false);
    expect(scratch(directory)).toEqual([]);
    const copies = upgraded.listBackups();
    expect(copies).toHaveLength(2);
    expect(copies.some(b => b.fileName.includes('pre-restore-'))).toBe(true);
    for (const b of copies) {
      assertSealed(b.filePath);
      expect(upgraded.verifyBackup(b.filePath)).toMatchObject({ valid: true, checksumVerified: true });
    }
    const pending = copies.find(b => b.fileName.startsWith('recovered-pending-'))!;
    upgraded.confirmRestore(upgraded.stageRestore(pending.filePath).stagedPath);
    upgraded.close();
    expect(readName(open().raw)).toBe('Previous version');
  });

  it('cleans interrupted scratch even if migration fails and keeps newer work on retry', async () => {
    const { open, directory, account } = profile();
    const db = open();
    setName(db, 'Old candidate');
    const plain = await db.createBackup(join(directory, 'restore-pending.sqlite'));
    const rollback = db.filePath + '.pre-restore-2026-12-17T01-02-03.456Z-11223344.bak';
    copyFileSync(plain.filePath, rollback);
    const orphan = join(directory, 'recovery-' + randomUUID() + '.tmp');
    for (const suffix of ['', '-wal', '-shm', '-journal']) writeFileSync(orphan + suffix, 'stale');
    const original = readFileSync(plain.filePath);
    setName(db, 'Private before restore');
    db.close();
    const unavailable = vi.spyOn(account.vault, 'encryptString').mockImplementation(() => { throw new Error('OS failed'); });
    const beforeRetry = open();
    expect(readName(beforeRetry.raw)).toBe('Private before restore');
    expect(readFileSync(plain.filePath).equals(original)).toBe(true);
    expect(readFileSync(rollback).equals(original)).toBe(true);
    expect(scratch(directory).filter(f => !f.startsWith('restore-pending.sqlite'))).toEqual([]);
    setName(beforeRetry, 'New edits');
    beforeRetry.close();
    unavailable.mockRestore();
    const current = open();
    expect(readName(current.raw)).toBe('New edits');
    expect(scratch(directory)).toEqual([]);
    expect(existsSync(rollback)).toBe(false);
    const copies = current.listBackups();
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      assertSealed(copy.filePath);
      expect(current.verifyBackup(copy.filePath).valid).toBe(true);
    }
  });

  it('seals plain SQLite disguised as a protected pending restore without applying it', async () => {
    const { open, directory } = profile();
    const db = open();
    await db.createBackup(join(directory, 'restore-pending.bak'));
    setName(db, 'Private before restore');
    db.close();
    const current = open();
    expect(readName(current.raw)).toBe('Private before restore');
    expect(scratch(directory)).toEqual([]);
    const retry = current.listBackups().find(b => b.fileName.startsWith('restore-retry-'))!;
    assertSealed(retry.filePath);
    expect(current.verifyBackup(retry.filePath)).toMatchObject({ valid: true, checksumVerified: true });
  });

  it('authenticates a new automatic backup before pruning and excludes explicit exports', async () => {
    const { open, directory, account } = profile();
    const db = open();
    const original = await db.createBackup(undefined, 1);
    const exported = await db.createBackup(join(db.getBackupsDir(), 'caught-you-slacking-backup-2026-12-17.sqlite'));
    const corrupt = vi.spyOn(account.vault, 'encryptString').mockReturnValue(Buffer.from('invalid wrapped key'));
    await expect(db.createBackup(undefined, 1)).rejects.toThrow();
    corrupt.mockRestore();
    expect(db.verifyBackup(original.filePath)).toMatchObject({ valid: true, checksumVerified: true });
    expect(scratch(directory)).toEqual([]);
    const newest = await db.createBackup(undefined, 1);
    expect(existsSync(original.filePath)).toBe(false);
    expect(existsSync(original.filePath + '.sha256')).toBe(false);
    expect(existsSync(exported.filePath)).toBe(true);
    expect(db.verifyBackup(newest.filePath)).toMatchObject({ valid: true, checksumVerified: true });
  });
});
