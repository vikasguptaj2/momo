import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import {
  appendFileSync, closeSync, createReadStream, createWriteStream, existsSync, fstatSync, openSync,
  readSync, renameSync, unlinkSync, writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

export interface StorageAccount {
  directory: string;
  replica: string;
  vault: {
    isEncryptionAvailable(): boolean;
    encryptString(value: string): Buffer;
    decryptString(value: Buffer): string;
  };
}

const invalid = 'Cannot unlock this backup. Use the original account and Windows profile, or choose another backup.';
const magic = 'CYS1';
const tagSize = 16;
const fixedSize = 20; // format, big-endian wrapped key size and 96-bit GCM nonce
const domain = (account: StorageAccount) => 'CYS backup v1/' + account.replica + '/';

export function scratchPath(account: StorageAccount) {
  return join(account.directory, 'recovery-' + randomUUID() + '.tmp');
}

export function discardScratch(path: string) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) if (existsSync(path + suffix)) unlinkSync(path + suffix);
}

/** Only the small random file key needs OS protection. Stream the database without buffering it all. */
export async function protectBackup(account: StorageAccount, source: string, destination: string) {
  if (!account.vault.isEncryptionAvailable()) throw new Error('Windows backup protection unavailable.');
  const key = randomBytes(32);
  const temp = scratchPath(account);
  try {
    const wrapped = account.vault.encryptString(domain(account) + key.toString('base64'));
    const nonce = randomBytes(12);
    const header = Buffer.concat([Buffer.from(magic), Buffer.alloc(4), nonce, wrapped]);
    header.writeUInt32BE(wrapped.length, 4);
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: tagSize });
    cipher.setAAD(header);
    writeFileSync(temp, header, { flag: 'wx', mode: 0o600 });
    await pipeline(createReadStream(source), cipher, createWriteStream(temp, { flags: 'a' }));
    appendFileSync(temp, cipher.getAuthTag(), { flush: true });
    renameSync(temp, destination);
  } finally {
    key.fill(0);
    discardScratch(temp);
  }
}

/** Never open unauthenticated plaintext with SQLite. The scratch file is removed even on failed verification. */
export function withUnlockedBackup<T>(account: StorageAccount, source: string, read: (path: string) => T): T {
  const path = scratchPath(account);
  const input = openSync(source, 'r');
  let key: Buffer | undefined;
  try {
    const size = fstatSync(input).size;
    const block = (start: number, length: number) => {
      const data = Buffer.alloc(length);
      if (readSync(input, data, 0, length, start) !== length) throw new Error(invalid);
      return data;
    };
    const fixed = block(0, fixedSize);
    const length = fixed.readUInt32BE(4);
    if (fixed.toString('ascii', 0, 4) !== magic || length < 1 || length > 65536 ||
      size <= fixedSize + length + tagSize || !account.vault.isEncryptionAvailable()) throw new Error(invalid);
    const wrapped = block(fixedSize, length);
    const sealed = account.vault.decryptString(wrapped);
    if (!sealed.startsWith(domain(account))) throw new Error(invalid);
    key = Buffer.from(sealed.slice(domain(account).length), 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, fixed.subarray(8), { authTagLength: tagSize });
    decipher.setAAD(Buffer.concat([fixed, wrapped]));
    const end = size - tagSize;
    decipher.setAuthTag(block(end, tagSize));
    writeFileSync(path, Buffer.alloc(0), { mode: 0o600, flag: 'wx' });
    const chunk = 1024 * 1024;
    for (let offset = fixedSize + length; offset < end; offset += chunk) {
      appendFileSync(path, decipher.update(block(offset, Math.min(chunk, end - offset))));
    }
    appendFileSync(path, decipher.final());
    return read(path);
  } finally {
    key?.fill(0);
    closeSync(input);
    discardScratch(path);
  }
}
