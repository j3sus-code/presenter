import { expect, test } from './support/app';
import { goTo, liveStatus, lookUp, openBible, newSong, openSong, press } from './support/ui';

test.use({ launch: { offline: true } });

interface Net { sockets: string[]; requests: string[] }

test('G1 songs, Bible, presenting, saving and reopening with no network, and nothing even tries to use it', async ({ chancel }) => {
  const watch = () => chancel.app.evaluate(({ session }) => {
    session.defaultSession.enableNetworkEmulation({ offline: true });
    const log: Net = { sockets: [], requests: [] };
    (globalThis as unknown as { net: Net }).net = log;
    // Every socket and name lookup of the main process, whichever library opens it.
    const { Socket } = process.getBuiltinModule('node:net');
    const connect = Socket.prototype.connect;
    Socket.prototype.connect = function (this: InstanceType<typeof Socket>, ...args: unknown[]) { log.sockets.push(JSON.stringify(args[0])); return Reflect.apply(connect, this, args) as typeof this; } as typeof connect;
    // Requests the app's own rule cancels end up here, so an attempt is seen even though it fails.
    const note = (d: { url: string }) => { if (!/^(app|media|data|blob|devtools|chrome-extension):/.test(d.url)) log.requests.push(d.url); };
    session.defaultSession.webRequest.onErrorOccurred(note);
    session.defaultSession.webRequest.onCompleted(note);
  });
  const attempts = () => chancel.app.evaluate(() => (globalThis as unknown as { net: Net }).net);
  await watch();
  let { op } = chancel;
  await newSong(op, 'No signal', 'Even here\nYou are near');
  await openBible(op);
  await lookUp(op, 'Psalm 121');
  await op.getByTestId('bible-present').click();
  const out = await chancel.audience();
  await out.shows('I will lift up');
  await press(op, 'ArrowRight');
  await expect(liveStatus(op)).toContainText('Slide 2 of');
  for (const page of ['home', 'services', 'presentations', 'songs', 'media', 'templates', 'announcements', 'settings'] as const) await goTo(op, page);
  expect(await attempts()).toEqual({ sockets: [], requests: [] });

  await chancel.restart();
  await watch();
  op = chancel.op;
  await openSong(op, 'No signal');
  await op.getByTestId('song-present').click();
  await (await chancel.audience()).shows('Even here\nYou are near');
  expect(await attempts()).toEqual({ sockets: [], requests: [] });

  await test.step('the watchers do notice an attempt, and the app stops it', async () => {
    await chancel.app.evaluate(async () => {
      const socket = process.getBuiltinModule('node:net').connect(9, '127.0.0.1');
      await new Promise<void>((done) => { socket.once('error', () => done()); socket.once('connect', () => { socket.destroy(); done(); }); });
    });
    expect((await attempts()).sockets).toHaveLength(1);
  });
});

test.describe('with the network available', () => {
  test.use({ launch: { offline: false } });
  test('G2 http, https and WebSocket are refused in both windows and in the session itself', async ({ chancel }) => {
    const { op } = chancel;
    await op.getByTestId('output-status').click();
    await op.getByTestId('output-toggle').click();
    const out = await chancel.audience();
    for (const page of [op, out.page]) {
      const results = await page.evaluate(async () => {
        const load = (url: string) => new Promise<string>((done) => { const i = new Image(); i.onload = () => done('loaded'); i.onerror = () => done('refused'); i.src = url; });
        const ws = (url: string) => new Promise<string>((done) => { try { const s = new WebSocket(url); s.onopen = () => done('open'); s.onerror = () => done('refused'); } catch { done('refused'); } });
        const get = (url: string) => fetch(url, { mode: 'no-cors' }).then(() => 'loaded', () => 'refused');
        return Promise.all([load('https://example.com/x.png'), load('http://127.0.0.1:9/x.png'), get('https://example.com/'), get('http://127.0.0.1:9/'), ws('ws://127.0.0.1:9/'), ws('wss://example.com/')]);
      });
      expect(results).toEqual(Array(6).fill('refused'));
    }
    // Without the page's content policy in the way: a window that belongs to no page of the app.
    const code = await chancel.app.evaluate(async ({ BrowserWindow }) => {
      const w = new BrowserWindow({ show: false });
      const result = await w.loadURL('https://example.com/').then(() => 'loaded', (e: { code?: string }) => e.code ?? 'failed');
      w.destroy();
      return result;
    });
    expect(code).toBe('ERR_BLOCKED_BY_CLIENT');
  });
});
