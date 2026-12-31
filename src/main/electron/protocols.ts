import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { protocol } from 'electron';
import type { Media } from '../modules/media';
import { serveMedia } from '../modules/media-protocol';
import { CSP, PDF_CSP } from './security';

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.icc': 'application/octet-stream', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.map': 'application/json' };

/** Must run before the app is ready. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
    { scheme: 'media', privileges: { standard: true, secure: true, stream: true } },
  ]);
}

/** app://Graceland/ is the built renderer, app://guide/ the user guide, media:// the library. */
export function handleSchemes(roots: { renderer: string; guide: string }, media: Media, onError: (e: unknown) => void): void {
  const served: Record<string, string> = { Graceland: resolve(roots.renderer), guide: resolve(roots.guide) };
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const root = served[url.hostname];
    const file = root && resolve(join(root, decodeURIComponent(url.pathname)));
    const mime = file && MIME[extname(file).toLowerCase()];
    const csp = /^\/(pdf\.html$|pdfjs\/|assets\/pdf\.worker)/.test(url.pathname) ? PDF_CSP : CSP;
    if (!root || !file || !mime || !file.startsWith(root + sep)) return new Response(null, { status: 404 });
    try {
      return new Response(new Uint8Array(await readFile(file)), { headers: { 'Content-Type': mime, 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff' } });
    } catch { return new Response(null, { status: 404 }); }
  });
  protocol.handle('media', async (request) => {
    try { return await serveMedia(media, request); } catch (e) { onError(e); return new Response(null, { status: 500 }); }
  });
}
