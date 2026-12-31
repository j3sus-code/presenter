import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import ffmpeg from 'ffmpeg-static';
import { expect, test, type Graceland } from './support/app';
import { endLive, goTo, liveStatus, presentSong, press } from './support/ui';

/** Needs a real second display (extended, not mirrored). GitHub's machines have one display, so there it is skipped. */
const placed = (c: Graceland) => c.app.evaluate(({ BrowserWindow, screen }) => {
  const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('output.html'));
  const op = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('operator.html'))!;
  if (!w) return null;
  const on = screen.getDisplayMatching(w.getBounds());
  return { fills: JSON.stringify(w.getBounds()) === JSON.stringify(on.bounds), primary: on.id === screen.getPrimaryDisplay().id, full: w.isFullScreen(), top: w.isAlwaysOnTop(), visible: w.isVisible(), focused: w.isFocused(), operatorOnPrimary: screen.getDisplayMatching(op.getBounds()).id === screen.getPrimaryDisplay().id };
});
const FULL = { fills: true, primary: false, full: true, top: true, visible: true, focused: false, operatorOnPrimary: true };

test.describe('S. A real second screen', () => {
  test.beforeEach(async ({ Graceland }) => {
    test.skip(await Graceland.app.evaluate(({ screen }) => screen.getAllDisplays().length) < 2, 'Needs two displays.');
  });

  test('S1 going live fills the second screen, leaves the operator alone, and follows a change of screen', async ({ Graceland }) => {
    const { op } = Graceland;
    await presentSong(op);
    const out = await Graceland.audience();
    await out.shows('Amazing grace!');
    await expect.poll(() => placed(Graceland)).toEqual(FULL);
    await test.step('the page is as large as the screen', async () => {
      const size = await Graceland.app.evaluate(({ screen }) => screen.getAllDisplays().find((d) => d.id !== screen.getPrimaryDisplay().id)!.bounds);
      expect(await out.page.evaluate(() => [innerWidth, innerHeight])).toEqual([size.width, size.height]);
    });
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) await press(op, key);
    await expect(liveStatus(op)).toContainText('Slide 2 of 8');
    await out.shows('I once was lost');
    expect(await placed(Graceland)).toEqual(FULL);

    await test.step('to the operator screen and back, while live', async () => {
      await goTo(op, 'settings');
      await op.getByTestId('settings-output').click();
      const options = op.getByTestId('page-settings').getByTestId('display-option');
      await expect(options).toHaveCount(2);
      const second = await options.nth(0).getAttribute('aria-checked') === 'true' ? 0 : 1;
      await options.nth(1 - second).click();
      await expect.poll(async () => (await placed(Graceland))?.primary).toBe(true);
      await out.shows('I once was lost');
      await options.nth(second).click();
      await expect.poll(() => placed(Graceland)).toEqual(FULL);
      await out.shows('I once was lost');
    });
    await test.step('numbers on both screens', async () => {
      const count = () => Graceland.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
      const before = await count();
      await op.getByTestId('page-settings').getByTestId('output-identify').click();
      await expect.poll(count).toBe(before + 2);
      await expect.poll(count).toBe(before);
    });
    await endLive(op);
    await expect(out.root).toHaveAttribute('data-live', 'false');
    expect(Graceland.problems).toEqual([]);
  });

  test('S2 a full HD clip fills the second screen and plays without dropping behind', async ({ Graceland }) => {
    const { op } = Graceland;
    const file = join(Graceland.files, 'hd.mp4');
    execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file]);
    await op.evaluate((path) => window.Graceland.media.importPaths([path]), file);
    await goTo(op, 'media');
    await op.getByRole('button', { name: 'hd, Video' }).click();
    await op.getByTestId('media-present').click();
    const out = await Graceland.audience();
    const video = out.slide.locator('video');
    await expect.poll(() => placed(Graceland)).toEqual(FULL);
    await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).currentTime)).toBeGreaterThan(5);
    const q = await video.evaluate((v) => { const x = (v as HTMLVideoElement).getVideoPlaybackQuality(); return { dropped: x.droppedVideoFrames, total: x.totalVideoFrames }; });
    test.info().annotations.push({ type: 'frames', description: JSON.stringify(q) });
    expect(q.total).toBeGreaterThan(120);
    expect(q.dropped / q.total).toBeLessThan(0.05);
  });

  test('S3 the cable is pulled: the operator is told so in plain words, in both languages, and the slide returns by itself', async ({ Graceland }) => {
    const { op } = Graceland;
    // Windows cannot be asked to drop a display, so Electron's list is shortened the way it is when the cable goes.
    const plug = (connected: boolean) => Graceland.app.evaluate(({ screen }, on) => {
      // Kept aside, because properties of Electron's screen can be set but not deleted.
      const kept = globalThis as unknown as { allDisplays?: () => Electron.Display[] };
      const real = (kept.allDisplays ??= screen.getAllDisplays.bind(screen));
      const gone = real().find((d) => d.id !== screen.getPrimaryDisplay().id)!;
      screen.getAllDisplays = () => real().filter((d) => on || d.id !== gone.id);
      screen.emit(on ? 'display-added' : 'display-removed', {}, gone);
    }, connected);
    await presentSong(op);
    const out = await Graceland.audience();
    await expect.poll(() => placed(Graceland)).toEqual(FULL);
    await plug(false);
    await expect(liveStatus(op)).toContainText('Disconnected');
    await expect(op.getByTestId('preview-disconnected')).toHaveText('Plug the display back in');
    await expect(op.getByTestId('output-status')).toContainText('Disconnected');
    await op.getByTestId('output-status').click();
    await expect(op.getByRole('alert').filter({ hasText: 'was disconnected. The audience window will return when it is reconnected.' })).toBeVisible();
    await op.keyboard.press('Escape');
    for (const button of ['live-open-window', 'preview-open-window']) await expect(op.getByTestId(button)).toHaveText('Show on this screen');
    expect((await placed(Graceland))?.visible).toBe(false);
    for (const [language, width] of [['en', 1440], ['en', 1100], ['mn', 1440], ['mn', 1100]] as const) {
      await op.evaluate((l) => window.Graceland.settings.update({ language: l }), language);
      await Graceland.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('operator.html'))!.setSize(w, w === 1100 ? 700 : 900), width);
      await expect(liveStatus(op)).toContainText(language === 'en' ? 'Disconnected' : 'Дэлгэц салсан');
      const box = op.getByTestId('preview-live');
      await expect.poll(() => box.evaluate((el) => { const f = el.querySelector('div')!; return f.scrollHeight - f.clientHeight; }), { message: `the message fits in ${language} at ${width}` }).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) await op.screenshot({ path: `${process.env.SHOTS}/lost-${language}-${width}.png` });
    }
    await op.evaluate(() => window.Graceland.settings.update({ language: 'en' }));
    await press(op, 'ArrowRight');
    await plug(true);
    await expect.poll(() => placed(Graceland)).toMatchObject({ fills: true, primary: false, full: true, visible: true });
    await expect(liveStatus(op)).toContainText('On air');
    await out.shows('I once was lost');
    await expect(op.getByTestId('preview-disconnected')).toHaveCount(0);

    await test.step('without the cable, the button shows the slide here', async () => {
      await plug(false);
      await op.getByTestId('live-open-window').click();
      await expect.poll(async () => { const p = await placed(Graceland); return p && { visible: p.visible, primary: p.primary, full: p.full }; }).toEqual({ visible: true, primary: true, full: false });
      await expect(liveStatus(op)).toContainText('On air');
    });
  });
});
