import type { Page } from '@playwright/test';
import { expect, test, type Audience } from './support/app';
import { addReading, addSong, goTo, liveStatus, lookUp, openBible, openSong, planService, saved, saveSong, tap, thumbs } from './support/ui';

const first = (out: Audience) => out.texts.nth(0);
const second = (out: Audience) => out.texts.nth(1);
const verse = (op: Page, chapter: number, n: number) => op.locator(`[data-testid="bible-verse"][data-chapter="${chapter}"][data-verse="${n}"]`);
const heading = (op: Page) => op.getByTestId('bible-heading');
/** Steps to the end and returns what each slide says. */
async function readAll(op: Page, out: Audience): Promise<string[]> {
  const n = await thumbs(op).count();
  const said: string[] = [];
  for (let i = 0; i < n; i++) {
    await expect(liveStatus(op)).toContainText(`Slide ${i + 1} of ${n}`);
    await expect(out.slide).toHaveCount(1);
    said.push((await out.slide.textContent()) ?? '');
    if (i < n - 1) await tap(op, 'next');
  }
  return said;
}

test.describe('M. Two languages and readings across chapters', () => {
  test('M1 a song with a second language: line for line, shared out when longer, a new theme, switched off, corrected on air', async ({ Graceland }) => {
    const { op } = Graceland;
    await goTo(op, 'songs');
    await op.getByTestId('song-new').click();
    await op.getByTestId('song-title').fill('Two tongues');
    await op.getByTestId('song-paste').click();
    await op.getByTestId('paste-text').fill('Verse 1\nOne\nTwo\nThree\nFour\n\nVerse 2\nFive\nSix\nSeven\nEight');
    await op.getByTestId('paste-use').click();
    await op.getByTestId('song-paste').click();
    await op.getByTestId('paste-as-translation').click();
    await op.getByTestId('paste-text').fill('Нэг\nХоёр\nГурав\nДөрөв\n\nТав\nЗургаа\nДолоо\nНайм\nЕс\nАрав');
    await op.getByTestId('paste-use').click();
    await expect(op.getByTestId('section-translation')).toHaveCount(2);
    await expect(op.getByTestId('line-counts')).toHaveText('Lines: 4 / 6');
    await saveSong(op);
    await op.getByTestId('song-present').click();
    const out = await Graceland.audience();
    await out.shows('One');
    const pairs: [string, string][] = [['One\nTwo', 'Нэг\nХоёр'], ['Three\nFour', 'Гурав\nДөрөв'], ['Five\nSix', 'Тав\nЗургаа\nДолоо'], ['Seven\nEight', 'Найм\nЕс\nАрав']];
    for (const [i, [a, b]] of pairs.entries()) {
      await expect(first(out)).toHaveText(a, { useInnerText: true });
      await expect(second(out)).toHaveText(b, { useInnerText: true });
      const [top, below] = [(await first(out).boundingBox())!, (await second(out).boundingBox())!];
      expect(below.y).toBeGreaterThanOrEqual(top.y + top.height - 1);
      if (i < pairs.length - 1) await tap(op, 'next');
    }
    await test.step('correct the second language and change the theme on air: nothing changes until "Update live", then the place is kept', async () => {
      await tap(op, 'prev');
      await openSong(op, 'Two tongues');
      await op.getByTestId('section-translation').nth(1).fill('ТАВ\nЗургаа\nДолоо\nНайм');
      const theme = op.getByRole('complementary', { name: 'Song slides' }).getByLabel('Theme');
      const other = await theme.locator('option').nth(3).getAttribute('value');
      await theme.selectOption(other!);
      await saveSong(op);
      await expect(second(out)).toContainText('Тав');
      const before = await out.page.locator('[data-layer="background"]').first().innerHTML();
      await op.getByTestId('live-update').click();
      await expect(second(out)).toHaveText('ТАВ\nЗургаа', { useInnerText: true });
      await expect(first(out)).toHaveText('Five\nSix', { useInnerText: true });
      await expect(liveStatus(op)).toContainText('Slide 3 of 4');
      expect(await out.page.locator('[data-layer="background"]').last().innerHTML()).not.toBe(before);
    });
    await test.step('switched off, only the first language is left and the text is kept', async () => {
      await openSong(op, 'Two tongues');
      await op.getByRole('button', { name: 'Slide options' }).click();
      await op.getByTestId('show-translation').click();
      await op.getByTestId('song-present').click();
      await expect(liveStatus(op)).toContainText('Slide 1 of 4');
      expect((await readAll(op, out)).join(' ')).not.toMatch(/[А-Яа-яӨөҮү]/);
      await openSong(op, 'Two tongues');
      await expect(op.getByTestId('section-translation').first()).toHaveValue('Нэг\nХоёр\nГурав\nДөрөв');
    });
  });

  test('M2 a passage in two translations, by itself and in a service with a two-language song; "Update live" keeps the place', async ({ Graceland }) => {
    const { op } = Graceland;
    await openBible(op);
    const names = await op.getByTestId('bible-translation').locator('option').allTextContents();
    await op.getByTestId('bible-translation').selectOption({ label: names.find((n) => n.includes('KJV'))! });
    await op.getByTestId('bible-second').selectOption({ label: 'World English Bible' });
    await lookUp(op, 'John 3:16-18');
    await expect(op.getByTestId('bible-copyright').locator('p')).toHaveCount(2);
    await op.getByTestId('bible-present').click();
    const out = await Graceland.audience();
    await out.shows('his only begotten Son');
    await expect(first(out)).toContainText('begotten');
    await expect(second(out)).toContainText(/only born Son|one and only Son/);
    await expect(out.slide).toContainText('(KJV / WEB)');
    const both = await readAll(op, out);
    for (const n of ['16', '17', '18']) expect(both.join('\n').match(new RegExp(`(^|\\D)${n} `, 'gm'))?.length, `verse ${n} in both`).toBeGreaterThanOrEqual(2);

    await openSong(op, 'Holy, Holy, Holy');
    await op.getByTestId('song-second').click();
    await op.getByTestId('section-translation').first().fill('Ариун\nӨглөө\nНигүүлсэл\nГурвал');
    await saveSong(op);
    await planService(op, 'Two languages', 'An empty service');
    // The choice made on the Bible page was for that reading only; this one has its own, and it can be changed in the plan.
    await addReading(op, 'John 3:16');
    await expect(op.getByTestId('item-second')).toHaveValue('');
    await op.getByTestId('item-second').selectOption({ label: 'World English Bible' });
    await addReading(op, 'John 3:17', 'World English Bible');
    await expect(op.getByTestId('item-second')).not.toHaveValue('');
    await addSong(op, 'Holy, Holy, Holy');
    await saved(op);
    await op.getByTestId('service-start').click();
    await op.getByTestId('live-go').click();
    await expect(second(out)).toContainText(/only born Son|one and only Son/);
    while (!(await second(out).textContent())?.includes('Ариун')) await tap(op, 'next');
    await tap(op, 'next');
    await expect(second(out)).toHaveText('Нигүүлсэл\nГурвал', { useInnerText: true });
    const place = await liveStatus(op).textContent();
    await openSong(op, 'Holy, Holy, Holy');
    await op.getByTestId('section-translation').first().fill('Ариун\nӨглөө\nӨршөөнгүй\nГурвал');
    await saveSong(op);
    await op.getByTestId('live-update').click();
    await expect(second(out)).toHaveText('Өршөөнгүй\nГурвал', { useInnerText: true });
    expect(await liveStatus(op).textContent()).toBe(place);
  });

  test('M3 a reading across chapters: typed, taken with shift-click, in a service, opened again from the history; too long is refused', async ({ Graceland }) => {
    const { op } = Graceland;
    await openBible(op);
    await lookUp(op, 'John 3:36-4:3');
    await expect(heading(op)).toHaveText('John 3:36–4:3');
    for (const [c, n, on] of [[3, 35, false], [3, 36, true], [4, 1, true], [4, 3, true], [4, 4, false]] as const) await expect(verse(op, c, n)).toHaveAttribute('aria-pressed', String(on));
    await op.getByTestId('bible-present').click();
    const out = await Graceland.audience();
    const said = await readAll(op, out);
    const all = said.join('\n');
    expect(all).toMatch(/believes? (on|in)|believeth/);
    expect(all).toContain('4:1 ');
    expect(all).toMatch(/Galilee/);
    expect(said[0]).toContain('John 3:36');

    await test.step('click the first verse, open the next chapter, shift-click the last', async () => {
      await goTo(op, 'bible');
      await lookUp(op, 'John 3');
      await verse(op, 3, 35).click();
      await op.getByTestId('bible-chapter').filter({ hasText: /^4$/ }).click();
      await expect(op.getByTestId('bible-extend-hint')).toContainText('John 3:35');
      await verse(op, 4, 2).click({ modifiers: ['Shift'] });
      await expect(heading(op)).toHaveText('John 3:35–4:2');
    });
    await test.step('from the history', async () => {
      await op.getByTestId('bible-tab-saved').click();
      await op.getByRole('button', { name: /^John 3:36–4:3/ }).click();
      await expect(heading(op)).toHaveText('John 3:36–4:3');
      await expect(verse(op, 4, 3)).toHaveAttribute('aria-pressed', 'true');
    });
    await test.step('more than 200 verses is refused in words, by typing and by shift-click', async () => {
      await lookUp(op, 'John 1:1-6:71');
      await expect(op.getByRole('alert').filter({ hasText: 'at most 200 verses' })).toBeVisible();
      await expect(op.getByTestId('bible-present')).toBeDisabled();
      await lookUp(op, 'John 1:1');
      await op.getByTestId('bible-chapter').filter({ hasText: /^8$/ }).click();
      await verse(op, 8, 1).click({ modifiers: ['Shift'] });
      await expect(op.getByRole('alert').filter({ hasText: 'at most 200 verses' })).toBeVisible();
    });
    await test.step('in a service, still there after a restart', async () => {
      await planService(op, 'Reading', 'An empty service');
      await addReading(op, 'John 3:36-4:3');
      await expect(op.getByTestId('service-item')).toContainText('John 3:36–4:3');
      await saved(op);
      await Graceland.restart();
      const again = Graceland.op;
      await goTo(again, 'services');
      await again.getByTestId('service-row').filter({ hasText: 'Reading' }).click();
      await again.getByTestId('service-start').click();
      await again.getByTestId('live-go').click();
      const screen = await Graceland.audience();
      await screen.shows('John 3:36');
      expect(await readAll(again, screen)).toEqual(said);
    });
  });
});
