/** Phones and OBS in front of the app's own web server. Always "This computer only", so Windows never asks about its firewall. */
import { createServer as createWebServer, request, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import { createServer } from 'node:net';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { NetworkRole, PairReply, RemoteCommand } from '../../../src/shared/network';
import { expect } from './app';

export const freePort = (): Promise<number> => new Promise((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); });
});

/** Turns the server on or off through the settings and waits until it is. */
export async function serve(op: Page, port: number, on = true): Promise<void> {
  await op.evaluate(([p, enabled]) => window.Graceland.settings.update({ network: { port: p, enabled, thisComputerOnly: true } }).then(() => undefined), [port, on] as const);
  await expect.poll(() => op.evaluate(() => window.Graceland.network.status().then((s) => s.running))).toBe(on);
}
export const linkTo = (op: Page, role: NetworkRole): Promise<string> => op.evaluate((r) => window.Graceland.network.pageLink(r).then((l) => l.url), role);
export const codeOf = (op: Page): Promise<string> => op.evaluate(() => window.Graceland.network.status().then((s) => s.code!));
export const devicesOf = (op: Page) => op.evaluate(() => window.Graceland.network.status().then((s) => s.devices));
export const liveOf = (op: Page) => op.evaluate(() => window.Graceland.live.state().then((s) => ({ live: s.live, index: s.index, screen: s.screen, timer: !!s.stageTimer })));

/** Wi-Fi between a phone and the computer. Out of reach, everything simply goes quiet: no connection is closed and no error comes. */
export class Wifi {
  private quiet = false;
  private readonly waiting: (() => void)[] = [];
  private readonly answers = new Set<IncomingMessage>();
  private readonly server = createWebServer((req, res) => {
    const go = () => {
      // The phone gave up in the meantime, so there is nobody left who asks.
      if (res.destroyed) return;
      const to = new URL(req.url!);
      const up = request({ host: to.hostname, port: to.port, path: to.pathname + to.search, method: req.method, headers: req.headers }, (answer) => {
        this.answers.add(answer);
        res.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(res);
        if (this.quiet) answer.pause();
        answer.on('close', () => { this.answers.delete(answer); res.destroy(); });
      });
      up.on('error', () => res.destroy());
      res.on('close', () => up.destroy());
      req.pipe(up);
    };
    if (this.quiet) this.waiting.push(go); else go();
  });
  async start(): Promise<string> { await new Promise<void>((done) => { this.server.listen(0, '127.0.0.1', done); }); return `http://127.0.0.1:${(this.server.address() as { port: number }).port}`; }
  outOfReach(): void { this.quiet = true; for (const a of this.answers) a.pause(); }
  back(): void { this.quiet = false; for (const a of this.answers) a.resume(); for (const go of this.waiting.splice(0)) go(); }
  stop(): void { this.server.close(); this.server.closeAllConnections(); }
}

/** Each device is a browser of its own kind: nothing is shared between them. */
export class Devices {
  private browser: Browser | undefined;
  async open(url: string, kind: 'phone' | 'obs' = 'phone', proxy?: string): Promise<{ page: Page; context: BrowserContext }> {
    this.browser ??= await chromium.launch();
    const context = await this.browser.newContext({ ...(proxy && { proxy: { server: proxy } }), ...(kind === 'phone' ? { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } }) });
    const page = await context.newPage();
    await page.goto(url);
    return { page, context };
  }
  /** Opened by its link, as from the QR code, and connected. */
  async paired(op: Page, role: 'remote' | 'speaker', proxy?: string): Promise<{ page: Page; context: BrowserContext }> {
    const device = await this.open(await linkTo(op, role), 'phone', proxy);
    await device.page.getByTestId('pair-submit').tap();
    await expect(device.page.getByTestId(role)).toBeVisible();
    return device;
  }
  async close(): Promise<void> { await this.browser?.close(); }
}

export interface Answer { status: number; body: string; headers: IncomingHttpHeaders }
/** One request exactly as written: no path is tidied and no header added, as an attacker would send it. */
export function raw(port: number, path: string, o: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {}): Promise<Answer> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers: { Host: `127.0.0.1:${port}`, ...o.headers }, timeout: 8000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => { body += c; });
      res.on('end', () => done({ status: res.statusCode ?? 0, body, headers: res.headers }));
      res.on('error', fail);
    });
    req.on('timeout', () => req.destroy(new Error('no answer')));
    req.on('error', fail);
    req.end(o.body);
  });
}
const post = (port: number, path: string, value: unknown, headers: Record<string, string> = {}) =>
  raw(port, path, { method: 'POST', body: JSON.stringify(value), headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`, ...headers } });
export const pair = (port: number, code: string, role: NetworkRole, name = 'Test') => post(port, '/api/pair', { code, role, name });
export const tokenFor = async (op: Page, port: number, role: NetworkRole): Promise<string> => (JSON.parse((await pair(port, await codeOf(op), role)).body) as PairReply).token;
export const command = (port: number, token: string, c: RemoteCommand, headers: Record<string, string> = {}) => post(port, '/api/command', c, { Authorization: `Bearer ${token}`, ...headers });

/** The first view the server sends to this token. */
export async function viewOf<V>(port: number, token: string): Promise<V> {
  const stop = new AbortController();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/events`, { headers: { Authorization: `Bearer ${token}` }, signal: stop.signal });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let all = '';
    for (;;) {
      const { value, done } = await reader.read();
      all += decoder.decode(value, { stream: true });
      const found = /event: view\ndata: (.*)\n\n/.exec(all);
      if (found) return JSON.parse(found[1]!) as V;
      if (done) throw new Error(`no view, status ${res.status}`);
    }
  } finally { stop.abort(); }
}
