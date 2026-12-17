import { app, BrowserWindow, type Session, type WebContents } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function rendererUrls() {
  const base = process.env.ELECTRON_RENDERER_URL;
  if (base && !app.isPackaged) {
    const url = new URL(base);
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      return [url.href, new URL('/index.html', url).href, new URL('/companion.html', url).href];
    }
  }
  // CompanionService also uses this variable to decide how to load its renderer.
  delete process.env.ELECTRON_RENDERER_URL;
  return ['index.html', 'companion.html'].map(file => pathToFileURL(join(__dirname, '../renderer', file)).href);
}

export function secureDesktopSession(profile: Session, unlocked: boolean, canCapture: (owner: number) => boolean) {
  const trusted = new Set(rendererUrls());
  const ownsWindow = (contents: WebContents | null) =>
    Boolean(contents && !contents.isDestroyed() && contents.session === profile &&
      BrowserWindow.fromWebContents(contents) && trusted.has(contents.getURL().split('#')[0] ?? ''));

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', event => event.preventDefault());
    contents.on('will-redirect', event => event.preventDefault());
    contents.on('will-attach-webview', event => event.preventDefault());
  });

  profile.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http://127.0.0.1:47831; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
        ]
      }
    });
  });
  profile.setPermissionCheckHandler((contents, permission, _origin, details) =>
    unlocked && details.isMainFrame && ownsWindow(contents) &&
    (permission === 'notifications' || permission === 'media' && details.mediaType === 'audio'));
  profile.setPermissionRequestHandler((contents, permission, respond, details) => {
    const audioOnly = permission === 'media' && 'mediaTypes' in details &&
      details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio';
    respond(unlocked && details.isMainFrame && ownsWindow(contents) &&
      (permission === 'notifications' || audioOnly && canCapture(contents.id)));
  });
  return ownsWindow;
}
