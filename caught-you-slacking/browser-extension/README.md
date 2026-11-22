# CaughtYouSlacking Browser Awareness Extension

This is an unpacked Chrome/Edge Manifest V3 extension. It pairs with the running desktop app at `http://127.0.0.1:47831`.

## Install

1. Run CaughtYouSlacking and open **Advanced productivity → Browser awareness**.
2. Copy the displayed pairing token.
3. Visit `chrome://extensions` or `edge://extensions`.
4. Enable Developer mode, choose **Load unpacked**, and select this directory.
5. Open the extension popup, paste the token, and switch on tracking.

## Data collected

When enabled, the extension sends the active HTTP/HTTPS tab's hostname and elapsed active time. It does not send full URLs, page titles, page contents, form input, screenshots, keystrokes, or clipboard data. Tracking is disabled until paired and enabled by the user.

The extension needs host access to detect active-tab hostnames and to apply website blocking rules. When the desktop bridge is unavailable, the extension removes its dynamic blocking rules (fail-open).

## Unpair

Turn tracking off in the popup and clear the token. The desktop app's Browser Awareness screen can rotate the pairing token; rotating it invalidates the token previously stored in the extension.
