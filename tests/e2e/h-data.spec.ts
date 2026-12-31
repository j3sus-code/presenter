import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Page } from '@playwright/test';
import { MIGRATIONS } from '../../src/main/core/migrations';
import { expect, test } from './support/app';
import { png, sha256, text } from './support/media';
import { itemsIn, joinShare, readSong, statusOf } from './support/sharing';
import { confirmDialog, endLive, goTo, moreActions, newPresentation, newSong, openPresentation, openSong, presentSong, retype, saved, saveSong, subMenu, tap, thumbs, toast } from './support/ui';

const row = (op: Page, title: string) => op.getByTestId('song-row').filter({ hasText: title });
/** A library exactly as 0.1 wrote it: its schema, and rows without anything 0.2 added. */
function libraryOf01(dataDir: string): void {
  const now = '2026-12-20T08:00:00.000Z';
  const db = new DatabaseSync(join(dataDir, 'graceland.db'));
  db.exec(`${MIGRATIONS[0]} PRAGMA user_version = 1;`);
  const add = (table: string, row: Record<string, string | number | null>) => { db.prepare(`INSERT INTO ${table} (${Object.keys(row).join()}) VALUES (${Object.keys(row).map(() => '?').join()})`).run(...Object.values(row)); };
  add('songs', { id: 's1', title: 'Хуучин дуу', author: 'A', copyright: '', ccli: '', key: 'G', tempo: null, category: 'Hymn', favorite: 1, theme_id: null, search_title: 'хуучин дуу', search: 'хуучин дуу нэг мөр', created_at: now, updated_at: now });
  add('song_sections', { song_id: 's1', id: 'v1', position: 0, kind: 'verse', label: 'Verse 1', text: 'Нэг мөр\nХоёр мөр' });
  add('song_sections', { song_id: 's1', id: 'c1', position: 1, kind: 'chorus', label: 'Chorus', text: 'Дахилтын мөр' });
  add('song_arrangements', { song_id: 's1', id: 'a1', position: 0, name: 'Twice', section_ids: '["c1","v1","c1"]' });
  add('bible_translations', { id: 'tr', code: 'OLD', name: 'Imported Bible', language: 'en', copyright: '', bundled: 0, complete: 1, verse_count: 3 });
  add('bible_books', { translation_id: 'tr', number: 43, name: 'John' });
  add('bible_chapters', { translation_id: 'tr', book: 43, chapter: 1, verse_count: 3 });
  for (const n of [1, 2, 3]) add('bible_verses', { translation_id: 'tr', book: 43, chapter: 1, verse: n, text: `Old verse ${n}` });
  add('bible_passages', { id: 'p1', translation_id: 'tr', book: 43, chapter: 1, verses: '[1,2]', favorite: 1, in_history: 1, used_at: now });
  add('announcements', { id: 'n1', title: 'Old notice', body: 'Still here', category: 'event', image_media_id: null, theme_id: null, display_sec: 10, starts_at: null, expires_at: null, is_template: 0, created_at: now, updated_at: now });
  add('services', { id: 'plan', name: 'Last Sunday', date: '2026-12-20T10:00', is_template: 0, notes: 'Keep', created_at: now, updated_at: now });
  const items = [
    { type: 'segment', id: 'i1', title: 'Welcome', segment: 'welcome', durationSec: 300, notes: 'Old cue', showTitle: true },
    { type: 'song', id: 'i2', title: 'Хуучин дуу', segment: 'worship', durationSec: 240, notes: '', songId: 's1', arrangementId: 'a1' },
    { type: 'bible', id: 'i3', title: 'John 1:1-2', segment: 'scripture', durationSec: 60, notes: '', passage: { translationId: 'tr', book: 43, chapter: 1, verses: [1, 2] } },
  ];
  items.forEach((i, position) => add('service_items', { service_id: 'plan', id: i.id, position, type: i.type, ref_id: i.songId ?? null, data: JSON.stringify(i) }));
  mkdirSync(join(dataDir, 'media'), { recursive: true });
  const picture = png(join(dataDir, 'media'), 'old-picture.png');
  add('media_assets', { id: 'm1', name: 'Old picture', type: 'image', category: 'general', original_name: 'old.png', file_name: 'old-picture.png', thumb_name: null, mime: 'image/png', size: statSync(picture).size, width: 320, height: 180, duration_sec: null, favorite: 0, converted: 0, source_sha: sha256(picture), file_sha: sha256(picture), search: 'old picture', created_at: now });
  // Whole objects as 0.1 stored them, without the options that came later.
  add('settings', { key: 'churchName', value: '"Our church"' });
  add('settings', { key: 'lyrics', value: JSON.stringify({ linesPerSlide: 1, fontSize: null, align: null, vAlign: null, background: null, showLabels: false, showCopyright: false }) });
  add('settings', { key: 'bible', value: JSON.stringify({ versesPerSlide: 1, maxChars: 260, showVerseNumbers: true, showReference: true, translationId: 'tr' }) });
  db.close();
}

/** A library exactly as 0.2 wrote it: the second language in songs, readings into a later chapter, music and a second translation in the plan. */
function libraryOf02(dataDir: string): void {
  libraryOf01(dataDir);
  const db = new DatabaseSync(join(dataDir, 'graceland.db'));
  db.exec(`${MIGRATIONS[1]} PRAGMA user_version = 2;`);
  db.prepare("UPDATE song_sections SET translation = 'One line\nTwo lines' WHERE id = 'v1'").run();
  db.prepare("INSERT INTO bible_chapters (translation_id, book, chapter, verse_count) VALUES ('tr', 43, 2, 1)").run();
  db.prepare("INSERT INTO bible_verses (translation_id, book, chapter, verse, text) VALUES ('tr', 43, 2, 1, 'Next chapter')").run();
  db.prepare("INSERT INTO bible_passages (id, translation_id, book, chapter, verses, until, favorite, in_history, used_at) VALUES ('p2', 'tr', 43, 1, '[3]', '2:1', 1, 1, '2026-12-21T08:00:00.000Z')").run();
  const change = (id: string, patch: object) => { const old = db.prepare('SELECT data FROM service_items WHERE id = ?').get(id) as { data: string }; db.prepare('UPDATE service_items SET data = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(old.data) as object, ...patch }), id); };
  change('i1', { music: { action: 'stop' } });
  change('i3', { music: null, passage: { translationId: 'tr', book: 43, chapter: 1, verses: [3], to: { chapter: 2, verse: 1 } }, secondTranslationId: null });
  const set = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  set.run('language', '"mn"');
  set.run('doubleTriggerGuardMs', '200');
  db.close();
}

async function openBackups(op: Page) { await goTo(op, 'settings'); await op.getByTestId('settings-backup').click(); }

test.describe('H. Data', () => {
  test('H1 back up, change and delete things, restore: everything is as it was, media included', async ({ Graceland }) => {
    const { op } = Graceland;
    await Graceland.chooseFiles([png(Graceland.files, 'banner.png')]);
    await goTo(op, 'media');
    await op.getByTestId('media-import').click();
    await expect(op.getByTestId('media-card')).toHaveCount(1);
    await newSong(op, 'Kept song', 'Original words');
    await openBackups(op);
    await op.getByTestId('backup-create').click();
    await expect(op.getByTestId('backup-row')).toHaveCount(1);
    await expect(op.getByTestId('backup-row')).toContainText('Documents and media');

    await openSong(op, 'Kept song');
    await op.getByLabel('Lyrics of Verse 1').fill('Changed words');
    await saveSong(op);
    await openSong(op, 'Amazing Grace');
    await moreActions(op, 'Amazing Grace', 'Delete song…');
    await op.getByTestId('confirm-ok').click();
    await expect(row(op, 'Amazing Grace')).toHaveCount(0);
    await newSong(op, 'Written after the backup', 'New');
    await goTo(op, 'media');
    await op.getByTestId('media-card').getByRole('button', { name: 'banner, Picture' }).click();
    await op.getByTestId('media-delete').click();
    await op.getByTestId('confirm-ok').click();
    await expect(op.getByTestId('media-card')).toHaveCount(0);

    await openBackups(op);
    await op.getByTestId('backup-row').getByRole('button', { name: 'Restore…' }).click();
    await expect(confirmDialog(op)).toContainText('Everything in Graceland now is replaced');
    // The window loads again once the library has been replaced.
    const reloaded = op.waitForEvent('load');
    await op.getByTestId('confirm-ok').click();
    await reloaded;
    await expect(op.getByTestId('page-home')).toBeVisible();
    await goTo(op, 'songs');
    await expect(op.getByTestId('song-row')).toHaveCount(4);
    await expect(row(op, 'Written after the backup')).toHaveCount(0);
    await openSong(op, 'Kept song');
    await expect(op.getByLabel('Lyrics of Verse 1')).toHaveValue('Original words');
    await goTo(op, 'media');
    await expect(op.getByTestId('media-card')).toHaveCount(1);
    await op.getByTestId('media-card').getByRole('button', { name: 'banner, Picture' }).dblclick();
    await expect.poll(() => op.getByTestId('media-preview').locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
    await op.keyboard.press('Escape');
    await openBackups(op);
    await expect(op.getByTestId('backup-row')).toHaveCount(2);
    await expect(op.getByText('Made automatically before a restore')).toBeVisible();
  });

  test('H2 damaged and foreign backup files are refused, also while live, and nothing is lost', async ({ Graceland }) => {
    const { op } = Graceland;
    await newSong(op, 'Precious', 'Do not lose me');
    await openBackups(op);
    await op.getByTestId('backup-create').click();
    await expect(op.getByTestId('backup-row')).toHaveCount(1);
    const folder = join(Graceland.dataDir, 'backups');
    const good = readFileSync(join(folder, readdirSync(folder)[0]!));
    // Flip bytes in the middle, where the library is.
    const scrambled = Buffer.from(good);
    for (let i = 0; i < 4000; i++) { const at = Math.floor(good.length / 2) + i; scrambled[at] = scrambled[at]! ^ 0xff; }
    const bad = [text(Graceland.files, 'cut.graceland-backup', good.subarray(0, Math.floor(good.length / 2))), text(Graceland.files, 'scrambled.graceland-backup', scrambled), text(Graceland.files, 'foreign.graceland-backup', 'not a backup at all')];
    for (const file of bad) {
      await Graceland.chooseFiles([file]);
      await op.getByRole('button', { name: 'Restore from a file…' }).click();
      await op.getByTestId('confirm-ok').click();
      const refusal = toast(op, 'This backup cannot be restored.');
      await expect(refusal, file).toBeVisible({ timeout: 20_000 });
      await op.reload();
      await openBackups(op);
    }
    await expect(op.getByTestId('backup-row')).toHaveCount(1);
    await presentSong(op, 'Precious');
    await openBackups(op);
    await op.getByRole('button', { name: 'Restore from a file…' }).click();
    await expect(confirmDialog(op)).toContainText('End the live session first');
    await op.getByTestId('confirm-ok').click();
    await (await Graceland.audience()).shows('Do not lose me');
    await endLive(op);
    await openSong(op, 'Precious');
    await expect(op.getByLabel('Lyrics of Verse 1')).toHaveValue('Do not lose me');
  });

  test('H3 export and import through the menus: a presentation with its picture, a theme, a song', async ({ Graceland }) => {
    const { op } = Graceland;
    const at = (name: string) => join(Graceland.files, name);
    const written = (name: string) => expect.poll(() => { try { return statSync(at(name)).size; } catch { return 0; } }).toBeGreaterThan(100);
    await test.step('presentation', async () => {
      await newPresentation(op, 'Travelling talk');
      await retype(op, 'Travelling talk', 'Сайн уу, дэлхий');
      await op.getByTestId('insert-image').click();
      await Graceland.chooseFiles([png(Graceland.files, 'map.png', 'green')]);
      await op.getByRole('button', { name: 'Import files…' }).click();
      await op.getByTestId('media-pick').click();
      await saved(op);
      await Graceland.chooseSaveTarget(at('talk.Graceland'));
      await subMenu(op, 'file', 'Export', 'exportPresentation');
      await written('talk.Graceland');
      await goTo(op, 'presentations');
      await moreActions(op, 'Travelling talk', 'Delete…');
      await op.getByTestId('confirm-ok').click();
      await expect(op.getByTestId('presentation-card')).toHaveCount(0);
      await goTo(op, 'media');
      await op.getByTestId('media-card').getByRole('button', { name: 'map, Picture' }).click();
      await op.getByTestId('media-delete').click();
      await op.getByTestId('confirm-ok').click();
      await expect(op.getByTestId('media-card')).toHaveCount(0);
      await Graceland.chooseFiles([at('talk.Graceland')]);
      await subMenu(op, 'file', 'Import', 'importPresentation');
      await expect(op.getByLabel('Presentation name')).toHaveValue('Travelling talk');
      await expect(thumbs(op)).toHaveCount(1);
      await op.getByTestId('live-go').click();
      const out = await Graceland.audience();
      await out.shows('Сайн уу, дэлхий');
      await expect.poll(() => out.slide.locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
      await endLive(op);
    });
    await test.step('song', async () => {
      await newSong(op, 'Магтаал', 'Өдөр бүр\nҮүрд');
      await Graceland.chooseSaveTarget(at('song.Graceland'));
      await subMenu(op, 'file', 'Export', 'exportSong');
      await written('song.Graceland');
      await moreActions(op, 'Магтаал', 'Delete song…');
      await op.getByTestId('confirm-ok').click();
      await expect(row(op, 'Магтаал')).toHaveCount(0);
      await Graceland.chooseFiles([at('song.Graceland')]);
      await subMenu(op, 'file', 'Import', 'importSongs');
      await expect(op.getByTestId('song-title')).toHaveValue('Магтаал');
      await expect(op.getByLabel('Lyrics of Verse 1')).toHaveValue('Өдөр бүр\nҮүрд');
    });
    await test.step('theme', async () => {
      await goTo(op, 'templates');
      await op.getByRole('button', { name: 'Duplicate Vellum to edit' }).click();
      await op.getByLabel('Theme name').fill('House style');
      await op.getByTestId('theme-save').click();
      await expect(op.getByTestId('theme-save')).toHaveText('Saved');
      await Graceland.chooseSaveTarget(at('theme.Graceland'));
      await subMenu(op, 'file', 'Export', 'exportTheme');
      await written('theme.Graceland');
      await op.getByRole('button', { name: 'Templates', exact: true }).and(op.locator('main button')).click();
      await moreActions(op, 'House style', 'Delete…');
      await op.getByTestId('confirm-ok').click();
      const card = op.getByTestId('theme-card').filter({ hasText: 'House style' });
      await expect(card).toHaveCount(0);
      await Graceland.chooseFiles([at('theme.Graceland')]);
      await op.getByRole('button', { name: 'Import', exact: true }).click();
      await expect(card).toHaveCount(1);
    });
    await test.step('a file that is not a Graceland file is refused in words', async () => {
      await Graceland.chooseFiles([text(Graceland.files, 'fake.Graceland', 'nothing')]);
      await op.getByRole('button', { name: 'Import', exact: true }).click();
      await expect(op.locator('[data-sonner-toast][data-type="error"]')).toBeVisible();
      await openPresentation(op, 'Travelling talk');
    });
  });

  test.describe('coming from 0.1', () => {
    test.use({ launch: { prepare: libraryOf01 } });
    test('H7 a library made by 0.1 opens with everything in it, runs its service and takes the new features', async ({ Graceland }) => {
      const { op } = Graceland;
      await expect(op.getByRole('heading', { name: 'Our church' })).toBeVisible();
      // The copy made before the change can still be opened by 0.1.
      const copy = new DatabaseSync(join(Graceland.dataDir, 'graceland.db.v1.bak'), { readOnly: true });
      expect(copy.prepare('PRAGMA user_version').get()).toEqual({ user_version: 1 });
      expect(copy.prepare('SELECT text FROM song_sections ORDER BY position').all()).toEqual([{ text: 'Нэг мөр\nХоёр мөр' }, { text: 'Дахилтын мөр' }]);
      expect(copy.prepare('SELECT * FROM song_sections LIMIT 1').get()).not.toHaveProperty('translation');
      copy.close();

      await openSong(op, 'Хуучин дуу');
      await expect(op.getByTestId('song-row')).toHaveCount(1);
      await expect(op.getByLabel('Lyrics of Verse 1')).toHaveValue('Нэг мөр\nХоёр мөр');
      await expect(op.getByTestId('section-translation')).toHaveCount(0);
      await goTo(op, 'media');
      await op.getByTestId('media-card').getByRole('button', { name: /^Old picture,/ }).dblclick();
      await expect.poll(() => op.getByTestId('media-preview').locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
      await op.keyboard.press('Escape');
      await goTo(op, 'announcements');
      await expect(op.locator('main')).toContainText('Old notice');
      await goTo(op, 'bible');
      await expect(op.getByTestId('bible-translation').locator('option')).toHaveCount(3, { timeout: 40_000 });
      await op.getByTestId('bible-tab-saved').click();
      await op.getByRole('button', { name: /^John 1:1-2|^John 1:1–2/ }).first().click();
      await expect(op.getByTestId('bible-heading')).toHaveText(/John 1:1[-–]2/);
      await expect(op.getByRole('button', { name: /from favourites/ }).first()).toBeVisible();

      await goTo(op, 'services');
      await op.getByTestId('service-row').filter({ hasText: 'Last Sunday' }).click();
      await expect(op.getByTestId('service-item')).toHaveCount(3);
      await expect(op.getByTestId('item-music-sign')).toHaveCount(0);
      await op.getByTestId('service-start').click();
      await expect(op.getByTestId('slide-grid').getByText('Old cue')).toBeVisible();
      await expect(thumbs(op)).toHaveCount(7);
      await op.getByTestId('live-go').click();
      const out = await Graceland.audience();
      for (const text of ['Welcome', 'Дахилтын мөр', 'Нэг мөр', 'Хоёр мөр', 'Дахилтын мөр', 'Old verse 1', 'Old verse 2']) {
        await out.shows(text);
        if (text !== 'Old verse 2') await tap(op, 'next');
      }
      await test.step('a second language can be added to the old song', async () => {
        await openSong(op, 'Хуучин дуу');
        await op.getByTestId('song-second').click();
        await op.getByTestId('section-translation').first().fill('One line\nTwo lines');
        await saveSong(op);
        await op.getByTestId('song-present').click();
        await out.shows('One line');
      });
      await test.step('the next start changes nothing more', async () => {
        await Graceland.restart();
        await openSong(Graceland.op, 'Хуучин дуу');
        await expect(Graceland.op.getByTestId('section-translation').first()).toHaveValue('One line\nTwo lines');
      });
    });
  });

  test.describe('coming from 0.2', () => {
    test.use({ launch: { prepare: libraryOf02 } });
    test('H8 a library made by 0.2 opens in its language with everything in it; phones and sharing are off until asked for; it can be shared at once', async ({ Graceland }) => {
      const { op } = Graceland;
      await expect(op.locator('html')).toHaveAttribute('lang', 'mn');
      await expect(op.getByRole('heading', { name: 'Our church' })).toBeVisible();
      const copy = new DatabaseSync(join(Graceland.dataDir, 'graceland.db.v2.bak'), { readOnly: true });
      expect(copy.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2 });
      expect(copy.prepare("SELECT translation FROM song_sections WHERE id = 'v1'").get()).toEqual({ translation: 'One line\nTwo lines' });
      copy.close();
      const now = await op.evaluate(async () => {
        const c = window.Graceland;
        const settings = await c.settings.get();
        return { network: settings.network, guard: settings.doubleTriggerGuardMs, running: (await c.network.status()).running, sharing: (await c.sharing.status()).state, saved: (await c.bible.saved()).filter((p) => p.favorite).length };
      });
      expect(now).toMatchObject({ network: { enabled: false }, guard: 200, running: false, sharing: 'off', saved: 2 });
      await openSong(op, 'Хуучин дуу');
      await expect(op.getByTestId('section-translation').first()).toHaveValue('One line\nTwo lines');
      await goTo(op, 'services');
      await op.getByTestId('service-row').filter({ hasText: 'Last Sunday' }).click();
      await expect(op.getByTestId('service-item')).toHaveCount(3);
      await op.getByTestId('service-start').click();
      await op.getByTestId('live-go').click();
      const out = await Graceland.audience();
      const said: string[] = [];
      const count = await thumbs(op).count();
      for (let i = 0; i < count; i++) {
        await expect.poll(() => op.evaluate(() => window.Graceland.live.state().then((s) => s.index))).toBe(i);
        said.push((await out.slide.textContent()) ?? '');
        if (i < count - 1) { await op.waitForTimeout(100); await tap(op, 'next'); }
      }
      const all = said.join(' ');
      // The section's stock name is shown in the language of the app.
      for (const words of ['Мэндчилгээ', 'Дахилтын мөр', 'Нэг мөр', 'One line', 'Old verse 3', 'Next chapter']) expect(all).toContain(words);
      await endLive(op);
      await test.step('shared straight away: the old documents go into the folder unharmed', async () => {
        const drive = join(Graceland.files, 'drive');
        mkdirSync(drive);
        await joinShare(Graceland, drive, 'Church');
        expect((['songs', 'services', 'announcements', 'media'] as const).map((a) => itemsIn(drive, a).length)).toEqual([1, 1, 1, 1]);
        // That nothing is left waiting is Q10's question (BUG-207).
        expect(await statusOf(op)).toMatchObject({ problems: [], conflicts: [] });
        expect(readSong(drive, 's1').data.sections[0]).toMatchObject({ text: 'Нэг мөр\nХоёр мөр', translation: 'One line\nTwo lines' });
      });
    });
  });
});
