import { expect, test } from './support/app';
import { png } from './support/media';
import { endLive, goTo, liveStatus, newPresentation, newSong, openSong, pastGuard, presentSong, press, retype, saved, saveSong, tap, thumb } from './support/ui';

test.describe('D. Live controls', () => {
  test('D1 every control changes the audience window: go live, next, previous, jump, black, clear, logo, restore, end', async ({ chancel }) => {
    const { op } = chancel;
    await test.step('nothing is shown before going live', async () => {
      await expect(liveStatus(op)).toContainText('Off air');
      expect(chancel.audienceOpen()).toBe(false);
      await expect(op.getByTestId('live-black')).toBeDisabled();
    });
    await presentSong(op);
    const out = await chancel.audience();
    const covers = out.page.locator('.cover[data-on="true"]');
    await out.shows('Amazing grace! how sweet the sound,\nThat saved a wretch like me!');
    await tap(op, 'next');
    await out.shows('I once was lost');
    await tap(op, 'prev');
    await out.shows('Amazing grace!');
    await test.step('jump by double-clicking a slide; one click only selects', async () => {
      await thumb(op, 4).click();
      await expect(op.getByTestId('preview-next')).toContainText('Through many dangers');
      await out.shows('Amazing grace!');
      await thumb(op, 4).dblclick();
      await out.shows('Through many dangers');
      await expect(liveStatus(op)).toContainText('Slide 5 of 8');
    });
    await test.step('black hides everything; the slide moves on underneath and stays covered', async () => {
      await op.getByTestId('live-black').click();
      await expect(out.root).toHaveAttribute('data-screen', 'black');
      await expect(covers).toHaveCount(1);
      await expect(covers.first()).toHaveCSS('background-color', 'rgb(0, 0, 0)');
      await expect(liveStatus(op)).toContainText('Black screen');
      await tap(op, 'next');
      await expect(out.slide).toContainText('Tis grace hath brought me safe');
      await expect(covers).toHaveCount(1);
      await op.getByTestId('live-restore').click();
      await out.shows('Tis grace hath brought me safe');
    });
    await test.step('clear removes the words and keeps the background', async () => {
      await op.getByTestId('live-clear').click();
      await expect(out.root).toHaveAttribute('data-screen', 'clear');
      await expect(out.page.locator('.elements')).toHaveCSS('opacity', '0');
      await expect(covers).toHaveCount(0);
      await expect(out.page.locator('[data-layer="background"]')).not.toHaveCount(0);
      await op.getByTestId('live-clear').click();
      await out.shows('Tis grace hath brought me safe');
      await expect(out.page.locator('.elements')).toHaveCSS('opacity', '1');
    });
    await test.step('logo, chosen in settings while live', async () => {
      await chancel.chooseFiles([png(chancel.files, 'logo.png', 'blue')]);
      await goTo(op, 'settings');
      await op.getByRole('button', { name: 'Choose…' }).first().click();
      await op.getByRole('button', { name: 'Import files…' }).click();
      await op.getByTestId('media-pick').click();
      await expect(op.getByTestId('page-settings')).toContainText('logo');
      await op.getByTestId('live-logo').click();
      const logo = out.page.getByTestId('logo');
      await expect(logo).toHaveAttribute('data-on', 'true');
      await expect.poll(() => logo.locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
      await op.getByTestId('live-logo').click();
      await out.shows('Tis grace hath brought me safe');
    });
    await test.step('ending asks first, then goes dark', async () => {
      await op.getByTestId('live-end').click();
      await op.getByTestId('confirm-cancel').click();
      await out.shows('Tis grace hath brought me safe');
      await endLive(op);
      await expect(out.root).toHaveAttribute('data-live', 'false');
      await expect(covers).not.toHaveCount(0);
    });
  });

  test('D2 keyboard: every live shortcut works, never while typing, and also with the audience window focused', async ({ chancel }) => {
    const { op } = chancel;
    await presentSong(op);
    const out = await chancel.audience();
    const state = () => out.root.getAttribute('data-screen');
    for (const key of ['ArrowRight', 'PageDown', 'Space']) await press(op, key);
    await expect(liveStatus(op)).toContainText('Slide 4 of 8');
    for (const key of ['ArrowLeft', 'PageUp']) await press(op, key);
    await expect(liveStatus(op)).toContainText('Slide 2 of 8');
    await out.shows('I once was lost');
    for (const [key, screen] of [['b', 'black'], ['r', 'slides'], ['.', 'black'], ['.', 'slides'], ['c', 'clear'], ['l', 'logo'], ['r', 'slides']] as const) {
      await op.keyboard.press(key);
      await expect.poll(state, { message: `after ${key}` }).toBe(screen);
    }
    await test.step('Enter sends the selected slide', async () => {
      await thumb(op, 6).click();
      await op.keyboard.press('Enter');
      await out.shows('The Lord has promised good to me');
    });
    await test.step('typing the same keys in a field reaches the field only', async () => {
      await goTo(op, 'songs');
      await op.getByTestId('song-search').click();
      await op.keyboard.type('b c l r .');
      await op.keyboard.press('ArrowLeft');
      await op.keyboard.press('PageDown');
      await op.keyboard.press('Enter');
      await expect(op.getByTestId('song-search')).toHaveValue('b c l r .');
      await out.shows('The Lord has promised good to me');
      await expect(liveStatus(op)).toContainText('Slide 7 of 8');
    });
    await test.step('keys pressed while the audience window has the keyboard', async () => {
      const send = (keyCode: string) => chancel.app.evaluate(({ BrowserWindow }, k) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('output.html'))!;
        w.webContents.sendInputEvent({ type: 'keyDown', keyCode: k });
        w.webContents.sendInputEvent({ type: 'keyUp', keyCode: k });
      }, keyCode);
      await send('Right');
      await expect(liveStatus(op)).toContainText('Slide 8 of 8');
      await send('B');
      await expect(out.root).toHaveAttribute('data-screen', 'black');
    });
  });

  test('D3 double-press guard: two quick presses move one slide, two deliberate presses move two', async ({ chancel }) => {
    const { op } = chancel;
    await presentSong(op);
    const out = await chancel.audience();
    // Dispatched together, like a bouncing clicker; two separate protocol calls could be slower than the guard.
    await op.evaluate(() => { for (let i = 0; i < 2; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', code: 'PageDown', bubbles: true, cancelable: true })); });
    await expect(liveStatus(op)).toContainText('Slide 2 of 8');
    await pastGuard(op);
    await expect(liveStatus(op)).toContainText('Slide 2 of 8');
    await press(op, 'PageDown');
    await press(op, 'PageDown');
    await expect(liveStatus(op)).toContainText('Slide 4 of 8');
    await out.shows('How precious did');
    await op.getByTestId('live-next').dblclick();
    await pastGuard(op);
    await expect(liveStatus(op)).toContainText('Slide 5 of 8');
    await test.step('a held key does not run through the song, and the last slide is the end', async () => {
      await op.keyboard.down('ArrowRight');
      for (let i = 0; i < 4; i++) { await op.keyboard.down('ArrowRight'); await pastGuard(op); }
      await op.keyboard.up('ArrowRight');
      await expect(liveStatus(op)).toContainText('Slide 6 of 8');
      for (let i = 0; i < 4; i++) await press(op, 'ArrowRight');
      await expect(liveStatus(op)).toContainText('Slide 8 of 8');
      await expect(op.getByTestId('live-next')).toBeDisabled();
    });
  });

  test('D4 editing on air: the audience is unchanged until "Update live", and stays on the same slide', async ({ chancel }) => {
    const { op } = chancel;
    await newPresentation(op, 'Notices');
    await op.getByTestId('slide-add').click();
    await retype(op, 'Text', 'Lunch at noom');
    await op.getByTestId('live-go').click();
    const out = await chancel.audience();
    await out.shows('Lunch at noom');
    await expect(op.getByTestId('live-update')).toHaveCount(0);
    await retype(op, 'Lunch at noom', 'Lunch at noon');
    await saved(op);
    await expect(op.getByTestId('live-update')).toBeVisible();
    await out.shows('Lunch at noom');
    await op.getByTestId('live-update').click();
    await out.shows('Lunch at noon');
    await expect(liveStatus(op)).toContainText('Slide 2 of 2');
    await expect(op.getByTestId('live-update')).toHaveCount(0);
  });

  test('D5 correcting a song on air from the song page', async ({ chancel }) => {
    const { op } = chancel;
    await newSong(op, 'Typo song', 'First line\nSecond line\nThird lnie\nFourth line');
    await op.getByTestId('song-present').click();
    const out = await chancel.audience();
    await tap(op, 'next');
    await out.shows('Third lnie');
    await openSong(op, 'Typo song');
    await op.getByLabel('Lyrics of Verse 1').fill('First line\nSecond line\nThird line\nFourth line');
    await saveSong(op);
    await expect(op.getByTestId('live-update')).toBeVisible();
    await out.shows('Third lnie');
    await op.getByTestId('live-update').click();
    await out.shows('Third line\nFourth line');
    await expect(liveStatus(op)).toContainText('Slide 2 of 2');
  });

  test('D6 the audience window holds no editor UI and is never told the operator notes', async ({ chancel }) => {
    const { op } = chancel;
    await newPresentation(op, 'With notes');
    await op.getByTestId('canvas').press('Escape');
    await op.getByTestId('slide-notes').fill('SECRET-CUE pause here');
    await op.getByTestId('mode-grid').click();
    await op.keyboard.press('Control+D');
    await saved(op);
    // Record everything main sends to the audience renderer from now on.
    await op.getByTestId('output-status').click();
    await op.getByTestId('output-toggle').click();
    const out = await chancel.audience();
    await out.page.evaluate(() => { const w = window as unknown as { chancelOutput: { onFrame(f: (x: unknown) => void): void }; seen: string }; w.seen = ''; w.chancelOutput.onFrame((x) => { w.seen += JSON.stringify(x); }); });
    await op.keyboard.press('Escape');
    await op.getByTestId('live-go').click();
    await out.shows('With notes');
    await expect(op.getByTestId('inspector')).toBeVisible();
    const seen = await out.page.evaluate(() => (window as unknown as { seen: string }).seen);
    expect(seen).toContain('With notes');
    expect(seen).not.toContain('SECRET-CUE');
    expect(await out.page.content()).not.toContain('SECRET-CUE');
    await expect(out.page.locator('button, input, textarea, select, a, [contenteditable], [role="toolbar"], [role="dialog"]')).toHaveCount(0);
    expect((await out.page.locator('body').innerText()).trim()).toBe('With notes');
    expect(await out.page.evaluate(() => 'chancel' in window)).toBe(false);
  });
});
