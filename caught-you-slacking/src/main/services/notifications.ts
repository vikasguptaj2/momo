import { Notification } from 'electron';
import { randomUUID } from 'node:crypto';
import type { NotificationCategory, NotificationRecord, UserProfile } from '../../shared/types.js';
import { isWithinQuietHours } from '../../shared/schedule.js';
import type { Storage } from '../database/storage.js';

export interface NativeNotifier {
  isSupported: () => boolean;
  notify: (title: string, body: string) => void;
}

export interface NotifyOptions {
  isCritical?: boolean;
  category?: NotificationCategory;
  dedupeKey?: string;
  now?: Date;
  privateTitle?: string;
  privateBody?: string;
}

export class NotificationService {
  private dedupeCache = new Map<string, number>(); // dedupeKey -> timestamp ms
  private dedupeWindowMs = 60_000; // 60 seconds default dedupe cooldown

  constructor(
    private getProfile?: () => UserProfile,
    private nativeNotifier?: NativeNotifier,
    private storage?: Storage,
    private getSettings?: () => { showPrivatePreviews?: boolean }
  ) {}

  setProfileProvider(provider: () => UserProfile) {
    this.getProfile = provider;
  }

  setStorage(storage: Storage) {
    this.storage = storage;
  }

  setSettingsProvider(provider: () => { showPrivatePreviews?: boolean }) {
    this.getSettings = provider;
  }

  setDedupeWindowMs(ms: number) {
    this.dedupeWindowMs = ms;
  }

  notify(title: string, body: string, options: NotifyOptions = {}): boolean {
    const now = options.now ?? new Date();
    const nowMs = now.getTime();
    const isCritical = Boolean(options.isCritical);
    const category: NotificationCategory = options.category ?? 'system';
    const dedupeKey = options.dedupeKey ?? null;

    // 1. Sliding window deduplication check
    if (dedupeKey) {
      const lastFired = this.dedupeCache.get(dedupeKey);
      if (lastFired && nowMs - lastFired < this.dedupeWindowMs && !isCritical) {
        return false;
      }
      this.dedupeCache.set(dedupeKey, nowMs);
      // Prune old entries occasionally
      if (this.dedupeCache.size > 500) {
        for (const [k, timestamp] of this.dedupeCache.entries()) {
          if (nowMs - timestamp > this.dedupeWindowMs * 2) {
            this.dedupeCache.delete(k);
          }
        }
      }
    }

    // 2. Private preview masking (default OFF: private previews masked unless explicitly enabled)
    let displayTitle = title;
    let displayBody = body;
    const showPrivatePreviews = Boolean(this.getSettings?.()?.showPrivatePreviews);
    if (!showPrivatePreviews) {
      if (options.privateTitle) displayTitle = options.privateTitle;
      if (options.privateBody) displayBody = options.privateBody;
    }

    // 3. Persist to in-app history if storage is available
    if (this.storage) {
      try {
        const id = randomUUID();
        this.storage.raw.prepare(`
          INSERT INTO notification_history (id, title, body, category, dedupe_key, created_at, is_read)
          VALUES (?, ?, ?, ?, ?, ?, 0)
        `).run(id, displayTitle, displayBody, category, dedupeKey, now.toISOString());
      } catch (err) {
        console.warn('[notifications] Failed to persist notification history:', err);
      }
    }

    // 4. Quiet hours check (authoritative for non-critical notifications)
    if (!isCritical && this.getProfile) {
      try {
        const profile = this.getProfile();
        if (isWithinQuietHours(now, profile.quietStartTime, profile.quietEndTime, profile.timezone)) {
          return false;
        }
      } catch {
        // Safe fallback
      }
    }

    // 5. Custom notifier (for test isolation or custom platform hooks)
    if (this.nativeNotifier) {
      if (!this.nativeNotifier.isSupported()) return false;
      this.nativeNotifier.notify(displayTitle, displayBody);
      return true;
    }

    // 6. Electron native notification in production environment
    try {
      if (typeof Notification === 'undefined' || !Notification?.isSupported?.()) {
        return false;
      }
      new Notification({ title: displayTitle, body: displayBody, silent: false }).show();
      return true;
    } catch {
      return false;
    }
  }

  listHistory(limit = 50, category?: NotificationCategory): NotificationRecord[] {
    if (!this.storage) return [];
    const boundedLimit = Math.max(1, Math.min(limit, 200));
    let rows: Array<{
      id: string;
      title: string;
      body: string;
      category: string;
      dedupe_key: string | null;
      created_at: string;
      is_read: number;
    }>;

    if (category) {
      rows = this.storage.raw.prepare(`
        SELECT id, title, body, category, dedupe_key, created_at, is_read
        FROM notification_history
        WHERE category = ?
        ORDER BY created_at DESC
        LIMIT ?
      `).all(category, boundedLimit) as typeof rows;
    } else {
      rows = this.storage.raw.prepare(`
        SELECT id, title, body, category, dedupe_key, created_at, is_read
        FROM notification_history
        ORDER BY created_at DESC
        LIMIT ?
      `).all(boundedLimit) as typeof rows;
    }

    return rows.map(r => ({
      id: r.id,
      title: r.title,
      body: r.body,
      category: r.category as NotificationCategory,
      dedupeKey: r.dedupe_key,
      createdAt: r.created_at,
      isRead: Boolean(r.is_read)
    }));
  }

  clearHistory(category?: NotificationCategory): void {
    if (!this.storage) return;
    if (category) {
      this.storage.raw.prepare('DELETE FROM notification_history WHERE category = ?').run(category);
    } else {
      this.storage.raw.prepare('DELETE FROM notification_history').run();
    }
  }

  markAsRead(id?: string): void {
    if (!this.storage) return;
    if (id) {
      this.storage.raw.prepare('UPDATE notification_history SET is_read = 1 WHERE id = ?').run(id);
    } else {
      this.storage.raw.prepare('UPDATE notification_history SET is_read = 1').run();
    }
  }
}

export const defaultNotificationService = new NotificationService();

export function notify(title: string, body: string, options?: NotifyOptions): boolean {
  return defaultNotificationService.notify(title, body, options);
}
