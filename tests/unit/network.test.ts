/** The web server's answers, without a socket. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir, type NetworkInterfaceInfo } from 'node:os';
import { join } from 'node:path';
import { Access, MAX_DEVICES } from '../../src/main/modules/network/access';
import { isPrivate, lanAddresses, ownHosts } from '../../src/main/modules/network/addresses';
import { handleRequest, hostAllowed, type Incoming, type RequestDeps } from '../../src/main/modules/network/requests';
import { viewFor, wordsOf } from '../../src/main/modules/network/views';
import { CLOSED_OUTPUT } from '../../src/main/modules/live';
import type { LiveState } from '../../src/shared/live';
import { defaultSettings, type SlideElement } from '../../src/shared/model';
import type { RemoteCommand } from '../../src/shared/network';
import { imageElement, playlist, slide, textElement, videoElement } from '../fixtures';

const dir = mkdtempSync(join(tmpdir(), 'Graceland-net-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let files = 0;

test('only addresses of a private network are answered', () => {
  for (const ok of ['127.0.0.1', '::1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.5', '169.254.1.1', '::ffff:192.168.1.5', 'fe80::1%12', 'fd12:3456::1', 'FC00::1']) expect([ok, isPrivate(ok)]).toEqual([ok, true]);
  for (const bad of [undefined, '', '8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.0.1', '11.0.0.1', '::ffff:8.8.8.8', '2001:db8::1', '::', '0.0.0.0', '192.168.1', '192.168.1.999', 'localhost', '10.0.0.1.evil.com', '::ffff:7f00:1']) expect([bad, isPrivate(bad)]).toEqual([bad, false]);
});

test('the address a phone can reach comes before virtual ones', () => {
  const card = (address: string, mac = 'aa:bb:cc:00:11:22', patch = {}): NetworkInterfaceInfo[] => [{ address, mac, family: 'IPv4', internal: false, netmask: '255.255.255.0', cidr: null, ...patch } as NetworkInterfaceInfo];
  const all = { 'vEthernet (WSL)': card('172.20.0.1', '00:15:5d:01:02:03'), 'Radmin VPN': card('192.168.99.1'), 'Беспроводная сеть': card('192.168.1.20'), Ethernet: card('10.0.0.7'), 'Loopback Pseudo-Interface 1': card('127.0.0.1', '00:00:00:00:00:00', { internal: true }), 'VMware Network Adapter VMnet8': card('192.168.80.1', '00:50:56:c0:00:08'), Mobile: card('100.70.1.2') };
  expect(lanAddresses(all).slice(0, 2)).toEqual(['10.0.0.7', '192.168.1.20']);
  expect(lanAddresses(all)).toHaveLength(5);
  expect(lanAddresses({})).toEqual([]);
  expect(ownHosts(networkInterfaces()).has('127.0.0.1')).toBe(true);
});

test('the Host must be this computer and this port', () => {
  const hosts = new Set(['localhost', '127.0.0.1', '::1', '192.168.1.20']);
  for (const ok of ['localhost:8317', 'LOCALHOST:8317', '192.168.1.20:8317', '[::1]:8317']) expect([ok, hostAllowed(ok, 8317, hosts)]).toEqual([ok, true]);
  for (const bad of [undefined, '', 'localhost', 'localhost:80', 'evil.com:8317', '192.168.1.20.nip.io:8317', '192.168.1.21:8317', 'localhost:8317@evil.com', 'evil.com:8317:8317']) expect([bad, hostAllowed(bad, 8317, hosts)]).toEqual([bad, false]);
});

function setup() {
  let now = 1_000_000;
  const file = join(dir, `${files++}.json`);
  const access = new Access(file, () => now);
  const commands: RemoteCommand[] = [];
  let fresh = true;
  const d: RequestDeps = {
    access, port: () => 8317, hosts: () => new Set(['localhost', '192.168.1.20']), hello: () => ({ app: 'Graceland', language: 'mn', churchName: 'Сүм' }), paired: () => undefined,
    files: new Map([['/remote', { type: 'text/html; charset=utf-8', read: () => Buffer.from('<html>') }]]), command: (c) => { if (fresh) commands.push(c); return fresh; },
  };
  const ask = (patch: Omit<Partial<Incoming>, 'headers' | 'body'> & { headers?: Incoming['headers']; json?: unknown; body?: Buffer | null }) => {
    const { headers, json, ...rest } = patch;
    return handleRequest(d, { method: json === undefined && rest.body === undefined ? 'GET' : 'POST', url: '/api/hello', remote: '::ffff:192.168.1.50', body: json === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(json)), ...rest, headers: { host: '192.168.1.20:8317', ...(json !== undefined && { origin: 'http://192.168.1.20:8317', 'content-type': 'application/json' }), ...headers } });
  };
  const statusOf = (r: ReturnType<typeof ask>) => (r.kind === 'send' ? r.status : 'events');
  const pair = (role: 'remote' | 'speaker' | 'lowerThird' = 'remote', code = access.code, remote = '::ffff:192.168.1.50') => ask({ url: '/api/pair', json: { code, role, name: 'Phone' }, remote });
  const token = (role: 'remote' | 'speaker' | 'lowerThird' = 'remote') => { const r = pair(role); return r.kind === 'send' ? (JSON.parse(String(r.body)) as { token: string }).token : ''; };
  return { access, file, ask, statusOf, pair, token, commands, wait: (ms: number) => { now += ms; }, stale: () => { fresh = false; } };
}

describe('requests', () => {
  test('pages and hello come with strict headers; nothing else is served', () => {
    const { ask, statusOf } = setup();
    const page = ask({ url: '/remote?x=1' });
    expect(page).toMatchObject({ status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': expect.stringMatching(/default-src 'none'.*frame-ancestors 'none'/) } });
    expect(JSON.parse(String((ask({}) as { body: string }).body))).toEqual({ app: 'Graceland', language: 'mn', churchName: 'Сүм' });
    for (const url of ['/', '/remote/', '/remote/../remote', '/%72emote', '/..%2f..%2fgraceland.db', '//remote', '/assets/', '/operator.html', '/api', '/__proto__', '/constructor']) expect([url, statusOf(ask({ url }))]).toEqual([url, 404]);
    for (const method of ['PUT', 'DELETE', 'OPTIONS', 'HEAD', 'TRACE']) expect([method, statusOf(ask({ method }))]).toEqual([method, 405]);
    for (const h of Object.keys((page as { headers: object }).headers)) expect(h).not.toMatch(/access-control|set-cookie/i);
  });
  test('strangers, foreign names and foreign pages get nothing', () => {
    const { ask, statusOf, access } = setup();
    expect(statusOf(ask({ remote: '8.8.8.8' }))).toBe(403); expect(statusOf(ask({ remote: undefined }))).toBe(403);
    expect(statusOf(ask({ headers: { host: 'evil.com:8317' } }))).toBe(403);
    const json = { code: access.code, role: 'remote', name: '' };
    for (const origin of ['http://evil.com', 'null', 'https://192.168.1.20:8317', 'http://localhost:8317', undefined]) expect([origin, statusOf(ask({ url: '/api/pair', json, headers: { origin } }))]).toEqual([origin, 403]);
    expect(statusOf(ask({ headers: { origin: 'http://evil.com' } }))).toBe(403);
  });
  test('bodies must be small, JSON and as expected', () => {
    const { ask, statusOf, token } = setup(); const authorization = `Bearer ${token()}`;
    const origin = 'http://192.168.1.20:8317';
    expect(statusOf(ask({ url: '/api/command', method: 'POST', body: null, headers: { origin } }))).toBe(413);
    expect(statusOf(ask({ url: '/api/command', json: {}, headers: { 'content-type': 'text/plain' } }))).toBe(415);
    expect(statusOf(ask({ url: '/api/command', method: 'POST', body: Buffer.from('{'), headers: { origin, 'content-type': 'application/json' } }))).toBe(400);
    for (const json of [{ type: 'goLive', playlist: {}, index: 0 }, { type: 'next' }, { type: 'select', show: 'x', index: -1 }, { type: 'screen', show: 'x', screen: 'desktop' }, { type: 'sermonTimerStart', minutes: 999 }, [], null]) expect(statusOf(ask({ url: '/api/command', json, headers: { authorization } }))).toBe(400);
  });
  test('a command needs a remote’s token and the show it was meant for', () => {
    const { ask, statusOf, token, commands, stale } = setup();
    const json = { type: 'next', show: 's' }; const send = (authorization?: string) => statusOf(ask({ url: '/api/command', json, headers: { authorization } }));
    const remote = token();
    expect([send(), send('Bearer x'), send(`Bearer ${'A'.repeat(43)}`), send(`Basic ${remote}`)]).toEqual([401, 401, 401, 401]);
    expect([send(`Bearer ${token('speaker')}`), send(`Bearer ${token('lowerThird')}`)]).toEqual([403, 403]);
    expect(commands).toEqual([]);
    expect(send(`Bearer ${remote}`)).toBe(204); expect(commands).toEqual([json]);
    stale(); expect(send(`Bearer ${remote}`)).toBe(409);
  });
  test('updates need a token in the header, not in the address', () => {
    const { ask, statusOf, token, access } = setup(); const t = token('speaker');
    expect([statusOf(ask({ url: '/api/events' })), statusOf(ask({ url: `/api/events?token=${t}` }))]).toEqual([401, 401]);
    const r = ask({ url: '/api/events', headers: { authorization: `Bearer ${t}` } });
    expect(r).toMatchObject({ kind: 'events', device: { role: 'speaker' } });
    access.remove(access.list()[0]!.id); expect(statusOf(ask({ url: '/api/events', headers: { authorization: `Bearer ${t}` } }))).toBe(401);
  });
});

describe('pairing', () => {
  test('after five wrong codes an address waits a minute, even with the right one; others are not affected', () => {
    const { pair, statusOf, access, wait } = setup(); const wrong = access.code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) expect(statusOf(pair('remote', wrong))).toBe(403);
    expect([statusOf(pair('remote', wrong)), statusOf(pair())]).toEqual([429, 429]);
    expect(statusOf(pair('remote', access.code, '192.168.1.50'))).toBe(429);
    expect(statusOf(pair('remote', access.code, '192.168.1.51'))).toBe(200);
    wait(59_999); expect(statusOf(pair())).toBe(429);
    wait(1); expect(statusOf(pair())).toBe(200);
  });
  test('guessing from many addresses changes the code', () => {
    const { pair, access } = setup(); const first = access.code; const wrong = first === '000000' ? '000001' : '000000';
    for (let i = 0; i < 30; i++) pair('remote', wrong, `fd00::${i.toString(16)}`);
    // One in a million could come out the same.
    expect(access.code === first).toBe(false);
  });
  test('only hashes are stored, they outlive a restart, and there is a limit', () => {
    const { token, file, access, statusOf, pair } = setup(); const t = token();
    expect(readFileSync(file, 'utf8')).not.toContain(t);
    expect(new Access(file).find(`Bearer ${t}`)?.role).toBe('remote');
    for (let i = 1; i < MAX_DEVICES; i++) token();
    expect(statusOf(pair())).toBe(409); expect(access.give('lowerThird', 'OBS')).toBeNull();
    access.removeAll(); expect(statusOf(pair())).toBe(200);
  });
  test('an address for OBS shows up once it is used, and unused ones do not pile up', () => {
    const { access } = setup();
    const given = Array.from({ length: 6 }, () => access.give('lowerThird', 'OBS')!);
    expect(access.list()).toEqual([]);
    expect(given.map((t) => !!access.find(`Bearer ${t}`))).toEqual([false, false, false, true, true, true]);
    access.seen(access.find(`Bearer ${given[4]}`)!.id); expect(access.list()).toMatchObject([{ name: 'OBS', role: 'lowerThird' }]);
  });
});

describe('what each page is told', () => {
  const as = (text: string, role: SlideElement['role']): SlideElement => ({ ...textElement(text), role });
  const slides = [
    slide('a', { label: 'Verse 1', elements: [as('Credits', 'reference'), as('Words', 'lyrics'), as('Үг', 'translation'), as('Verse 1', 'label')] }), slide('b', { label: 'Title', elements: [as('body', 'body'), as('Head', 'title'), imageElement('secret-media'), videoElement('secret-video')] }), slide('c', { label: 'Blank' }),
  ];
  const p = playlist(slides); p.groups = [{ ...p.groups[0]!, id: '1', title: 'Song', notes: 'operator only', start: 0, count: 1 }, { ...p.groups[0]!, id: '2', title: 'Talk', start: 1, count: 2 }];
  const state = (patch: Partial<LiveState> = {}): LiveState => ({ revision: 1, live: true, screen: 'slides', playlist: p, index: 0, transport: { playing: true, muted: false, volume: 1, seek: null }, output: { ...CLOSED_OUTPUT, open: true }, message: { id: 'm', text: 'Car', position: 'top', style: 'bar', until: null }, countdown: null, stageTimer: { id: 't', label: 'Sermon', endsAt: 5, remainingMs: 1, durationMs: 1, warnMs: 0 }, ...patch });
  const look = defaultSettings.lowerThird;
  const view = (role: 'remote' | 'speaker' | 'lowerThird', patch?: Partial<LiveState>, known: string | null = null, l = look) => viewFor(role, { state: state(patch), show: 'S', look: l }, known);

  test('words by what they are, titles first', () => {
    expect(wordsOf(slides[0]!)).toEqual({ label: 'Verse 1', text: 'Words', translation: 'Үг', reference: 'Credits' });
    expect(wordsOf(slides[1]!)).toMatchObject({ text: 'Head\nbody' });
  });
  test('notes go to the speaker only; media ids and the operator’s own notes to nobody', () => {
    expect(view('speaker')).toMatchObject({ notes: 'secret a', item: 'Song', nextItem: 'Talk', current: { text: 'Words' }, next: { text: 'Head\nbody' }, stageTimer: { label: 'Sermon' } });
    expect(JSON.stringify([view('remote'), view('lowerThird')])).not.toMatch(/secret [abc]/);
    expect(JSON.stringify([view('remote'), view('speaker'), view('lowerThird')])).not.toMatch(/secret-|operator only/);
  });
  test('the remote gets the slides once per show', () => {
    expect(view('remote')).toMatchObject({ show: 'S', count: 3, message: 'Car', slides: [{ group: 'Song', hasClip: false }, { group: 'Talk', hasClip: true }, { group: 'Talk', text: '' }] });
    expect(view('remote', {}, 'S')).toMatchObject({ slides: null });
    expect(viewFor('remote', { state: state({ live: false, playlist: null }), show: null, look }, 'S')).toMatchObject({ live: false, slides: [], count: 0 });
  });
  test('the lower third is empty whenever the congregation does not see the words', () => {
    expect(view('lowerThird')).toEqual({ role: 'lowerThird', look, words: { label: '', text: 'Words', translation: 'Үг', reference: 'Credits' } });
    // "On air" is claimed only when the slide can really be seen.
    const full = { countdown: { id: 'c', label: '', endsAt: 9e15, remainingMs: 1, durationMs: 1, mode: 'full' as const, doneText: '', look: {} as never } };
    for (const role of ['remote', 'speaker'] as const) expect([view(role), view(role, full), view(role, { ...full, screen: 'black' }), view(role, { output: CLOSED_OUTPUT })].map((v) => (v as { unseen: string | null }).unseen)).toEqual([null, 'countdown', null, 'window']);
    for (const patch of [{ live: false }, { screen: 'black' as const }, { screen: 'clear' as const }, { screen: 'logo' as const }, { index: 2 }]) expect(view('lowerThird', patch)).toMatchObject({ words: null });
    expect(view('lowerThird', {}, null, { ...look, showTranslation: false, showReference: false })).toMatchObject({ words: { translation: '', reference: '' } });
  });
});
