import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Database } from '../../src/main/core/database';
import { MIGRATIONS } from '../../src/main/core/migrations';
import { defaultSettings, type Service } from '../../src/shared/model';
import { language, setLanguage } from '../../src/shared/i18n';
import { announcement, itemBase, playlist, section, service, slide, song } from '../fixtures';
import { makeAudio, makeImage, openApp, openCore, smallBible, tempDir, writeText } from './helpers';

afterEach(() => setLanguage('en'));
const audio = async (a: ReturnType<typeof openApp>, name = 'Pad.mp3') => (await a.core.media.import([{ path: makeAudio(join(tempDir(), name)) }])).imported[0]!;

test('a library made by 0.1 opens with everything in it, and a copy is kept', () => {
  const dir = tempDir(); const file = join(dir, 'graceland.db');
  const old = new DatabaseSync(file);
  old.exec(MIGRATIONS[0]!);
  old.exec(`PRAGMA user_version = 1;
    INSERT INTO songs VALUES ('s', 'Дуу', '', '', '', '', NULL, '', 1, NULL, 'дуу', 'дуу уг', '2025', '2025');
    INSERT INTO song_sections VALUES ('s', 'v', 0, 'verse', 'Verse 1', 'үг');
    INSERT INTO bible_translations VALUES ('t', 'TST', 'Test', '', '', 0, 1, 2); INSERT INTO bible_books VALUES ('t', 1, 'Эхлэл'); INSERT INTO bible_chapters VALUES ('t', 1, 1, 2);
    INSERT INTO bible_verses (translation_id, book, chapter, verse, text) VALUES ('t', 1, 1, 1, 'нэг'), ('t', 1, 1, 2, 'хоёр');
    INSERT INTO bible_passages VALUES ('p1', 't', 1, 1, '[1]', 1, 0, '2025-01-01'), ('p2', 't', 1, 1, '[1,2]', 0, 1, '2025-01-02');
    INSERT INTO services VALUES ('w', 'Sunday', NULL, 0, '', '2025', '2025');
    INSERT INTO service_items VALUES ('w', 'i', 0, 'bible', NULL, '{"type":"bible","id":"i","title":"R","segment":"scripture","durationSec":0,"notes":"","passage":{"translationId":"t","book":1,"chapter":1,"verses":[1]}}');
    INSERT INTO settings VALUES ('churchName', '"Our church"'), ('lyrics', '{"linesPerSlide":3,"fontSize":null,"align":null,"vAlign":null,"background":null,"showLabels":true,"showCopyright":true}');`);
  old.close();

  const c = openCore(dir, { ffmpeg: false });
  expect(c.db.version).toBe(MIGRATIONS.length);
  expect(c.songs.list()).toMatchObject([{ id: 's', favorite: true, sections: [{ text: 'үг', translation: '' }] }]);
  expect(c.bible.saved().map((s) => [s.reference, s.favorite, s.passage.to])).toEqual([['Эхлэл 1:1–2', false, null], ['Эхлэл 1:1', true, null]]);
  expect(c.bible.search('t', 'хоёр')).toHaveLength(1);
  expect(c.services.get('w').items).toMatchObject([{ music: null, passage: { verses: [1], to: null } }]);
  expect(c.playlists.service('w')).toMatchObject({ warnings: [], groups: [{ music: null }] });
  expect(c.settings.get()).toMatchObject({ churchName: 'Our church', language: 'en', music: defaultSettings.music, lyrics: { linesPerSlide: 3, showLabels: true, showTranslation: true }, bible: { secondTranslationId: null } });
  expect(c.db.integrityProblems()).toEqual([]);
  // The rebuilt table still follows its translation.
  c.bible.removeTranslation('t'); expect(c.db.all('SELECT * FROM bible_passages')).toEqual([]);
  const copy = new DatabaseSync(`${file}.v1.bak`, { readOnly: true });
  expect(copy.prepare('PRAGMA user_version').get()).toEqual({ user_version: 1 }); copy.close();
});

test('a library made by 0.2 opens unchanged', () => {
  const dir = tempDir(); const file = join(dir, 'graceland.db');
  const old = new DatabaseSync(file); for (const m of MIGRATIONS.slice(0, 2)) old.exec(m);
  old.exec(`PRAGMA user_version = 2; INSERT INTO songs VALUES ('s', 'Дуу', '', '', '', '', NULL, '', 1, NULL, 'дуу', 'дуу уг', '2025', '2025'); INSERT INTO song_sections VALUES ('s', 'v', 0, 'verse', 'Verse 1', 'үг', 'word');`); old.close();
  const c = openCore(dir, { ffmpeg: false });
  expect(c.songs.list()).toMatchObject([{ id: 's', favorite: true, sections: [{ text: 'үг', translation: 'word' }] }]);
  expect([c.db.version, existsSync(`${file}.v2.bak`), c.sharing.status().state, c.settings.get().network.enabled]).toEqual([MIGRATIONS.length, true, 'off', false]);
});

test('a new library and one opened twice are both at the latest version, without a needless copy', () => {
  const file = join(tempDir(), 'x.db');
  for (let i = 0; i < 2; i++) { const db = new Database(file); db.open(); expect(db.version).toBe(MIGRATIONS.length); db.close(); }
  expect(existsSync(`${file}.v1.bak`)).toBe(false);
});

describe('language', () => {
  test('follows the system until one is chosen; a new Mongolian library starts in Mongolian', () => {
    const dir = tempDir();
    const open = (locale: string) => { const c = openCore(dir, { ffmpeg: false, locale }); const r = [c.settings.get().language, language()]; return { c, r }; };
    const first = open('mn-MN');
    expect(first.r).toEqual(['mn', 'mn']);
    expect(first.c.services.list()[0]).toMatchObject({ name: 'Ням гаргийн цуглаан', items: expect.arrayContaining([expect.objectContaining({ title: 'Номлол' })]) });
    expect(first.c.themes.get('builtin-bible').name).toBe('Vellum');
    first.c.shutdown();
    const second = open('en-US'); expect(second.r).toEqual(['en', 'en']);
    second.c.settings.update({ language: 'mn' }); second.c.shutdown();
    expect(open('de').r).toEqual(['mn', 'mn']);
  });
  test('errors come in the language of the moment', async () => {
    const a = openApp();
    await a.call('settings.update', { language: 'mn' });
    expect(await a.raw('songs.get', 'nope')).toEqual({ ok: false, message: 'Энэ дуу байхгүй болсон байна.' });
    expect(await a.raw('songs.save', { ...song(), title: ' ' })).toEqual({ ok: false, message: 'Хадгалж чадсангүй. гарчиг: нэр оруулна уу' });
    await a.call('settings.update', { language: 'en' });
    expect(await a.raw('songs.get', 'nope')).toMatchObject({ message: 'That song no longer exists.' });
  });
});

test('the second language of a song is kept, searched, and read from OpenLyrics by verse name', async () => {
  const a = openApp();
  const s = a.core.songs.save(song({ title: 'X', sections: [{ ...section('v', 'үг'), translation: 'Glorious word' }] }));
  expect(a.core.songs.get(s.id).sections[0]!.translation).toBe('Glorious word');
  expect(a.core.songs.list({ query: 'glorious' })).toHaveLength(1);
  a.dialogs.open = [writeText(join(tempDir(), 'x.xml'), `<song><properties><titles><title>T</title></titles></properties><lyrics>
    <verse name="v1" lang="mn"><lines>нэг<br/>хоёр</lines></verse><verse name="c" lang="mn"><lines>дахилт</lines></verse>
    <verse name="c" lang="en"><lines>chorus</lines></verse><verse name="v1" lang="en"><lines>one<br/>two</lines></verse><verse name="v1" lang="en" translit="fr"><lines>non</lines></verse></lyrics></song>`)];
  const { ids } = (await a.call('songs.import'))!;
  expect(a.core.songs.get(ids[0]!).sections.map((x) => [x.label, x.text, x.translation])).toEqual([['Verse 1', 'нэг\nхоёр', 'one\ntwo'], ['Chorus', 'дахилт', 'chorus']]);
});

describe('readings', () => {
  const long = Array.from({ length: 150 }, (_, i) => `v${i + 1}`);
  const books = [{ number: 43, name: 'John', chapters: [['a1', 'a2', 'a3'], ['b1', '', 'b3'], ['c1']] }, { number: 19, name: 'Psalms', chapters: [long, long] }];
  const setup = async () => {
    const a = openApp();
    const one = await a.core.bible.importTranslation(smallBible({ books }));
    const two = await a.core.bible.importTranslation(smallBible({ code: 'TWO', name: 'Second', books: [{ number: 43, name: 'Иохан', chapters: [['А1', 'А2', 'А3'], ['Б1', 'Б2']] }] }));
    const passage = (patch: object = {}) => ({ translationId: one.id, book: 43, chapter: 1, verses: [3], to: { chapter: 2, verse: 3 }, ...patch });
    return { a, one, two, passage };
  };
  test('run across chapters, are remembered with their end, and are told apart in history', async () => {
    const { a, passage } = await setup();
    const r = a.core.bible.resolve(passage());
    expect(r).toMatchObject({ reference: 'John 1:3–2:3', verses: [3], to: { chapter: 2, verse: 3 }, second: null, content: [{ chapter: 1, verse: 3 }, { chapter: 2, verse: 1 }, { chapter: 2, verse: 3 }] });
    a.core.bible.resolve(passage({ to: null })); a.core.bible.setFavorite(passage(), true); a.core.bible.resolve(passage());
    expect(a.core.bible.saved().map((s) => [s.reference, s.favorite, s.passage.to]).sort()).toEqual([['John 1:3', false, null], ['John 1:3–2:3', true, { chapter: 2, verse: 3 }]]);
    // An end past the chapter's last verse is what is really there; one chapter needs no end.
    expect(a.core.bible.resolve(passage({ to: { chapter: 2, verse: 99 } })).to).toEqual({ chapter: 2, verse: 3 });
    expect(a.core.bible.resolve(passage({ verses: [1], to: { chapter: 1, verse: 2 } }))).toMatchObject({ verses: [1, 2], to: null, reference: 'John 1:1–2' });
    const p = a.core.playlists.bible(passage(), { themeId: null, options: { ...defaultSettings.bible, versesPerSlide: 1 } });
    expect(p.slides.map((s) => s.label)).toEqual(['John 1:3', 'John 2:1', 'John 2:3']);
    expect(a.core.playlists.bible(passage({ to: null }), { themeId: null, options: null }).source.id).not.toBe(p.source.id);
  });
  test('impossible or far too long ones are refused', async () => {
    const { a, passage } = await setup();
    for (const [bad, message] of [
      [{ chapter: 2, verses: [1], to: { chapter: 1, verse: 1 } }, /ends before/], [{ to: { chapter: 1, verse: 1 } }, /ends before/], [{ to: { chapter: 9, verse: 1 } }, /has only 3 chapters/], [{ chapter: 7, to: null }, /is not in Test Bible/],
      [{ book: 19, verses: [1], to: { chapter: 2, verse: 51 } }, /longer than 200/],
    ] as const) expect(() => a.core.bible.resolve(passage(bad as object))).toThrow(message);
    expect(a.core.bible.resolve(passage({ book: 19, verses: [1], to: { chapter: 2, verse: 50 } })).content).toHaveLength(200);
  });
  test('a second translation goes along verse by verse; a missing one is reported', async () => {
    const { a, one, two, passage } = await setup();
    const o = (secondTranslationId: string | null) => ({ themeId: null, options: { ...defaultSettings.bible, secondTranslationId } });
    expect(a.core.bible.resolve(passage(), { second: two.id }).second).toMatchObject({ translationCode: 'TWO', content: [{ chapter: 1, verse: 3, text: 'А3' }, { chapter: 2, verse: 1, text: 'Б1' }] });
    const both = a.core.playlists.bible(passage(), o(two.id));
    expect(both.warnings).toEqual([]);
    expect(both.slides[0]!.elements.map((e) => e.role)).toEqual(['scripture', 'translation', 'reference']);
    expect(both.slides.map((s) => s.id)).toEqual(a.core.playlists.bible(passage(), o(null)).slides.slice(0, both.slides.length).map((s) => s.id));
    expect(a.core.playlists.bible(passage(), o(one.id)).warnings).toEqual([]);
    for (const [p, second] of [[passage(), 'gone'], [passage({ book: 19, verses: [1], to: null }), two.id]] as const) expect(a.core.playlists.bible(p, o(second)).warnings).toEqual([expect.stringMatching(/^The second Bible translation is not/)]);
    // A service keeps what was chosen for each item, whatever the setting says. The setting goes with its translation.
    await a.call('settings.update', { bible: { ...defaultSettings.bible, secondTranslationId: two.id } });
    expect((await a.call('bible.resolve', passage())).second?.translationCode).toBe('TWO');
    const w = a.core.services.save(service([null, two.id].map((id) => ({ type: 'bible', secondTranslationId: id, ...itemBase('R'), passage: passage() }))));
    const shown = a.core.playlists.service(w.id);
    expect(shown.groups.map((g) => shown.slides[g.start]!.elements.length)).toEqual([2, 3]);
    await a.call('bible.removeTranslation', two.id);
    expect(a.core.settings.get().bible.secondTranslationId).toBeNull();
  });
});

test('a service file carries readings with an end, translations and background music', async () => {
  const [a, b] = [openApp(), openApp()];
  const books = [{ number: 1, name: 'G', chapters: [['a', 'b'], ['c']] }];
  const t = await a.core.bible.importTranslation(smallBible({ books })); await b.core.bible.importTranslation(smallBible({ books }));
  const pad = await audio(a); const s = a.core.songs.save(song({ sections: [{ ...section('v', 'үг'), translation: 'secondwords' }] }));
  const original = a.core.services.save(service([
    { type: 'bible', secondTranslationId: null, ...itemBase('Reading'), passage: { translationId: t.id, book: 1, chapter: 1, verses: [2], to: { chapter: 2, verse: 1 } }, music: { action: 'play', mediaIds: [pad.id, 'gone'] } },
    { type: 'song', ...itemBase('Song'), songId: s.id, arrangementId: null, music: { action: 'stop' } }, { type: 'segment', ...itemBase('Prayer'), showTitle: true, music: { action: 'play', mediaIds: ['gone'] } },
  ]));
  expect(a.core.media.usage(pad.id)).toEqual(['Sunday (service)']);
  expect(a.core.playlists.service(original.id).warnings).toEqual(['Reading: a piece of its background music has been deleted.', 'Prayer: a piece of its background music has been deleted.']);
  const file = join(tempDir(), 's.Graceland'); a.dialogs.save = file; await a.call('services.export', original.id);
  b.dialogs.open = [file];
  const r = (await b.call('services.import'))!;
  expect(r.warnings).toEqual(['One media file is missing from the import and was left out.']);
  const items: Service['items'] = b.core.services.get(r.ids[0]!).items;
  const copy = b.core.media.list({ type: 'audio' })[0]!;
  expect(items.map((i) => i.music)).toEqual([{ action: 'play', mediaIds: [copy.id] }, { action: 'stop' }, null]);
  expect(items[0]).toMatchObject({ passage: { to: { chapter: 2, verse: 1 } } });
  expect(b.core.songs.list({ query: 'secondwords' })).toHaveLength(1);
}, 30_000);

describe('messages, timers and music through the app', () => {
  test('a message or countdown opens the audience window; ending it does not close it', async () => {
    const a = openApp();
    expect(await a.call('overlay.showMessage', { text: ' Hello ', position: 'top', style: 'ticker', durationSec: null })).toMatchObject({ live: false, message: { text: 'Hello' }, output: { open: true } });
    expect(await a.call('overlay.clearMessage')).toMatchObject({ message: null, output: { open: true } });
    a.displays.close();
    const start = { label: '', durationSec: 60, endsAt: null, mode: 'full' as const, doneText: '', themeId: 'builtin-event', warnSec: 5 };
    expect(await a.call('timers.start', { ...start, kind: 'stage' })).toMatchObject({ stageTimer: { warnMs: 5000 }, countdown: null, output: { open: false } });
    const s = await a.call('timers.start', { ...start, kind: 'audience' });
    expect(s).toMatchObject({ countdown: { look: { background: a.core.themes.get('builtin-event').background } }, output: { open: true } });
    expect(await a.raw('timers.start', { ...start, kind: 'audience', endsAt: '2020-01-01T00:00:00Z' })).toMatchObject({ ok: false, message: 'Give the timer either a length or an end time.' });
    expect(await a.raw('overlay.showMessage', { text: '  ', position: 'top', style: 'bar', durationSec: null })).toEqual({ ok: false, message: 'That could not be saved. text: this cannot be empty.' });
    expect(await a.call('timers.stop', 'audience')).toMatchObject({ countdown: null, stageTimer: { warnMs: 5000 }, output: { open: true } });
  });
  test('they survive a crash as part of the session', async () => {
    const dir = tempDir(); const a = openApp(dir);
    await a.call('live.command', { type: 'goLive', playlist: playlist([slide('a')]), index: 0 });
    await a.call('overlay.showMessage', { text: 'Hi', position: 'bottom', style: 'bar', durationSec: null });
    await a.call('timers.start', { kind: 'audience', label: 'L', durationSec: 600, endsAt: null, mode: 'corner', doneText: 'Now', themeId: null, warnSec: 0 });
    a.core.flushSession();
    const b = openApp(dir);
    expect(await b.call('live.resumeSession')).toMatchObject({ message: { text: 'Hi' }, countdown: { mode: 'corner', doneText: 'Now', endsAt: a.core.live.state.countdown!.endsAt }, stageTimer: null });
  });
  test('only sound is played, what is playing cannot be deleted, and a restore stops it', async () => {
    const a = openApp(); const pad = await audio(a);
    const picture = (await a.core.media.import([{ path: makeImage(join(tempDir(), 'a.png')) }])).imported[0]!;
    await expect(a.call('music.play', { mediaIds: [picture.id, 'gone'], index: 0 })).rejects.toThrow(/no longer in the media library/);
    expect(await a.call('music.play', { mediaIds: [picture.id, pad.id], index: 1 })).toMatchObject({ playing: true, index: 0, tracks: [{ mediaId: pad.id, name: 'Pad' }] });
    await expect(a.call('media.remove', pad.id)).rejects.toThrow(/background music right now/);
    await a.call('music.setVolume', 0.25); a.core.music.dispose();
    expect(a.core.settings.get().music).toMatchObject({ volume: 0.25, duck: true });
    await a.call('music.play', { mediaIds: [pad.id], index: 0 });
    const backup = await a.call('backup.create', { includeMedia: false });
    await a.call('backup.restore', backup.id);
    expect(await a.call('music.state')).toMatchObject({ playing: false, tracks: [], volume: 0.25 });
  }, 30_000);
  test('a service starts and stops it, and a missing file never holds up the slides', async () => {
    const a = openApp(); const pad = await audio(a);
    await a.call('settings.update', { doubleTriggerGuardMs: 0, music: { ...defaultSettings.music, fadeSec: 0 } });
    const w = a.core.services.save(service([
      { type: 'segment', ...itemBase('One'), showTitle: true, music: { action: 'play', mediaIds: [pad.id] } }, { type: 'segment', ...itemBase('Two'), showTitle: true }, { type: 'segment', ...itemBase('Three'), showTitle: true, music: { action: 'play', mediaIds: ['gone'] } },
      { type: 'segment', ...itemBase('Four'), showTitle: true, music: { action: 'stop' } },
    ]));
    a.core.announcements.save(announcement());
    await a.call('live.command', { type: 'goLive', playlist: await a.call('services.toPlaylist', w.id), index: 0 });
    expect(a.core.music.state.playing).toBe(true);
    expect(a.events.some(([e]) => e === 'music.state')).toBe(true);
    await a.call('live.command', { type: 'next' });
    expect((await a.call('live.command', { type: 'next' })).index).toBe(2);
    expect(a.core.music.state).toMatchObject({ playing: true, problem: expect.stringMatching(/no longer/) });
    await a.call('live.command', { type: 'next' });
    await new Promise((r) => setTimeout(r, 20));
    expect(a.core.music.state).toMatchObject({ playing: false, tracks: [] });
  }, 30_000);
});
