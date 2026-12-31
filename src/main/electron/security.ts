import { app, session, type WebContents } from 'electron';

export const DEV_URL = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
export const APP_ORIGIN = 'app://Graceland';

export const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' media: data: blob:; media-src media:; font-src 'self' data:; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";

/** For the PDF window and its worker: may load its own fonts and decoders from the app, and run WebAssembly. Nothing else. */
export const PDF_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

export const SECURE_PREFERENCES = { contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, navigateOnDragDrop: false } as const;

/** Windows never leave their own page, open others, or gain permissions. */
export function lockDown(contents: WebContents): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const own = (url: string) => url.startsWith(`${APP_ORIGIN}/`) || (!!DEV_URL && url.startsWith(DEV_URL));
  contents.on('will-navigate', (e, url) => { if (!own(url) || url.split('#')[0] !== contents.getURL().split('#')[0]) e.preventDefault(); });
  contents.on('will-attach-webview', (e) => e.preventDefault());
}

export function secureSession(): void {
  const s = session.defaultSession;
  s.setPermissionRequestHandler((_contents, permission, done) => done(permission === 'fullscreen'));
  s.setPermissionCheckHandler((_contents, permission) => permission === 'fullscreen');
  s.on('will-download', (e) => e.preventDefault());
  // There is no online code path: anything that tries the network is a defect and is stopped here.
  s.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, done) => {
    const dev = DEV_URL ? new URL(DEV_URL).host : null;
    done({ cancel: new URL(details.url).host !== dev });
  });
}
