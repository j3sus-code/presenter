import type { Page } from '@playwright/test';
import { expect, test } from './support/app';
import { addSong, endLive, goTo, liveStatus, openSong, openTool, planService, press, saved, startCountdown, tap, thumbs, useLanguage, type PageName } from './support/ui';

/** Latin words the interface may show in Mongolian: names, formats, key names and what the operator typed. */
const NAMES = /(Holy, Holy, Holy|Amazing Grace|It Is Well with My Soul)|\b(Graceland|English|KJV|WEB|CCLI|King James( Version)?|World English Bible|Public [Dd]omain|Ctrl|Shift|Alt|Esc|Enter|Space|Page (Up|Down)|PDF|PowerPoint|LibreOffice|Wi-Fi|OBS|Google Drive|OneDrive|Dropbox|OpenLyrics|OpenLP|OpenSong|OSIS|Zefania|XML|JSON|MP3|MP4|WebM|FFmpeg|HDMI|TV|USB|Extend|John|bpm|alt\+T|Private networks|Windows|Mac|Cmd)\b/g;

/** Everything the page says or would read out that still holds an English word. */
const leftInEnglish = (op: Page) => op.evaluate((names) => {
  const known = new RegExp(names, 'g');
  const found = new Set<string>();
  const check = (text: string | null) => { if (text && /[A-Za-z]{3,}/.test(text.replace(known, ''))) found.add(text.trim()); };
  // Slides, songs, passages, themes' fonts and paths are content, not interface.
  const content = '[data-stage], [data-testid=song-row], [data-testid=bible-verse], [data-testid=bible-book], [data-testid=bible-copyright], [data-testid=song-section] textarea, script, style, option, dd';
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest(content)) continue;
    for (const name of ['aria-label', 'title', 'placeholder']) check(el.getAttribute(name));
    for (const node of el.childNodes) if (node.nodeType === Node.TEXT_NODE) check(node.textContent);
  }
  return [...found];
}, NAMES.source);

test.describe('J. Mongolian', () => {
  test('J1 switching the language keeps an unsaved song, turns every page Mongolian and is remembered', async ({ Graceland }) => {
    let { op } = Graceland;
    await openSong(op, 'Amazing Grace');
    await op.getByLabel('Lyrics of Verse 1').fill('Half finished line');
    await useLanguage(op, 'mn');
    await expect(op.getByTestId('page-songs')).toBeVisible();
    await expect(op.getByLabel('Үг: 1-р бадаг')).toHaveValue('Half finished line');
    await expect(op.getByTestId('song-save')).toHaveText('Хадгалах');
    await expect(op.getByTestId('song-save')).toBeEnabled();
    await op.getByTestId('song-save').click();
    await expect(op.getByTestId('song-save')).toHaveText('Хадгалсан');

    await test.step('the live bar and the strip above it', async () => {
      await expect(liveStatus(op)).toContainText('Гараагүй');
      for (const [id, text] of [['live-prev', 'Өмнөх'], ['live-next', 'Дараах'], ['live-black', 'Хар'], ['live-clear', 'Арилгах'], ['live-logo', 'Лого'], ['live-restore', 'Сэргээх'], ['live-end', 'Дуусгах'], ['tool-message', 'Мэдэгдэл'], ['tool-countdown', 'Тоолуур'], ['tool-sermon', 'Номлолын цаг'], ['music-choose', 'Дэвсгэр хөгжим']] as const) await expect(op.getByTestId(id), id).toHaveText(text);
    });

    await Graceland.restart();
    op = Graceland.op;
    await expect(op.locator('html')).toHaveAttribute('lang', 'mn');
    await expect(liveStatus(op)).toContainText('Гараагүй');
    await test.step('no page or panel has English left in it', async () => {
      const left: Record<string, string[]> = {};
      // A monitor is called what its maker called it.
      const monitors = await op.evaluate(async () => (await window.Graceland.live.displays()).map((d) => d.label));
      const look = async (where: string) => { const found = (await leftInEnglish(op)).filter((x) => !monitors.some((m) => m.includes(x) || x.includes(m))); if (found.length) left[where] = found; };
      for (const page of ['home', 'presentations', 'songs', 'bible', 'media', 'templates', 'announcements'] as PageName[]) { await goTo(op, page); await expect(op.locator('main h1, main h2').first()).toBeVisible(); await look(page); }
      await openSong(op, 'Amazing Grace');
      await look('song editor');
      await goTo(op, 'settings');
      for (const part of ['general', 'output', 'live', 'defaults', 'shortcuts', 'network', 'sharing', 'backup', 'about']) { await op.getByTestId(`settings-${part}`).click(); await look(`settings ${part}`); }
      for (const name of ['message', 'countdown', 'sermon'] as const) { await openTool(op, name); await look(`panel ${name}`); await op.keyboard.press('Escape'); await expect(op.getByTestId(`panel-${name}`)).toHaveCount(0); }
      expect(left).toEqual({});
    });
  });

  test('J4 the plan of a service made in English has no English left in it, for the ear as well', async ({ Graceland }) => {
    const { op } = Graceland;
    await useLanguage(op, 'mn');
    await planService(op, 'Өглөөний цуглаан', 'Ням гаргийн цуглаан');
    await addSong(op, 'Holy, Holy, Holy');
    await saved(op);
    await expect(op.getByTestId('service-item').first()).toContainText('Нээлт');
    expect(await leftInEnglish(op)).toEqual([]);
  });

  test('J2 a service made in English runs in Mongolian: titles, section names and the countdown reach the audience in Mongolian; headings in both languages are understood', async ({ Graceland }) => {
    const { op } = Graceland;
    await planService(op, 'Morning', 'Sunday service');
    await useLanguage(op, 'mn');
    await goTo(op, 'settings');
    await op.getByTestId('settings-defaults').click();
    await op.getByRole('switch', { name: 'Хэсгийн нэрийг харуулах' }).click();

    await test.step('paste lyrics with English and Mongolian headings', async () => {
      await goTo(op, 'songs');
      await op.getByTestId('song-new').click();
      await op.getByTestId('song-title').fill('Өршөөл');
      await op.getByTestId('song-paste').click();
      await op.getByTestId('paste-text').fill('Verse 1\nНэгдүгээр мөр\n\n[Chorus]\nДахилтын мөр\n\n2-р бадаг\nХоёрдугаар мөр\n\nДахилт\nСүүлчийн мөр');
      await op.getByTestId('paste-use').click();
      await expect(op.getByTestId('song-section').getByLabel('Хэсгийн нэр')).toHaveCount(4);
      expect(await op.getByTestId('song-section').getByLabel('Хэсгийн нэр').evaluateAll((all) => all.map((x) => (x as HTMLInputElement).value))).toEqual(['1-р бадаг', 'Дахилт', '2-р бадаг', 'Дахилт']);
      await op.getByTestId('song-save').click();
      await expect(op.getByTestId('song-save')).toHaveText('Хадгалсан');
    });
    await goTo(op, 'services');
    await op.getByTestId('service-row').filter({ hasText: 'Morning' }).click();
    await addSong(op, 'Amazing Grace');
    await addSong(op, 'Өршөөл');
    await saved(op);

    await startCountdown(op, { length: '5:00' });
    const out = await Graceland.audience();
    await expect(out.countdown).toContainText('Цуглаан эхлэх хүртэл');

    await op.getByTestId('service-start').click();
    await expect(thumbs(op).first()).toBeVisible();
    await op.getByTestId('live-go').click();
    await out.shows('Нээлт');
    await expect(out.countdown).toHaveCount(0);
    await expect(liveStatus(op)).toContainText('Слайд 1 / ');
    const said: string[] = [];
    for (let i = 0, n = await thumbs(op).count(); i < n; i++) {
      await expect(liveStatus(op)).toContainText(`Слайд ${i + 1} / ${n}`);
      said.push(((await out.slide.textContent()) ?? '').trim());
      if (i < n - 1) await press(op, 'PageDown');
    }
    const all = said.join('\n');
    for (const word of ['Мэндчилгээ', 'Нээлтийн залбирал', 'Номлол', 'Төгсгөлийн залбирал', 'Ерөөл', '1-р бадаг', 'Нэгдүгээр мөр', 'Дахилт']) expect(all).toContain(word);
    expect(all).not.toMatch(/Verse|Chorus|Welcome|Opening|Sermon|Benediction/);

    await tap(op, 'prev');
    await op.keyboard.press('b');
    await expect(out.root).toHaveAttribute('data-screen', 'black');
    await expect(liveStatus(op)).toContainText('Хар дэлгэц');
    await op.keyboard.press('r');
    await expect(out.root).toHaveAttribute('data-screen', 'slides');
    await endLive(op);
    await expect(out.root).toHaveAttribute('data-live', 'false');
  });

  test.describe('on a Mongolian computer', () => {
    // What such a computer answers. app.getLocale() stays "en-US" there: Chromium has no Mongolian, as "electron --lang=mn" shows.
    test.use({ launch: { runFirst: `const { app } = require('electron'); app.getPreferredSystemLanguages = () => ['mn-MN', 'en-US']; app.getSystemLocale = () => 'mn-MN';` } });
    // Set before the fixture starts the app: a packaged app takes no code to run first.
    test.skip(!!process.env.GRACELAND_EXE, 'The answers of a Mongolian computer can only be put into the unpacked app.');
    test('J3 the very first start is in Mongolian, seeded plan included', async ({ Graceland }) => {
      const { op } = Graceland;
      await expect(op.locator('html')).toHaveAttribute('lang', 'mn');
      await planService(op, 'Анхны', 'Ням гаргийн цуглаан');
      await expect(op.getByTestId('service-item').first()).toContainText('Нээлт');
      await useLanguage(op, 'en');
      await expect(liveStatus(op)).toContainText('Off air');
    });
  });
});
