import { expect, test } from './support/app';
import { mp3 } from './support/media';
import { closePanel, endLive, liveStatus, openSong, openTool, press, presentSong, saveSong, showMessage, startCountdown, startSermonTimer, tap, thumb, tool, useLanguage } from './support/ui';

/** Found or confirmed by using 0.2 the way an impatient volunteer does. */
test.describe('X. Impatient volunteer, 0.2', () => {
  test('X20 everything at once: countdown, message, music, a song on air, another language, a correction, black, end', async ({ Graceland }) => {
    const { op } = Graceland;
    await op.evaluate((all) => window.Graceland.media.importPaths(all), [mp3(Graceland.files, 'Piano.mp3', 60), mp3(Graceland.files, 'Organ.mp3', 61)]);
    const music = () => op.evaluate(() => window.Graceland.music.state());
    await op.getByTestId('music-choose').click();
    for (const i of [0, 1]) await op.getByTestId('music-pick').nth(i).click();
    await op.getByTestId('music-pick-ok').dblclick();
    await expect(op.getByTestId('music-status')).toHaveText('Playing');
    await test.step('seven quick presses on pause, six on next', async () => {
      for (let i = 0; i < 7; i++) await op.getByTestId('music-toggle').click();
      await expect(op.getByTestId('music-status')).toHaveText('Paused');
      for (let i = 0; i < 5; i++) await op.getByTestId('music-next').click();
      await op.getByTestId('music-toggle').click();
      await expect.poll(() => music().then((s) => s.index === 1 && s.playing && s.positionSec > 0.3)).toBe(true);
    });
    await presentSong(op);
    const out = await Graceland.audience();
    await tap(op, 'next');
    await startCountdown(op, { length: '8:00', corner: true, label: 'Break' });
    await startSermonTimer(op, '30:00', 5);
    await op.getByTestId('live-black').click();
    await showMessage(op, 'Car 1234', 'Until taken down');
    await expect(out.message).toBeHidden();
    await op.getByTestId('live-black').click();
    await expect(out.message).toBeVisible();
    await expect(out.countdown).toBeVisible();

    await tool(op, 'message').click();
    await op.getByTestId('message-text').fill('Half typed');
    await op.keyboard.press('Escape');
    await useLanguage(op, 'mn');
    await expect(op.getByTestId('message-zone')).toContainText('Car 1234');
    await tool(op, 'message').click();
    await expect(op.getByTestId('message-text')).toHaveValue('Half typed');
    await op.keyboard.press('Escape');
    await openSong(op, 'Amazing Grace');
    await op.getByTestId('section-text').first().fill('Amazing grace! how sweet the sound,\nThat saved a wretch like me!\nI once was LOST, but now am found,\nWas blind, but now I see.');
    await saveSong(op);
    // The language change has already made an update available, and for a moment the button still means that one: BUG-208, tested in X23.
    await op.waitForTimeout(800);
    await op.getByTestId('live-update').click();
    await out.shows('I once was LOST');
    await expect(liveStatus(op)).toContainText('Слайд 2 / 8');
    await expect(out.message).toHaveText('Car 1234');
    await expect(out.countdown).toContainText(/Break07:\d\d/);

    await op.getByTestId('live-go').click();
    await thumb(op, 5).dblclick();
    await expect(liveStatus(op)).toContainText('Слайд 6 / 8');
    await press(op, 'b');
    await endLive(op);
    await expect(out.root).toHaveAttribute('data-live', 'false');
    await expect(out.message).toHaveCount(0);
    await expect(out.countdown).toHaveCount(0);
    await expect(tool(op, 'sermon')).toContainText(/29:\d\d/);
    expect((await music()).playing).toBe(true);
    await test.step('black does not linger: the next message is seen', async () => {
      await showMessage(op, 'Thank you');
      await expect(out.message).toBeVisible();
      await op.getByTestId('live-end').click();
      await expect(out.message).toHaveCount(0);
    });
    expect(Graceland.problems).toEqual([]);
  });

  test('X21 a double-click on "End live session" ends it, and it stays ended', async ({ Graceland }) => {
    const { op } = Graceland;
    await presentSong(op);
    const out = await Graceland.audience();
    await op.getByTestId('live-end').click();
    await op.getByTestId('confirm-ok').dblclick({ delay: 40 });
    await expect(op.getByTestId('confirm-dialog')).toHaveCount(0);
    await op.waitForTimeout(600); // Long enough for a slide sent by mistake to arrive.
    await expect(out.root).toHaveAttribute('data-live', 'false');
    await expect(liveStatus(op)).toContainText('Off air');
  });

  test('X22 with one small panel open, one click on the next button opens that panel', async ({ Graceland }) => {
    const { op } = Graceland;
    for (const [from, to] of [['message', 'countdown'], ['countdown', 'sermon'], ['sermon', 'message']] as const) {
      await openTool(op, from);
      await tool(op, to).click();
      await expect(op.getByTestId(`panel-${from}`)).toHaveCount(0);
      await expect(op.getByTestId(`panel-${to}`)).toBeVisible();
      await closePanel(op, to);
    }
  });
});
