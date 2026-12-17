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

  if (tab.incognito) {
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

let rulesStreamController = null;
let rulesStreamTask = null;
let rulesRefreshTimer = null;

async function clearProtectionRules() {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.filter(rule => rule.id >= 1000 && rule.id < 3000).map(rule => rule.id);
  if (removeRuleIds.length) await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
  await chrome.storage.local.set({ activeExceptions: [], blockedCount: 0 });
}

async function applyBlockingRulesData(data) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.filter(rule => rule.id >= 1000 && rule.id < 3000).map(rule => rule.id);
  const blocked = [...new Set(data.blockedDomains || [])].slice(0, 300);
  const allowed = [...new Set(data.allowedDomains || [])].slice(0, 300);
  const activeProfName = data.activeProfile?.name || 'Focus Shield';
  const profReason = data.protectionReason || 'Distracting website restricted during focus.';

  await chrome.storage.local.set({ activeExceptions: data.exceptions || [], blockedCount: blocked.length });
  const addRules = [
    ...allowed.map((domain, index) => ({
      id: 2000 + index,
      priority: 2,
      action: { type: 'allow' },
      condition: { urlFilter: `||${domain}^`, resourceTypes: ['main_frame'] }
    })),
    ...blocked.map((domain, index) => {
      const redirectUrl = chrome.runtime.getURL(`blocked.html?domain=${encodeURIComponent(domain)}&profile=${encodeURIComponent(activeProfName)}&reason=${encodeURIComponent(profReason)}`);
      return {
        id: 1000 + index,
        priority: 1,
        action: { type: 'redirect', redirect: { url: redirectUrl } },
        condition: { urlFilter: `||${domain}^`, resourceTypes: ['main_frame'] }
      };
    })
  ];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
}

async function updateBlockingRules() {
  const config = await settings();
  if (!config.enabled || !config.token) {
    await clearProtectionRules();
    return;
  }

  try {
    const response = await fetch(`${BRIDGE}/api/rules`, { headers: { Authorization: `Bearer ${config.token}` } });
    if (!response.ok) {
      await clearProtectionRules();
      return;
    }
    await applyBlockingRulesData(await response.json());
  } catch {
    await clearProtectionRules();
    await chrome.storage.local.set({ connectionStatus: 'disconnected' });
  }
}

function stopRulesStream() {
  rulesStreamController?.abort();
  rulesStreamController = null;
}

async function listenForRuleChanges() {
  while (true) {
    const config = await settings();
    if (!config.enabled || !config.token) return;
    const controller = new AbortController();
    rulesStreamController = controller;
    try {
      const response = await fetch(`${BRIDGE}/api/rules/stream`, {
        headers: { Authorization: `Bearer ${config.token}` },
        signal: controller.signal
      });
      if (!response.ok || !response.body) throw new Error('Desktop protection stream is unavailable.');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.indexOf('\n\n');
        while (boundary >= 0) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
          if (data) {
            try { await applyBlockingRulesData(JSON.parse(data)); }
            catch { await clearProtectionRules(); }
          }
          boundary = buffer.indexOf('\n\n');
        }
      }
      if (!controller.signal.aborted) throw new Error('Desktop protection stream closed.');
      return;
    } catch {
      if (controller.signal.aborted) return;
      await clearProtectionRules();
      await chrome.storage.local.set({ connectionStatus: 'disconnected' });
      await new Promise(resolveDelay => setTimeout(resolveDelay, 2000));
    } finally {
      if (rulesStreamController === controller) rulesStreamController = null;
    }
  }
}

function ensureRulesStream() {
  if (rulesStreamTask) return;
  rulesStreamTask = listenForRuleChanges().finally(() => {
    rulesStreamTask = null;
    void settings().then(config => { if (config.enabled && config.token) ensureRulesStream(); });
  });
}

function scheduleRulesRefresh() {
  if (rulesRefreshTimer) clearTimeout(rulesRefreshTimer);
  rulesRefreshTimer = setTimeout(() => {
    rulesRefreshTimer = null;
    void updateBlockingRules();
  }, 250);
}

// Extension Lifecycle & Listeners
chrome.tabs.onActivated.addListener(() => { void refreshActive(); scheduleRulesRefresh(); });
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) { void refreshActive(); scheduleRulesRefresh(); }
});
chrome.windows.onFocusChanged.addListener(() => { void refreshActive(); scheduleRulesRefresh(); });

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
  chrome.alarms.create('cys-rules', { periodInMinutes: 0.5 });
  void refreshActive();
  void updateBlockingRules();
  ensureRulesStream();
  void flushQueue();
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('cys-flush', { periodInMinutes: 0.5 });
  chrome.alarms.create('cys-rules', { periodInMinutes: 0.5 });
  void refreshActive();
  void updateBlockingRules();
  ensureRulesStream();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.enabled || changes.token)) {
    const nextEnabled = changes.enabled?.newValue ?? true;
    const nextToken = changes.token?.newValue;
    if (changes.token || !nextEnabled || nextToken === '') stopRulesStream();
    else ensureRulesStream();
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
      stopRulesStream();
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
