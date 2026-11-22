# Chrome Web Store & Edge Add-ons Store Readiness Guide

> [!IMPORTANT]
> **Store Availability Notice:** Do not claim public store availability until actual Chrome Web Store and Edge Add-ons review and publication have been completed. This document outlines architectural readiness, permission justifications, privacy policies, and packaging instructions for submitting the extension.

---

## 1. Extension Overview

The **CaughtYouSlacking — Browser Awareness** extension is a lightweight companion to the CaughtYouSlacking desktop productivity application. It provides optional, domain-level website awareness and focus protection.

- **Manifest Version:** 3 (Manifest V3 compliant)
- **Target Platforms:** Google Chrome, Microsoft Edge, Brave, and other Chromium-based browsers.
- **Location in Repo:** `browser-extension/`

---

## 2. Privacy & Data Minimization Guarantees

Privacy is central to CaughtYouSlacking. The extension strictly adheres to these privacy invariants:

1. **Domain-Only Capture:**
   - Only the hostname (`location.hostname`, e.g. `github.com` or `youtube.com`) and elapsed active seconds are measured.
   - **Never** collected: Full URLs, URL query parameters, page titles, page contents, DOM trees, forms, search queries, passwords, keystrokes, clipboard data, or screenshots.
2. **Double Opt-In Required:**
   - Tracking is **OFF by default** upon installation.
   - Requires explicit opt-in in **both** the desktop application (`settings.trackingEnabled = true`) and the extension popup (`enabled: true`).
   - If either toggle is turned off, tracking immediately ceases and active timers are discarded.
3. **Local Loopback Only:**
   - All communication is bound strictly to `127.0.0.1:47831` (or `localhost:47831`).
   - No telemetry, analytics, or user data is ever sent to external cloud servers, third parties, or remote backends.
4. **Cryptographic Token Pairing:**
   - Every request to the desktop bridge requires an authenticated Bearer token (`Authorization: Bearer <token>`).
   - Pairing tokens can be rotated or revoked at any time from both the desktop app and the extension.
5. **Fail-Open Focus Shield:**
   - Website blocking dynamic rules (`declarativeNetRequest`) are cleared automatically if the desktop app is closed, suspended, or unreachable. Users are never locked out of web navigation.

---

## 3. Manifest V3 Permissions Justification

When submitting to the Chrome Web Store and Microsoft Edge Partner Center, use the following permission justifications:

| Permission | Justification for Store Reviewers |
| :--- | :--- |
| `storage` | Required to store the local desktop pairing token, opt-in tracking flag, temporary website exceptions, and bounded offline event queue in `chrome.storage.local`. |
| `tabs` | Required to detect the active tab's hostname (`url`) and tab activation transitions (`chrome.tabs.onActivated`, `chrome.tabs.onUpdated`) to measure active domain focus duration. |
| `alarms` | Required to wake up the Manifest V3 service worker periodically (`cys-flush`, `cys-rules`) to sync domain duration batches and refresh dynamic blocking rules. |
| `declarativeNetRequest` | Required to enforce privacy-preserving, browser-level redirects (`declarativeNetRequest.updateDynamicRules`) when the user actively enables a website focus protection profile in the desktop app. Does not require inspecting page content. |
| `host_permissions` (`http://127.0.0.1:47831/*`, `http://localhost:47831/*`) | Required to communicate with the local desktop companion HTTP loopback bridge. |

---

## 4. Offline Queue & Resiliency Architecture

- **Service Worker Lifecycle:** Manifest V3 service workers are ephemeral and suspend when idle. The extension persists active tracking timestamps and queue state in `chrome.storage.session` and `chrome.storage.local`.
- **Bounded Offline Queue:** If the desktop application is offline or sleeping, domain events are queued up to a maximum of 200 items (`MAX_QUEUE_SIZE = 200`). Stale events beyond capacity are dropped to prevent memory leaks.
- **Deduplication:** Each event payload includes an `idempotencyKey` formatted as `${domain}:${startedAt}:${durationSeconds}:${rand}`. The desktop SQLite database enforces unique idempotency keys (`idx_p2_browser_events_idempotency`), preventing network replays from inflating logged duration.
- **Exponential Backoff:** If the local bridge returns an error, queue flushing backs off exponentially up to 120 seconds.

---

## 5. Local Developer Sideloading & Testing

To test the extension locally during development:

1. **Google Chrome / Brave:**
   - Navigate to `chrome://extensions`.
   - Enable **Developer mode** in the top right.
   - Click **Load unpacked**.
   - Select the `browser-extension` folder in this repository.
2. **Microsoft Edge:**
   - Navigate to `edge://extensions`.
   - Enable **Developer mode** in the left sidebar.
   - Click **Load unpacked**.
   - Select the `browser-extension` folder in this repository.
3. **Pairing:**
   - Open CaughtYouSlacking desktop app > Advanced Productivity (P2) > **Browser awareness**.
   - Copy the pairing token.
   - Click the extension icon in your browser toolbar, paste the token, check **Enable domain tracking**, and click **Save & Connect**.

---

## 6. Store Submission Checklist

Before submitting to the Chrome Web Store and Edge Add-ons portals:

- [x] Manifest V3 compliance with background service worker (`background.js`).
- [x] Web accessible resources explicitly defined for `blocked.html`, `blocked.css`, and `blocked.js`.
- [x] All icon assets provided in standard sizes (16x16, 48x48, 128x128).
- [x] Privacy policy provided explaining domain-only collection and local loopback transport.
- [x] Clear Single-Purpose statement: "Domain-level focus protection and awareness companion for CaughtYouSlacking desktop."
- [x] Zero external remote code or third-party scripts (no CDN loads, no eval, full offline bundle).
- [x] Validated that all features fail-open when desktop bridge is not running.
