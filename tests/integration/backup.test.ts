import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ZipReader } from '../../src/main/core/zip';
import { playlist, slide, song, section } from '../fixtures';
import { makeImage, makeZip, openApp, tempDir } from './helpers';

const titles = (a: ReturnType<typeof openApp>) => a.core.songs.list().map((s) => s.title);

test('create, list, validate and restore, with media', async () => {
  let replaced = 0;
  const a = openApp(tempDir(), () => { replaced++; });
  const picture = (await a.core.media.import([{ path: makeImage(join(tempDir(), 'a.png')) }])).imported[0]!;
  a.core.songs.save(song({ title: 'Before' })); a.core.settings.update({ churchName: 'Old name' });
  const made = await a.call('backup.create', { includeMedia: true });
  expect(made).toMatchObject({ includesMedia: true, valid: null, reason: 'manual' });
  expect(await a.call('backup.validate', made.id)).toMatchObject({ valid: true, problems: [], includesMedia: true, counts: { songs: 4, media: 1, themes: 9 } });
  expect((await a.call('backup.list'))[0]).toMatchObject({ id: made.id, valid: true });

  for (const s of a.core.songs.list()) a.core.songs.remove(s.id);
  a.core.settings.update({ churchName: 'New name' });
  await a.core.media.remove(picture.id);
  const newer = (await a.core.media.import([{ path: makeImage(join(tempDir(), 'b.png'), '30x30', 'blue') }])).imported[0]!;
  const newerFile = a.core.media.file(newer.id, 'asset')!.path;

  await a.call('backup.restore', made.id);
  expect(titles(a)).toContain('Before');
  expect(a.core.settings.get().churchName).toBe('Old name');
  expect(a.core.media.find(picture.id)).toMatchObject({ available: true });
  expect(existsSync(a.core.media.file(picture.id, 'thumb')!.path)).toBe(true);
  expect(replaced).toBe(1);

  const list = await a.call('backup.list');
  expect(list.map((b) => b.reason)).toEqual(['before-restore', 'manual']);
  expect(existsSync(newerFile)).toBe(true);
  await a.call('backup.restore', list[0]!.id);
  expect(titles(a)).toEqual([]);
  expect(a.core.media.find(newer.id)).toMatchObject({ available: true });
  expect(readdirSync(a.core.paths.temp)).toEqual([]);
  a.core.songs.save(song({ title: 'Still writable' }));
}, 40_000);

test('restored data survives a restart', async () => {
  const dir = tempDir(); const a = openApp(dir);
  const b = await a.call('backup.create', { includeMedia: false });
  a.core.songs.save(song({ title: 'Later' }));
  await a.call('backup.restore', b.id);
  a.core.shutdown();
  const again = openApp(dir);
  expect(titles(again)).toHaveLength(3);
  expect(titles(again)).not.toContain('Later');
  expect(again.core.db.integrityProblems()).toEqual([]);
});

test('a backup made on another computer can be restored from a file', async () => {
  const [a, b] = [openApp(), openApp()];
  a.core.songs.save(song({ title: 'From A' }));
  const made = await a.call('backup.create', { includeMedia: false });
  a.dialogs.save = join(tempDir(), 'copy.graceland-backup');
  await a.call('backup.saveCopy', made.id);
  b.dialogs.open = [a.dialogs.save];
  expect(await b.call('backup.restoreFromFile')).toEqual({ restored: true });
  expect(titles(b)).toContain('From A');
  b.dialogs.open = null;
  expect(await b.call('backup.restoreFromFile')).toBeNull();
});

test('a backup taken while the library is being written to is complete', async () => {
  const a = openApp();
  for (let i = 0; i < 300; i++) a.core.songs.save(song({ title: `Before ${i}`, sections: [section('v', 'x'.repeat(4000))] }));
  let busy = true;
  const writing = (async () => { for (let i = 0; busy; i++) { a.core.songs.save(song({ title: `During ${i}` })); await new Promise((r) => setImmediate(r)); } })();
  const made = await a.call('backup.create', { includeMedia: false }); busy = false; await writing;
  const check = await a.call('backup.validate', made.id);
  expect(check).toMatchObject({ valid: true, problems: [] }); expect(check.counts.songs).toBeGreaterThanOrEqual(303);
}, 30_000);

test('restoring is refused while live', async () => {
  const a = openApp(); const b = await a.call('backup.create', { includeMedia: false });
  await a.call('live.command', { type: 'goLive', playlist: playlist([slide('a')]), index: 0 });
  await expect(a.call('backup.restore', b.id)).rejects.toThrow(/live/);
  await expect(a.call('backup.restoreFromFile')).rejects.toThrow(/live/);
  expect(a.core.live.state.live).toBe(true);
});

describe('damaged backups are recognised and never replace anything', () => {
  /** Rewrites a good backup with some entries changed. */
  const spoil = async (a: ReturnType<typeof openApp>, change: (entries: Record<string, Buffer>, work: string) => void) => {
    await a.core.media.import([{ path: makeImage(join(tempDir(), 'a.png')) }]);
    const file = a.core.backups.pathOf((await a.call('backup.create', { includeMedia: true })).id);
    const zip = await ZipReader.open(file); const entries: Record<string, Buffer> = {};
    for (const n of zip.names) entries[n] = await zip.read(n, 1e9);
    zip.close();
    const work = tempDir(); change(entries, work);
    return makeZip(join(work, 'bad.graceland-backup'), entries);
  };
  const editDb = (entries: Record<string, Buffer>, work: string, sql: string) => {
    const f = join(work, 'edit.db'); writeFileSync(f, entries['graceland.db']!);
    const db = new DatabaseSync(f); db.exec('PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = OFF;'); db.exec(sql); db.close();
    entries['graceland.db'] = readFileSync(f);
  };
  test.each<[string, Parameters<typeof spoil>[1], RegExp]>([
    ['a missing picture', (e) => { delete e[Object.keys(e).find((n) => n.startsWith('media/'))!]; }, /1 media file is missing/],
    ['a corrupt database', (e) => { const d = e['graceland.db']!; d.fill(0xff, 4096, Math.min(d.length, 40_000)); }, /library is damaged/],
    ['not a database', (e) => { e['graceland.db'] = Buffer.from('nope'); }, /library is damaged/],
    ['orphaned rows', (e, w) => editDb(e, w, "INSERT INTO song_sections VALUES ('ghost', 'x', 0, 'verse', 'x', 'x', '')"), /library is damaged/],
    ['a newer version', (e, w) => editDb(e, w, 'PRAGMA user_version = 999'), /newer version/],
    ['no manifest', (e) => { delete e['manifest.json']; }, /incomplete/],
    ['a manifest with a path in it', (e) => { e['manifest.json'] = Buffer.from(e['manifest.json']!.toString().replace(/"name":"[^"]+"/, '"name":"../../evil.exe"')); }, /not a Graceland backup/],
  ])('%s', async (_name, change, problem) => {
    const a = openApp(); a.core.songs.save(song({ title: 'Safe' }));
    const file = await spoil(a, change);
    expect(await a.core.backups.check(file)).toMatchObject({ valid: false, problems: [expect.stringMatching(problem)] });
    a.dialogs.open = [file];
    await expect(a.call('backup.restoreFromFile')).rejects.toThrow(problem);
    expect(titles(a)).toContain('Safe');
    expect((await a.call('backup.list')).some((b) => b.reason === 'before-restore')).toBe(false);
  }, 20_000);
  test('a truncated archive in the folder is listed as unusable', async () => {
    const a = openApp(); const made = await a.call('backup.create', { includeMedia: false });
    const path = a.core.backups.pathOf(made.id);
    writeFileSync(join(a.core.paths.backups, 'cut.graceland-backup'), readFileSync(path).subarray(0, 5000));
    expect((await a.call('backup.list')).find((b) => b.fileName === 'cut.graceland-backup')).toMatchObject({ valid: false });
  });
});

describe('a restore that fails half way', () => {
  afterEach(() => jest.restoreAllMocks());
  test('puts the current library back, removes added media, and stays usable', async () => {
    const dir = tempDir(); const a = openApp(dir);
    const picture = (await a.core.media.import([{ path: makeImage(join(tempDir(), 'a.png')) }])).imported[0]!;
    const made = await a.call('backup.create', { includeMedia: true });
    a.core.songs.save(song({ title: 'Must survive' }));
    await a.core.media.remove(picture.id);
    // The restored file is swapped in, and then cannot be opened.
    const open = a.core.db.open.bind(a.core.db); let calls = 0;
    jest.spyOn(a.core.db, 'open').mockImplementation(() => { if (calls++ === 0) throw new Error('disk error'); open(); });
    await expect(a.call('backup.restore', made.id)).rejects.toThrow(/nothing was changed/);
    expect(calls).toBe(2);
    expect(titles(a)).toContain('Must survive');
    expect(readdirSync(a.core.paths.media)).toEqual([]);
    expect(readdirSync(a.core.paths.temp)).toEqual([]);
    a.core.songs.save(song({ title: 'And writable' }));
    a.core.shutdown(); jest.restoreAllMocks();
    expect(titles(openApp(dir))).toEqual(expect.arrayContaining(['Must survive', 'And writable']));
  }, 20_000);
  test('a failure before the swap leaves the open library alone', async () => {
    const a = openApp(); const made = await a.call('backup.create', { includeMedia: false });
    a.core.songs.save(song({ title: 'Must survive' }));
    jest.spyOn(a.core.db, 'copyTo').mockRejectedValue(Object.assign(new Error('x'), { code: 'ENOSPC' }));
    await expect(a.call('backup.restore', made.id)).rejects.toThrow(/disk is full/);
    expect(titles(a)).toContain('Must survive');
  });
});

test('deleting a backup and files copied in by hand', async () => {
  const a = openApp(); const made = await a.call('backup.create', { includeMedia: false });
  copyFileSync(a.core.backups.pathOf(made.id), join(a.core.paths.backups, 'by hand.graceland-backup'));
  expect((await a.call('backup.list')).map((b) => b.fileName)).toContain('by hand.graceland-backup');
  await a.call('backup.remove', made.id);
  expect((await a.call('backup.list')).map((b) => b.fileName)).toEqual(['by hand.graceland-backup']);
  rmSync(join(a.core.paths.backups, 'by hand.graceland-backup'));
  expect(await a.call('backup.list')).toEqual([]);
  await expect(a.call('backup.restore', made.id)).rejects.toThrow(/no longer exists/);
});
