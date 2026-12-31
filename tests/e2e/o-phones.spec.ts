import type { RemoteView, SpeakerView } from '../../src/shared/network';
import { expect, test, type Graceland } from './support/app';
import { codeOf, command, Devices, devicesOf, freePort, linkTo, liveOf, pair, raw, serve, tokenFor, viewOf } from './support/network';
import { endLive, goTo, pastGuard, presentSong, press, startCountdown, startSermonTimer, thumb } from './support/ui';

const SECRET = 'Speak slowly here';

/** Amazing Grace with a note for the preacher on its first slide, on air. */
async function withNotes({ op }: Graceland): Promise<void> {
  const id = await op.evaluate(async (notes) => {
    const [song] = await window.Graceland.songs.list({ query: 'Amazing Grace' });
    const made = await window.Graceland.songs.createPresentation(song!.id, { arrangementId: null, sectionIds: null, themeId: null, options: null });
    await window.Graceland.presentations.save({ ...made, name: 'With notes', slides: made.slides.map((s, i) => (i ? s : { ...s, notes })) });
    return made.id;
  }, SECRET);
  await op.evaluate(async (i) => { const playlist = await window.Graceland.presentations.toPlaylist(i); await window.Graceland.live.command({ type: 'goLive', playlist, index: 0 }); await window.Graceland.live.openOutput(); }, id);
}

test.describe('O. Phones', () => {
  test('O1 a code typed wrong five times locks the phone out, the right one included; a removed phone loses control at once', async ({ Graceland }) => {
    const { op } = Graceland;
    const port = await freePort();
    const devices = new Devices();
    try {
      await serve(op, port);
      await presentSong(op);
      const { page: good } = await devices.paired(op, 'remote');
      await expect(good.getByTestId('next')).toBeEnabled();

      // Same address as the phone above: being connected already does not depend on codes.
      const { page: guesser } = await devices.open(`http://127.0.0.1:${port}/remote`);
      const right = await codeOf(op);
      const wrong = right === '111111' ? '222222' : '111111';
      for (let i = 0; i < 5; i++) {
        await guesser.getByTestId('pair-code').fill(wrong);
        await guesser.getByTestId('pair-submit').tap();
        await expect(guesser.getByRole('alert')).toContainText('That code is not right');
        await expect(guesser.getByTestId('pair-code')).toHaveValue('');
      }
      await guesser.getByTestId('pair-code').fill(right);
      await guesser.getByTestId('pair-submit').tap();
      await expect(guesser.getByRole('alert')).toContainText('Wait one minute');
      expect((await pair(port, right, 'remote')).status, 'not through another door either').toBe(429);
      expect(await devicesOf(op)).toHaveLength(1);
      await good.getByTestId('next').tap();
      await expect.poll(() => liveOf(op)).toMatchObject({ index: 1 });

      await goTo(op, 'settings');
      await op.getByTestId('settings-network').click();
      await expect(op.getByTestId('network-device')).toContainText('connected now');
      const token = await good.evaluate(() => localStorage.getItem('Graceland.remote.token')!);
      const { show } = await viewOf<RemoteView>(port, token);
      await op.getByTestId('network-remove').click();
      expect((await command(port, token, { type: 'next', show: show! })).status).toBe(401);
      await expect(good.getByTestId('pair-code')).toBeVisible();
      await expect(good.getByTestId('removed')).toContainText('disconnected on the computer');
      await expect(guesser.getByTestId('removed'), 'it was never connected').toHaveCount(0);
      await expect(good.getByTestId('next')).toHaveCount(0);
      expect(await liveOf(op)).toMatchObject({ live: true, index: 1 });
      await expect(op.getByTestId('network-device')).toHaveCount(0);
    } finally { await devices.close(); }
  });

  test('O2 speaker and remote in Mongolian; notes reach the speaker only, the speaker cannot steer; the livestream is empty under black, logo and off air', async ({ Graceland }) => {
    const { op } = Graceland;
    const port = await freePort();
    const devices = new Devices();
    try {
      await op.evaluate(() => window.Graceland.settings.update({ language: 'mn' }).then(() => undefined));
      await serve(op, port);
      await expect(op.locator('html')).toHaveAttribute('lang', 'mn');
      const { page: door } = await devices.open(await linkTo(op, 'speaker'));
      await expect(door.getByRole('heading', { level: 1 })).toHaveText('Номлогчийн дэлгэц');
      await expect(door.getByTestId('pair-submit')).toHaveText('Холбох');
      await door.getByTestId('pair-submit').tap();
      await expect(door.getByTestId('speaker-current')).toHaveText('Дэлгэцэнд юу ч гараагүй байна.');
      const { page: remote } = await devices.paired(op, 'remote');
      const { page: obs } = await devices.open(await linkTo(op, 'lowerThird'), 'obs');
      await expect(remote.getByTestId('state')).toHaveText('Гараагүй');

      await withNotes(Graceland);
      await expect(door.getByTestId('speaker-current')).toContainText('Amazing grace!');
      await expect(door.getByTestId('speaker-next')).toContainText('I once was lost');
      await expect(door.getByTestId('speaker-notes')).toContainText(SECRET);
      await expect(remote.getByTestId('now-words')).toContainText('Amazing grace!');
      await expect(obs.getByTestId('lower-third')).toContainText('Amazing grace!');

      await test.step('no English of our own on either page', async () => {
        const own = /\b(Next|Previous|Notes|On air|Off air|Black|Clear|Logo|Restore|Slide|Connected|Sermon|Timer|Time now|Paused|Show|Got it|Keep this|No timer)\b/i;
        for (const page of [door, remote]) {
          // Section names such as "Verse 1" and the title belong to the document, not to the page.
          const said = await page.evaluate(() => { const names = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')); return [document.body.innerText, ...names].join('\n').replace(/With notes/g, ''); });
          expect(own.exec(said)?.[0] ?? null).toBeNull();
        }
      });
      await test.step('the notes are in nothing else that leaves the computer', async () => {
        for (const role of ['remote', 'lowerThird'] as const) expect(JSON.stringify(await viewOf(port, await tokenFor(op, port, role)))).not.toContain(SECRET);
        expect(await remote.content()).not.toContain(SECRET);
        expect(await (await Graceland.audience()).page.content()).not.toContain(SECRET);
      });
      await test.step('a speaker token is no remote', async () => {
        const token = await tokenFor(op, port, 'speaker');
        const { show } = await viewOf<SpeakerView>(port, token);
        for (const c of [{ type: 'next', show: show! }, { type: 'screen', show: show!, screen: 'black' }, { type: 'sermonTimerStart', minutes: 20 }] as const) expect((await command(port, token, c)).status).toBe(403);
        expect(await liveOf(op)).toEqual({ live: true, index: 0, screen: 'slides', timer: false });
      });
      await test.step('the livestream shows only what the congregation can read', async () => {
        for (const cover of ['black', 'logo', 'clear'] as const) {
          await remote.getByTestId(`cover-${cover}`).tap();
          await expect(obs.getByTestId('lower-third')).toHaveCount(0);
          await expect(door.locator('.hidden-now')).toHaveText('Одоо чуулганд харагдахгүй байна');
          await remote.getByTestId('cover-restore').tap();
          await expect(obs.getByTestId('lower-third')).toContainText('Amazing grace!');
        }
        await remote.getByTestId('timer-open').tap();
        await remote.getByTestId('timer-start-20').tap();
        await expect(door.getByTestId('speaker-timer')).toContainText(/(20:00|19:5\d)/);
        await endLive(op);
        await expect(obs.getByTestId('lower-third')).toHaveCount(0);
        await expect(door.getByTestId('speaker-notes')).toHaveCount(0);
        await expect(remote.getByTestId('state')).toHaveText('Гараагүй');
      });
    } finally { await devices.close(); }
  });

  test('O3 attacks from the network: foreign names, no token, paths out of the folder, huge bodies; the show does not notice', async ({ Graceland }) => {
    const { op } = Graceland;
    const port = await freePort();
    await serve(op, port);
    await presentSong(op);
    await startSermonTimer(op, '20:00', 5);
    const out = await Graceland.audience();
    const report = await out.watch();
    const token = await tokenFor(op, port, 'remote');
    const { show } = await viewOf<RemoteView>(port, token);
    const next = { type: 'next', show: show! } as const;
    const here = `127.0.0.1:${port}`;
    const json = { 'Content-Type': 'application/json' };

    await test.step('names and origins that are not this computer', async () => {
      for (const host of ['evil.example', `evil.example:${port}`, `127.0.0.1.evil.example:${port}`, '127.0.0.1', `127.0.0.1:${port + 1}`]) {
        const r = await raw(port, '/remote', { headers: { Host: host } });
        expect([400, 403], `Host "${host}"`).toContain(r.status);
      }
      for (const origin of ['http://evil.example', 'null', `https://${here}`, `http://${here}.evil.example`, 'app://Graceland']) {
        expect((await command(port, token, next, { Origin: origin })).status, `Origin "${origin}"`).toBe(403);
      }
      const without = await raw(port, '/api/command', { method: 'POST', body: JSON.stringify(next), headers: { ...json, Authorization: `Bearer ${token}` } });
      expect(without.status, 'no Origin at all').toBe(403);
      const preflight = await raw(port, '/api/command', { method: 'OPTIONS', headers: { Origin: 'http://evil.example', 'Access-Control-Request-Method': 'POST' } });
      expect(preflight.status).toBeGreaterThanOrEqual(400);
      expect(Object.keys(preflight.headers).filter((h) => h.startsWith('access-control'))).toEqual([]);
    });
    await test.step('no token, a wrong one, one in the address', async () => {
      const origin = { ...json, Origin: `http://${here}` };
      for (const extra of [{}, { Authorization: 'Bearer ' }, { Authorization: `Bearer ${'A'.repeat(43)}` }, { Authorization: `Basic ${token}` }, { Cookie: `token=${token}` }] as Record<string, string>[]) {
        expect((await raw(port, '/api/command', { method: 'POST', body: JSON.stringify(next), headers: { ...origin, ...extra } })).status).toBe(401);
      }
      expect((await raw(port, `/api/events?token=${token}`)).status).toBe(401);
    });
    await test.step('only the listed files, however the path is written', async () => {
      const paths = ['/', '/operator.html', '/output.html', '/graceland.db', '/phones.json', '/.vite/manifest.json', '/../../package.json', '/remote/../../../main/index.js', '/%2e%2e/%2e%2e/main/index.js', '/..%2f..%2fmain%2findex.js', '/..\\..\\main\\index.js', '/assets/', '/assets/..%5c..%5cmain%5cindex.js', '/C:/Windows/win.ini', '//evil.example/remote', '/remote%00.html', '/api/songs'];
      for (const path of paths) { const r = await raw(port, path); expect([400, 403, 404], path).toContain(r.status); expect(r.body, path).toBe(''); }
      const page = await raw(port, '/remote');
      expect(page.status).toBe(200);
      expect(page.headers['content-security-policy']).toContain("default-src 'none'");
      expect(page.headers['set-cookie']).toBeUndefined();
    });
    await test.step('bodies that are too large, not JSON, or not a command', async () => {
      const send = (body: string, headers: Record<string, string> = json) => raw(port, '/api/command', { method: 'POST', body, headers: { Origin: `http://${here}`, Authorization: `Bearer ${token}`, ...headers } });
      // A refused body may also end with the connection closed while it is still being sent.
      const huge = await send(JSON.stringify({ ...next, padding: 'x'.repeat(3_000_000) })).then((r) => r.status, () => 413);
      expect(huge).toBe(413);
      const chunked = await send('x'.repeat(200_000), { ...json, 'Transfer-Encoding': 'chunked' }).then((r) => r.status, () => 413);
      expect(chunked).toBe(413);
      expect((await send(JSON.stringify(next), { 'Content-Type': 'text/plain' })).status).toBe(415);
      for (const body of ['', '{', '[]', '"next"', JSON.stringify({ type: 'goLive', show }), JSON.stringify({ type: 'stop', show }), JSON.stringify({ type: 'select', show, index: -1 }), JSON.stringify({ type: 'next' })]) expect((await send(body)).status, body).toBe(400);
      expect((await send(JSON.stringify({ type: 'select', show, index: 9999 }))).status).toBe(409);
      expect((await command(port, token, { type: 'next', show: 'an-earlier-show' })).status).toBe(409);
    });
    expect((await report()).seen, 'nothing reached the audience').toHaveLength(1);
    expect(await liveOf(op)).toMatchObject({ live: true, index: 0, screen: 'slides', timer: true });
    await test.step('and it still works for who may', async () => {
      expect((await command(port, token, next)).status).toBe(204);
      await out.shows('I once was lost');
      await thumb(op, 0).click();
      await pastGuard(op);
      await press(op, 'ArrowRight');
      await out.shows('Twas grace');
    });
    expect((await report()).stallMs).toBeLessThan(1000);
  });

  test('O4 the phone says when the audience does not see the slide; nervous double taps count once', async ({ Graceland }) => {
    const { op } = Graceland;
    const port = await freePort();
    const devices = new Devices();
    try {
      await serve(op, port);
      await presentSong(op);
      const { page: phone } = await devices.paired(op, 'remote');
      const { page: speaker } = await devices.paired(op, 'speaker');
      const state = phone.getByTestId('state');
      const twice = async (id: string, gap: number) => { const b = (await phone.getByTestId(id).boundingBox())!; for (let i = 0; i < 2; i++) { await phone.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); if (!i) await phone.waitForTimeout(gap); } };
      await expect(state).toHaveText('On air');
      await expect(speaker.locator('.hidden-now')).toHaveCount(0);

      await test.step('a countdown over the slide', async () => {
        await startCountdown(op, { length: '5:00' });
        await expect(state).toHaveText('Countdown', { timeout: 1500 });
        await expect(state).toHaveClass(/cover/);
        await expect(phone.getByTestId('hidden')).toContainText('A countdown covers the slide');
        await expect(speaker.locator('.hidden-now')).toBeVisible();
        await phone.getByTestId('cover-restore').tap();
        await expect(state).toHaveText('On air');
        await expect(phone.getByTestId('hidden')).toHaveCount(0);
        await (await Graceland.audience()).shows('Amazing grace!');
      });
      await test.step('double taps', async () => {
        for (const [i, gap] of [120, 250].entries()) {
          await phone.waitForTimeout(700);
          await twice('next', gap);
          await phone.waitForTimeout(500);
          expect(await liveOf(op)).toMatchObject({ index: i + 1 });
        }
        for (const cover of ['black', 'clear', 'logo'] as const) {
          await phone.waitForTimeout(700);
          await twice(`cover-${cover}`, 300);
          await phone.waitForTimeout(500);
          expect(await liveOf(op), cover).toMatchObject({ screen: cover });
          await phone.getByTestId('cover-restore').tap();
          await expect.poll(() => liveOf(op)).toMatchObject({ screen: 'slides' });
        }
      });
      await test.step('the audience window is closed', async () => {
        await op.evaluate(() => window.Graceland.live.closeOutput().then(() => undefined));
        await expect(state).toHaveText('Not showing', { timeout: 1500 });
        await expect(speaker.locator('.hidden-now')).toBeVisible();
      });
    } finally { await devices.close(); }
  });
});
