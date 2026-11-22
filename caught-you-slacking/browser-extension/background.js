const BRIDGE = 'http://127.0.0.1:47831';
const MAX_QUEUE_SIZE = 200;

let activeDomain = null;
let activeSince = 0;
let currentTabId = null;
let retryBackoffSeconds = 2;

function detectBrowserName() {
  const ua = navigator.userAgent || '';
  if (ua.includes('Edg/')) return 'edge';
  if (ua.includes('Brave')) return 'brave';
  if (ua.includes('Firefox/')) return 'firefox';
  return 'chrome';
}

async function getProfileId() {
  const data = await chrome.storage.local.get({ browserProfileId: '' });
  if (data.browserProfileId) return data.browserProfileId;
  const newId = 'prof_' + Math.random().toString(36).slice(2, 10);
  await chrome.storage.local.set({ browserProfileId: newId });
  return newId;
}

async function settings() {
  return await chrome.storage.local.get({
    enabled: false,
    token: '',
    browserProfileId: '',
    pendingEvents: [],
    lastSyncTime: null,
    connectionStatus: 'disconnected',
    lastError: null
  });
}

function domainFromUrl(value) {
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host === '127.0.0.1') return null;
    return host;
  } catch {
    return null;
  }
}

async function queueEvent(event) {
  const data = await chrome.storage.local.get({ pendingEvents: [] });
  const queue = Array.isArray(data.pendingEvents) ? data.pendingEvents : [];

  // Prevent unbounded growth: drop oldest if over capacity
  if (queue.length >= MAX_QUEUE_SIZE) {
    queue.shift();
  }

  queue.push(event);
  await chrome.storage.local.set({ pendingEvents: queue });
}

async function flushQueue() {
  const config = await settings();
  if (!config.enabled || !config.token) return;

  const data = await chrome.storage.local.get({ pendingEvents: [] });
  const queue = Array.isArray(data.pendingEvents) ? data.pendingEvents : [];
  if (queue.length === 0) return;

  try {
    const batch = queue.slice(0, 50);
    const response = await fetch(`${BRIDGE}/api/browser-events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token}`
      },
      body: JSON.stringify({
        events: batch,
        browserName: detectBrowserName(),
        browserProfileId: await getProfileId()
      })
    });

    if (response.status === 401) {
      await chrome.storage.local.set({
        connectionStatus: 'unauthorized',
        lastError: 'Pairing token rejected by desktop app.'
      });
      return;
    }

    if (response.ok) {
      const remaining = queue.slice(batch.length);
      await chrome.storage.local.set({
        pendingEvents: remaining,
        connectionStatus: 'connected',
        lastSyncTime: new Date().toISOString(),
        lastError: null
      });
      retryBackoffSeconds = 2; // reset backoff
    } else {
      throw new Error(`HTTP ${response.status}`);
    }
  } catch (err) {
    retryBackoffSeconds = Math.min(120, retryBackoffSeconds * 2);
    await chrome.storage.local.set({
      connectionStatus: 'disconnected',
      lastError: err instanceof Error ? err.message : 'Bridge unreachable'
    });
  }
}

async function sendOrQueueEvent(domain, durationSeconds, startedAt) {
  const config = await settings();
  if (!config.enabled || !config.token) return;

  const event = {
    domain,
    durationSeconds,
    startedAt,
    browserName: detectBrowserName(),
    browserProfileId: await getProfileId(),
    idempotencyKey: `${domain}:${startedAt}:${durationSeconds}:${Math.random().toString(36).slice(2, 9)}`
  };

  try {
    const response = await fetch(`${BRIDGE}/api/browser-event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token}`
      },
      body: JSON.stringify(event)
    });

    if (response.status === 401) {
      await chrome.storage.local.set({
        connectionStatus: 'unauthorized',
        lastError: 'Pairing token invalid.'
      });
      return;
    }

    if (response.ok) {
      await chrome.storage.local.set({
        connectionStatus: 'connected',
        lastSyncTime: new Date().toISOString(),
        lastError: null
      });
      // Also flush any pending queued events if connection restored
      void flushQueue();
    } else {
      await queueEvent(event);
    }
  } catch {
    await queueEvent(event);
    await chrome.storage.local.set({ connectionStatus: 'disconnected' });
  }
}

async function flush() {
  if (!activeDomain || !activeSince) {
    const saved = await chrome.storage.session.get({ activeDomain: null, activeSince: 0, currentTabId: null });
    activeDomain = saved.activeDomain;
    activeSince = saved.activeSince;
    currentTabId = saved.currentTabId;
  }

  const now = Date.now();
  if (!activeDomain || !activeSince) return;

  const seconds = Math.floor((now - activeSince) / 1000);
  if (seconds < 1) return;

  const domain = activeDomain;
  const startedAt = new Date(now - seconds * 1000).toISOString();
  activeSince = now;

  await sendOrQueueEvent(domain, Math.min(seconds, 3600), startedAt);
  await chrome.storage.session.set({ activeDomain, activeSince, currentTabId });
}

async function refreshActive() {
  const config = await settings();
  if (!config.enabled || !config.token) {
    activeDomain = null;
    activeSince = 0;
    currentTabId = null;
    await chrome.storage.session.remove(['activeDomain', 'activeSince', 'currentTabId']);
    return;
  }

  const saved = await chrome.storage.session.get({ activeDomain: null, activeSince: 0, currentTabId: null });
  activeDomain = saved.activeDomain;
  activeSince = saved.activeSince;
  currentTabId = saved.currentTabId;

  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs[0];

  if (!tab || !tab.url) {
    await flush();
    activeDomain = null;
    activeSince = 0;
    currentTabId = null;
    await chrome.storage.session.remove(['activeDomain', 'activeSince', 'currentTabId']);
    return;
  }

  const domain = domainFromUrl(tab.url);
  if (domain === activeDomain && tab.id === currentTabId) return;

  await flush();
  activeDomain = domain;
  activeSince = domain ? Date.now() : 0;
  currentTabId = tab.id ?? null;
  await chrome.storage.session.set({ activeDomain, activeSince, currentTabId });
}

async function updateBlockingRules() {
  const config = await settings();
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.filter(rule => rule.id >= 1000 && rule.id < 3000).map(rule => rule.id);

  if (!config.enabled || !config.token) {
    if (removeRuleIds.length) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    }
    return;
  }

  try {
    const response = await fetch(`${BRIDGE}/api/rules`, {
      headers: { Authorization: `Bearer ${config.token}` }
    });

    if (!response.ok) {
      // Fail open if unauthorized or error: remove any active block rules so user is never locked out
      if (removeRuleIds.length) {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
      }
      return;
    }

    const data = await response.json();
    const blocked = [...new Set(data.blockedDomains || [])].slice(0, 300);
    const allowed = [...new Set(data.allowedDomains || [])].slice(0, 300);
    const activeProfName = data.activeProfile?.name || 'Focus Shield';
    const profReason = data.protectionReason || 'Distracting website restricted during focus.';

    // Save active exceptions locally for popup display
    await chrome.storage.local.set({
      activeExceptions: data.exceptions || [],
      blockedCount: blocked.length
    });

    const addRules = [
      // Priority 2: Allowed domains & temporary exceptions bypass block rules
      ...allowed.map((domain, index) => ({
        id: 2000 + index,
        priority: 2,
        action: { type: 'allow' },
        condition: { urlFilter: `||${domain}^`, resourceTypes: ['main_frame'] }
      })),
      // Priority 1: Blocked domains redirect to friendly Scout block page
      ...blocked.map((domain, index) => {
        const redirectUrl = chrome.runtime.getURL(`blocked.html?domain=${encodeURIComponent(domain)}&profile=${encodeURIComponent(activeProfName)}&reason=${encodeURIComponent(profReason)}`);
        return {
          id: 1000 + index,
          priority: 1,
          action: {
            type: 'redirect',
            redirect: { url: redirectUrl }
          },
          condition: { urlFilter: `||${domain}^`, resourceTypes: ['main_frame'] }
        };
      })
    ];

    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  } catch {
    // Fail-open: if desktop app is offline, immediately clear block rules
    const latest = await chrome.declarativeNetRequest.getDynamicRules();
    const stale = latest.filter(rule => rule.id >= 1000 && rule.id < 3000).map(rule => rule.id);
    if (stale.length) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: stale, addRules: [] });
    }
    await chrome.storage.local.set({ connectionStatus: 'disconnected' });
  }
}

// Extension Lifecycle & Listeners
chrome.tabs.onActivated.addListener(() => { void refreshActive(); });
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) void refreshActive();
});
chrome.windows.onFocusChanged.addListener(() => { void refreshActive(); });

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'cys-flush') {
    void flush();
    void refreshActive();
    void flushQueue();
  }
  if (alarm.name === 'cys-rules') {
    void updateBlockingRules();
  }
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('cys-flush', { periodInMinutes: 0.5 });
  chrome.alarms.create('cys-rules', { periodInMinutes: 1 });
  void refreshActive();
  void updateBlockingRules();
  void flushQueue();
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('cys-flush', { periodInMinutes: 0.5 });
  chrome.alarms.create('cys-rules', { periodInMinutes: 1 });
  void refreshActive();
  void updateBlockingRules();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.enabled || changes.token)) {
    void refreshActive();
    void updateBlockingRules();
    void flushQueue();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === 'refreshRules') {
    void updateBlockingRules().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message?.action === 'flushQueue') {
    void flushQueue().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message?.action === 'unpair') {
    void (async () => {
      const config = await settings();
      if (config.token) {
        try {
          await fetch(`${BRIDGE}/api/unpair`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${config.token}` }
          });
        } catch {
          // ignore network failure if desktop app already stopped
        }
      }
      const existing = await chrome.declarativeNetRequest.getDynamicRules();
      const removeRuleIds = existing.map(r => r.id);
      if (removeRuleIds.length) {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
      }
      await chrome.storage.local.set({
        token: '',
        enabled: false,
        pendingEvents: [],
        connectionStatus: 'disconnected',
        lastError: null,
        activeExceptions: []
      });
      await chrome.storage.session.clear();
      sendResponse({ ok: true });
    })();
    return true;
  }
});
