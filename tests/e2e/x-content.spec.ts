/** Exploratory findings kept as tests: an impatient volunteer, five minutes before the service. */
import { expect, test } from './support/app';
import { goTo, liveStatus, lookUp, newSong, openBible, planService, saved, tap, thumbs } from './support/ui';

test('X7 the longest verse of the Bible fits on its slides, whole', async ({ Graceland }) => {
  const { op } = Graceland;
  await openBible(op);
  await op.getByTestId('bible-translation').selectOption({ label: 'King James Version (1769) (KJV)' });
  await lookUp(op, 'Esther 8:9');
  await op.getByTestId('bible-present').click();
  const out = await Graceland.audience();
  const count = await thumbs(op).count();
  expect(count).toBeGreaterThan(1);
  let words = '';
  for (let i = 0; i < count; i++) {
    await expect(liveStatus(op)).toContainText(`Slide ${i + 1} of ${count}`);
    await out.shows('Esther 8:9 (KJV)');
    await expect(out.page.locator('[data-layer="content"]')).toHaveCount(1);
    const body = out.slide.locator('[data-element-id]').first();
    expect(await body.evaluate((e) => { const t = e.querySelector('div div')!; return t.scrollHeight <= e.clientHeight + 1 && t.scrollWidth <= e.clientWidth + 1; })).toBe(true);
    words += ` ${await body.textContent()}`;
    if (i < count - 1) await tap(op, 'next');
  }
  const source = await op.evaluate(() => window.Graceland.bible.chapter('bible-kjv', 17, 8).then((v) => v.find((x) => x.verse === 9)!.text));
  expect(words.trim().replace(/\s+/g, ' ')).toBe(`9 ${source}`);
});

test('X24 a song is found by a line of its lyrics when planning a service and in Open; a title still comes first', async ({ Graceland }) => {
  const { op } = Graceland;
  await newSong(op, 'Ариун', 'Эзэн Бурхан минь ээ\nТаныг би магтъя');
  await newSong(op, 'Бурхан сайн', 'Өглөө бүр');
  await test.step('Add a song', async () => {
    await planService(op, 'Sunday', 'Sunday service');
    await op.getByTestId('service-add-song').click();
    const box = op.getByTestId('list-picker').getByRole('textbox');
    const picks = op.getByTestId('list-pick');
    await box.fill('бурхан');
    await expect(picks).toHaveCount(2);
    await expect(picks.first()).toContainText('Бурхан сайн');
    await box.fill('МАГТЪЯ, би');
    await expect(picks).toHaveCount(1);
    await expect(picks).toContainText('Ариун');
    await box.fill('nowhere');
    await expect(op.getByTestId('list-picker')).toContainText('Nothing matches');
    await box.fill('магтъя');
    await expect(picks).toHaveCount(1);
    await box.press('Enter');
    await expect(op.getByTestId('list-picker')).toHaveCount(0);
    await expect(op.getByTestId('service-item').filter({ hasText: 'Ариун' })).toHaveCount(1);
  });
  await test.step('Open', async () => {
    await op.keyboard.press('Control+O');
    const box = op.getByRole('dialog').getByRole('textbox');
    await box.fill('was blind, but now I see');
    await expect(op.getByTestId('open-pick')).toHaveCount(1);
    await box.press('Enter');
    await expect(op.getByTestId('song-title')).toHaveValue('Amazing Grace');
  });
});

test('X8 a song without lyrics cannot be presented, and warns inside a service', async ({ Graceland }) => {
  const { op } = Graceland;
  await goTo(op, 'songs');
  await op.getByTestId('song-new').click();
  await op.getByTestId('song-save').click({ force: true }).catch(() => undefined);
  await expect(op.getByTestId('song-row')).toHaveCount(3);
  await op.getByTestId('song-title').fill('Empty');
  await op.getByTestId('song-save').click();
  await expect(op.getByTestId('song-save')).toHaveText('Saved');
  for (const b of ['song-present', 'song-load', 'song-create-presentation']) await expect(op.getByTestId(b)).toBeDisabled();
  await goTo(op, 'services');
  await op.getByTestId('service-new').click();
  await op.getByRole('dialog').getByLabel('Start from').selectOption({ label: 'An empty service' });
  await op.getByTestId('new-service-create').click();
  await op.getByTestId('service-add-song').click();
  await op.getByTestId('list-pick').filter({ hasText: 'Empty' }).click();
  await saved(op);
  await op.getByTestId('service-start').click();
  await expect(op.getByText('Empty: this song has no lyrics yet.')).toBeVisible();
});

test('X16 more verses than a song may hold: the refusal is written for a person', async ({ Graceland }) => {
  const { op } = Graceland;
  await goTo(op, 'songs');
  await op.getByTestId('song-new').click();
  await op.getByTestId('song-title').fill('Psalm in pieces');
  await op.getByTestId('song-paste').click();
  await op.getByTestId('paste-text').fill(Array.from({ length: 120 }, (_, i) => `Verse line ${i + 1}`).join('\n\n'));
  await op.getByTestId('paste-use').click();
  await op.getByTestId('song-save').click();
  const refusal = op.locator('[data-sonner-toast][data-type="error"]');
  await expect(refusal).toBeVisible();
  expect(await refusal.first().textContent()).not.toMatch(/array|<=/);
});

test('X17 a service without current announcements starts without "could not be loaded"', async ({ Graceland }) => {
  const { op } = Graceland;
  await goTo(op, 'services');
  await op.getByTestId('service-new').click();
  await op.getByTestId('new-service-create').click();
  await op.getByTestId('service-start').click();
  await expect(thumbs(op)).toHaveCount(9);
  await expect(op.getByText(/could not be loaded/)).toHaveCount(0);
});
