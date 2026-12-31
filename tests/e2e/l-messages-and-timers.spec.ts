import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/app';
import { mp3, png } from './support/media';
import { clockIn, closePanel, endLive, goTo, liveStatus, openSong, openTool, pastGuard, planService, presentSong, press, showMessage, startCountdown, startSermonTimer, tap, thumbs, tool } from './support/ui';

const live = (op: Page) => op.evaluate(() => window.Graceland.live.state());
const CAR = 'Car 1234, please move';
const two = (n: number) => String(n).padStart(2, '0');

test.describe('L. Messages and timers', () => {
  test('L1 a message over a song: stays through slides, black hides it, logo and clear do not, goes by itself; ready-made texts; moving text', async ({ Graceland }) => {
    const { op } = Graceland;
    await presentSong(op);
    const out = await Graceland.audience();
    await out.shows('Amazing grace!');
    await showMessage(op, CAR, '10 s');
    const shownAt = Date.now();
    await expect(out.message).toBeVisible();
    await expect(out.message).toHaveText(CAR);
    await expect(out.message).toHaveAttribute('data-position', 'bottom');
    await expect(op.getByTestId('message-zone')).toContainText(/On screen, \d+ s left/);
    await tap(op, 'next');
    await out.shows('I once was lost');
    await expect(out.message).toBeVisible();
    await expect(out.message).toHaveCount(0, { timeout: 12_000 });
    expect(Date.now() - shownAt).toBeGreaterThan(8500);
    await expect(op.getByTestId('message-clear')).toHaveCount(0);

    await test.step('a text kept for later, at the top, until cleared', async () => {
      await openTool(op, 'message');
      await op.getByTestId('message-text').fill('Children to room 4');
      await op.getByTestId('message-save').click();
      await expect(op.getByTestId('message-preset')).toHaveText('Children to room 4');
      await closePanel(op, 'message');
      const panel = await openTool(op, 'message');
      await op.getByTestId('message-text').fill('');
      await op.getByTestId('message-preset').click();
      await panel.getByRole('button', { name: 'At the top' }).click();
      await panel.getByRole('button', { name: 'Until taken down' }).click();
      await op.getByTestId('message-show').click();
      await expect(out.message).toHaveText('Children to room 4');
      await expect(out.message).toHaveAttribute('data-position', 'top');
      expect((await out.message.boundingBox())!.y).toBeLessThan(5);
    });
    await test.step('black hides the message, restore brings it back, clear and logo leave it on top', async () => {
      await op.getByTestId('live-black').click();
      await expect(out.message).toBeHidden();
      await expect(op.getByTestId('message-zone')).toContainText('Message, hidden now');
      await op.getByTestId('live-restore').click();
      await expect(out.message).toBeVisible();
      await op.getByTestId('live-clear').click();
      await expect(out.root).toHaveAttribute('data-screen', 'clear');
      await expect(out.message).toBeVisible();
      await op.evaluate(async (path) => { const r = await window.Graceland.media.importPaths([path]); await window.Graceland.settings.update({ logoMediaId: r.imported[0]!.id }); }, png(Graceland.files, 'logo.png', 'blue'));
      await op.getByTestId('live-logo').click();
      await expect(out.page.getByTestId('logo')).toHaveAttribute('data-on', 'true');
      await expect(out.message).toBeVisible();
      expect(await out.isOnTop(out.message)).toBe(true);
      await op.getByTestId('live-restore').click();
    });
    await test.step('moving text replaces it and really moves; too much text cannot stand still', async () => {
      const panel = await openTool(op, 'message');
      await op.getByTestId('message-text').fill('Long news. '.repeat(20));
      await expect(op.getByTestId('message-too-long')).toBeVisible();
      await expect(op.getByTestId('message-show')).toBeDisabled();
      await panel.getByRole('button', { name: 'Let it move' }).click();
      await op.getByTestId('message-show').click();
      await expect(out.message).toHaveCount(1);
      await expect(out.message).toHaveAttribute('data-style', 'ticker');
      const x = () => out.message.locator('div').first().evaluate((d) => d.getBoundingClientRect().x);
      const from = await x();
      await expect.poll(x).toBeLessThan(from - 20);
      await op.getByTestId('message-clear').click();
      await expect(out.message).toHaveCount(0);
      await out.shows('I once was lost');
    });
  });

  test('L2 typing a message never reaches the live keys, and Enter twice shows one message', async ({ Graceland }) => {
    const { op } = Graceland;
    await presentSong(op);
    const out = await Graceland.audience();
    await tap(op, 'next');
    await op.keyboard.press('Control+Shift+M');
    await expect(op.getByTestId('message-text')).toBeFocused();
    const seen = await out.record();
    await op.keyboard.type('b c l r . 1234');
    await op.keyboard.press('ArrowLeft');
    await expect(op.getByTestId('message-text')).toHaveValue('b c l r . 1234');
    await out.shows('I once was lost');
    expect(await live(op)).toMatchObject({ index: 1, screen: 'slides', message: null });
    // In one go, like a bouncing key; L7 is about a person pressing it twice.
    await op.getByTestId('message-text').evaluate((box) => { for (let i = 0; i < 2; i++) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })); });
    await expect(out.message).toHaveText('b c l r . 1234');
    await expect(op.getByTestId('panel-message')).toHaveCount(0);
    const ids = new Set([...(await seen()).matchAll(/"message":\{[^}]*"id":"([^"]+)"/g)].map((m) => m[1]));
    expect(ids.size).toBe(1);
    await expect(liveStatus(op)).toContainText('Slide 2 of 8');
    await out.shows('I once was lost');
    await test.step('the keys work again straight away', async () => {
      await press(op, 'PageDown');
      await expect(liveStatus(op)).toContainText('Slide 3 of 8');
    });
  });

  test('L7 pressing Enter twice in a panel does what the panel says and nothing else: nothing goes live and the song stays on its slide', async ({ Graceland }) => {
    const { op } = Graceland;
    const twice = async (text: string) => {
      await tool(op, 'message').click();
      await op.getByTestId('message-text').fill(text);
      await op.keyboard.press('Enter');
      await op.waitForTimeout(120); // A person's double press.
      await op.keyboard.press('Enter');
      await expect.poll(() => live(op).then((s) => s.message?.text)).toBe(text);
      await pastGuard(op);
    };
    await openSong(op, 'Amazing Grace');
    await op.getByTestId('song-load').click();
    await expect(thumbs(op).first()).toBeVisible();
    await twice('Welcome');
    expect.soft((await live(op)).live, 'live without being asked').toBe(false);
    await presentSong(op);
    await tap(op, 'next');
    await twice(CAR);
    expect.soft((await live(op)).index, 'slide after the message').toBe(1);
    for (const [name, field, length] of [['countdown', 'countdown-length', '9:00'], ['sermon', 'sermon-length', '30:00']] as const) {
      const { index } = await live(op);
      await tool(op, name).click();
      await op.getByTestId(field).fill(length);
      await op.keyboard.press('Enter');
      await op.waitForTimeout(120);
      await op.keyboard.press('Enter');
      await expect(op.getByTestId(`panel-${name}`)).toHaveCount(0);
      await pastGuard(op);
      expect.soft((await live(op)).index, `slide after the ${name} panel`).toBe(index);
    }
  });

  test('L8 an open panel does not stop the clicker or Black; typing in it does, a question does, and Enter never sends', async ({ Graceland }) => {
    const { op } = Graceland;
    await presentSong(op);
    const out = await Graceland.audience();
    let at = 1;
    for (const name of ['message', 'countdown', 'sermon'] as const) {
      await tool(op, name).click();
      const panel = op.getByTestId(`panel-${name}`);
      // As it opens, usually with the cursor in a text field.
      await expect(panel).toBeVisible();
      await press(op, 'PageDown');
      at++;
      await expect(liveStatus(op), `Page Down as ${name} opens`).toContainText(`Slide ${at} of 8`);
      // Any button of the panel, so the focus is in it but not in a text field.
      await panel.locator('button:enabled').last().focus();
      await press(op, 'PageDown');
      at++;
      await expect(liveStatus(op), `Page Down with ${name} open`).toContainText(`Slide ${at} of 8`);
      await op.keyboard.press('b');
      await expect(out.root).toHaveAttribute('data-screen', 'black');
      await op.keyboard.press('b');
      await expect(out.root).toHaveAttribute('data-screen', 'slides');
      await expect(panel).toBeVisible();
      await op.keyboard.press('Enter');
      await pastGuard(op);
      expect((await live(op)).index, `Enter with ${name} open`).toBe(at - 1);
      await op.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    }
    await tool(op, 'message').click();
    await op.getByTestId('message-text').press('b');
    await expect(op.getByTestId('message-text')).toHaveValue('b');
    await expect(out.root).toHaveAttribute('data-screen', 'slides');
    await op.keyboard.press('Escape');
    await op.getByTestId('live-end').click();
    await op.keyboard.press('PageDown');
    await op.keyboard.press('b');
    await pastGuard(op);
    expect(await live(op)).toMatchObject({ index: at - 1, screen: 'slides' });
    await op.getByTestId('confirm-cancel').click();
    await press(op, 'PageDown'); // Straight after the question, the clicker is not held up.
    await expect(liveStatus(op)).toContainText(`Slide ${at + 1} of 8`);
  });

  test('L9 the button of a message stays in charge after Enter, however long the second Enter takes; so it does after Take down', async ({ Graceland }) => {
    const { op } = Graceland;
    await presentSong(op);
    const { index } = await live(op);
    for (const gap of [80, 300, 800]) {
      await tool(op, 'message').click();
      await op.getByTestId('message-text').fill(`After ${gap}`);
      await op.keyboard.press('Enter');
      await op.waitForTimeout(gap);
      await op.keyboard.press('Enter');
      await pastGuard(op);
      expect((await live(op)).index, `${gap} ms`).toBe(index);
      if (await op.getByTestId('panel-message').count()) await closePanel(op, 'message');
      await expect(tool(op, 'message')).toBeFocused();
    }
    await op.keyboard.press('Tab');
    await expect(op.getByTestId('message-clear')).toBeFocused();
    await op.keyboard.press('Enter');
    await expect(op.getByTestId('message-clear')).toHaveCount(0);
    await expect(tool(op, 'message')).toBeFocused();
    await op.keyboard.press('Enter');
    await pastGuard(op);
    expect((await live(op)).index, 'after Take down').toBe(index);
  });

  test('L3 a countdown before the service: opens the window, message over it, minutes, pause, closing words; going live ends it', async ({ Graceland }) => {
    const { op } = Graceland;
    expect(Graceland.audienceOpen()).toBe(false);
    await showMessage(op, 'Doors open', 'Until taken down');
    const out = await Graceland.audience();
    await expect(out.message).toBeVisible();
    await expect(out.root).toHaveAttribute('data-live', 'false');
    await startCountdown(op, { length: '4:30', label: 'We begin in', done: 'Welcome, everyone' });
    await expect(out.countdown).toHaveAttribute('data-mode', 'full');
    await expect(out.countdown).toContainText('We begin in');
    await expect(out.countdown).toContainText('04:2');
    expect(await out.isOnTop(out.message)).toBe(true);
    await expect(liveStatus(op)).toContainText('Countdown');

    await test.step('one minute more, one less, pause and continue', async () => {
      await openTool(op, 'countdown');
      const at = await clockIn(out.countdown);
      await op.getByTestId('audience-timer-plus').click();
      await expect.poll(() => clockIn(out.countdown)).toBeGreaterThan(at + 50);
      for (let i = 0; i < 4; i++) await op.getByTestId('audience-timer-minus').click();
      await expect.poll(() => clockIn(out.countdown)).toBeLessThan(91);
      await op.getByTestId('audience-timer-pause').click();
      await expect(tool(op, 'countdown')).toContainText('Paused');
      const held = await clockIn(out.countdown);
      await op.waitForTimeout(2200); // Time itself is tested here.
      expect(await clockIn(out.countdown)).toBe(held);
      expect(Math.abs((await clockIn(tool(op, 'countdown'))) - held)).toBe(0);
      await op.getByTestId('audience-timer-pause').click();
      await expect.poll(() => clockIn(out.countdown)).toBeLessThan(held);
      await op.getByTestId('audience-timer-minus').click();
      await op.getByTestId('audience-timer-minus').click();
      await closePanel(op, 'countdown');
      await expect(out.countdown).toHaveText('Welcome, everyone');
    });
    await test.step('black hides both; the logo covers the countdown only', async () => {
      await op.getByTestId('live-black').click();
      await expect(out.countdown).toBeHidden();
      await expect(out.message).toBeHidden();
      await op.getByTestId('live-logo').click();
      await expect(out.countdown).toHaveCount(0);
      await expect(out.message).toBeVisible();
      await op.getByTestId('live-restore').click();
      await expect(out.countdown).toHaveText('Welcome, everyone');
    });
    await presentSong(op);
    await out.shows('Amazing grace!');
    await expect(out.countdown).toHaveCount(0);
    await expect(out.message).toBeVisible();
  });

  test('L4 a corner countdown over the slides goes away at zero; one until a time of day, also from the service plan', async ({ Graceland }) => {
    const { op } = Graceland;
    // Long enough for a slow computer to open the audience window and put the song on air.
    await startCountdown(op, { length: '0:15', label: 'Break', corner: true });
    const out = await Graceland.audience();
    await presentSong(op);
    await out.shows('Amazing grace!');
    await expect(out.countdown).toHaveAttribute('data-mode', 'corner');
    await expect(out.countdown).toContainText(/00:(0[1-9]|1[0-5])/);
    await tap(op, 'next');
    await out.shows('I once was lost');
    await expect(out.countdown).toHaveCount(0, { timeout: 18_000 });
    await expect(tool(op, 'countdown')).toHaveText('Countdown');
    await out.shows('I once was lost');
    await endLive(op);

    const now = new Date();
    test.skip(now.getHours() === 23 && now.getMinutes() > 50, 'Too close to midnight for a time later today.');
    const target = new Date(now.getTime() + 6 * 60_000);
    target.setSeconds(0, 0);
    const time = `${two(target.getHours())}:${two(target.getMinutes())}`;
    const isRight = async () => expect(Math.abs((await clockIn(out.countdown)) - (target.getTime() - Date.now()) / 1000)).toBeLessThan(2);
    await startCountdown(op, { time });
    await isRight();
    await openTool(op, 'countdown');
    await op.getByTestId('audience-timer-stop').click();
    await expect(out.countdown).toHaveCount(0);
    await test.step('a time already past is refused in words', async () => {
      await op.getByTestId('countdown-until-time').click();
      await op.getByTestId('countdown-time').fill('00:00');
      await expect(op.getByTestId('panel-countdown')).toContainText('That time has already passed today.');
      await expect(op.getByTestId('countdown-start')).toBeDisabled();
      await closePanel(op, 'countdown');
    });
    await test.step('the button in a plan for today fills the time in', async () => {
      await planService(op, 'Today', 'Sunday service');
      await op.getByLabel('Date', { exact: true }).fill(`${target.getFullYear()}-${two(target.getMonth() + 1)}-${two(target.getDate())}`);
      await op.getByLabel('Starts').fill(time);
      await op.getByTestId('countdown-to-start').click();
      await expect(op.getByTestId('countdown-time')).toHaveValue(time);
      await expect(out.countdown).toHaveCount(0);
      await op.getByTestId('countdown-start').click();
      await expect(out.countdown).toBeVisible();
      await isRight();
    });
  });

  test('L5 the sermon timer warns, counts over time, survives a reload, and the audience window never hears of it', async ({ Graceland }) => {
    const { op } = Graceland;
    await presentSong(op);
    const out = await Graceland.audience();
    const seen = await out.record();
    await startSermonTimer(op, '1:03', 1);
    const face = tool(op, 'sermon');
    await expect(face).toContainText('Sermon');
    await expect(face).toContainText('Nearly over');
    await op.reload();
    await expect(face).toContainText(/Nearly over0?0:[45]\d/);
    await startCountdown(op, { length: '2:00', corner: true });
    await expect(out.countdown).toBeVisible();
    await op.reload();
    await expect(tool(op, 'countdown')).toContainText(/01:[45]\d/);
    await expect(out.countdown).toContainText(/01:[45]\d/);
    await openTool(op, 'sermon');
    await op.getByTestId('stage-timer-minus').click();
    await expect(face).toContainText(/Over time\+00:0\d/);
    await op.getByTestId('stage-timer-plus').click();
    await expect(face).toContainText('Nearly over');
    await closePanel(op, 'sermon');
    await tap(op, 'next');
    await out.shows('I once was lost');
    const frames = await seen();
    expect(frames).toContain('"countdown":{');
    expect(frames).not.toMatch(/stageTimer|warnMs/);
    expect(await out.page.content()).not.toMatch(/Sermon|Nearly over|Over time/);
  });

  test('L6 a crash while live: resuming brings back message, countdown and sermon timer; End clears the first two, not the timer or the music', async ({ Graceland }) => {
    let { op } = Graceland;
    await op.evaluate((path) => window.Graceland.media.importPaths([path]), mp3(Graceland.files, 'Piano.mp3', 60));
    await presentSong(op);
    await tap(op, 'next');
    await showMessage(op, CAR, 'Until taken down');
    await startCountdown(op, { length: '9:00', label: 'Break', corner: true });
    await startSermonTimer(op, '30:00', 5);
    await expect.poll(() => { try { return (JSON.parse(readFileSync(join(Graceland.dataDir, 'live-session.json'), 'utf8')) as { stageTimer: unknown }).stageTimer; } catch { return null; } }).toBeTruthy();
    await Graceland.restart('kill');
    op = Graceland.op;
    expect(Graceland.audienceOpen()).toBe(false);
    await op.getByTestId('session-resume').click();
    const out = await Graceland.audience();
    await out.shows('I once was lost');
    await expect(out.message).toHaveText(CAR);
    await expect(out.countdown).toContainText(/Break08:[345]\d/);
    await expect(tool(op, 'sermon')).toContainText(/Sermon29:[345]\d/);
    await op.getByTestId('music-choose').click();
    await op.getByTestId('music-pick').click();
    await op.getByTestId('music-pick-ok').click();
    await expect(op.getByTestId('music-status')).toHaveText('Playing');
    await endLive(op);
    await expect(out.message).toHaveCount(0);
    await expect(out.countdown).toHaveCount(0);
    await expect(out.root).toHaveAttribute('data-live', 'false');
    expect(Graceland.audienceOpen()).toBe(true);
    await expect(tool(op, 'sermon')).toContainText(/Sermon29:/);
    await expect(op.getByTestId('music-status')).toHaveText('Playing');
    await goTo(op, 'songs');
    await presentSong(op, 'Holy, Holy, Holy');
    await expect(thumbs(op).first()).toBeVisible();
    await expect(out.message).toHaveCount(0);
  });
});
