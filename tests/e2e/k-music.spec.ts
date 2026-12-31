import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, type Graceland } from './support/app';
import { mp3, mp4, sha256 } from './support/media';
import { closePanel, dialog, endLive, goTo, liveStatus, openTool, planService, presentSong, press, saved, tap, toast } from './support/ui';

const state = (op: Page) => op.evaluate(() => window.Graceland.music.state());
const position = (op: Page) => state(op).then((s) => s.positionSec);
/** The sound itself, not only what the app believes: the position goes on from here. */
async function advances(op: Page): Promise<void> {
  const from = await position(op);
  await expect.poll(() => position(op), { message: 'music position' }).toBeGreaterThan(from + 0.6);
}
const status = (op: Page) => op.getByTestId('music-status');
const nowPlaying = (op: Page, name: string) => expect(op.getByTestId('tool-music')).toContainText(name);
const prepare = (op: Page, paths: string[]) => op.evaluate((all) => window.Graceland.media.importPaths(all).then((r) => r.imported.map((m) => m.id)), paths);
/** Ticks files in the picker, in this order, and starts them. */
async function choose(op: Page, names: string[], button: RegExp): Promise<void> {
  for (const name of names) await op.getByTestId('music-pick').filter({ hasText: name }).click();
  await expect(op.getByTestId('music-pick-ok')).toHaveText(button);
  await op.getByTestId('music-pick-ok').click();
  await expect(op.getByTestId('music-picker')).toHaveCount(0);
}
async function play(op: Page, names: string[]): Promise<void> {
  await op.getByTestId('music-choose').click();
  await choose(op, names, new RegExp(`Play ${names.length} tracks?`));
  await expect(status(op)).toHaveText('Playing');
}
/** Records the loudness the hidden player really applies. */
async function listen(Graceland: Graceland): Promise<() => Promise<number>> {
  const page = await Graceland.window('player.html');
  await page.evaluate(() => {
    const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume')!;
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', { ...own, set(v: number) { (window as unknown as { heard: number }).heard = v; own.set!.call(this, v); } });
  });
  return () => page.evaluate(() => (window as unknown as { heard: number }).heard);
}

test.describe('K. Background music', () => {
  test('K1 import and play; it goes on through slide changes, a closed audience window and a reload; next, previous, repeat, fade', async ({ Graceland }) => {
    const { op } = Graceland;
    await Graceland.chooseFiles([mp3(Graceland.files, 'Piano.mp3', 40), mp3(Graceland.files, 'Organ.mp3', 4)]);
    await op.getByTestId('music-choose').click();
    await dialog(op).getByRole('button', { name: 'Import files…' }).click();
    await expect(op.getByTestId('music-pick')).toHaveCount(2, { timeout: 20_000 });
    await choose(op, ['Piano', 'Organ'], /Play 2 tracks/);
    await nowPlaying(op, 'Piano');
    await expect(status(op)).toHaveText('Playing');
    await advances(op);
    await expect.poll(() => Graceland.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('player.html'))?.webContents.isCurrentlyAudible()), { message: 'makes sound' }).toBe(true);

    await test.step('slides change, the audience window is closed, the operator window loads again', async () => {
      await presentSong(op);
      await Graceland.audience();
      const before = await position(op);
      await tap(op, 'next');
      await tap(op, 'next');
      expect(await position(op)).toBeGreaterThanOrEqual(before);
      await Graceland.closeWindow('output.html');
      await expect(liveStatus(op)).toContainText('Not showing');
      await advances(op);
      const at = await position(op);
      await op.reload();
      await nowPlaying(op, 'Piano');
      expect(await position(op)).toBeGreaterThanOrEqual(at);
      await advances(op);
      await op.getByTestId('live-open-window').click();
      await endLive(op);
      await advances(op);
    });
    await test.step('next; back to the start first, then to the one before', async () => {
      await op.getByTestId('music-next').click();
      await nowPlaying(op, 'Organ');
      const panel = await openTool(op, 'music');
      await op.getByTestId('music-previous').click();
      await nowPlaying(op, 'Piano');
      await panel.getByTestId('music-seek').focus();
      for (let i = 0; i < 2; i++) await op.keyboard.press('ArrowRight');
      await expect.poll(() => position(op)).toBeGreaterThan(9);
      await op.getByTestId('music-previous').click();
      await expect.poll(() => position(op)).toBeLessThan(3);
      await nowPlaying(op, 'Piano');
    });
    await test.step('repeat one starts the same track again; play once ends at the top of the list, silent', async () => {
      const panel = await openTool(op, 'music');
      await panel.getByRole('button', { name: 'Repeat one' }).click();
      await op.getByTestId('music-track').nth(1).click();
      await expect.poll(() => position(op)).toBeGreaterThan(2.5);
      await expect.poll(() => position(op)).toBeLessThan(2);
      expect(await state(op)).toMatchObject({ index: 1, playing: true });
      await panel.getByRole('button', { name: 'Play once' }).click();
      await expect.poll(() => state(op).then((s) => s.playing)).toBe(false);
      expect(await state(op)).toMatchObject({ index: 0, positionSec: 0, problem: null });
      await closePanel(op, 'music');
    });
    await test.step('fade out, then carry on from there', async () => {
      await op.getByTestId('music-toggle').click();
      const heard = await listen(Graceland);
      await advances(op);
      await op.getByTestId('music-fade').click();
      await expect(status(op)).toHaveText('Fading out');
      await expect(status(op)).toHaveText('Paused');
      expect(await heard()).toBeLessThan(0.05);
      const at = await position(op);
      expect(at).toBeGreaterThan(2);
      await op.getByTestId('music-toggle').click();
      await expect(status(op)).toHaveText('Playing');
      await expect.poll(heard).toBeCloseTo(0.6, 2);
      await expect.poll(() => position(op)).toBeGreaterThan(at);
    });
  });

  test('K2 a clip with sound lowers the music and plays itself; muted, covered or gone, the music returns', async ({ Graceland }) => {
    const { op } = Graceland;
    await prepare(op, [mp3(Graceland.files, 'Piano.mp3', 60), mp4(Graceland.files, 'clip.mp4', 20)]);
    await play(op, ['Piano']);
    const heard = await listen(Graceland);
    await goTo(op, 'media');
    await op.getByTestId('media-card').getByRole('button', { name: /^clip,/ }).click();
    await op.getByTestId('media-present').click();
    const out = await Graceland.audience();
    const clip = out.slide.locator('video[data-role="content"]');
    const at = () => clip.evaluate((v) => (v as HTMLVideoElement).currentTime);
    await expect(status(op)).toHaveText('Quieter during a clip');
    await expect.poll(heard).toBeCloseTo(0.09, 2);
    await expect.poll(at).toBeGreaterThan(0.6);
    await expect(clip).toHaveJSProperty('muted', false);
    await advances(op);
    await op.getByTestId('transport-mute').click();
    await expect(status(op)).toHaveText('Playing');
    await expect.poll(heard).toBeCloseTo(0.6, 2);
    await op.getByTestId('transport-mute').click();
    await expect(status(op)).toHaveText('Quieter during a clip');
    await op.getByTestId('live-black').click();
    await expect(clip).toHaveJSProperty('paused', true);
    await expect(status(op)).toHaveText('Playing');
    await op.getByTestId('live-restore').click();
    await expect(status(op)).toHaveText('Quieter during a clip');
    await test.step('the two players do not touch each other', async () => {
      await op.getByTestId('transport-play').click();
      await expect(clip).toHaveJSProperty('paused', true);
      await advances(op);
      await op.getByTestId('music-toggle').click();
      await expect(status(op)).toHaveText('Paused');
      const from = await at();
      await op.getByTestId('transport-play').click();
      await expect.poll(at).toBeGreaterThan(from + 0.3);
    });
    await op.getByTestId('music-toggle').click();
    await endLive(op);
    await expect(status(op)).toHaveText('Playing');
    await expect.poll(heard).toBeCloseTo(0.6, 2);
  });

  test('K3 one service item starts the music, a later one stops it, in either direction', async ({ Graceland }) => {
    const { op } = Graceland;
    await prepare(op, [mp3(Graceland.files, 'Piano.mp3', 60)]);
    await planService(op, 'With music', 'An empty service');
    const moment = async (name: string, music?: 'play' | 'stop') => {
      await op.getByTestId('service-add-segment').click();
      await op.getByRole('menuitem', { name, exact: true }).click();
      if (!music) return;
      await op.getByTestId('item-music').selectOption(music);
      if (music === 'play') await choose(op, ['Piano'], /Use 1 track/);
      await expect(op.getByTestId('service-item').filter({ hasText: name }).getByTestId('item-music-sign')).toHaveText(music === 'play' ? 'Music starts' : 'Music stops');
    };
    await moment('Welcome');
    await moment('Opening prayer', 'play');
    await moment('Worship');
    await moment('Sermon', 'stop');
    await saved(op);
    await op.getByTestId('service-start').click();
    await op.getByTestId('live-go').click();
    const out = await Graceland.audience();
    await out.shows('Welcome');
    expect((await state(op)).tracks).toEqual([]);
    await tap(op, 'next');
    await out.shows('Opening prayer');
    await nowPlaying(op, 'Piano');
    await advances(op);
    await test.step('black, restore and "next" to an item without music leave it alone', async () => {
      const at = await position(op);
      await press(op, 'b');
      await press(op, 'b');
      await tap(op, 'next');
      await out.shows('Worship');
      expect(await position(op)).toBeGreaterThanOrEqual(at);
    });
    await tap(op, 'next');
    await out.shows('Sermon');
    await expect(status(op)).toHaveText('Fading out');
    await expect(op.getByTestId('music-choose')).toBeVisible();
    expect((await state(op)).tracks).toEqual([]);
    await tap(op, 'prev');
    expect((await state(op)).tracks).toEqual([]);
    await tap(op, 'prev');
    await out.shows('Opening prayer');
    await nowPlaying(op, 'Piano');
    await endLive(op);
    await advances(op);
  });

  test('K4 a file missing from disk is skipped and named; a file in the queue cannot be deleted until the music is closed', async ({ Graceland }) => {
    const { op } = Graceland;
    const files = [mp3(Graceland.files, 'First.mp3', 30), mp3(Graceland.files, 'Lost.mp3', 31), mp3(Graceland.files, 'Third.mp3', 32)];
    await prepare(op, files);
    const folder = join(Graceland.dataDir, 'media');
    /** The library's own copy of a file, found by its content. */
    const copyOf = (file: string) => join(folder, readdirSync(folder).find((name) => sha256(join(folder, name)) === sha256(file))!);
    await play(op, ['First', 'Lost', 'Third']);
    rmSync(copyOf(files[1]!));
    await op.getByTestId('music-next').click();
    await nowPlaying(op, 'Third');
    await expect(status(op)).toContainText('“Lost” could not be played and was skipped.');
    await advances(op);
    await goTo(op, 'media');
    const card = op.getByTestId('media-card').getByRole('button', { name: /^First,/ });
    const remove = async () => { await op.getByTestId('media-delete').click(); await op.getByTestId('confirm-ok').click(); };
    await card.click();
    await remove();
    await expect(toast(op, 'This file is in the background music right now')).toBeVisible();
    await expect(card).toBeVisible();
    await openTool(op, 'music');
    await op.getByTestId('music-stop').click();
    await expect(op.getByTestId('music-choose')).toBeVisible();
    await remove();
    await expect(card).toHaveCount(0);
    await test.step('nothing left to play is said, not hidden', async () => {
      // The picker no longer offers the file; a service plan could still ask for it.
      await op.evaluate(() => window.Graceland.media.list({}).then((all) => window.Graceland.music.play({ mediaIds: all.filter((m) => m.name === 'Lost').map((m) => m.id), index: 0 })));
      await expect(status(op)).toHaveText('“Lost” could not be played.');
      await expect(op.getByTestId('music-player')).toHaveAttribute('data-playing', 'false');
    });
  });
});
