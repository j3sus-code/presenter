/** The web server on a real port. */
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { defaultSettings } from '../../src/shared/model';
import type { NetworkView, RemoteView } from '../../src/shared/network';
import { playlist, slide, textElement } from '../fixtures';
import { openApp } from './helpers';

const pages = () => new Map([['/remote', { type: 'text/html; charset=utf-8', read: () => Buffer.from('<p>remote</p>') }]]);
let next = 18_400 + Math.floor(Math.random() * 2000);
async function serving(patch: object = {}) {
  const a = openApp(undefined, undefined, { networkFiles: pages });
  const port = next++;
  await a.call('settings.update', { doubleTriggerGuardMs: 0, network: { enabled: true, port, thisComputerOnly: true, ...patch } });
  await until(() => a.core.network.status().running || a.core.network.status().problem !== null);
  const base = `http://127.0.0.1:${port}`;
  const post = (path: string, body: unknown, token?: string) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) });
  const pair = async (role: string) => ((await (await post('/api/pair', { code: a.core.network.status().code, role, name: 'Phone' })).json()) as { token: string }).token;
  return { a, port, base, post, pair };
}
async function until(done: () => boolean, ms = 5000): Promise<void> { const end = Date.now() + ms; while (!done()) { if (Date.now() > end) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 10)); } }
async function listen(base: string, token: string) {
  const res = await fetch(`${base}/api/events`, { headers: { Authorization: `Bearer ${token}` } });
  const views: NetworkView[] = []; const events: string[] = []; const state = { ended: false };
  void (async () => {
    const reader = res.body!.getReader(); const text = new TextDecoder(); let rest = '';
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; rest += text.decode(value, { stream: true }); for (let i = rest.indexOf('\n\n'); i >= 0; i = rest.indexOf('\n\n')) { const [event, data] = rest.slice(0, i).split('\n').map((l) => l.slice(l.indexOf(' ') + 1)) as [string, string]; rest = rest.slice(i + 2); events.push(event); if (event === 'view') views.push(JSON.parse(data) as NetworkView); } } } catch { /* cut off */ }
    state.ended = true;
  })();
  return { res, views, events, state };
}
const show = () => playlist([slide('a', { elements: [textElement('one')] }), slide('b', { elements: [textElement('two')] }), slide('c')]);

test('off until turned on; follows the settings; gone when turned off', async () => {
  const { a, base, port } = await serving();
  expect(await (await fetch(`${base}/remote`)).text()).toBe('<p>remote</p>');
  expect(await a.call('network.status')).toMatchObject({ running: true, port, code: expect.stringMatching(/^\d{6}$/), addresses: [base], problem: null });
  await a.call('settings.update', { network: { ...defaultSettings.network, port } });
  expect(await a.call('network.status')).toMatchObject({ running: false, code: null });
  await expect(fetch(`${base}/remote`)).rejects.toThrow();
  await expect(a.call('network.pageLink', 'remote')).rejects.toThrow(/Turn on/);
});

test('a phone follows the show and moves it; a late command for an earlier show does nothing', async () => {
  const { a, base, post, pair } = await serving();
  const token = await pair('remote'); const phone = await listen(base, token);
  await until(() => phone.views.length === 1); expect(phone.views[0]).toMatchObject({ live: false, show: null });
  await a.call('live.command', { type: 'goLive', playlist: show(), index: 0 });
  await until(() => phone.views.length >= 2);
  const first = phone.views.at(-1) as RemoteView; expect(first).toMatchObject({ live: true, index: 0, slides: [{ text: 'one' }, { text: 'two' }, { text: '' }] });
  expect((await post('/api/command', { type: 'next', show: first.show }, token)).status).toBe(204);
  await until(() => (phone.views.at(-1) as RemoteView).index === 1); expect((phone.views.at(-1) as RemoteView).slides).toBeNull();
  await a.call('live.command', { type: 'update', playlist: show() });
  await until(() => (phone.views.at(-1) as RemoteView).show !== first.show); expect((phone.views.at(-1) as RemoteView).slides).toHaveLength(3);
  expect((await post('/api/command', { type: 'next', show: first.show }, token)).status).toBe(409);
  const now = phone.views.at(-1) as RemoteView;
  expect((await post('/api/command', { type: 'select', show: now.show, index: 3 }, token)).status).toBe(409);
  expect(a.core.live.state.index).toBe(1);
  await post('/api/command', { type: 'screen', show: now.show, screen: 'black' }, token); expect(a.core.live.state.screen).toBe('black');
  await post('/api/command', { type: 'sermonTimerStart', minutes: 30 }, token); await post('/api/command', { type: 'sermonTimer', do: 'plus' }, token);
  expect(a.core.live.state.stageTimer?.durationMs).toBe(31 * 60_000);
  await until(() => phone.events.includes('ping'), 4000);
  expect(a.core.network.status().devices).toMatchObject([{ name: 'Phone', role: 'remote', online: true }]);
  await a.call('network.removeAllDevices'); await until(() => phone.state.ended);
  expect((await post('/api/command', { type: 'next', show: now.show }, token)).status).toBe(401);
}, 20_000);

test('the double-trigger guard is the one of the keys', async () => {
  const { a, post, pair } = await serving(); const token = await pair('remote');
  await a.call('settings.update', { doubleTriggerGuardMs: 1000 });
  await a.call('live.command', { type: 'goLive', playlist: show(), index: 0 });
  const phone = await listen(`http://127.0.0.1:${a.core.network.status().port}`, token); await until(() => phone.views.length > 0);
  const command = { type: 'next', show: (phone.views[0] as RemoteView).show };
  await a.call('live.command', { type: 'next' }); await post('/api/command', command, token);
  expect(a.core.live.state.index).toBe(1);
});

test('a used port is reported in words, and taken as soon as it is free', async () => {
  const port = next++; const other = createServer(); await new Promise<void>((r) => { other.listen(port, '127.0.0.1', r); });
  const a = openApp(undefined, undefined, { networkFiles: pages });
  await a.call('settings.update', { network: { enabled: true, port, thisComputerOnly: true } });
  await until(() => a.core.network.status().problem !== null);
  expect(a.core.network.status()).toMatchObject({ running: false, problem: `Another program already uses port ${port}. Choose a different port.` });
  await new Promise((r) => { other.close(r); });
  await a.call('settings.update', { network: { enabled: true, port: next++, thisComputerOnly: true } });
  await until(() => a.core.network.status().running); expect(a.core.network.status().problem).toBeNull();
});

test('huge bodies and half-sent requests do not hold it up', async () => {
  const { port, base, pair } = await serving(); await pair('remote');
  const res = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: Buffer.alloc(10_000_000, 32) }).then((r) => r.status, () => 'cut off');
  expect([413, 'cut off']).toContain(res);
  const slow = connect(port, '127.0.0.1'); const closed = new Promise<void>((r) => { slow.on('close', () => r()); slow.on('error', () => undefined); });
  slow.write('POST /api/pair HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 100\r\n\r\n{');
  expect((await fetch(`${base}/api/hello`)).status).toBe(200);
  await closed;
}, 20_000);

test('links carry the code for a phone and a token for OBS, in the part that is never sent', async () => {
  const { a, base } = await serving();
  const remote = await a.call('network.pageLink', 'remote');
  expect(remote).toEqual({ url: `${base}/remote#code=${a.core.network.status().code}`, qr: expect.stringMatching(/^data:image\/png;base64,/) });
  const { url } = await a.call('network.pageLink', 'lowerThird');
  const token = /#token=(.+)$/.exec(url)![1]!;
  const obs = await listen(base, token); await until(() => obs.views.length === 1);
  expect(obs.views[0]).toEqual({ role: 'lowerThird', look: defaultSettings.lowerThird, words: null });
  await a.call('settings.update', { lowerThird: { ...defaultSettings.lowerThird, fontSize: 80 } });
  await until(() => obs.views.length === 2); expect(obs.views[1]).toMatchObject({ look: { fontSize: 80 } });
  const old = a.core.network.status().code; await a.call('network.newCode'); expect(a.core.network.status().code).not.toBe(old);
  a.core.shutdown(); await until(() => obs.state.ended, 500);
// Drawing a QR code takes seconds inside Jest, 15 ms outside.
}, 30_000);
