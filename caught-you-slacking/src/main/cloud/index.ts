import type Database from 'better-sqlite3';
import { dialog, ipcMain, nativeImage, type WebContents } from 'electron';
import { stat } from 'node:fs/promises';
import { z } from 'zod';
import type { CloudStatus } from '../../shared/cloud.js';
import { kinds } from './records.js';
import { Replica } from './replica.js';
import { SupabaseTransport, type CloudAccount } from './transport.js';

const commandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('status') }),
  z.strictObject({ type: z.literal('enable'), enabled: z.boolean() }),
  z.strictObject({ type: z.literal('sync') }),
  z.strictObject({
    type: z.literal('resolve'), kind: z.enum(kinds), id: z.string().max(36),
    mutation: z.string().regex(/^[a-f0-9]{32}$/), revision: z.int().positive(), use: z.enum(['local', 'remote'])
  }),
  z.strictObject({ type: z.literal('avatar'), action: z.enum(['load', 'choose', 'remove']) })
]);

async function chooseAvatar() {
  const { filePaths } = await dialog.showOpenDialog({
    title: 'Choose a profile photo to upload', buttonLabel: 'Upload photo',
    properties: ['openFile'], filters: [{ name: 'JPEG or PNG image', extensions: ['jpg','jpeg','png'] }]
  });
  const file = filePaths[0];
  if (!file) return;
  const metadata = await stat(file);
  if (!metadata.isFile() || metadata.size > 5 * 1024 * 1024) throw new Error('Choose a smaller file.');
  // Use a Windows thumbnail, then re-encode to remove camera metadata and filenames.
  const image = await nativeImage.createThumbnailFromPath(file, { width: 384, height: 384 });
  if (image.isEmpty()) throw new Error('Could not read this photo.');
  return Uint8Array.from(image.toJPEG(88));
}

export function registerCloud(db: Database.Database, account: CloudAccount, isMainWindow: (web: WebContents) => boolean, onChange: () => void) {
  const replica = new Replica(db, account.userId, onChange);
  const lifetime = new AbortController();
  let cycle: AbortController | null = null;
  let timer: NodeJS.Timeout | undefined;
  let issue: string | null = null;
  let failures = 0;
  let avatarBusy = false;

  function status(): CloudStatus {
    lifetime.signal.throwIfAborted();
    const state = replica.state();
    return {
      enabled: Boolean(state.enabled), syncing: !!cycle, lastSync: state.last_sync,
      pending: replica.pending(), blocked: replica.blocked(), conflicts: replica.conflicts(), issue
    };
  }

  function schedule(delay: number) {
    clearTimeout(timer);
    if (!lifetime.signal.aborted && replica.state().enabled) {
      timer = setTimeout(() => { void sync(); }, delay);
      timer.unref();
    }
  }

  async function sync() {
    if (lifetime.signal.aborted || cycle || !replica.state().enabled) return;
    clearTimeout(timer);
    const request = cycle = new AbortController();
    let delay = 60_000;
    try {
      const signal = AbortSignal.any([request.signal, lifetime.signal]);
      const more = await replica.cycle(new SupabaseTransport(account, signal), signal);
      delay = more ? 1_500 : 60_000;
      issue = null;
      failures = 0;
    } catch {
      if (!request.signal.aborted && !lifetime.signal.aborted) {
        issue = 'Sync could not finish. Your edits are on this device. Check your connection and account, then retry.';
        delay = Math.min(600_000, 15_000 * 2 ** Math.min(6, failures++));
      }
    } finally {
      if (cycle === request) {
        cycle = null;
        schedule(delay);
      }
    }
  }

  ipcMain.handle('cloud:command', async (event, raw: unknown): Promise<CloudStatus> => {
    if (lifetime.signal.aborted || !isMainWindow(event.sender) || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Open account settings in the main window.');
    }
    const command = commandSchema.parse(raw);
    if (command.type === 'avatar') {
      if (avatarBusy) throw new Error('A profile change is in progress.');
      avatarBusy = true;
      try {
        const jpeg = command.action === 'choose' ? await chooseAvatar() : undefined;
        lifetime.signal.throwIfAborted();
        if (command.action === 'choose' && !jpeg) return status();
        const avatar = await new SupabaseTransport(account, lifetime.signal).avatar(command.action, jpeg);
        return { ...status(), avatar };
      } finally {
        avatarBusy = false;
      }
    }
    if (command.type === 'enable') {
      replica.enable(command.enabled);
      if (!command.enabled) {
        cycle?.abort();
        cycle = null;
        clearTimeout(timer);
        issue = null;
      }
    }
    if (command.type === 'resolve') replica.resolve(command);
    if (command.type === 'sync' && replica.state().enabled) replica.retryBlocked();
    // A large initial outbox can span many requests. Report progress immediately
    // and keep Pause available while the network is busy.
    if (command.type !== 'status') void sync();
    return status();
  });
  schedule(5000);
  return () => {
    lifetime.abort();
    clearTimeout(timer);
    ipcMain.removeHandler('cloud:command');
  };
}
