/** Two church computers and one folder, with the real app on both sides. What anybody wrote must still be somewhere at the end. */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Service } from '../../src/shared/model';
import { announcement, imageElement, itemBase, service, slide, textElement } from '../fixtures';
import { Chancel, expect, test as base } from './support/app';
import { png } from './support/media';
import { changedElsewhere, countSongs, editElsewhere, itemsIn, joinShare, ownSong, readSong, removeSongs, reword, saveSongs, SHARE, statusOf, synced, wordsIn } from './support/sharing';
import { confirmDialog, goTo, openBible, openSong, press, saveSong, toast } from './support/ui';

/** Neither computer is started yet. */
const test = base.extend<{ office: Chancel; hall: Chancel; drive: string }>({
  office: async ({ launch }, use) => { const c = new Chancel(launch); try { await use(c); } finally { await c.dispose(); } },
  hall: async ({ launch }, use) => { const c = new Chancel(launch); try { await use(c); } finally { await c.dispose(); } },
  // eslint-disable-next-line no-empty-pattern
  drive: async ({}, use) => { const dir = mkdtempSync(join(tmpdir(), 'chancel-drive-')); try { await use(dir); } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } },
});
const away = (drive: string) => { renameSync(join(drive, SHARE), join(drive, 'unplugged')); return () => renameSync(join(drive, 'unplugged'), join(drive, SHARE)); };
const many = (n: number) => Array.from({ length: n }, (_, i) => ownSong(`Song ${String(i + 1).padStart(3, '0')}`, `Words of song ${i + 1}`));

test.describe('Q. Shared library', () => {
  test('Q1 a planned service with a song, a picture and an announcement arrives complete on a computer that joins, and runs there', async ({ office, hall, drive }) => {
    await office.start();
    await office.chooseFiles([png(office.files, 'banner.png')]);
    const song = ownSong('Магтан дуу', 'Эзэнийг магтъя');
    const notice = announcement({ title: 'Lunch after church', body: 'Everyone is welcome' });
    await office.op.evaluate(async ({ s, n, talk, plan }) => {
      const { chancel: c } = window;
      const picture = (await c.media.import())!.imported[0]!.id;
      await c.songs.save(s);
      await c.announcements.save({ ...n, imageMediaId: picture });
      const made = await c.presentations.create({ name: 'Picture talk', kind: 'general', themeId: null });
      await c.presentations.save({ ...made, slides: [{ ...talk, elements: talk.elements.map((e) => (e.type === 'image' ? { ...e, mediaId: picture } : e)) }] });
      await c.services.save({ ...plan, items: plan.items.map((i) => (i.type === 'presentation' ? { ...i, presentationId: made.id } : i)) });
    }, {
      s: song, n: notice, talk: slide('pic', { elements: [imageElement('later'), textElement('Look at this')] }),
      plan: service([
        { type: 'song', ...itemBase('Магтан дуу'), songId: song.id, arrangementId: null },
        { type: 'presentation', ...itemBase('Picture talk', 'sermon'), presentationId: 'later' },
        { type: 'announcement', ...itemBase('Lunch', 'announcements'), announcementId: notice.id },
      ], { name: 'Next Sunday', date: '2027-01-03T10:00' }),
    });
    await test.step('the first computer starts the library through the settings', async () => {
      const { op } = office;
      await goTo(op, 'settings');
      await op.getByTestId('settings-sharing').click();
      await office.chooseFiles([drive]);
      await op.getByTestId('sharing-choose').click();
      await expect(op.getByTestId('sharing-offer')).toContainText('Start a new shared library here');
      expect(readdirSync(drive), 'only looked at so far').toEqual([]);
      await op.getByTestId('sharing-join').click();
      await expect(op.getByTestId('sharing-status')).toContainText('Up to date', { timeout: 20_000 });
    });
    await office.quit();
    expect(office.problems).toEqual([]);

    await hall.start();
    const { op } = hall;
    await goTo(op, 'settings');
    await op.getByTestId('settings-sharing').click();
    await hall.chooseFiles([drive]);
    await op.getByTestId('sharing-choose').click();
    for (const words of ['A shared library was found', '1 song', '1 presentation', '1 service', '1 announcement', '1 media file']) await expect(op.getByTestId('sharing-offer')).toContainText(words);
    await op.getByTestId('sharing-join').click();
    await expect(op.getByTestId('sharing-status')).toContainText('Up to date', { timeout: 20_000 });
    expect(await statusOf(op)).toMatchObject({ problems: [], conflicts: [], waiting: 0 });

    // The folder is not needed any more once it has arrived.
    const back = away(drive);
    await goTo(op, 'services');
    await op.getByTestId('service-row').filter({ hasText: 'Next Sunday' }).click();
    await expect(op.getByTestId('service-item')).toHaveCount(3);
    await op.getByTestId('service-start').click();
    await op.getByTestId('live-go').click();
    const out = await hall.audience();
    const pictured = () => expect.poll(() => out.slide.locator('img').first().evaluate((i) => (i as HTMLImageElement).naturalWidth).catch(() => 0)).toBe(320);
    await out.shows('Эзэнийг магтъя');
    await press(op, 'PageDown');
    await out.shows('Look at this');
    await pictured();
    await press(op, 'PageDown');
    await out.shows('Everyone is welcome');
    back();
    expect(hall.problems).toEqual([]);
  });

  test('Q2 both computers change things without knowing of each other: every version is kept, and the operator is told', async ({ office, hall, drive }) => {
    const [both, deletedThere, deletedHere] = [ownSong('Both', 'first'), ownSong('Deleted in the hall', 'first'), ownSong('Deleted in the office', 'first')];
    await office.start();
    await saveSongs(office.op, [both, deletedThere, deletedHere]);
    await joinShare(office, drive, 'Office');
    await office.quit();
    await hall.start();
    await joinShare(hall, drive, 'Hall');
    expect(await wordsIn(hall.op)).toEqual({ Both: 'first', 'Deleted in the hall': 'first', 'Deleted in the office': 'first' });

    const back = away(drive);
    await reword(hall.op, both.id, 'by the hall');
    await removeSongs(hall.op, [deletedThere.id]);
    await reword(hall.op, deletedHere.id, 'still sung in the hall');
    await hall.op.evaluate(() => window.chancel.sharing.syncNow().then(() => undefined));
    await expect(hall.op.getByTestId('sharing-foot')).toContainText('Folder not reachable');
    await hall.quit();
    back();

    // The office opens before the hall is back.
    await office.start();
    await reword(office.op, both.id, 'by the office');
    await reword(office.op, deletedThere.id, 'still sung in the office');
    await removeSongs(office.op, [deletedHere.id]);
    await synced(office.op);
    expect(readSong(drive, deletedHere.id).deleted).toBe(true);
    await office.quit();

    const all = { Both: 'by the office', 'Both (from Hall)': 'by the hall', 'Deleted in the hall': 'still sung in the office', 'Deleted in the office': 'still sung in the hall' };
    await hall.start();
    await synced(hall.op);
    expect(await wordsIn(hall.op)).toEqual(all);
    await test.step('told once, with a way to both versions', async () => {
      const { op } = hall;
      await expect(op.getByTestId('sharing-foot')).toContainText('1 item was kept twice');
      await op.getByTestId('sharing-foot').click();
      await expect(op.getByTestId('sharing-conflict')).toHaveCount(1);
      await op.getByTestId('conflict-mine').click();
      await expect(op.getByTestId('song-title')).toHaveValue('Both (from Hall)');
      await expect(op.getByLabel('Lyrics of Verse 1')).toHaveValue('by the hall');
      await op.getByTestId('sharing-foot').click();
      await op.getByTestId('conflict-dismiss').click();
      await expect(op.getByTestId('sharing-foot')).toContainText('Up to date');
    });
    await hall.quit();
    await office.start();
    await synced(office.op);
    expect(await wordsIn(office.op)).toEqual(all);
    expect((await statusOf(office.op)).conflicts).toEqual([]);
  });

  test('Q3 somebody deletes everything on one computer: the other asks; "Keep them" brings it back for all, "Delete here too" deletes after a backup', async ({ office, hall, drive }) => {
    test.setTimeout(150_000);
    const songs = many(24);
    const ids = songs.map((s) => s.id);
    await office.start();
    await saveSongs(office.op, songs);
    await joinShare(office, drive, 'Office');
    await office.quit();
    await hall.start();
    await joinShare(hall, drive, 'Hall');
    expect(await countSongs(hall.op)).toBe(24);
    await removeSongs(hall.op, ids);
    await synced(hall.op);
    await hall.quit();
    expect(ids.every((id) => readSong(drive, id).deleted)).toBe(true);

    await test.step('asked, put off, asked again after a restart; nothing is gone meanwhile; then kept', async () => {
      await office.start();
      const { op } = office;
      await expect(confirmDialog(op)).toContainText('24 songs', { timeout: 20_000 });
      expect(await countSongs(op)).toBe(24);
      await op.getByTestId('sharing-later').click();
      await expect(op.getByTestId('sharing-foot')).toContainText('Waiting for your answer');
      await synced(op);
      expect(await countSongs(op)).toBe(24);
      await office.restart();
      await expect(confirmDialog(office.op)).toBeVisible({ timeout: 20_000 });
      await office.op.getByTestId('sharing-keep').click();
      await expect.poll(() => ids.filter((id) => !readSong(drive, id).deleted).length, { timeout: 20_000 }).toBe(24);
      expect(await countSongs(office.op)).toBe(24);
      await office.quit();
    });
    await hall.start();
    await synced(hall.op);
    expect(await countSongs(hall.op)).toBe(24);
    await removeSongs(hall.op, ids);
    await synced(hall.op);
    await hall.quit();

    await test.step('deleted here too, and the backup made first still has them', async () => {
      await office.start();
      const { op } = office;
      const backups = () => op.evaluate(() => window.chancel.backup.list().then((all) => all.map((b) => b.id)));
      const before = await backups();
      await op.getByTestId('sharing-delete').click({ timeout: 20_000 });
      await expect.poll(() => countSongs(op), { timeout: 20_000 }).toBe(0);
      const made = (await backups()).filter((id) => !before.includes(id));
      expect(made).toHaveLength(1);
      expect(await op.evaluate((id) => window.chancel.backup.validate(id), made[0]!)).toMatchObject({ valid: true, counts: { songs: 27 } });
      await expect.poll(async () => (await statusOf(op)).state).toBe('idle');
    });
  });

  test('Q4 the folder is unplugged, empty, or another library: nothing is deleted, work goes on, and it is caught up when the folder is back', async ({ office, drive }) => {
    await office.start();
    const { op } = office;
    const songs = many(30);
    await saveSongs(op, songs);
    await joinShare(office, drive, 'Office');
    const root = join(drive, SHARE);
    /** Syncs once and gives the state that round itself reported, not the one from before. */
    const refused = async () => {
      const state = await op.evaluate(() => new Promise<string>((done) => {
        const off = window.chancel.on('sharing.status', (s) => { off(); done(s.state); });
        void window.chancel.sharing.syncNow();
      }));
      expect(state).toBe('unreachable');
      await expect(op.getByTestId('sharing-foot')).toContainText('Folder not reachable');
      expect(await countSongs(op)).toBeGreaterThanOrEqual(30);
    };
    const back = away(drive);
    await refused();
    await saveSongs(op, [ownSong('Written meanwhile', 'offline')]);

    mkdirSync(root);
    await refused();
    expect(readdirSync(root), 'nothing is written into a folder that is not the library').toEqual([]);

    rmSync(root, { recursive: true });
    cpSync(join(drive, 'unplugged'), root, { recursive: true });
    rmSync(join(root, 'items'), { recursive: true });
    const marker = join(root, 'chancel-share.json');
    writeFileSync(marker, readFileSync(marker, 'utf8').replace(/"id":"[^"]+"/, '"id":"another-library"'));
    await refused();
    expect((await statusOf(op)).problems.join()).toContain('different shared library');
    expect(existsSync(join(root, 'items'))).toBe(false);

    rmSync(root, { recursive: true });
    back();
    await synced(op);
    expect(itemsIn(drive, 'songs')).toHaveLength(31);
    expect(await countSongs(op)).toBe(31);

    await test.step('the documents were removed from the folder by hand: they are sent again, not deleted here', async () => {
      rmSync(join(root, 'items'), { recursive: true });
      await synced(op);
      expect(await countSongs(op)).toBe(31);
      expect(itemsIn(drive, 'songs')).toHaveLength(31);
      expect(await statusOf(op)).toMatchObject({ state: 'idle', conflicts: [], deletions: [] });
    });
  });

  test('Q5 the power fails in the middle of sending, and in the middle of receiving: both finish at the next start, with nothing lost or doubled', async ({ office, hall, drive }) => {
    const songs = many(400);
    const expected = Object.fromEntries(songs.map((s) => [s.title, s.sections[0]!.text]).sort());
    const begin = async (c: Chancel, name: string) => {
      await c.chooseFiles([drive]);
      await c.op.evaluate(async (n) => { await window.chancel.sharing.setComputerName(n); await window.chancel.sharing.choose(); await window.chancel.sharing.join(); }, name);
    };
    await office.start();
    await saveSongs(office.op, songs);
    await begin(office, 'Office');
    await expect.poll(() => itemsIn(drive, 'songs').length, { intervals: [5], timeout: 20_000 }).toBeGreaterThan(20);
    await office.kill();
    const sent = itemsIn(drive, 'songs');
    expect(sent.length, 'really in the middle').toBeLessThan(400);
    for (const name of sent) expect(() => JSON.parse(readFileSync(join(drive, SHARE, 'items', 'songs', name), 'utf8')) as unknown, name).not.toThrow();
    await office.start();
    await synced(office.op);
    expect(itemsIn(drive, 'songs')).toHaveLength(400);
    expect(await statusOf(office.op)).toMatchObject({ conflicts: [], problems: [], waiting: 0 });
    await office.quit();

    await hall.start();
    await begin(hall, 'Hall');
    await expect.poll(() => countSongs(hall.op), { intervals: [5], timeout: 20_000 }).toBeGreaterThan(5);
    const had = await countSongs(hall.op);
    await hall.kill();
    expect(had, 'really in the middle').toBeLessThan(400);
    await hall.start();
    await synced(hall.op);
    expect(await wordsIn(hall.op)).toEqual(expected);
    expect(await statusOf(hall.op)).toMatchObject({ conflicts: [], problems: [], waiting: 0 });
    expect(songs.every((s) => !readSong(drive, s.id).deleted)).toBe(true);
  });

  test('Q6 restoring a backup turns sharing off and leaves the folder alone', async ({ office, drive }) => {
    await office.start();
    const { op } = office;
    const song = ownSong('Restored', 'as it was');
    await saveSongs(op, [song]);
    await op.evaluate(() => window.chancel.backup.create({ includeMedia: false }).then(() => undefined));
    await joinShare(office, drive, 'Office');
    await reword(op, song.id, 'newer, shared');
    await synced(op);
    const reloaded = op.waitForEvent('load');
    await op.evaluate(async () => { const all = await window.chancel.backup.list(); void window.chancel.backup.restore(all.at(-1)!.id); });
    await reloaded;
    await expect(op.getByTestId('page-home')).toBeVisible();
    expect(await wordsIn(op)).toEqual({ Restored: 'as it was' });
    await expect(op.getByTestId('sharing-foot')).toHaveCount(0);
    expect((await statusOf(op)).state).toBe('off');
    await office.restart();
    expect((await statusOf(office.op)).state, 'also after a restart').toBe('off');
    expect(readSong(drive, song.id).data.sections[0]!.text).toBe('newer, shared');
    expect(await wordsIn(office.op)).toEqual({ Restored: 'as it was' });
  });

  // BUG-203: main prepares the sentence, but no page shows problems while sharing is off.
  test.fail('Q7 the operator is told that a restore turned sharing off', async ({ office, drive }) => {
    await office.start();
    const { op } = office;
    await op.evaluate(() => window.chancel.backup.create({ includeMedia: false }).then(() => undefined));
    await joinShare(office, drive, 'Office');
    const reloaded = op.waitForEvent('load');
    await op.evaluate(async () => { const all = await window.chancel.backup.list(); void window.chancel.backup.restore(all.at(-1)!.id); });
    await reloaded;
    await expect(op.getByTestId('page-home')).toBeVisible();
    // Main has the sentence ready; it has to be visible somewhere the operator looks.
    expect((await statusOf(op)).problems.join()).toContain('Sharing was turned off because a backup was restored');
    await goTo(op, 'settings');
    await op.getByTestId('settings-sharing').click();
    await expect(op.locator('body')).toContainText('Sharing was turned off because a backup was restored');
  });

  test('Q8 a song arrives from another computer while somebody is typing in it: the typing stays, and both versions are kept', async ({ office, drive }) => {
    await office.start();
    const { op } = office;
    const song = ownSong('Being edited', 'first');
    await saveSongs(op, [song]);
    await joinShare(office, drive, 'Office');
    await openSong(op, 'Being edited');
    const words = op.getByLabel('Lyrics of Verse 1');
    await words.fill('typed here, not saved');
    changedElsewhere(drive, song.id, 'written at home');
    await synced(op);
    await expect(toast(op, 'This was also changed on another computer. Both versions are kept.')).toBeVisible();
    await expect(words).toHaveValue('typed here, not saved');
    await saveSong(op);
    await synced(op);
    const all = await wordsIn(op);
    expect(Object.values(all).sort()).toEqual(['typed here, not saved', 'written at home']);
    expect(all['Being edited']).toBe('typed here, not saved');
    expect(itemsIn(drive, 'songs')).toHaveLength(2);
    // An editor nobody types in simply follows.
    changedElsewhere(drive, song.id, 'changed once more');
    await synced(op);
    await expect(words).toHaveValue('changed once more');
  });

  // BUG-204: the editor goes back to the version it was opened with.
  test.fail('Q9 "Discard" after a version arrived shows that version, not the old one', async ({ office, drive }) => {
    await office.start();
    const { op } = office;
    const song = ownSong('Discarded', 'first');
    await saveSongs(op, [song]);
    await joinShare(office, drive, 'Office');
    await openSong(op, 'Discarded');
    const words = op.getByLabel('Lyrics of Verse 1');
    await words.fill('never mind');
    changedElsewhere(drive, song.id, 'written at home');
    await synced(op);
    expect(await wordsIn(op)).toEqual({ Discarded: 'written at home' });
    await op.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(op.getByTestId('song-save')).toHaveText('Saved');
    await expect(words).toHaveValue('written at home');
  });

  // BUG-207: the service was compared before the codes of the translations were known, and that wrong result is remembered until the next start.
  test.fail('Q10 a service with a Bible reading, planned before joining, still follows changes made on another computer', async ({ office, drive }) => {
    await office.start();
    await openBible(office.op);
    const plan = service([{ type: 'bible', ...itemBase('John 3:16', 'scripture'), passage: { translationId: 'bible-kjv', book: 43, chapter: 3, verses: [16], to: null }, secondTranslationId: null }], { name: 'Planned earlier' });
    await office.op.evaluate(async (s) => { await window.chancel.services.save(s); }, plan);
    // Joined another day.
    await office.restart();
    const { op } = office;
    const notes = () => op.evaluate((id) => window.chancel.services.get(id).then((s) => s.notes), plan.id);
    await joinShare(office, drive, 'Office');
    expect(itemsIn(drive, 'services')).toHaveLength(1);
    editElsewhere<Service>(drive, 'services', plan.id, (s) => ({ ...s, notes: 'Changed at home' }));
    await synced(op);
    await expect.poll(notes).toBe('Changed at home');
    expect(await statusOf(op)).toMatchObject({ waiting: 0, conflicts: [] });
  });
});
