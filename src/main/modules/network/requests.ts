import { NETWORK_PAGES, pairRequestSchema, remoteCommandSchema, type Hello, type NetworkRole, type RemoteCommand } from '../../../shared/network';
import type { Access, Device } from './access';
import { isPrivate, plainAddress } from './addresses';

export const MAX_BODY = 4096;
/** Fonts come as small data: addresses when they are short enough for the bundler to inline. */
export const PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': PAGE_CSP, 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin' };

export interface StaticFile { type: string; read(): Buffer }
export interface Incoming { method: string; url: string; remote: string | undefined; headers: Record<string, string | undefined>; /** null when it was larger than allowed. */ body: Buffer | null }
export type Reply = { kind: 'send'; status: number; headers: Record<string, string>; body: Buffer | string } | { kind: 'events'; device: Device; headers: Record<string, string> };

export interface RequestDeps {
  access: Access; port(): number; hosts(): Set<string>; hello(): Hello;
  /** The complete list of files that can be fetched, by path. */
  files: ReadonlyMap<string, StaticFile>;
  /** false = the show has changed since the command was meant. */
  command(c: RemoteCommand): boolean;
  paired(d: Device): void;
}

const send = (status: number, body: Buffer | string = '', type = 'text/plain; charset=utf-8'): Reply => ({ kind: 'send', status, headers: { ...HEADERS, 'Content-Type': type }, body });
const json = (value: unknown): Reply => send(200, JSON.stringify(value), 'application/json; charset=utf-8');

/** Host names with our own port. The name must be this computer's: a foreign name means a web page is pretending. */
export function hostAllowed(host: string | undefined, port: number, hosts: Set<string>): boolean {
  const m = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+):(\d{1,5})$/i.exec(host ?? '');
  return !!m && Number(m[2]) === port && hosts.has(plainAddress(m[1]!));
}

/** Everything the web server answers, without a socket. Refusals never say why. */
export function handleRequest(d: RequestDeps, r: Incoming): Reply {
  const { host, origin, authorization } = r.headers;
  if (!isPrivate(r.remote) || !hostAllowed(host, d.port(), d.hosts())) return send(403);
  if (origin !== undefined && origin !== `http://${host}`) return send(403);
  const path = r.url.split('?')[0]!;

  if (r.method === 'GET') {
    if (path === '/api/hello') return json(d.hello());
    if (path === '/api/events') {
      const device = d.access.find(authorization);
      return device ? { kind: 'events', device, headers: { ...HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' } } : send(401);
    }
    // Compared with the list as it is written: nothing is decoded, joined or looked up on disk by name.
    const file = d.files.get(path);
    return file ? send(200, file.read(), file.type) : send(404);
  }
  if (r.method !== 'POST') return send(405);
  if (path !== '/api/pair' && path !== '/api/command') return send(404);
  if (origin === undefined) return send(403);
  if (r.body === null) return send(413);
  if (!/^application\/json\s*(;|$)/i.test(r.headers['content-type'] ?? '')) return send(415);
  let body: unknown;
  try { body = JSON.parse(r.body.toString('utf8')); } catch { return send(400); }

  if (path === '/api/pair') {
    const p = pairRequestSchema.safeParse(body);
    if (!p.success) return send(400);
    const result = d.access.pair(plainAddress(r.remote!), p.data.code, p.data.role, p.data.name);
    if (!result.ok) return send(result.reason === 'wait' ? 429 : result.reason === 'full' ? 409 : 403);
    d.paired(result.device);
    return json({ token: result.token, role: result.device.role });
  }
  const device = d.access.find(authorization);
  if (!device) return send(401);
  if (device.role !== 'remote') return send(403);
  const c = remoteCommandSchema.safeParse(body);
  if (!c.success) return send(400);
  return d.command(c.data) ? send(204) : send(409);
}

export const pageOf = (role: NetworkRole): string => NETWORK_PAGES[role];
