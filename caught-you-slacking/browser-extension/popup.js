const BRIDGE = 'http://127.0.0.1:47831';

const tokenInput = document.getElementById('token');
const enabledInput = document.getElementById('enabled');
const statusEl = document.getElementById('status');
const saveBtn = document.getElementById('save');
const unpairBtn = document.getElementById('unpair-btn');
const syncBtn = document.getElementById('sync-now-btn');

const connPill = document.getElementById('conn-pill');
const connText = document.getElementById('conn-text');
const activeDomainEl = document.getElementById('active-domain');
const activeTimerEl = document.getElementById('active-timer');
const queueStatusEl = document.getElementById('queue-status');
const lastSyncEl = document.getElementById('last-sync');
const exceptionsCard = document.getElementById('exceptions-card');
const exceptionsList = document.getElementById('exceptions-list');

let activeSince = 0;
let activeDomain = null;
let activeExceptions = [];

function formatDuration(seconds) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s < 10 ? '0' : ''}${s}s`;
}

function updateConnectionPill(status, trackingEnabled) {
  connPill.className = 'pill';
  if (status === 'unauthorized') {
    connPill.classList.add('unauthorized');
    connText.textContent = 'Token rejected';
  } else if (!trackingEnabled) {
    connPill.classList.add('paused');
    connText.textContent = 'Tracking paused';
  } else if (status === 'connected') {
    connPill.classList.add('connected');
    connText.textContent = 'Connected';
  } else {
    connPill.classList.add('disconnected');
    connText.textContent = 'Disconnected';
  }
}

function updateTimer() {
  if (!activeSince || !activeDomain) {
    activeTimerEl.textContent = '0s';
    return;
  }
  const elapsed = Math.max(0, Math.floor((Date.now() - activeSince) / 1000));
  activeTimerEl.textContent = formatDuration(elapsed);
}

function updateExceptionsCountdowns() {
  if (!activeExceptions || activeExceptions.length === 0) {
    exceptionsCard.style.display = 'none';
    return;
  }

  const now = Date.now();
  const valid = activeExceptions.filter(ex => new Date(ex.expiresAt).getTime() > now);

  if (valid.length === 0) {
    exceptionsCard.style.display = 'none';
    return;
  }

  exceptionsCard.style.display = 'block';
  exceptionsList.innerHTML = '';

  for (const ex of valid) {
    const remainingSec = Math.max(0, Math.floor((new Date(ex.expiresAt).getTime() - now) / 1000));
    const item = document.createElement('div');
    item.className = 'exception-item';

    const dom = document.createElement('span');
    dom.className = 'exception-domain';
    dom.textContent = ex.domain;

    const cd = document.createElement('span');
    cd.className = 'exception-countdown';
    cd.textContent = `${formatDuration(remainingSec)} left`;

    item.appendChild(dom);
    item.appendChild(cd);
    exceptionsList.appendChild(item);
  }
}

async function loadState() {
  const local = await chrome.storage.local.get({
    token: '',
    enabled: false,
    pendingEvents: [],
    lastSyncTime: null,
    connectionStatus: 'disconnected',
    lastError: null,
    activeExceptions: []
  });

  tokenInput.value = local.token;
  enabledInput.checked = local.enabled;

  const queue = Array.isArray(local.pendingEvents) ? local.pendingEvents : [];
  queueStatusEl.textContent = `${queue.length} pending event${queue.length === 1 ? '' : 's'}`;

  if (local.lastSyncTime) {
    const d = new Date(local.lastSyncTime);
    lastSyncEl.textContent = `Last sync: ${d.toLocaleTimeString()}`;
  } else {
    lastSyncEl.textContent = 'Last sync: Never';
  }

  updateConnectionPill(local.connectionStatus, local.enabled);
  activeExceptions = local.activeExceptions || [];
  updateExceptionsCountdowns();

  const sess = await chrome.storage.session.get({
    activeDomain: null,
    activeSince: 0
  });

  activeDomain = sess.activeDomain;
  activeSince = sess.activeSince;

  if (activeDomain) {
    activeDomainEl.textContent = activeDomain;
  } else {
    activeDomainEl.textContent = 'No active web tab';
  }
  updateTimer();
}

saveBtn.addEventListener('click', async () => {
  const tokenVal = tokenInput.value.trim();
  const isEnabled = enabledInput.checked;

  if (isEnabled && !tokenVal) {
    statusEl.className = 'status-box error';
    statusEl.textContent = 'Enter the desktop pairing token first.';
    return;
  }

  statusEl.className = 'status-box';
  statusEl.textContent = 'Verifying connection...';

  await chrome.storage.local.set({ token: tokenVal, enabled: isEnabled });

  try {
    const res = await fetch(`${BRIDGE}/api/rules`, {
      headers: { Authorization: `Bearer ${tokenVal}` }
    });

    if (res.status === 401) {
      await chrome.storage.local.set({ connectionStatus: 'unauthorized' });
      statusEl.className = 'status-box error';
      statusEl.textContent = 'Pairing token rejected by desktop app.';
      updateConnectionPill('unauthorized', isEnabled);
      return;
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    await chrome.storage.local.set({
      connectionStatus: 'connected',
      lastSyncTime: new Date().toISOString(),
      lastError: null,
      activeExceptions: data.exceptions || []
    });

    activeExceptions = data.exceptions || [];
    updateExceptionsCountdowns();
    updateConnectionPill('connected', isEnabled);

    statusEl.textContent = isEnabled
      ? 'Connected! Domain awareness is active.'
      : 'Pairing verified. Tracking is currently paused.';

    if (chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ action: 'refreshRules' }).catch(() => {});
      chrome.runtime.sendMessage({ action: 'flushQueue' }).catch(() => {});
    }
  } catch (err) {
    await chrome.storage.local.set({ connectionStatus: 'disconnected' });
    updateConnectionPill('disconnected', isEnabled);
    statusEl.className = 'status-box error';
    statusEl.textContent = 'Could not reach desktop app at 127.0.0.1:47831. Ensure CaughtYouSlacking is running.';
  }
});

unpairBtn.addEventListener('click', async () => {
  if (!confirm('Disconnect and forget pairing with the desktop app? This clears the token and all local rules.')) {
    return;
  }

  statusEl.className = 'status-box';
  statusEl.textContent = 'Disconnecting...';

  try {
    if (chrome.runtime && chrome.runtime.sendMessage) {
      await chrome.runtime.sendMessage({ action: 'unpair' });
    }
  } catch {}

  tokenInput.value = '';
  enabledInput.checked = false;
  activeDomainEl.textContent = 'No active web tab';
  activeTimerEl.textContent = '0s';
  queueStatusEl.textContent = '0 pending events';
  lastSyncEl.textContent = 'Last sync: Never';
  exceptionsCard.style.display = 'none';
  updateConnectionPill('disconnected', false);

  statusEl.textContent = 'Disconnected. Pairing forgotten.';
});

syncBtn.addEventListener('click', async () => {
  syncBtn.disabled = true;
  statusEl.className = 'status-box';
  statusEl.textContent = 'Flushing queued events...';

  try {
    if (chrome.runtime && chrome.runtime.sendMessage) {
      await chrome.runtime.sendMessage({ action: 'flushQueue' });
    }
    await loadState();
    statusEl.textContent = 'Queue synchronized successfully.';
  } catch (err) {
    statusEl.className = 'status-box error';
    statusEl.textContent = 'Failed to flush queue. Ensure desktop app is reachable.';
  } finally {
    syncBtn.disabled = false;
  }
});

// Periodic UI updates
void loadState();
setInterval(updateTimer, 1000);
setInterval(updateExceptionsCountdowns, 1000);
setInterval(loadState, 5000);
