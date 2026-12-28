import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/app';
import { png, text } from './support/media';
import { confirmDialog, endLive, goTo, moreActions, newPresentation, newSong, openPresentation, openSong, presentSong, retype, saved, saveSong, subMenu, thumbs, toast } from './support/ui';

const row = (op: Page, title: string) => op.getByTestId('song-row').filter({ hasText: title });
async function openBackups(op: Page) { await goTo(op, 'settings'); await op.getByTestId('settings-backup').click(); }

test.describe('H. Data', () => {
  test('H1 back up, change and delete things, restore: everything is as it was, media included', async ({ chancel }) => {
    const { op } = chancel;
    await chancel.chooseFiles([png(chancel.files, 'banner.png')]);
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
    await op.getByTestId('media-card').getByRole('button', { name: 'banner, image' }).click();
    await op.getByTestId('media-delete').click();
    await op.getByTestId('confirm-ok').click();
    await expect(op.getByTestId('media-card')).toHaveCount(0);

    await openBackups(op);
    await op.getByTestId('backup-row').getByRole('button', { name: 'Restore…' }).click();
    await expect(confirmDialog(op)).toContainText('Everything in Chancel now is replaced');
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
    await op.getByTestId('media-card').getByRole('button', { name: 'banner, image' }).dblclick();
    await expect.poll(() => op.getByTestId('media-preview').locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
    await op.keyboard.press('Escape');
    await openBackups(op);
    await expect(op.getByTestId('backup-row')).toHaveCount(2);
    await expect(op.getByText('Made automatically before a restore')).toBeVisible();
  });

  test('H2 damaged and foreign backup files are refused, also while live, and nothing is lost', async ({ chancel }) => {
    const { op } = chancel;
    await newSong(op, 'Precious', 'Do not lose me');
    await openBackups(op);
    await op.getByTestId('backup-create').click();
    await expect(op.getByTestId('backup-row')).toHaveCount(1);
    const folder = join(chancel.dataDir, 'backups');
    const good = readFileSync(join(folder, readdirSync(folder)[0]!));
    // Flip bytes in the middle, where the library is.
    const scrambled = Buffer.from(good);
    for (let i = 0; i < 4000; i++) { const at = Math.floor(good.length / 2) + i; scrambled[at] = scrambled[at]! ^ 0xff; }
    const bad = [text(chancel.files, 'cut.chancel-backup', good.subarray(0, Math.floor(good.length / 2))), text(chancel.files, 'scrambled.chancel-backup', scrambled), text(chancel.files, 'foreign.chancel-backup', 'not a backup at all')];
    for (const file of bad) {
      await chancel.chooseFiles([file]);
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
    await (await chancel.audience()).shows('Do not lose me');
    await endLive(op);
    await openSong(op, 'Precious');
    await expect(op.getByLabel('Lyrics of Verse 1')).toHaveValue('Do not lose me');
  });

  test('H3 export and import through the menus: a presentation with its picture, a theme, a song', async ({ chancel }) => {
    const { op } = chancel;
    const at = (name: string) => join(chancel.files, name);
    const written = (name: string) => expect.poll(() => { try { return statSync(at(name)).size; } catch { return 0; } }).toBeGreaterThan(100);
    await test.step('presentation', async () => {
      await newPresentation(op, 'Travelling talk');
      await retype(op, 'Travelling talk', 'Сайн уу, дэлхий');
      await op.getByTestId('insert-image').click();
      await chancel.chooseFiles([png(chancel.files, 'map.png', 'green')]);
      await op.getByRole('button', { name: 'Import files…' }).click();
      await op.getByTestId('media-pick').click();
      await saved(op);
      await chancel.chooseSaveTarget(at('talk.chancel'));
      await subMenu(op, 'file', 'Export', 'exportPresentation');
      await written('talk.chancel');
      await goTo(op, 'presentations');
      await moreActions(op, 'Travelling talk', 'Delete…');
      await op.getByTestId('confirm-ok').click();
      await expect(op.getByTestId('presentation-card')).toHaveCount(0);
      await goTo(op, 'media');
      await op.getByTestId('media-card').getByRole('button', { name: 'map, image' }).click();
      await op.getByTestId('media-delete').click();
      await op.getByTestId('confirm-ok').click();
      await expect(op.getByTestId('media-card')).toHaveCount(0);
      await chancel.chooseFiles([at('talk.chancel')]);
      await subMenu(op, 'file', 'Import', 'importPresentation');
      await expect(op.getByLabel('Presentation name')).toHaveValue('Travelling talk');
      await expect(thumbs(op)).toHaveCount(1);
      await op.getByTestId('live-go').click();
      const out = await chancel.audience();
      await out.shows('Сайн уу, дэлхий');
      await expect.poll(() => out.slide.locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
      await endLive(op);
    });
    await test.step('song', async () => {
      await newSong(op, 'Магтаал', 'Өдөр бүр\nҮүрд');
      await chancel.chooseSaveTarget(at('song.chancel'));
      await subMenu(op, 'file', 'Export', 'exportSong');
      await written('song.chancel');
      await moreActions(op, 'Магтаал', 'Delete song…');
      await op.getByTestId('confirm-ok').click();
      await expect(row(op, 'Магтаал')).toHaveCount(0);
      await chancel.chooseFiles([at('song.chancel')]);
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
      await chancel.chooseSaveTarget(at('theme.chancel'));
      await subMenu(op, 'file', 'Export', 'exportTheme');
      await written('theme.chancel');
      await op.getByRole('button', { name: 'Templates', exact: true }).and(op.locator('main button')).click();
      await moreActions(op, 'House style', 'Delete…');
      await op.getByTestId('confirm-ok').click();
      const card = op.getByTestId('theme-card').filter({ hasText: 'House style' });
      await expect(card).toHaveCount(0);
      await chancel.chooseFiles([at('theme.chancel')]);
      await op.getByRole('button', { name: 'Import', exact: true }).click();
      await expect(card).toHaveCount(1);
    });
    await test.step('a file that is not a Chancel file is refused in words', async () => {
      await chancel.chooseFiles([text(chancel.files, 'fake.chancel', 'nothing')]);
      await op.getByRole('button', { name: 'Import', exact: true }).click();
      await expect(op.locator('[data-sonner-toast][data-type="error"]')).toBeVisible();
      await openPresentation(op, 'Travelling talk');
    });
  });
});
