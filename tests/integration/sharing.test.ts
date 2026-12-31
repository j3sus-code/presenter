/** Several real libraries on one folder. What matters above all: nothing anybody wrote is ever lost. */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ShareFolder } from '../../src/main/modules/sharing/folder';
import { defaultSettings, uid, type Song } from '../../src/shared/model';
import type { SharedArea } from '../../src/shared/sharing';
import { announcement, imageElement, itemBase, playlist, section, service, slide, song } from '../fixtures';
import { makeAudio, makeImage, openApp, smallBible, tempDir } from './helpers';

type App = ReturnType<typeof openApp>;
interface Pc { app: App; dir: string; sync(): Promise<void>; titles(): string[] }

const root = () => join(tempDir(), 'drive');
function computer(name: string, dir = tempDir()): Pc {
  const app = openApp(dir, undefined, { hostName: name });
  return { app, dir, sync: () => app.core.sharing.sync(), titles: () => app.core.songs.list().filter((s) => s.category !== 'Hymn').map((s) => s.title).sort() };
}
async function joined(name: string, folder: string): Promise<Pc> {
  mkdirSync(folder, { recursive: true });
  const pc = computer(name);
  pc.app.dialogs.folder = folder;
  await pc.app.call('sharing.choose');
  await pc.app.call('sharing.join');
  await pc.sync();
  return pc;
}
const own = (title: string, patch: Partial<Song> = {}) => song({ title, category: 'Worship', ...patch });
const words = (s: Song, text: string): Song => ({ ...s, sections: [section('v', text)] });
const shared = (folder: string) => join(folder, 'Graceland shared library');
const itemFile = (folder: string, area: SharedArea, id: string) => join(shared(folder), 'items', area, `${id}.json`);
const status = (pc: Pc) => pc.app.core.sharing.status();
/** Rounds until nothing moves any more, in any order. */
async function settle(...pcs: Pc[]): Promise<void> { for (let i = 0; i < 4; i++) for (const pc of pcs) await pc.sync(); }
const allWords = (...pcs: Pc[]) => pcs.map((pc) => pc.app.core.songs.list().filter((s) => s.category !== 'Hymn').map((s) => s.sections.map((x) => x.text).join()).sort());

describe('joining', () => {
  test('two libraries become one; samples, favourites and settings stay at home; a backup is made first', async () => {
    const drive = root();
    const a = computer('Office'); mkdirSync(drive);
    const mine = a.app.core.songs.save(own('From A', { favorite: true }));
    a.app.dialogs.folder = drive;
    const offer = await a.app.call('sharing.choose');
    expect(offer).toMatchObject({ existing: false, folder: shared(drive), here: { songs: 1, services: 0 }, computers: [] });
    expect(readdirSync(drive)).toEqual([]);
    await a.app.call('sharing.join'); await a.sync();
    expect((await a.app.call('backup.list')).length).toBe(1);
    expect(status(a)).toMatchObject({ state: 'idle', waiting: 0, problems: [], computers: [{ name: 'Office', thisOne: true }] });

    const b = computer('Hall'); b.app.core.songs.save(own('From B')); b.app.dialogs.folder = drive;
    expect(await b.app.call('sharing.choose')).toMatchObject({ existing: true, there: { songs: 1 }, here: { songs: 1 }, computers: ['Office'] });
    await b.app.call('sharing.join'); await b.sync(); await a.sync();
    expect([a.titles(), b.titles()]).toEqual([['From A', 'From B'], ['From A', 'From B']]);
    expect(b.app.core.songs.get(mine.id)).toMatchObject({ id: mine.id, favorite: false, title: 'From A' });
    expect(a.app.core.songs.get(mine.id).favorite).toBe(true);
    expect([a, b].map((x) => x.app.core.songs.list().filter((s) => s.title === 'Amazing Grace').length)).toEqual([1, 1]);
    expect([a, b].map((x) => x.app.core.services.list().length)).toEqual([1, 1]);
    expect(b.app.core.songs.list({ query: 'from a' }).map((s) => s.title)).toContain('From A');
  }, 30_000);
  test('a shared library from when the app was called Chancel is joined, not doubled', async () => {
    const drive = root(); const a = await joined('Office', drive);
    a.app.core.songs.save(own('Old')); await a.sync();
    renameSync(shared(drive), join(drive, 'Chancel shared library'));
    const b = computer('Hall'); b.app.dialogs.folder = drive;
    expect(await b.app.call('sharing.choose')).toMatchObject({ existing: true, folder: join(drive, 'Chancel shared library'), there: { songs: 1 } });
    await b.app.call('sharing.join'); await b.sync();
    expect(b.titles()).toEqual(['Old']);
    expect(readdirSync(drive)).toEqual(['Chancel shared library']);
  }, 30_000);
  test('its own data folder and unreadable places are refused', async () => {
    const a = computer('A');
    a.app.dialogs.folder = join(a.dir, 'media'); await expect(a.app.call('sharing.choose')).rejects.toThrow(/belongs to Graceland itself/);
    a.app.dialogs.folder = join(a.dir, '..', 'no-such-place', 'Graceland shared library'); await expect(a.app.call('sharing.choose')).rejects.toThrow(/cannot be read/);
    await expect(a.app.call('sharing.join')).rejects.toThrow(/Choose the folder first/);
  });
  test('leaving keeps everything on both sides; joining again changes nothing', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    a.app.core.songs.save(own('One')); await settle(a, b);
    await a.app.call('sharing.leave');
    expect([status(a).state, a.titles(), b.titles()]).toEqual(['off', ['One'], ['One']]);
    a.app.core.songs.remove(a.app.core.songs.list({ query: 'One' }).find((s) => s.title === 'One')!.id); await settle(a, b);
    expect(b.titles()).toEqual(['One']);
    await a.app.call('sharing.choose'); await a.app.call('sharing.join'); await settle(a, b);
    expect([a.titles(), b.titles(), status(a).conflicts]).toEqual([['One'], ['One'], []]);
  }, 30_000);
});

describe('every row of the table', () => {
  const pair = async () => {
    const drive = root(); const [a, b] = [await joined('Office', drive), await joined('Hall', drive)];
    const s = a.app.core.songs.save(own('Song')); await settle(a, b);
    return { drive, a, b, s, of: (pc: Pc) => pc.app.core.songs.find(s.id) };
  };
  test('an edit travels, with the words, the arrangement and the search', async () => {
    const { a, b, s, of } = await pair();
    a.app.core.songs.save({ ...words(s, 'new words'), arrangements: [{ id: 'x', name: 'Short', sectionIds: ['v', 'v'] }] });
    await a.sync(); await b.sync();
    expect(of(b)).toMatchObject({ sections: [{ text: 'new words' }], arrangements: [{ sectionIds: ['v', 'v'] }] });
    expect(b.app.core.songs.list({ query: 'new words' })).toHaveLength(1);
  }, 30_000);
  test('the same edit on both is no conflict', async () => {
    const { a, b, s } = await pair();
    for (const pc of [a, b]) pc.app.core.songs.save(words(s, 'equal'));
    await settle(a, b);
    expect([a.titles(), b.titles(), status(a).conflicts, status(b).conflicts]).toEqual([['Song'], ['Song'], [], []]);
  }, 30_000);
  test('different edits are both kept, on both computers, and the operator is told', async () => {
    const { a, b, s } = await pair();
    a.app.core.songs.save(words(s, 'by A')); b.app.core.songs.save(words(s, 'by B'));
    await settle(a, b);
    expect([a.titles(), b.titles()]).toEqual([['Song', 'Song (from Hall)'], ['Song', 'Song (from Hall)']]);
    expect(allWords(a, b)).toEqual([['by A', 'by B'], ['by A', 'by B']]);
    expect(status(a).conflicts).toEqual([]);
    const [c] = status(b).conflicts;
    expect(c).toMatchObject({ area: 'songs', name: 'Song', copyName: 'Song (from Hall)' });
    expect((await b.app.call('sharing.dismissConflict', c!.id)).conflicts).toEqual([]);
    await settle(b, a); expect(allWords(a, b)[0]).toHaveLength(2);
  }, 30_000);
  test('a deletion travels, unless the document was changed elsewhere meanwhile', async () => {
    const { a, b, s, of, drive } = await pair();
    a.app.core.songs.remove(s.id); await a.sync(); await b.sync();
    expect([of(b), JSON.parse(readFileSync(itemFile(drive, 'songs', s.id), 'utf8')).deleted]).toEqual([null, true]);

    const other = a.app.core.songs.save(own('Second')); await settle(a, b);
    b.app.core.songs.save(words(other, 'edited')); a.app.core.songs.remove(other.id);
    await a.sync(); await b.sync(); await a.sync();
    expect(allWords(a, b)).toEqual([['edited'], ['edited']]);
    b.app.core.songs.save(words(b.app.core.songs.get(other.id), 'edited again')); a.app.core.songs.remove(other.id);
    await b.sync(); await a.sync(); await b.sync();
    expect(allWords(a, b)).toEqual([['edited again'], ['edited again']]);
  }, 30_000);
  test('a clock wrong by a year changes nothing', async () => {
    const { a, b, s } = await pair();
    const real = Date.now.bind(Date);
    a.app.core.songs.save(words(s, 'first')); await a.sync();
    jest.spyOn(Date, 'now').mockImplementation(() => real() - 366 * 86_400_000);
    await b.sync();
    b.app.core.songs.save(words(b.app.core.songs.get(s.id), 'second')); await b.sync();
    jest.restoreAllMocks();
    await a.sync();
    expect(allWords(a, b)).toEqual([['second'], ['second']]);
    a.app.core.songs.remove(s.id); await a.sync();
    jest.spyOn(Date, 'now').mockImplementation(() => real() + 366 * 86_400_000);
    await b.sync();
    jest.restoreAllMocks();
    expect([b.titles(), status(b).conflicts]).toEqual([[], []]);
  }, 30_000);
});

test('three computers, all writing at the same moment, again and again: every version survives', async () => {
  const drive = root(); const pcs = [await joined('A', drive), await joined('B', drive), await joined('C', drive)];
  const s = pcs[0]!.app.core.songs.save(own('Shared')); await settle(...pcs);
  const written = new Set<string>();
  for (let round = 0; round < 4; round++) {
    pcs.forEach((pc, i) => {
      const text = `round ${round} by ${i}`; written.add(text);
      pc.app.core.songs.save({ ...pc.app.core.songs.get(s.id), sections: [section('v', text)] });
      pc.app.core.songs.save(own(`New ${round}${i}`, { sections: [section('v', `new ${round}${i}`)] })); written.add(`new ${round}${i}`);
    });
    await Promise.all(pcs.map((pc) => pc.sync()));
    await Promise.all(pcs.map((pc) => pc.sync()));
  }
  await settle(...pcs);
  const all = allWords(...pcs);
  expect(all[1]).toEqual(all[0]); expect(all[2]).toEqual(all[0]);
  // Edits made after an earlier one had arrived replace it; those made side by side must all be there. The last round always is.
  for (const text of written) if (text.startsWith('new') || text.startsWith('round 3')) expect(all[0]).toContain(text);
  for (const pc of pcs) expect(status(pc)).toMatchObject({ state: 'idle', problems: [] });
}, 90_000);

test('a file overwritten between our writing and our next look is noticed', async () => {
  const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
  const s = a.app.core.songs.save(own('Song')); await settle(a, b);
  const file = itemFile(drive, 'songs', s.id); const before = readFileSync(file);
  a.app.core.songs.save(words(s, 'by A')); await a.sync();
  // B still sees the old file, as it would through a cloud folder, and its own write then wins there.
  writeFileSync(file, before); b.app.core.songs.save(words(s, 'by B')); await b.sync();
  await settle(a, b);
  expect(allWords(a, b)).toEqual([['by A', 'by B'], ['by A', 'by B']]);
}, 30_000);

test('a cloud folder that falls back to an older state does not undo anything', async () => {
  const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
  const s = a.app.core.songs.save(own('Song')); await settle(a, b);
  const old = join(tempDir(), 'old'); cpSync(shared(drive), old, { recursive: true });
  a.app.core.songs.save(words(s, 'newer')); a.app.core.songs.save(own('Later')); await settle(a, b);
  rmSync(shared(drive), { recursive: true }); cpSync(old, shared(drive), { recursive: true });
  await settle(a, b);
  expect([a.titles(), b.titles(), allWords(a)[0]!.includes('newer'), status(a).conflicts, status(b).conflicts]).toEqual([['Later', 'Song'], ['Later', 'Song'], true, [], []]);
}, 30_000);

describe('a service brings what it needs', () => {
  test('songs, samples, themes, pictures, music and the reading by the code of its translation', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    const files = tempDir();
    const [picture, pad] = (await a.app.core.media.import([makeImage(join(files, 'Hall.png')), makeAudio(join(files, 'Pad.mp3'))].map((path) => ({ path })))).imported.map((m) => ({ id: m.id })) as [{ id: string }, { id: string }];
    const theme = a.app.core.themes.save({ ...a.app.core.themes.duplicate('builtin-worship'), name: 'Ours', background: { type: 'image', mediaId: picture.id, fit: 'cover', dim: 0.3 } });
    const mine = await a.app.core.bible.importTranslation(smallBible()); const theirs = await b.app.core.bible.importTranslation(smallBible());
    const sample = a.app.core.songs.list({ query: 'amazing' })[0]!;
    const s = a.app.core.songs.save(own('Song', { themeId: theme.id }));
    const deck = a.app.core.presentations.save({ id: uid(), name: 'Talk', kind: 'sermon', themeId: null, songId: null, width: 1920, height: 1080, slides: [slide('1', { elements: [imageElement(picture.id)] })], createdAt: '', updatedAt: '' });
    a.app.core.announcements.save(announcement({ title: 'Picnic', imageMediaId: picture.id }));
    const w = a.app.core.services.save(service([
      { type: 'song', ...itemBase('Song'), songId: s.id, arrangementId: null, music: { action: 'play', mediaIds: [pad.id] } }, { type: 'song', ...itemBase('Sample'), songId: sample.id, arrangementId: null }, { type: 'presentation', ...itemBase('Talk'), presentationId: deck.id },
      { type: 'bible', ...itemBase('Reading'), passage: { translationId: mine.id, book: 1, chapter: 1, verses: [1], to: null }, secondTranslationId: null }, { type: 'announcement', ...itemBase('News'), announcementId: null },
    ]));
    await a.sync(); await b.sync();
    const there = b.app.core.playlists.service(w.id);
    expect(there.warnings).toEqual([]);
    expect(there.groups.map((g) => g.count)).toEqual(a.app.core.playlists.service(w.id).groups.map((g) => g.count));
    expect(b.app.core.services.get(w.id).items[3]).toMatchObject({ passage: { translationId: theirs.id } });
    expect(b.app.core.themes.get(theme.id).background).toMatchObject({ mediaId: picture.id });
    const got = b.app.core.media.originalFile(picture.id)!;
    expect(createHash('sha256').update(readFileSync(got.path)).digest('hex')).toBe(a.app.core.media.originalFile(picture.id)!.sha);
    expect(b.app.core.media.find(picture.id)).toMatchObject({ name: 'Hall', hasThumbnail: true, available: true });
    expect(b.app.core.media.find(pad.id)).toMatchObject({ type: 'audio', available: true });
    // The other ids do not make it look changed.
    await settle(b, a); expect([status(a), status(b)].map((x) => [x.waiting, x.conflicts.length])).toEqual([[0, 0], [0, 0]]);
    // Without the translation the service still arrives, stays as it was, and works once it is installed.
    const c = await joined('C', drive);
    expect(c.app.core.playlists.service(w.id).warnings.join()).toMatch(/not installed/);
    await settle(c, a, b); expect(a.app.core.services.get(w.id).items[3]).toMatchObject({ passage: { translationId: mine.id } });
    await c.app.core.bible.importTranslation(smallBible());
    expect(c.app.core.playlists.service(w.id).warnings).toEqual([]);
    a.app.core.bible.removeTranslation(mine.id); await settle(a, b);
    expect(b.app.core.services.get(w.id).items[3]).toMatchObject({ passage: { translationId: theirs.id } });
  }, 60_000);
  test('one that arrives before its song heals when the song comes', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    const s = a.app.core.songs.save(own('Late')); const w = a.app.core.services.save(service([{ type: 'song', ...itemBase('Late'), songId: s.id, arrangementId: null }]));
    await a.sync();
    const file = itemFile(drive, 'songs', s.id); renameSync(file, `${file}.later`);
    await b.sync(); expect(b.app.core.playlists.service(w.id).warnings).toHaveLength(1);
    renameSync(`${file}.later`, file);
    await b.sync(); expect(b.app.core.playlists.service(w.id).warnings).toEqual([]);
  }, 30_000);
  test('a media file still on its way is waited for; one with other content is never taken', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    const { id } = (await a.app.core.media.import([{ path: makeImage(join(tempDir(), 'x.png')) }])).imported[0]!;
    await a.sync();
    const media = join(shared(drive), 'media'); const file = join(media, readdirSync(media)[0]!); const good = readFileSync(file);
    truncateSync(file, 20); await b.sync();
    expect([b.app.core.media.find(id), status(b).problems[0]]).toEqual([null, expect.stringMatching(/“x” has not arrived/)]);
    writeFileSync(file, Buffer.from(good).fill(7, 30, 40)); await b.sync();
    expect(b.app.core.media.find(id)).toBeNull(); expect(readdirSync(b.app.core.paths.media)).toEqual([]);
    writeFileSync(file, good); await b.sync();
    expect([b.app.core.media.find(id)?.available, status(b).problems]).toEqual([true, []]);
    await a.app.call('media.remove', id); await a.sync(); await b.sync();
    expect([b.app.core.media.find(id), readdirSync(media)]).toEqual([null, []]);
  }, 40_000);
});

describe('nothing waits for ever', () => {
  /** What was saved long ago is remembered by its time; that is where wrong hashes used to stay. */
  const aged = (pc: Pc) => { for (const table of ['songs', 'services', 'presentations', 'themes']) pc.app.core.db.run(`UPDATE ${table} SET updated_at = '2024-01-01T00:00:00.000Z'${table === 'themes' ? ' WHERE built_in = 0' : ''}`); };
  test('a reading planned before joining, and a translation that comes, goes and comes back', async () => {
    const drive = root(); mkdirSync(drive); const a = computer('A');
    const t = await a.app.core.bible.importTranslation(smallBible());
    const w = a.app.core.services.save(service([{ type: 'bible', ...itemBase('Reading'), passage: { translationId: t.id, book: 1, chapter: 1, verses: [1], to: null }, secondTranslationId: null }])); aged(a);
    a.app.dialogs.folder = drive; await a.app.call('sharing.choose'); await a.app.call('sharing.join'); await a.sync(); await a.sync();
    expect(status(a)).toMatchObject({ waiting: 0, problems: [] });
    const b = await joined('B', drive); await b.app.core.bible.importTranslation(smallBible()); aged(b); await settle(b, a);
    b.app.core.services.save({ ...b.app.core.services.get(w.id), name: 'Renamed' }); await b.sync(); await a.sync();
    expect([a.app.core.services.get(w.id).name, status(a).waiting, status(b).waiting]).toEqual(['Renamed', 0, 0]);
    aged(a); await a.sync(); a.app.core.bible.removeTranslation(t.id); await settle(a, b); await a.app.core.bible.importTranslation(smallBible()); await settle(a, b);
    for (const pc of [a, b]) expect(status(pc)).toMatchObject({ waiting: 0, conflicts: [], problems: [] });
  }, 60_000);
  test('media, theme and music that change later are told apart from what was remembered', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    const pad = (await a.app.core.media.import([{ path: makeAudio(join(tempDir(), 'Pad.mp3')) }])).imported[0]!;
    const theme = a.app.core.themes.save({ ...a.app.core.themes.duplicate('builtin-worship'), name: 'Ours' });
    const w = a.app.core.services.save(service([{ type: 'song', ...itemBase('S'), songId: a.app.core.songs.save(own('S', { themeId: theme.id })).id, arrangementId: null, music: { action: 'play', mediaIds: [pad.id] } }]));
    aged(a); await settle(a, b); aged(b); await settle(b, a);
    a.app.core.media.update(pad.id, { name: 'Renamed' }); a.app.core.themes.save({ ...a.app.core.themes.get(theme.id), name: 'Theirs' }); a.app.core.services.save({ ...a.app.core.services.get(w.id), notes: 'n' });
    await a.sync(); await b.sync();
    expect([b.app.core.media.find(pad.id)?.name, b.app.core.themes.get(theme.id).name, b.app.core.services.get(w.id).notes]).toEqual(['Renamed', 'Theirs', 'n']);
    expect([status(a), status(b)].map((s) => [s.waiting, s.conflicts.length])).toEqual([[0, 0], [0, 0]]);
  }, 40_000);
  test('a decision that never holds is reported after a few rounds and clears up by itself', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    const s = a.app.core.songs.save(own('Stubborn')); await settle(a, b); a.app.core.songs.save(words(s, 'new')); await a.sync();
    const real = b.app.core.sharing.library.hashNow.bind(b.app.core.sharing.library);
    jest.spyOn(b.app.core.sharing.library, 'hashNow').mockImplementation((area, id) => (id === s.id ? 'x' : real(area, id)));
    await b.sync(); await b.sync(); expect(status(b).problems).toEqual([]);
    await b.sync(); expect(status(b).problems).toEqual([expect.stringMatching(/“Stubborn” is still not the same/)]);
    jest.restoreAllMocks(); await b.sync(); expect(status(b).problems).toEqual([]); expect(allWords(b)).toEqual([['new']]);
  }, 40_000);
});

describe('a folder that vanishes', () => {
  test('is never made up again, at whatever moment of a sync it goes', async () => {
    for (let at = 1; at <= 12; at++) {
      const drive = root(); const a = await joined('A', drive); a.app.core.songs.save(own('Mine'));
      const folder = ShareFolder.prototype; let n = 0; const away = `${shared(drive)}.away`;
      const gone = () => { if (++n === at) renameSync(shared(drive), away); };
      const spies = (['look', 'list', 'item', 'stampOf', 'writeItem', 'computers', 'prepare', 'writeComputer'] as const).map((name) => {
        const real = folder[name] as (...x: unknown[]) => Promise<unknown>;
        return jest.spyOn(folder, name).mockImplementation(function (this: ShareFolder, ...x: unknown[]) { gone(); return real.apply(this, x); } as never);
      });
      await a.sync(); for (const x of spies) x.mockRestore();
      if (existsSync(away)) { expect([at, existsSync(shared(drive))]).toEqual([at, false]); await a.sync(); expect(status(a).state).toBe('unreachable'); expect(existsSync(shared(drive))).toBe(false); renameSync(away, shared(drive)); }
      await a.sync(); await a.sync(); expect([at, a.titles(), status(a).state, status(a).waiting]).toEqual([at, ['Mine'], 'idle', 0]);
    }
  }, 90_000);
  test('nor when it goes between choosing and joining; one without its main file is not taken for a new one', async () => {
    const drive = root(); mkdirSync(drive); const a = computer('A'); a.app.dialogs.folder = drive;
    await a.app.call('sharing.choose'); rmSync(drive, { recursive: true }); await expect(a.app.call('sharing.join')).rejects.toThrow(); expect(existsSync(drive)).toBe(false);
    mkdirSync(join(shared(drive), 'items'), { recursive: true });
    await expect(a.app.call('sharing.choose')).rejects.toThrow(/main file is missing/);
  });
});

test('why sharing is off after a restore is still said after a restart, until the operator joins again', async () => {
  const drive = root(); const a = await joined('A', drive); const backup = await a.app.call('backup.create', { includeMedia: false });
  await a.app.call('backup.restore', backup.id); a.app.core.shutdown();
  const b = computer('A', a.dir); expect(status(b)).toMatchObject({ state: 'off', problems: [expect.stringMatching(/backup was restored/)] });
  b.app.dialogs.folder = drive; await b.app.call('sharing.choose'); expect((await b.app.call('sharing.join')).problems).toEqual([]);
}, 30_000);

describe('deleting very much', () => {
  const many = async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    const list = Array.from({ length: 40 }, (_, i) => a.app.core.songs.save(own(`Song ${String(i).padStart(2, '0')}`))); await settle(a, b);
    for (const s of list.slice(0, 30)) a.app.core.songs.remove(s.id);
    await a.sync(); await b.sync();
    return { a, b };
  };
  test('stops and asks; yes deletes after a backup', async () => {
    const { b } = await many();
    expect(status(b)).toMatchObject({ state: 'asking', deletions: [{ area: 'songs', count: 30 }] });
    expect(b.titles()).toHaveLength(40);
    await b.sync(); expect([b.titles().length, status(b).state]).toEqual([40, 'asking']);
    const backups = (await b.app.call('backup.list')).length;
    await b.app.call('sharing.answerDeletions', 'delete'); await b.sync();
    expect([b.titles().length, status(b).state, (await b.app.call('backup.list')).length]).toEqual([10, 'idle', backups + 1]);
  }, 60_000);
  test('no puts them back everywhere', async () => {
    const { a, b } = await many();
    await b.app.call('sharing.answerDeletions', 'keep'); await settle(b, a);
    expect([a.titles().length, b.titles().length, status(a).state, status(b).state]).toEqual([40, 40, 'idle', 'idle']);
  }, 60_000);
});

describe('a folder that is not what it was', () => {
  test('gone, empty, or another library: nothing is deleted, and it goes on when the folder is back', async () => {
    const drive = root(); const a = await joined('A', drive);
    a.app.core.songs.save(own('Kept')); await a.sync();
    const away = `${shared(drive)}.away`; renameSync(shared(drive), away);
    await a.sync(); expect(status(a)).toMatchObject({ state: 'unreachable' });
    mkdirSync(shared(drive)); await a.sync(); expect(status(a).state).toBe('unreachable');
    writeFileSync(join(shared(drive), 'chancel-share.json'), JSON.stringify({ format: 'chancel-share', version: 1, id: 'other' }));
    await a.sync(); expect(status(a)).toMatchObject({ state: 'unreachable', problems: [expect.stringMatching(/different shared library/)] });
    writeFileSync(join(shared(drive), 'chancel-share.json'), '{"format":"chancel-sh'); await a.sync(); expect(status(a).state).toBe('unreachable');
    a.app.core.songs.save(own('Offline')); await a.sync(); expect(status(a).waiting).toBe(1);
    expect(a.titles()).toEqual(['Kept', 'Offline']);
    rmSync(shared(drive), { recursive: true }); renameSync(away, shared(drive));
    await a.sync(); expect(status(a)).toMatchObject({ state: 'idle', waiting: 0, problems: [] });
  }, 30_000);
  test('the documents removed by hand are sent again', async () => {
    const drive = root(); const a = await joined('A', drive);
    const s = a.app.core.songs.save(own('Kept')); await a.sync();
    rmSync(join(shared(drive), 'items'), { recursive: true }); await a.sync();
    expect([a.titles(), existsSync(itemFile(drive, 'songs', s.id))]).toEqual([['Kept'], true]);
  }, 30_000);
  test('a newer format is left alone', async () => {
    const drive = root(); mkdirSync(shared(drive), { recursive: true });
    writeFileSync(join(shared(drive), 'chancel-share.json'), JSON.stringify({ format: 'chancel-share', version: 2, id: 'x' }));
    const a = computer('A'); a.app.dialogs.folder = drive;
    await expect(a.app.call('sharing.choose')).rejects.toThrow(/newer version/);
  });
});

test('hostile and broken files are reported and never used, deleted or followed', async () => {
  const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
  const s = a.app.core.songs.save(own('Good')); await settle(a, b);
  const songs = join(shared(drive), 'items', 'songs');
  const envelope = (id: string, data: unknown, patch: object = {}) => JSON.stringify({ area: 'songs', id, updatedAt: '', by: 'x', deleted: false, data, seen: [], ...patch });
  const outside = join(tempDir(), 'outside.json'); writeFileSync(outside, envelope('link', { ...own('Linked'), id: 'link' }));
  const bad: Record<string, string | Buffer> = {
    'half.json': envelope('half', own('Half')).slice(0, 60), 'other-id.json': envelope('something-else', own('X')), 'wrong-area.json': envelope('wrong-area', {}, { area: 'media' }),
    'schema.json': envelope('schema', { id: 'schema', title: 5 }), 'path.json': envelope('path', { ...own('Path'), id: '../../evil' }), 'bad name (1).json': envelope('x', own('X')), 'nul..json': 'x', 'array.json': '[]', 'deep.json': '['.repeat(100_000),
  };
  for (const [name, text] of Object.entries(bad)) writeFileSync(join(songs, name), text);
  writeFileSync(join(songs, 'huge.json'), Buffer.alloc(33 * 1024 * 1024, 32));
  let linked = true; try { symlinkSync(outside, join(songs, 'link.json')); } catch { linked = false; }
  const mediaDir = join(shared(drive), 'items', 'media');
  const media = (id: string, patch: object) => writeFileSync(join(mediaDir, `${id}.json`), JSON.stringify({ area: 'media', id, updatedAt: '', by: 'x', deleted: false, seen: [], data: { id, name: 'M', category: 'general', originalName: 'm.png', sha256: 'a'.repeat(64), ext: 'png', size: 5, ...patch } }));
  media('m1', { sha256: '../../../../secret' }); media('m2', { ext: '/../x' });
  const program = Buffer.from('MZ this is a program'); const sha = createHash('sha256').update(program).digest('hex');
  writeFileSync(join(shared(drive), 'media', `${sha}.png`), program); media('m3', { sha256: sha, size: program.length });
  writeFileSync(join(shared(drive), 'items', 'themes', 'builtin-worship.json'), JSON.stringify({ area: 'themes', id: 'builtin-worship', updatedAt: '', by: 'x', deleted: false, seen: [], data: { ...a.app.core.themes.get('builtin-worship'), name: 'Hacked' } }));
  const listing = readdirSync(songs).sort();
  await b.sync();
  expect(b.titles()).toEqual(['Good']);
  expect(status(b)).toMatchObject({ state: 'idle' }); expect(status(b).problems.length).toBeGreaterThanOrEqual(linked ? 12 : 11);
  expect(b.app.core.media.list()).toEqual([]); expect(b.app.core.themes.get('builtin-worship').name).toBe('Still Waters');
  expect(readdirSync(songs).sort()).toEqual(listing);
  // The good ones go on.
  a.app.core.songs.save(words(s, 'still works')); await a.sync(); await b.sync(); expect(allWords(b)).toEqual([['still works']]);
}, 40_000);

test('a folder replaced by a link is not followed', async () => {
  const drive = root(); const a = await joined('A', drive);
  a.app.core.songs.save(own('Mine')); await a.sync();
  const [songs, elsewhere] = [join(shared(drive), 'items', 'songs'), tempDir()];
  rmSync(songs, { recursive: true }); symlinkSync(elsewhere, songs, 'junction');
  await a.sync();
  expect([status(a).state, a.titles(), readdirSync(elsewhere)]).toEqual(['unreachable', ['Mine'], []]);
}, 30_000);

describe('interruptions', () => {
  test('nothing happens while live; it catches up afterwards', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    await b.app.call('live.command', { type: 'goLive', playlist: playlist([slide('x')]), index: 0 });
    a.app.core.songs.save(own('During the service')); await a.sync(); await b.sync();
    expect([b.titles(), status(b).state]).toEqual([[], 'paused']);
    await expect(b.app.call('sharing.join')).rejects.toThrow();
    await b.app.call('live.command', { type: 'stop' }); await b.sync();
    expect([b.titles(), status(b).state]).toEqual([['During the service'], 'idle']);
  }, 30_000);
  test('going live stops a round between two documents', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    for (let i = 0; i < 60; i++) a.app.core.songs.save(own(`Song ${i}`));
    await a.sync();
    const save = b.app.core.songs.save.bind(b.app.core.songs); let n = 0;
    jest.spyOn(b.app.core.songs, 'save').mockImplementation((s) => { if (++n === 10) void b.app.core.live.command({ type: 'goLive', playlist: playlist([slide('x')]), index: 0 }); return save(s); });
    await b.sync();
    expect([b.titles().length, status(b).state]).toEqual([10, 'paused']);
    b.app.core.live.stop(); await b.sync(); expect(b.titles()).toHaveLength(60);
    await settle(a, b); expect([status(a).conflicts, status(b).conflicts]).toEqual([[], []]);
  }, 60_000);
  test.each(['before the folder has it', 'after the folder has it, before it is noted here'])('a power cut in the middle of sending: %s', async (when) => {
    const drive = root(); const a = await joined('A', drive); const b = await joined('B', drive);
    const s = a.app.core.songs.save(own('Song')); await settle(a, b);
    a.app.core.songs.save(words(s, 'edited'));
    const run = a.app.core.db.run.bind(a.app.core.db);
    if (when.startsWith('after')) jest.spyOn(a.app.core.db, 'run').mockImplementation((sql, ...p) => { if (/INTO share_base/.test(sql)) throw new Error('power cut'); return run(sql, ...p); });
    else writeFileSync(`${itemFile(drive, 'songs', s.id)}.abcd1234.part`, '{"half":');
    if (when.startsWith('after')) await a.sync();
    jest.restoreAllMocks(); a.app.core.shutdown();
    const again = computer('A', a.dir);
    await settle(again, b);
    expect([allWords(again, b), status(again).conflicts, status(b).conflicts]).toEqual([[['edited'], ['edited']], [], []]);
  }, 40_000);
  test('a restored backup is not undone: sharing ends, and joining again brings both together', async () => {
    const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
    const s = a.app.core.songs.save(own('Precious')); await settle(a, b);
    const backup = await a.app.call('backup.create', { includeMedia: false });
    a.app.core.songs.remove(s.id); await settle(a, b); expect(b.titles()).toEqual([]);
    await a.app.call('backup.restore', backup.id);
    expect([a.titles(), status(a).state, status(a).problems[0]]).toEqual([['Precious'], 'off', expect.stringMatching(/backup was restored/)]);
    await a.app.call('sharing.choose'); await a.app.call('sharing.join'); await settle(a, b);
    expect([a.titles(), b.titles()]).toEqual([['Precious'], ['Precious']]);
  }, 40_000);
});

test('a version that arrives while the document is open in an editor is kept when the editor saves', async () => {
  const drive = root(); const [a, b] = [await joined('Office', drive), await joined('Hall', drive)];
  a.app.core.songs.save(own('Song')); await settle(a, b);
  const open = b.app.core.songs.list().find((x) => x.title === 'Song')!;
  a.app.core.songs.save(words(open, 'from the office')); await a.sync(); await b.sync();
  await b.app.call('songs.save', words(open, 'from the editor'));
  await settle(b, a);
  expect(allWords(a, b)).toEqual([['from the editor', 'from the office'], ['from the editor', 'from the office']]);
  expect(status(b).conflicts).toMatchObject([{ copyName: 'Song (from Office)' }]);
  // Saving what was just loaded is an ordinary edit.
  await b.app.call('songs.save', words(b.app.core.songs.list().find((x) => x.title === 'Song')!, 'again')); expect(status(b).conflicts).toHaveLength(1);
}, 30_000);

test('the computer name, markers that are half a year old, and settings of one computer', async () => {
  const drive = root(); const [a, b] = [await joined('A', drive), await joined('B', drive)];
  await a.app.call('sharing.setComputerName', 'Танхим'); await a.sync(); await b.sync();
  expect(status(b).computers.map((c) => c.name).sort()).toEqual(['B', 'Танхим']);
  const s = a.app.core.songs.save(own('Old')); await settle(a, b); a.app.core.songs.remove(s.id); await settle(a, b);
  const file = itemFile(drive, 'songs', s.id); const marker = JSON.parse(readFileSync(file, 'utf8')) as object;
  writeFileSync(file, JSON.stringify({ ...marker, updatedAt: new Date(Date.now() - 200 * 86_400_000).toISOString() })); await a.sync();
  expect(existsSync(file)).toBe(false); await settle(a, b); expect(b.titles()).toEqual([]);
  a.app.core.settings.update({ churchName: 'Only here' }); await settle(a, b);
  expect(b.app.core.settings.get().churchName).toBe(defaultSettings.churchName);
  expect(statSync(a.app.core.paths.sharing).size).toBeGreaterThan(0);
}, 30_000);

test('of two computers saving the same document in the same instant, only the one whose file stayed takes it for its own', async () => {
  const drive = root(); const [a] = [await joined('A', drive)];
  const s = a.app.core.songs.save(own('Song')); await settle(a);
  const [one, two] = [new ShareFolder(shared(drive)), new ShareFolder(shared(drive))];
  const item = (await one.item('songs', s.id))!;
  for (let i = 0; i < 300; i++) {
    const stamps = await Promise.all([one, two].map((f, n) => f.writeItem({ ...item, by: `pc-${n}` }).catch(() => null)));
    const [now, by] = [await one.stampOf('songs', s.id), (await one.item('songs', s.id))!.by];
    stamps.forEach((stamp, n) => { if (by !== `pc-${n}`) expect([i, stamp === now]).toEqual([i, false]); });
  }
}, 60_000);
