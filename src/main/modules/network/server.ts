import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import QRCode from 'qrcode';
import { language, t } from '../../../shared/i18n';
import type { LiveState } from '../../../shared/live';
import type { Settings } from '../../../shared/model';
import { NETWORK_PAGES, type NetworkRole, type NetworkStatus, type PageLink, type RemoteCommand, type RemoteView } from '../../../shared/network';
import { codeOf, UserError } from '../../core/errors';
import type { LiveController } from '../live';
import { Access, type Device } from './access';
import { isPrivate, lanAddresses, ownHosts } from './addresses';
import { handleRequest, MAX_BODY, type RequestDeps, type StaticFile } from './requests';
import { viewFor } from './views';
import { uid } from '../../../shared/model';

const PING_MS = 2000;
const CHECK_MS = 5000;
const MAX_CONNECTIONS = 120;
const STREAMS_PER_DEVICE = 3;
/** A phone that does not read is dropped rather than buffered for. */
const MAX_WAITING = 1_000_000;

interface Stream { device: Device; res: ServerResponse; /** The last view sent, to send only changes. */ last: string; show: string | null }
export interface NetworkDeps {
  live: LiveController; settings(): Settings; devicesFile: string;
  /** Read when the server starts, so an app without built pages still works. */
  files(): Map<string, StaticFile>;
  onStatus(s: NetworkStatus): void; onError(e: unknown): void;
}

/** The small web server for phones, the speaker and OBS. Follows settings.network; the service never depends on it. */
export class Network {
  private server: Server | null = null;
  private readonly access: Access;
  private readonly streams = new Set<Stream>();
  private readonly sockets = new Set<Socket>();
  private files = new Map<string, StaticFile>();
  private timers: NodeJS.Timeout[] = [];
  private port = 0;
  private running = false;
  private problem: string | null = null;
  private hosts = new Set<string>();
  private lan = '';
  /** What the running server was started with. */
  private using = '';
  private playlist: LiveState['playlist'] = null;
  private show: string | null = null;
  private sending = false;

  constructor(private readonly d: NetworkDeps) {
    this.access = new Access(d.devicesFile);
    d.live.onChange((s) => { this.follow(s); this.sendSoon(); });
  }

  status(): NetworkStatus {
    const { port, thisComputerOnly } = this.d.settings().network;
    const online = new Set([...this.streams].map((s) => s.device.id));
    return {
      running: this.running, port: this.running ? this.port : port, code: this.running ? this.access.code : null, problem: this.problem,
      addresses: thisComputerOnly ? [`http://127.0.0.1:${port}`] : lanAddresses(networkInterfaces()).map((a) => `http://${a}:${port}`),
      devices: this.access.list().map(({ id, name, role, pairedAt, lastSeen }) => ({ id, name, role, pairedAt, lastSeen, online: online.has(id) })),
    };
  }

  /** Starts, stops or moves the server when the settings ask for something else than what runs. */
  apply(): void {
    const { enabled, port, thisComputerOnly } = this.d.settings().network;
    const wanted = enabled ? `${port}|${thisComputerOnly}` : '';
    if (wanted !== this.using) {
      this.stop();
      this.using = wanted;
      this.problem = null;
      if (enabled) this.start(port, thisComputerOnly);
    }
    this.changed();
    this.sendSoon();
  }

  newCode(): NetworkStatus { this.access.renewCode(); return this.changed(); }
  removeDevice(id: string): NetworkStatus { this.access.remove(id); return this.drop((d) => d.id === id); }
  removeAllDevices(): NetworkStatus { this.access.removeAll(); return this.drop(() => true); }

  async pageLink(role: NetworkRole): Promise<PageLink> {
    if (!this.running) throw new UserError(this.problem ?? t('Turn on the connection for phones and OBS first.'));
    const { addresses } = this.status();
    // OBS usually runs on this computer, whose own address never changes; a phone needs one it can reach.
    const base = role === 'lowerThird' ? `http://127.0.0.1:${this.port}` : addresses[0];
    if (!base) throw new UserError(t('This computer is not connected to a network. Connect it to the same Wi-Fi as the phone.'));
    let secret = `code=${this.access.code}`;
    if (role === 'lowerThird') {
      const token = this.access.give(role, 'OBS');
      if (!token) throw new UserError(t('Too many devices are connected. Remove one first.'));
      secret = `token=${token}`;
    }
    const url = `${base}${NETWORK_PAGES[role]}#${secret}`;
    return { url, qr: await QRCode.toDataURL(url, { margin: 2, width: 480, errorCorrectionLevel: 'M' }) };
  }

  stop(): void {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    this.streams.clear();
    const server = this.server;
    this.server = null;
    this.running = false;
    server?.close();
    for (const s of this.sockets) s.destroy();
    this.sockets.clear();
  }

  /* ---------- The server ---------- */

  private start(port: number, thisComputerOnly: boolean): void {
    try { this.files = this.d.files(); } catch (e) {
      this.d.onError(e);
      this.problem = t('The pages for phones are missing from this version. Install Graceland again.');
      return;
    }
    this.access.renewCode();
    this.hosts = ownHosts(networkInterfaces());
    const deps: RequestDeps = {
      access: this.access, port: () => port, hosts: () => this.hosts, files: this.files, hello: () => ({ app: 'Graceland', language: language(), churchName: this.d.settings().churchName }),
      command: (c) => this.command(c), paired: () => { this.changed(); },
    };
    const server = createServer({ maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 8000, keepAliveTimeout: 5000, connectionsCheckingInterval: 2000 }, (req, res) => { this.receive(deps, req, res).catch(() => { req.socket.destroy(); }); });
    this.server = server;
    server.maxConnections = MAX_CONNECTIONS;
    server.maxHeadersCount = 60;
    // Streams are written to every two seconds, so only a stalled client is ever this quiet.
    server.setTimeout(20_000);
    server.on('connection', (socket) => {
      if (!isPrivate(socket.remoteAddress)) { socket.destroy(); return; }
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
      socket.on('error', () => socket.destroy());
    });
    server.on('clientError', (_e, socket) => socket.destroy());
    const listen = (host: string) => server.listen({ port, host, exclusive: true });
    server.on('error', (e) => {
      if (this.server !== server) return;
      // A computer without IPv6 cannot listen on both kinds of address at once.
      if (!thisComputerOnly && /^(EAFNOSUPPORT|EADDRNOTAVAIL|EINVAL)$/.test(codeOf(e) ?? '')) { listen('0.0.0.0'); return; }
      this.stop();
      const code = codeOf(e);
      this.problem = code === 'EADDRINUSE' ? t('Another program already uses port {port}. Choose a different port.', { port })
        : code === 'EACCES' ? t('The system does not allow port {port}. Choose a different port.', { port }) : t('The connection for phones could not be started.');
      if (code !== 'EADDRINUSE' && code !== 'EACCES') this.d.onError(e);
      // The other program may end, so try again by itself.
      this.timers = [setInterval(() => { this.using = ''; this.apply(); }, 15_000).unref()];
      this.changed();
    });
    server.on('listening', () => {
      if (this.server !== server) return;
      this.port = port;
      this.running = true;
      this.problem = null;
      this.lan = lanAddresses(networkInterfaces()).join();
      this.timers = [setInterval(() => this.ping(), PING_MS), setInterval(() => this.checkNetwork(), CHECK_MS)];
      for (const timer of this.timers) timer.unref();
      this.changed();
    });
    listen(thisComputerOnly ? '127.0.0.1' : '::');
  }

  private async receive(deps: RequestDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = req.method === 'POST' ? await readBody(req) : Buffer.alloc(0);
    const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
    const { code } = this.access;
    const reply = handleRequest(deps, {
      method: req.method ?? '', url: req.url ?? '', remote: req.socket.remoteAddress, body,
      headers: { host: req.headers.host, origin: one(req.headers.origin), authorization: req.headers.authorization, 'content-type': req.headers['content-type'] },
    });
    if (code !== this.access.code) this.changed();
    if (reply.kind === 'send') {
      // What is left of a refused body is not read.
      if (body === null) res.shouldKeepAlive = false;
      res.writeHead(reply.status, reply.status === 204 ? reply.headers : { ...reply.headers, 'Content-Length': Buffer.byteLength(reply.body) });
      res.end(reply.status === 204 ? undefined : reply.body, () => { if (body === null) req.socket.destroy(); });
      return;
    }
    const stream: Stream = { device: reply.device, res, last: '', show: null };
    const same = [...this.streams].filter((s) => s.device.id === reply.device.id);
    for (const old of same.slice(0, Math.max(0, same.length - STREAMS_PER_DEVICE + 1))) this.close(old);
    res.writeHead(200, reply.headers);
    req.socket.setNoDelay(true);
    this.streams.add(stream);
    res.on('close', () => { if (this.streams.delete(stream)) this.seen(stream.device); });
    this.seen(stream.device);
    this.view(stream);
  }

  private seen(d: Device): void { this.access.seen(d.id); this.changed(); }

  private command(c: RemoteCommand): boolean {
    const { live } = this.d;
    if ('show' in c) {
      if (!live.state.live || c.show !== this.show) return false;
      if (c.type === 'select' && c.index >= live.state.playlist!.slides.length) return false;
      if (c.type === 'select') live.command({ type: 'select', index: c.index });
      else if (c.type === 'screen') {
        // Restore on the phone does what it does on the computer: it also ends a countdown that covers the slide.
        if (c.screen === 'slides' && live.state.countdown?.mode === 'full') live.stopTimerOf('audience');
        // A phone says which screen it wants. The controller would toggle, and uncover what the operator has just covered.
        if (c.screen !== live.state.screen) live.command({ type: 'screen', screen: c.screen });
      }
      else live.command({ type: c.type });
      return true;
    }
    if (c.type === 'sermonTimerStart') live.startStageTimer({ label: t('Sermon'), durationSec: c.minutes * 60, endsAt: null, warnSec: 60 });
    else if (c.do === 'pause') live.pauseTimerOf('stage');
    else if (c.do === 'resume') live.resumeTimerOf('stage');
    else if (c.do === 'stop') live.stopTimerOf('stage');
    else live.addTime('stage', c.do === 'plus' ? 60 : -60);
    return true;
  }

  /* ---------- Views ---------- */

  /** Going live and updating both bring a new playlist object, so its identity tells one show from the next. */
  private follow(s: LiveState): void {
    if (s.playlist === this.playlist) return;
    this.playlist = s.playlist;
    this.show = s.playlist ? uid() : null;
  }
  private sendSoon(): void {
    if (this.sending || !this.streams.size) return;
    this.sending = true;
    setImmediate(() => { this.sending = false; for (const s of [...this.streams]) this.view(s); });
  }
  private view(s: Stream): void {
    const view = viewFor(s.device.role, { state: this.d.live.state, show: this.show, look: this.d.settings().lowerThird }, s.show);
    const slides = (view as RemoteView).slides;
    const text = JSON.stringify(view);
    if (text === s.last) return;
    if ('show' in view) s.show = view.show;
    // Compared without the slides, or the first view after a new show would be sent twice.
    s.last = slides ? JSON.stringify({ ...view, slides: null }) : text;
    this.write(s, `event: view\ndata: ${text}\n\n`);
  }
  private write(s: Stream, data: string): void {
    if (s.res.writableLength > MAX_WAITING) { this.close(s); return; }
    s.res.write(data);
  }
  private ping(): void { for (const s of [...this.streams]) this.write(s, `event: ping\ndata: ${JSON.stringify({ now: Date.now() })}\n\n`); }
  private close(s: Stream): void { this.streams.delete(s); s.res.destroy(); }

  private drop(which: (d: Device) => boolean): NetworkStatus {
    for (const s of [...this.streams]) if (which(s.device)) this.close(s);
    return this.changed();
  }
  private checkNetwork(): void {
    const now = networkInterfaces();
    this.hosts = ownHosts(now);
    const lan = lanAddresses(now).join();
    if (lan !== this.lan) { this.lan = lan; this.changed(); }
  }
  private changed(): NetworkStatus {
    const s = this.status();
    this.d.onStatus(s);
    return s;
  }
}

/** At most MAX_BODY bytes; null beyond that. */
async function readBody(req: IncomingMessage): Promise<Buffer | null> {
  if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  return new Promise((resolve, reject) => {
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { req.pause(); resolve(null); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
    req.on('aborted', () => reject(new Error('aborted')));
  });
}
