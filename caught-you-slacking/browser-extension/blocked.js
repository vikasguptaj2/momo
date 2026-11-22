const BRIDGE = 'http://127.0.0.1:47831';

function getParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    domain: params.get('domain') || 'this website',
    profile: params.get('profile') || 'Focus Shield',
    reason: params.get('reason') || 'This domain is blocked during your focus protection session to help protect your deep work time.'
  };
}

const { domain, profile, reason } = getParams();
const domainEl = document.getElementById('blocked-domain');
if (domainEl) domainEl.textContent = domain;

const ruleDetailEl = document.getElementById('rule-detail');
if (ruleDetailEl) {
  ruleDetailEl.textContent = `[Profile: ${profile}] ${reason}`;
}

const allowBtn = document.getElementById('allow-15-btn');
const closeBtn = document.getElementById('close-tab-btn');
const statusEl = document.getElementById('action-status');

if (closeBtn) {
  closeBtn.addEventListener('click', () => {
    window.close();
  });
}

if (allowBtn) {
  allowBtn.addEventListener('click', async () => {
    allowBtn.disabled = true;
    statusEl.className = 'status-msg';
    statusEl.textContent = 'Granting 15-minute exception...';

    try {
      const data = await chrome.storage.local.get({ token: '' });
      if (!data.token) {
        throw new Error('No desktop pairing token configured.');
      }

      const res = await fetch(`${BRIDGE}/api/exceptions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.token}`
        },
        body: JSON.stringify({
          domain: domain,
          minutes: 15,
          reason: `15-minute exception requested from block page for ${domain}`
        })
      });

      if (!res.ok) {
        throw new Error(`Failed to grant exception: HTTP ${res.status}`);
      }

      statusEl.textContent = 'Exception granted! Returning to site...';

      // Request background service worker to update blocking rules immediately
      if (chrome.runtime && chrome.runtime.sendMessage) {
        try {
          await chrome.runtime.sendMessage({ action: 'refreshRules' });
        } catch {}
      }

      setTimeout(() => {
        window.location.href = `https://${domain}`;
      }, 700);
    } catch (err) {
      statusEl.className = 'status-msg error';
      statusEl.textContent = err instanceof Error ? err.message : 'Could not grant exception. Is CaughtYouSlacking running?';
      allowBtn.disabled = false;
    }
  });
}
