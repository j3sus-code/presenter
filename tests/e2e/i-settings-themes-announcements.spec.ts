import type { Page } from '@playwright/test';
import { expect, test } from './support/app';
import { confirmDialog, goTo, liveStatus, openSong, presentSong, press, saveSong, toast } from './support/ui';

async function shortcuts(op: Page) { await goTo(op, 'settings'); await op.getByTestId('settings-shortcuts').click(); }
async function record(op: Page, action: string, key: string) {
  await op.getByRole('button', { name: `Add a key for ${action}` }).click();
  await expect(op.getByTestId('shortcut-recording')).toBeVisible();
  await op.keyboard.press(key);
  await expect(op.getByTestId('shortcut-recording')).toHaveCount(0);
}
const localDay = (days: number) => { const d = new Date(Date.now() + days * 86_400_000); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
async function announce(op: Page, title: string, o: { from?: string; until?: string; seconds?: number } = {}) {
  await op.getByTestId('announcement-new').click();
  await op.getByTestId('announcement-title').fill(title);
  await op.getByTestId('announcement-body').fill(`${title} details`);
  if (o.from) await op.getByLabel('Show from').fill(o.from);
  if (o.until) await op.getByLabel('Show until').fill(o.until);
  if (o.seconds) { await op.getByLabel('Seconds on screen').fill(String(o.seconds)); await op.getByLabel('Seconds on screen').press('Enter'); }
  await op.getByTestId('announcement-save').click();
  await expect(op.getByTestId('announcement-save')).toHaveText('Saved');
}

test('I1 a new key works at once and after a restart; a reserved key is refused; a taken key moves only when confirmed', async ({ chancel }) => {
  let { op } = chancel;
  await shortcuts(op);
  await record(op, 'Next slide', 'n');
  await expect(op.getByTestId('shortcut-next').getByText('N', { exact: true })).toBeVisible();
  await test.step('Ctrl+S belongs to Save', async () => {
    await record(op, 'Next slide', 'Control+s');
    await expect(op.getByRole('alert')).toContainText('is already used for "Save"');
    await expect(op.getByTestId('shortcut-next').getByRole('button', { name: /^Remove Ctrl \+ S/ })).toHaveCount(0);
  });
  await test.step('B is Black screen: cancelled, then moved', async () => {
    await record(op, 'Clear text', 'b');
    await expect(confirmDialog(op)).toContainText('B is already used for "Black screen"');
    await op.getByTestId('confirm-cancel').click();
    await expect(op.getByTestId('shortcut-black').getByText('B', { exact: true })).toBeVisible();
    await record(op, 'Clear text', 'b');
    await op.getByTestId('confirm-ok').click();
    await expect(op.getByTestId('shortcut-clear').getByText('B', { exact: true })).toBeVisible();
    await expect(op.getByTestId('shortcut-black').getByText('B', { exact: true })).toHaveCount(0);
  });
  await op.getByRole('button', { name: 'Remove → from Next slide' }).click();
  await expect(op.getByTestId('shortcut-next').getByText('→')).toHaveCount(0);

  const works = async () => {
    await presentSong(op);
    const out = await chancel.audience();
    await press(op, 'n');
    await expect(liveStatus(op)).toContainText('Slide 2 of 8');
    await press(op, 'ArrowRight');
    await expect(liveStatus(op)).toContainText('Slide 2 of 8');
    await op.keyboard.press('b');
    await expect(out.root).toHaveAttribute('data-screen', 'clear');
  };
  await works();
  await chancel.restart();
  op = chancel.op;
  await works();
  await test.step('reset brings the original keys back', async () => {
    await shortcuts(op);
    await op.getByRole('button', { name: 'Reset to original keys' }).click();
    await op.getByTestId('confirm-ok').click();
    await expect(op.getByTestId('shortcut-next').getByText('→')).toBeVisible();
    await expect(op.getByTestId('shortcut-black').getByText('B', { exact: true })).toBeVisible();
  });
});

test('I2 duplicate a built-in theme, edit it, use it for a song and as the default; one click to live can be switched on', async ({ chancel }) => {
  const { op } = chancel;
  await goTo(op, 'templates');
  await op.getByRole('button', { name: 'Duplicate Still Waters to edit' }).click();
  await op.getByLabel('Theme name').fill('Deep Red');
  await op.getByLabel('Background type').selectOption('solid');
  await op.getByRole('button', { name: /^Background colour:/ }).click();
  await op.getByLabel('Background colour, hex value').fill('#B8453C');
  await op.getByLabel('Background colour, hex value').press('Enter');
  await op.keyboard.press('Escape');
  await op.getByRole('group', { name: 'Text part' }).getByRole('button', { name: 'Main text' }).click();
  await op.getByLabel('Font size').fill('60');
  await op.getByLabel('Font size').press('Enter');
  await op.getByTestId('theme-save').click();
  await expect(op.getByTestId('theme-save')).toHaveText('Saved');

  await openSong(op, 'Amazing Grace');
  await op.getByLabel('Song slides').getByLabel('Theme').selectOption({ label: 'Deep Red' });
  await saveSong(op);
  await op.getByTestId('song-present').click();
  const out = await chancel.audience();
  await out.shows('Amazing grace!');
  const background = out.page.locator('[data-layer="background"]:not([data-phase="out"]) > div');
  await expect(background).toHaveCSS('background-color', 'rgb(184, 69, 60)');
  await expect(out.slide.locator('[data-element-id] div div').first()).toHaveCSS('font-size', '60px');

  await test.step('as the default for songs, with one click sending a slide', async () => {
    await goTo(op, 'settings');
    await op.getByTestId('page-settings').getByLabel('Songs', { exact: true }).selectOption({ label: 'Deep Red' });
    await op.getByTestId('settings-live').click();
    await op.getByTestId('setting-click-live').click();
    await presentSong(op, 'Holy, Holy, Holy');
    await out.shows('Holy, holy, holy!');
    await expect(background).toHaveCSS('background-color', 'rgb(184, 69, 60)');
    await op.locator('[data-testid="slide-thumb"][data-index="3"]').click();
    await expect(liveStatus(op)).toContainText('Slide 4 of 8');
  });
});

test('I3 scheduled and expired announcements stay out of the loop; the active ones follow each other and start again', async ({ chancel }) => {
  const { op } = chancel;
  await goTo(op, 'announcements');
  await announce(op, 'Picnic', { seconds: 1 });
  await announce(op, 'Bake sale', { seconds: 1, until: localDay(3) });
  await announce(op, 'Next month', { from: localDay(20) });
  await announce(op, 'Last week', { until: localDay(-5) });
  const row = (t: string) => op.getByTestId('announcement-row').filter({ hasText: t });
  await expect(row('Next month')).toContainText('Scheduled');
  await expect(row('Last week')).toContainText('Expired');
  await expect(row('Picnic')).toContainText('Active');
  await test.step('an end before the start is not saved', async () => {
    await op.getByTestId('announcement-new').click();
    await op.getByTestId('announcement-title').fill('Backwards');
    await op.getByLabel('Show from').fill(localDay(5));
    await op.getByLabel('Show until').fill(localDay(2));
    await expect(op.getByText('Must be later than the start')).toBeVisible();
    await op.getByTestId('announcement-save').click();
    await expect(toast(op, 'The end must be later than the start.')).toBeVisible();
    await op.getByTestId('nav-home').click();
    await op.getByTestId('confirm-alternative').click();
    await goTo(op, 'announcements');
    await expect(op.getByTestId('announcement-row')).toHaveCount(4);
  });
  await expect(op.getByTestId('announcements-present-all')).toHaveText('Present all active (2)');
  await op.getByTestId('announcements-present-all').click();
  const out = await chancel.audience();
  await expect(liveStatus(op)).toContainText('of 2');
  // Watched on the audience window without touching anything, for more than one round.
  const seen: string[] = [];
  await expect.poll(async () => {
    const text = (await out.slide.last().textContent()) ?? '';
    const name = /Picnic|Bake sale|Next month|Last week/.exec(text)?.[0] ?? text;
    if (seen.at(-1) !== name) seen.push(name);
    return seen.length;
  }, { timeout: 20_000, intervals: [100] }).toBeGreaterThanOrEqual(5);
  expect(new Set(seen)).toEqual(new Set(['Picnic', 'Bake sale']));
  await test.step('covering the screen holds the loop', async () => {
    await op.getByTestId('live-black').click();
    const held = await liveStatus(op).textContent();
    await op.waitForTimeout(2500);
    expect(await liveStatus(op).textContent()).toBe(held);
  });
});
