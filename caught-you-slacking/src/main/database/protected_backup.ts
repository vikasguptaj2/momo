import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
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

function beginProtection(account: StorageAccount, temp: string) {
  if (!account.vault.isEncryptionAvailable()) throw new Error('Windows backup protection unavailable.');
  const key = randomBytes(32);
  try {
    const wrapped = account.vault.encryptString(domain(account) + key.toString('base64'));
    const nonce = randomBytes(12);
    const header = Buffer.concat([Buffer.from(magic), Buffer.alloc(4), nonce, wrapped]);
    header.writeUInt32BE(wrapped.length, 4);
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: tagSize });
    cipher.setAAD(header);
    writeFileSync(temp, header, { flag: 'wx', mode: 0o600 });
    return cipher;
  } finally {
    key.fill(0);
  }
}

/** Automatic backups stream in the background. Only the per-file key needs OS protection. */
export async function protectBackup(account: StorageAccount, source: string, destination: string) {
  const temp = scratchPath(account);
  try {
    const cipher = beginProtection(account, temp);
    await pipeline(createReadStream(source), cipher, createWriteStream(temp, { flags: 'a' }));
    appendFileSync(temp, cipher.getAuthTag(), { flush: true });
    const digest = await authenticatedDigest(account, temp);
    renameSync(temp, destination);
    return digest;
  } finally {
    discardScratch(temp);
  }
}

/** Startup and restore are synchronous. Verify the complete sealed copy before replacing any source. */
export function protectRestoreCopy(account: StorageAccount, source: string, destination: string) {
  const temp = scratchPath(account);
  try {
    const cipher = beginProtection(account, temp);
    const digest = createHash('sha256');
    const input = openSync(source, 'r');
    try {
      const buffer = Buffer.allocUnsafe(1024 * 1024);
      let count: number;
      while ((count = readSync(input, buffer, 0, buffer.length, null)) > 0) {
        const chunk = buffer.subarray(0, count);
        digest.update(chunk);
        appendFileSync(temp, cipher.update(chunk));
      }
    } finally {
      closeSync(input);
    }
    appendFileSync(temp, Buffer.concat([cipher.final(), cipher.getAuthTag()]), { flush: true });
    const verified = createHash('sha256');
    decryptBackup(account, temp, bytes => verified.update(bytes));
    if (!verified.digest().equals(digest.digest())) throw new Error('Cannot verify protected recovery copy.');
    renameSync(temp, destination);
  } finally {
    discardScratch(temp);
  }
}

/** Never open unauthenticated plaintext with SQLite. Remove scratch even when verification fails. */
export function withUnlockedBackup<T>(account: StorageAccount, source: string, read: (path: string) => T): T {
  const path = scratchPath(account);
  try {
    writeFileSync(path, Buffer.alloc(0), { mode: 0o600, flag: 'wx' });
    decryptBackup(account, source, bytes => appendFileSync(path, bytes));
    return read(path);
  } finally {
    discardScratch(path);
  }
}

function readEnvelope(account: StorageAccount, input: number) {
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
    const header = Buffer.concat([fixed, wrapped]);
    decipher.setAAD(header);
    const end = size - tagSize;
    const tag = block(end, tagSize);
    decipher.setAuthTag(tag);
    return { header, tag, end, decipher, block };
  } finally {
    key?.fill(0);
  }
}

// Reopen the sealed bytes before publication and pruning. Hash ciphertext during
// the same bounded, asynchronous read. Verification never writes a plaintext file.
async function authenticatedDigest(account: StorageAccount, path: string) {
  const input = openSync(path, 'r');
  try {
    const { header, tag, end, decipher } = readEnvelope(account, input);
    const digest = createHash('sha256').update(header);
    const stream = createReadStream(path, {
      fd: input, autoClose: false, start: header.length, end: end - 1, highWaterMark: 256 * 1024
    });
    for await (const chunk of stream) {
      if (!Buffer.isBuffer(chunk)) throw new Error(invalid);
      digest.update(chunk);
      decipher.update(chunk);
    }
    decipher.final();
    return digest.update(tag).digest('hex');
  } finally { closeSync(input); }
}

export function hasBackupHeader(path: string) {
  const input = openSync(path, 'r');
  try {
    const header = Buffer.alloc(magic.length);
    return readSync(input, header, 0, header.length, 0) === header.length && header.toString('latin1') === magic;
  } finally { closeSync(input); }
}

function decryptBackup(account: StorageAccount, source: string, consume: (chunk: Buffer) => void) {
  const input = openSync(source, 'r');
  try {
    const { header, end, decipher, block } = readEnvelope(account, input);
    const chunk = 1024 * 1024;
    for (let offset = header.length; offset < end; offset += chunk) {
      consume(decipher.update(block(offset, Math.min(chunk, end - offset))));
    }
    consume(decipher.final());
  } finally { closeSync(input); }
}
