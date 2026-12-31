import { join } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { expect, test } from './support/app';
import { freePort } from './support/network';
import { goTo, pastGuard, presentSong, subMenu, thumbs } from './support/ui';

const file = (name: string) => join(__dirname, '../integration/files', name);

test.describe('N. Documents, phones and the livestream', () => {
  test('N1 a PDF comes in as pictures: the choice, a wrong page list, one import for a double click, cancel; a locked one is refused', async ({ Graceland }) => {
    const { op } = Graceland;
    await Graceland.chooseFiles([file('three-pages.pdf')]);
    await subMenu(op, 'file', 'Import', 'importPresentation');
    await expect(op.getByTestId('import-dialog')).toBeVisible({ timeout: 20_000 });
    await expect(op.getByTestId('import-editable')).toBeDisabled();
    await op.getByTestId('import-pages').fill('2-9');
    await expect(op.getByTestId('import-dialog')).toContainText('The file has 3 pages.');
    await expect(op.getByTestId('import-start')).toBeDisabled();
    await op.getByTestId('import-pages').fill('1-2');
    await op.getByTestId('import-start').dblclick();
    await expect(op.getByLabel('Presentation name')).toHaveValue('three-pages', { timeout: 30_000 });
    await expect(thumbs(op)).toHaveCount(2);
    await goTo(op, 'presentations');
    await expect(op.getByTestId('presentation-card')).toHaveCount(1);

    await test.step('cancelled: nothing is added', async () => {
      await subMenu(op, 'file', 'Import', 'importPresentation');
      await op.getByTestId('import-start').click();
      await op.getByTestId('import-cancel').click();
      await expect(op.getByTestId('import-dialog')).toHaveCount(0);
      await expect(op.getByTestId('import-card')).toHaveCount(0);
      await expect(op.getByTestId('presentation-card')).toHaveCount(1);
    });
    await test.step('a password', async () => {
      await Graceland.chooseFiles([file('encrypted.pdf')]);
      await subMenu(op, 'file', 'Import', 'importPresentation');
      await expect(op.locator('[data-sonner-toast]').filter({ hasText: /password/i })).toBeVisible({ timeout: 20_000 });
      await expect(op.getByTestId('import-dialog')).toHaveCount(0);
    });
    expect(Graceland.problems).toEqual([]);
  });

  test('N2 PowerPoint as editable slides: what was left out is listed, then the presentation opens', async ({ Graceland }) => {
    const { op } = Graceland;
    await Graceland.chooseFiles([file('rich.pptx')]);
    await goTo(op, 'presentations');
    await op.getByRole('button', { name: 'Import', exact: true }).click();
    await op.getByTestId('import-editable').click();
    await op.getByTestId('import-start').click();
    await expect(op.getByTestId('import-warnings').getByRole('listitem').first()).toBeVisible({ timeout: 30_000 });
    // A slide that did come across is not counted among the losses.
    await expect(op.getByTestId('import-warnings').getByRole('listitem')).toHaveCount(3);
    await expect(op.getByTestId('import-notes')).toContainText(/hidden/i);
    await op.getByTestId('import-open').click();
    await expect(op.getByLabel('Presentation name')).toHaveValue('rich');
    // Seven slides, the last of them four clicks long.
    await expect(thumbs(op)).toHaveCount(10);
    await test.step('the table, the notes and the clicks are really there', async () => {
      await op.getByTestId('live-go').click();
      const out = await Graceland.audience();
      for (const words of ['Цуглааны хуваарь', 'Их танхим', 'Залуучууд']) await out.shows(words);
      const slides = await op.evaluate(async () => { const [p] = await window.Graceland.presentations.list({}); return (await window.Graceland.presentations.get(p!.id)).slides.map((s) => ({ notes: s.notes, words: s.elements.map((e) => (e.type === 'text' ? e.text : '')).join(' ') })); });
      expect(slides[0]!.notes).toContain('Зарлалыг унших');
      expect(slides.slice(-4).map((s) => ['Итгэл', 'Найдвар', 'Хайр', '1 Коринт 13:13'].filter((w) => s.words.includes(w)).length)).toEqual([1, 2, 3, 4]);
      expect(await out.page.content()).not.toContain('Зарлалыг унших');
    });
  });

  test('N3 a phone steers the show, shows a slide only after two touches, says when the connection is gone, and comes back; OBS gets the words', async ({ Graceland }) => {
    const { op } = Graceland;
    const live = () => op.evaluate(() => window.Graceland.live.state().then((s) => ({ live: s.live, index: s.index, screen: s.screen })));
    const port = await freePort();
    const enabled = (on: boolean) => op.evaluate(([e, p]) => window.Graceland.settings.get().then((s) => window.Graceland.settings.update({ network: { ...s.network, port: p, thisComputerOnly: true, enabled: e } })).then(() => undefined), [on, port] as const);
    await enabled(true);
    await expect.poll(() => op.evaluate(() => window.Graceland.network.status().then((s) => s.running))).toBe(true);
    const link = (role: 'remote' | 'lowerThird') => op.evaluate((r) => window.Graceland.network.pageLink(r).then((l) => l.url), role);
    let browser: Browser | undefined;
    try {
      browser = await chromium.launch();
      const phone = await (await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })).newPage();
      await phone.goto(await link('remote'));
      expect(phone.url()).not.toContain('code=');
      await phone.getByTestId('pair-submit').tap();
      await expect(phone.getByTestId('next')).toBeDisabled();
      await presentSong(op);
      await expect(phone.getByTestId('now-words')).toContainText('Amazing grace!');
      const obs = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
      await obs.goto(await link('lowerThird'));
      await expect(obs.getByTestId('lower-third')).toContainText('Amazing grace!');

      await phone.getByTestId('next').tap();
      await expect.poll(live).toMatchObject({ index: 1 });
      await phone.getByTestId('cover-black').tap();
      await expect.poll(live).toMatchObject({ screen: 'black' });
      await expect(obs.getByTestId('lower-third')).toHaveCount(0);
      await phone.getByTestId('cover-restore').tap();
      await expect.poll(live).toMatchObject({ screen: 'slides' });

      const row = phone.getByTestId('slide-row').nth(3);
      await row.scrollIntoViewIfNeeded();
      const box = (await row.boundingBox())!;
      for (let i = 0; i < 2; i++) await phone.touchscreen.tap(box.x + box.width - 24, box.y + box.height / 2);
      await pastGuard(op);
      expect((await live()).index, 'a double tap on a row').toBe(1);
      if (!(await phone.getByTestId('slide-show').count())) await row.tap();
      await phone.getByTestId('slide-show').tap();
      await expect.poll(live).toMatchObject({ index: 3 });

      await enabled(false);
      await expect(phone.getByTestId('lost')).toBeVisible({ timeout: 5_000 });
      await expect(phone.getByTestId('next')).toBeDisabled();
      await expect(obs.getByTestId('lower-third')).toHaveCount(0, { timeout: 7_000 });
      expect((await live()).live, 'the show goes on without the phone').toBe(true);
      await enabled(true);
      await expect(phone.getByTestId('lost')).toHaveCount(0, { timeout: 12_000 });
      await phone.getByTestId('previous').tap();
      await expect.poll(live).toMatchObject({ index: 2 });
    } finally { await browser?.close(); }
  });
});
