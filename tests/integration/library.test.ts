import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Database, SCHEMA_VERSION } from '../../src/main/core/database';
import { decodeText } from '../../src/main/core/text';
import { isActive } from '../../src/main/modules/announcements';
import { defaultSettings, newSlide, uid, type Presentation } from '../../src/shared/model';
import { announcement, itemBase, section, service, slide, song, textElement } from '../fixtures';
import { openCore, tempDir } from './helpers';

const deck = (patch: Partial<Presentation> = {}): Presentation => ({ id: uid(), name: 'Deck', kind: 'sermon', themeId: null, songId: null, width: 1920, height: 1080, slides: [slide('1', { elements: [textElement('one'), textElement('two')], autoAdvanceSec: 2.5 }), slide('2')], createdAt: 'x', updatedAt: 'x', ...patch });

describe('database', () => {
  test('a new library is migrated, seeded once, and usable after a restart', () => {
    const dir = tempDir();
    const first = openCore(dir, { ffmpeg: false });
    expect(first.db.version).toBe(SCHEMA_VERSION);
    expect(first.songs.list().map((s) => s.title)).toEqual(['Amazing Grace', 'Holy, Holy, Holy', 'It Is Well with My Soul']);
    expect(first.songs.list().every((s) => s.copyright === 'Public domain' && s.author)).toBe(true);
    const template = first.services.list()[0]!;
    expect(template).toMatchObject({ name: 'Sunday service', isTemplate: true });
    expect(template.items).toHaveLength(9);
    for (const s of first.songs.list()) first.songs.remove(s.id);
    const [saved, presentation] = [first.songs.save(song({ title: 'Kept' })), first.presentations.save(deck())];
    first.shutdown();

    const second = openCore(dir, { ffmpeg: false });
    expect(second.songs.list()).toEqual([saved]);
    expect(second.presentations.get(presentation.id)).toEqual(presentation);
    expect(second.themes.list()).toHaveLength(9);
  });
  test('a failed migration or transaction leaves nothing half done', () => {
    const db = new Database(join(tempDir(), 'x.db'));
    db.open();
    expect(() => db.tx(() => { db.run("INSERT INTO meta VALUES ('a', '1')"); throw new Error('boom'); })).toThrow('boom');
    expect(db.get('SELECT * FROM meta')).toBeUndefined();
    db.close();
  });
  test('a library from a newer version is refused and left alone', () => {
    const file = join(tempDir(), 'x.db');
    const raw = new DatabaseSync(file); raw.exec('CREATE TABLE future (x); PRAGMA user_version = 999'); raw.close();
    expect(() => new Database(file).open()).toThrow(/newer version/);
    const again = new DatabaseSync(file); expect(again.prepare('SELECT count(*) AS n FROM future').get()).toMatchObject({ n: 0 }); again.close();
  });
  test('a restore cut off by a power failure finds the previous library again', () => {
    const file = join(tempDir(), 'x.db');
    const db = new Database(file); db.open(); db.run("INSERT INTO meta VALUES ('kept', '1')"); db.close();
    renameSync(file, `${file}.old`);
    db.open();
    expect(db.get('SELECT value FROM meta')).toMatchObject({ value: '1' });
    expect(existsSync(`${file}.old`)).toBe(false);
    db.close();
  });
});

describe('songs', () => {
  test('search ignores case, accents and punctuation, in Latin and Cyrillic; title matches come first', () => {
    const { songs } = openCore(undefined, { ffmpeg: false });
    const a = songs.save(song({ title: 'Ариун Ариун', sections: [section('v', 'Төгс Хүчит Эзэн Бурхан')] }));
    songs.save(song({ title: 'Other', sections: [section('v', 'You’re the café Lord’s mercy')] }));
    expect(songs.list({ query: 'АРИУН бурхан' }).map((s) => s.id)).toEqual([a.id]);
    expect(songs.list({ query: 'төгс хүч' })).toHaveLength(1);
    expect(songs.list({ query: 'youre CAFE lords' }).map((s) => s.title)).toEqual(['Other']);
    songs.save(song({ title: 'Aaa', sections: [section('v', 'zebra')] })); songs.save(song({ title: 'Zebra' }));
    expect(songs.list({ query: 'zebra' }).map((s) => s.title)).toEqual(['Zebra', 'Aaa']);
    expect(songs.list({ query: "zebra' --%_" })).toHaveLength(2);
    expect(songs.list({ query: '%ebra' })).toHaveLength(2);
  });
  test('the light list finds the same songs in the same order as whole songs, without the lyrics', () => {
    const { songs } = openCore(tempDir(), { ffmpeg: false });
    const kept = songs.save(song({ title: 'Ариун', category: 'Worship', sections: [section('a', 'Бурхан')], arrangements: [{ id: 'x', name: 'Short', sectionIds: ['a'] }] }));
    songs.setFavorite(kept.id, true);
    for (const filter of [{}, { query: 'бурхан' }, { query: 'grace' }, { category: 'Worship' }, { favorites: true }, { query: 'zzz' }]) expect(songs.names(filter).map((s) => s.id)).toEqual(songs.list(filter).map((s) => s.id));
    expect(songs.names({ favorites: true })).toEqual([{ id: kept.id, title: 'Ариун', author: kept.author, category: 'Worship', favorite: true, arrangements: [{ id: 'x', name: 'Short' }] }]);
  });
  test('filters, favourites and deletion', () => {
    const { songs, db } = openCore(undefined, { ffmpeg: false });
    const s = songs.save(song({ category: 'Christmas' }));
    songs.setFavorite(s.id, true);
    expect(songs.list({ favorites: true, category: 'Christmas' }).map((x) => x.id)).toEqual([s.id]);
    songs.remove(s.id);
    expect(songs.find(s.id)).toBeNull();
    expect(db.get('SELECT 1 FROM song_sections WHERE song_id = ?', s.id)).toBeUndefined();
    expect(() => songs.get(s.id)).toThrow('That song no longer exists.');
  });
  test('saving keeps order and the creation date, and drops deleted sections from arrangements', () => {
    const { songs } = openCore(undefined, { ffmpeg: false });
    const first = songs.save(song({ arrangements: [{ id: 'a', name: 'Full', sectionIds: ['v1', 'c', 'v1'] }] }));
    const next = songs.save({ ...first, createdAt: 'tampered', sections: [first.sections[1]!], title: ' Renamed ' });
    expect(next).toMatchObject({ title: 'Renamed', createdAt: first.createdAt, arrangements: [{ sectionIds: ['c'] }] });
    expect(() => songs.save({ ...first, sections: [section('x', 'a'), section('x', 'b')] })).toThrow(/same id/);
    expect(songs.get(first.id)).toEqual(next);
  });
});

describe('presentations', () => {
  test('list shows the count and first slide, and searches slide text', () => {
    const { presentations } = openCore(undefined, { ffmpeg: false });
    presentations.save(deck()); presentations.save(deck({ name: 'Empty', kind: 'general', slides: [] }));
    expect(presentations.list({ query: 'TWO' }).map((p) => [p.name, p.slideCount, p.firstSlide?.id])).toEqual([['Deck', 2, '1']]);
    expect(presentations.list({ kind: 'general' }).map((p) => [p.slideCount, p.firstSlide])).toEqual([[0, null]]);
  });
  test('a copy shares no ids with its original', () => {
    const { presentations } = openCore(undefined, { ffmpeg: false });
    const a = presentations.save(deck()); const b = presentations.duplicate(a.id);
    const ids = (p: Presentation) => [p.id, ...p.slides.flatMap((s) => [s.id, ...s.elements.map((e) => e.id)])];
    expect(ids(a).filter((x) => ids(b).includes(x))).toEqual([]);
    expect(b.name).toBe('Deck copy');
  });
  test('a rejected save changes nothing', () => {
    const { presentations } = openCore(undefined, { ffmpeg: false });
    const a = presentations.save(deck());
    expect(() => presentations.save({ ...a, name: 'x', slides: [slide('same'), slide('same')] })).toThrow(/same id/);
    expect(() => presentations.save({ ...a, name: '  ' })).toThrow();
    expect(presentations.get(a.id)).toEqual(a);
  });
  test('a theme adapts to another stage size', () => {
    const { presentations } = openCore(undefined, { ffmpeg: false });
    const p = presentations.save(deck({ width: 1024, height: 768, slides: [slide('1', { elements: [textElement('one')] })] }));
    const e = presentations.applyTheme(p.id, 'builtin-bible').slides[0]!.elements[0]!;
    expect(e.x + e.width).toBeLessThanOrEqual(1024);
    expect(presentations.get(p.id).themeId).toBe('builtin-bible');
  });
});

describe('themes and settings', () => {
  test('built-ins cannot be changed or deleted, but can be copied', () => {
    const { themes } = openCore(undefined, { ffmpeg: false });
    const t = themes.get('builtin-worship');
    expect(() => themes.save({ ...t, name: 'Mine', builtIn: false })).toThrow(/Built-in/);
    expect(() => themes.remove(t.id)).toThrow(/Built-in/);
    const copy = themes.duplicate(t.id);
    expect(copy).toMatchObject({ builtIn: false, name: 'Still Waters copy' });
    expect(themes.save({ ...copy, name: 'Mine' }).name).toBe('Mine');
  });
  test('deleting a default theme falls back to the built-in one', () => {
    const { themes, settings } = openCore(undefined, { ffmpeg: false });
    const copy = themes.duplicate('builtin-worship');
    settings.update({ defaultThemes: { ...defaultSettings.defaultThemes, song: copy.id } });
    expect(themes.forUse(null, 'song').id).toBe(copy.id);
    themes.remove(copy.id);
    expect(settings.get().defaultThemes.song).toBe('builtin-worship');
  });
  test('damaged or missing stored settings fall back one by one', () => {
    const { settings, db } = openCore(undefined, { ffmpeg: false });
    settings.update({ churchName: 'Найдвар', doubleTriggerGuardMs: 300 });
    db.run("INSERT INTO settings VALUES ('clickToLive', '\"maybe\"'), ('lyrics', '{\"linesPerSlide\":4}'), ('bible', '{oops'), ('removedLongAgo', '1')");
    settings.reload();
    expect(settings.get()).toEqual({ ...defaultSettings, churchName: 'Найдвар', doubleTriggerGuardMs: 300, lyrics: { ...defaultSettings.lyrics, linesPerSlide: 4 } });
  });
  test('two actions cannot share a key', () => {
    const { settings } = openCore(undefined, { ffmpeg: false });
    expect(() => settings.update({ shortcuts: { ...defaultSettings.shortcuts, logo: ['B'] } })).toThrow('B is already used for Black and Logo. Choose another key.');
    expect(settings.get().shortcuts).toEqual(defaultSettings.shortcuts);
  });
});

describe('announcements and services', () => {
  test('dates without a time cover the whole local day', () => {
    const a = announcement({ startsAt: '2025-03-01', expiresAt: '2025-03-02' });
    expect([new Date(2025, 1, 28, 23, 59), new Date(2025, 2, 1, 0, 0), new Date(2025, 2, 2, 23, 59), new Date(2025, 2, 3, 0, 0)].map((d) => isActive(a, d))).toEqual([false, true, true, false]);
    expect(isActive({ ...a, isTemplate: true }, new Date(2025, 2, 1))).toBe(false);
    expect(isActive(announcement(), new Date())).toBe(true);
  });
  test('an end before the start is refused', () => {
    const { announcements } = openCore(undefined, { ffmpeg: false });
    expect(() => announcements.save(announcement({ startsAt: '2025-03-02', expiresAt: '2025-03-01' }))).toThrow(/ends before/);
    expect(announcements.list()).toEqual([]);
  });
  test('a service round-trips and copies to a template with new ids and no date', () => {
    const { services } = openCore(undefined, { ffmpeg: false });
    const s = services.save(service([{ type: 'song', ...itemBase('Song'), songId: 'deleted', arrangementId: null }, { type: 'segment', ...itemBase('Prayer', 'opening-prayer'), showTitle: true }], { notes: 'n' }));
    const copy = services.duplicate(s.id, { asTemplate: true, name: 'Template' });
    expect(copy).toMatchObject({ isTemplate: true, date: null, name: 'Template', notes: 'n' });
    expect(copy.items.map((i) => i.title)).toEqual(['Song', 'Prayer']);
    expect(copy.items.some((i) => s.items.some((x) => x.id === i.id))).toBe(false);
    services.remove(s.id);
    expect(services.list().some((x) => x.id === s.id)).toBe(false);
  });
});

test('recent files follow renames and drop deleted documents', () => {
  const { recents, songs, presentations } = openCore(undefined, { ffmpeg: false });
  const [s, p] = [songs.save(song()), presentations.save(deck({ slides: [newSlide()] }))];
  recents.touch('song', s.id); recents.touch('presentation', p.id);
  songs.save({ ...s, title: 'Renamed' }); presentations.remove(p.id);
  expect(recents.list().map((r) => [r.type, r.name])).toEqual([['song', 'Renamed']]);
});

test('text files are decoded from UTF-8, UTF-16 and Windows Cyrillic', () => {
  expect(decodeText(Buffer.from('Бурхан', 'utf8'))).toBe('Бурхан');
  expect(decodeText(Buffer.from('\uFEFFБурхан', 'utf16le'))).toBe('Бурхан');
  expect(decodeText(Buffer.from([0xc1, 0xf3, 0xf0, 0xf5, 0xe0, 0xed]))).toBe('Бурхан');
  expect(decodeText(Buffer.from([0x63, 0x61, 0x66, 0xe9]))).toBe('café');
});
