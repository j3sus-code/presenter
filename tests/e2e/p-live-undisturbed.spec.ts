/** The first rule: with something on air, nothing new in 0.3 may move, blank or hold up the audience screen. */
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { RemoteView } from '../../src/shared/network';
import { expect, test } from './support/app';
import { pdf } from './support/media';
import { command, Devices, freePort, liveOf, serve, tokenFor, viewOf, Wifi } from './support/network';
import { changedElsewhere, itemsIn, joinShare, ownSong, readSong, removeSongs, saveSongs, SHARE, statusOf, wordsIn } from './support/sharing';
import { endLive, goTo, liveStatus, openSong, pastGuard, press, presentSong, subMenu, tap } from './support/ui';

test.describe('P. The service goes on', () => {
  test('P1 phone and keyboard at the same moment move one slide; a phone with an old show, or one that was offline, moves nothing', async ({ Graceland }) => {
    const { op } = Graceland;
    const port = await freePort();
    const devices = new Devices();
    const wifi = new Wifi();
    try {
      await serve(op, port);
      await presentSong(op);
      const out = await Graceland.audience();
      const { page: phone } = await devices.paired(op, 'remote', await wifi.start());
      await expect(phone.getByTestId('next')).toBeEnabled();
      const token = await tokenFor(op, port, 'remote');
      const showNow = async () => (await viewOf<RemoteView>(port, token)).show!;
      const show = await showNow();

      for (const index of [1, 2, 3]) {
        await Promise.all([command(port, token, { type: 'next', show }), op.keyboard.press('PageDown'), command(port, token, { type: 'next', show })]);
        await pastGuard(op);
        expect(await liveOf(op), 'three presses at once are one').toMatchObject({ index });
      }
      await phone.getByTestId('previous').tap();
      await expect.poll(() => liveOf(op)).toMatchObject({ index: 2 });

      await test.step('another show has started since', async () => {
        await presentSong(op, 'Holy, Holy, Holy');
        await out.shows('Holy, holy, holy! Lord God Almighty!');
        for (const c of [{ type: 'next', show }, { type: 'select', show, index: 3 }, { type: 'screen', show, screen: 'black' }] as const) expect((await command(port, token, c)).status).toBe(409);
        expect(await liveOf(op)).toMatchObject({ index: 0, screen: 'slides' });
      });
      await test.step('out of reach, pressed, and back: nothing arrives late', async () => {
        const report = await out.watch();
        await expect(phone.getByTestId('now-words')).toContainText('Holy, holy, holy!');
        wifi.outOfReach();
        // Straight away, before the phone can know.
        await phone.getByTestId('next').tap();
        await expect(phone.getByTestId('problem')).toContainText('did not reach the computer');
        await expect(phone.getByTestId('lost')).toBeVisible();
        await expect(phone.getByTestId('next')).toBeDisabled();
        wifi.back();
        await expect(phone.getByTestId('lost')).toHaveCount(0, { timeout: 12_000 });
        await pastGuard(op);
        const { seen, stallMs } = await report();
        expect(seen).toHaveLength(1);
        expect(stallMs).toBeLessThan(1000);
      });
      await test.step('the server goes off and on again and again while the operator carries on', async () => {
        for (let i = 0; i < 4; i++) {
          await serve(op, port, i % 2 === 1);
          await tap(op, 'next');
          expect(await liveOf(op)).toMatchObject({ live: true, index: i + 1 });
        }
        await expect(phone.getByTestId('lost')).toHaveCount(0, { timeout: 12_000 });
        await expect(phone.getByTestId('now')).toContainText('Slide 5 of');
        await phone.getByTestId('previous').tap();
        await expect.poll(() => liveOf(op)).toMatchObject({ index: 3 });
      });
      expect(Graceland.problems).toEqual([]);
    } finally { await devices.close(); wifi.stop(); }
  });

  test('P2 the operator and the phone both press Black: the screen is black', async ({ Graceland }) => {
    const { op } = Graceland;
    const port = await freePort();
    const devices = new Devices();
    try {
      await serve(op, port);
      await presentSong(op);
      const out = await Graceland.audience();
      const { page: phone } = await devices.paired(op, 'remote');
      await expect(phone.getByTestId('cover-black')).toBeEnabled();
      // The operator is a moment faster than the Wi-Fi.
      await phone.route('**/api/command', async (route) => {
        await op.keyboard.press('b');
        await expect.poll(() => liveOf(op)).toMatchObject({ screen: 'black' });
        await route.continue();
      });
      const answered = phone.waitForResponse('**/api/command');
      await phone.getByTestId('cover-black').tap();
      expect((await answered).status()).toBe(204);
      await expect(out.root).toHaveAttribute('data-screen', 'black');
      expect(await liveOf(op)).toMatchObject({ screen: 'black' });
    } finally { await devices.close(); }
  });

  test('P3 the shared folder changes, disappears and returns: the audience sees one slide all along, and everything arrives when the show has ended', async ({ Graceland }) => {
    const { op } = Graceland;
    const drive = join(Graceland.files, 'drive');
    mkdirSync(drive);
    const [onAir, second, gone] = [ownSong('On air', 'The old words'), ownSong('Second', 'Second old'), ownSong('Doomed', 'Soon away')];
    await saveSongs(op, [onAir, second, gone]);
    await joinShare(Graceland, drive, 'Church');
    expect(itemsIn(drive, 'songs')).toHaveLength(3);
    await presentSong(op, 'On air');
    const out = await Graceland.audience();
    await out.shows('The old words');
    await expect.poll(async () => (await statusOf(op)).state).toBe('paused');
    const report = await out.watch();

    changedElsewhere(drive, onAir.id, 'New words from home');
    changedElsewhere(drive, second.id, 'Second new');
    await openSong(op, 'Second');
    await op.getByLabel('Lyrics of Verse 1').fill('Second, typed here while live');
    await op.getByTestId('song-save').click();
    await removeSongs(op, [gone.id]);
    // Asking for it does not help either while something is on air.
    await op.evaluate(() => window.Graceland.sharing.syncNow().then(() => undefined));
    await expect(op.getByTestId('sharing-foot')).toContainText('Paused while on air');
    renameSync(join(drive, SHARE), join(drive, 'away'));
    await op.evaluate(() => window.Graceland.sharing.syncNow().then(() => undefined));
    // Longer than the delay after a save, so a sync that was wrongly planned would have run.
    await op.waitForTimeout(3500);
    renameSync(join(drive, 'away'), join(drive, SHARE));
    await op.evaluate(() => window.Graceland.sharing.syncNow().then(() => undefined));
    await expect.poll(async () => (await statusOf(op)).state).toBe('paused');

    expect(await wordsIn(op)).toEqual({ 'On air': 'The old words', Second: 'Second, typed here while live' });
    expect(readSong(drive, gone.id).deleted, 'nothing is sent either').toBe(false);
    const { seen, stallMs } = await report();
    expect(seen).toHaveLength(1);
    expect(stallMs).toBeLessThan(1000);

    await endLive(op);
    await expect.poll(() => wordsIn(op), { timeout: 20_000 }).toEqual({ 'On air': 'New words from home', Second: 'Second new', 'Second (from Church)': 'Second, typed here while live' });
    await expect.poll(() => readSong(drive, gone.id).deleted).toBe(true);
    await presentSong(op, 'On air');
    await out.shows('New words from home');
  });

  test('P4 a PDF comes in during the show: the audience sees nothing of it and nothing stalls', async ({ Graceland }) => {
    const { op } = Graceland;
    const port = await freePort();
    await serve(op, port);
    await presentSong(op);
    const out = await Graceland.audience();
    const token = await tokenFor(op, port, 'remote');
    const { show } = await viewOf<RemoteView>(port, token);
    const report = await out.watch();
    await Graceland.chooseFiles([pdf(Graceland.files, 'Sermon.pdf', 40)]);
    await subMenu(op, 'file', 'Import', 'importPresentation');
    await op.getByTestId('import-start').click();
    await expect(op.getByTestId('import-status')).toContainText(/Page \d+ of 40/, { timeout: 20_000 });
    // The phone is one way to go on meanwhile, and the screen follows without delay.
    const before = Date.now();
    expect((await command(port, token, { type: 'next', show: show! })).status).toBe(204);
    await out.shows('I once was lost');
    expect(Date.now() - before).toBeLessThan(1500);
    await expect(op.getByTestId('import-status'), 'still importing').toBeVisible();
    // During a show the finished import waits to be opened; it does not take the page away from the operator.
    await op.getByTestId('import-open').click({ timeout: 60_000 });
    await expect(op.getByLabel('Presentation name')).toHaveValue('Sermon');
    const { seen, stallMs } = await report();
    expect(seen.length, seen.join('\n')).toBeLessThanOrEqual(2);
    expect(seen.at(-1)).toContain('I once was lost');
    expect(stallMs).toBeLessThan(1000);
    // What was imported is only opened here; the clicker still belongs to the song.
    await press(op, 'PageDown');
    await out.shows('Twas grace');
    await expect(liveStatus(op)).toContainText('Slide 3');
    await goTo(op, 'media');
    await out.shows('Twas grace');
  });

  test('P5 the clicker still moves the slides while a PDF is being imported', async ({ Graceland }) => {
    const { op } = Graceland;
    await presentSong(op);
    const out = await Graceland.audience();
    await Graceland.chooseFiles([pdf(Graceland.files, 'Sermon.pdf', 40)]);
    await subMenu(op, 'file', 'Import', 'importPresentation');
    await test.step('also while the operator is still choosing how', async () => {
      await op.getByTestId('import-pages').fill('1-40');
      await op.keyboard.press('PageDown');
      await out.shows('I once was lost');
      await pastGuard(op);
      await op.getByTestId('live-prev').click();
      await out.shows('Amazing grace!');
      await expect(op.getByTestId('import-pages')).toHaveValue('1-40');
      await pastGuard(op);
    });
    await op.getByTestId('import-start').click();
    await expect(op.getByTestId('import-status')).toContainText(/Page \d+ of 40/, { timeout: 20_000 });
    await op.keyboard.press('PageDown');
    await expect.poll(() => liveOf(op), { timeout: 2000 }).toMatchObject({ index: 1 });
    await out.shows('I once was lost');
    await expect(op.getByTestId('import-status')).toBeVisible();
  });
});
