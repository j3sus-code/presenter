import { join } from 'node:path';
import type { Playlist } from '../../src/shared/live';
import { defaultSettings, uid, type Presentation, type Slide } from '../../src/shared/model';
import { announcement, imageElement, itemBase, section, service, slide, song, textElement } from '../fixtures';
import { makeAudio, makeImage, makeVideo, openCore, smallBible, tempDir } from './helpers';

const core = () => openCore(undefined, { ffmpeg: false });
const text = (s: Slide | undefined) => (s?.elements ?? []).flatMap((e) => (e.type === 'text' ? [e.text] : [])).join(' | ');
const deck = (patch: Partial<Presentation>): Presentation => ({ id: uid(), name: 'Deck', kind: 'general', themeId: null, songId: null, width: 1920, height: 1080, slides: [], createdAt: '', updatedAt: '', ...patch });
/** Rules every playlist must follow, whatever it was made from. */
function sound(p: Playlist): Playlist {
  expect(p.groups.length).toBeGreaterThan(0);
  let at = 0;
  for (const g of p.groups) { expect(g.start).toBe(at); expect(g.count).toBeGreaterThan(0); at += g.count; }
  expect(at).toBe(p.slides.length);
  expect(new Set(p.slides.map((s) => s.id)).size).toBe(p.slides.length);
  for (const s of p.slides) expect([s.id, ...s.elements.map((e) => e.id)].every((id) => id.length <= 64)).toBe(true);
  return p;
}

describe('songs', () => {
  test('ids are stable, repeats are distinct, and editing one section keeps the others', () => {
    const { songs, playlists } = core();
    const s = songs.save(song({ sections: [section('v1', 'a\nb\nc\nd'), section('c', 'x\ny')], arrangements: [{ id: 'a', name: 'n', sectionIds: ['v1', 'c', 'v1', 'c'] }] }));
    const first = sound(playlists.song(s.id, 'a'));
    expect(first.slides).toHaveLength(6);
    expect(sound(playlists.song(s.id, 'a')).slides).toEqual(first.slides);
    songs.save({ ...s, sections: [section('v1', 'a\nb\nc\nd\n\nnew'), section('c', 'x\ny')] });
    const second = sound(playlists.song(s.id, 'a'));
    expect(second.slides).toHaveLength(8);
    expect(first.slides.every((x) => second.slides.some((y) => y.id === x.id))).toBe(true);
  });
  test('credits appear once; lyric settings and the song’s own theme apply', () => {
    const { songs, playlists, settings } = core();
    settings.update({ lyrics: { ...defaultSettings.lyrics, linesPerSlide: 1 } });
    const s = songs.save(song({ themeId: 'builtin-christmas' }));
    const p = playlists.song(s.id, null);
    expect(p.slides.map((x) => text(x))).toEqual(['one | A. Writer · © 2020 Church · CCLI 123', 'two', 'three', 'four']);
    expect(p.slides[0]!.background).toMatchObject({ angle: 200 });
  });
  test('a song without words gives one blank slide and a warning', () => {
    const { songs, playlists } = core();
    const p = sound(playlists.song(songs.save(song({ sections: [] })).id, null));
    expect([p.slides.length, p.slides[0]!.elements.length, p.warnings]).toEqual([1, 0, ['This song has no lyrics yet.']]);
  });
  test('a presentation can be made from chosen sections', () => {
    const { songs, playlists, presentations } = core();
    const s = songs.save(song());
    const p = playlists.createFromSong(s.id, { arrangementId: null, sectionIds: ['c'], themeId: 'builtin-youth', options: null });
    expect(presentations.get(p.id)).toMatchObject({ kind: 'song', songId: s.id, themeId: 'builtin-youth', name: s.title });
    expect(p.slides.map((x) => x.label)).toEqual(['Chorus']);
    expect(() => playlists.createFromSong(songs.save(song({ sections: [] })).id, { arrangementId: null, sectionIds: null, themeId: null, options: null })).toThrow(/no lyrics/);
  });
});

test('scripture playlists are stable and named', async () => {
  const { bible, playlists } = core();
  const { id } = await bible.importTranslation(smallBible());
  const p = { translationId: id, book: 1, chapter: 1, verses: [1, 2], to: null };
  const a = sound(playlists.bible(p, { themeId: null, options: { ...defaultSettings.bible, versesPerSlide: 1 } }));
  expect(a).toMatchObject({ title: 'Эхлэл 1:1–2 (TST)', source: { type: 'bible' } });
  expect(a.slides.map(text)).toEqual(['1 Эхэндээ Бурхан тэнгэр, газрыг бүтээжээ. | Эхлэл 1:1 (TST)', '2 Байгаль ёс тогтов. | Эхлэл 1:2 (TST)']);
  expect(playlists.bible(p, { themeId: 'builtin-easter', options: { ...defaultSettings.bible, versesPerSlide: 1 } }).slides.map((s) => s.id)).toEqual(a.slides.map((s) => s.id));
  expect(playlists.createFromPassage(p, { themeId: null, options: null })).toMatchObject({ kind: 'bible', themeId: 'builtin-bible' });
});

test('announcements: active ones only, and one blank slide when there are none', () => {
  const { announcements, playlists } = core();
  expect(sound(playlists.announcement(null)).warnings).toEqual(['No announcements are active on this date.']);
  announcements.save(announcement({ title: 'Now' })); announcements.save(announcement({ title: 'Past', expiresAt: '2001-01-01' })); announcements.save(announcement({ title: 'Template', isTemplate: true }));
  const later = announcements.save(announcement({ title: 'Later', startsAt: '2999-01-01' }));
  const p = sound(playlists.announcement(null));
  expect(p.slides.map((s) => [s.label, s.autoAdvanceSec])).toEqual([['Now', 8]]);
  expect(p.groups[0]!.kind).toBe('announcement');
  expect(playlists.announcement(later.id).slides).toHaveLength(1);
});

test('media: picture, looping background, and sound with its title', async () => {
  const dir = tempDir(); const c = openCore();
  const { imported } = await c.media.import([makeImage(join(dir, 'a.png')), makeVideo(join(dir, 'b.mp4'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac'), makeAudio(join(dir, 'Prelude.mp3'))].map((path) => ({ path })));
  const [image, video, audio] = imported.map((a) => a.id) as [string, string, string];
  expect(sound(c.playlists.mediaAsset(image)).slides[0]!.elements).toMatchObject([{ type: 'image', mediaId: image, fit: 'contain' }]);
  expect(c.playlists.mediaAsset(video).slides[0]!.elements).toMatchObject([{ type: 'video', loop: false, muted: false }]);
  c.media.update(video, { category: 'loop' });
  expect(c.playlists.mediaAsset(video).slides[0]!.elements).toMatchObject([{ loop: true }]);
  const sounds = sound(c.playlists.mediaAsset(audio)).slides[0]!;
  expect(text(sounds)).toBe('Prelude');
  expect(sounds.elements[1]).toMatchObject({ type: 'video', mediaId: audio, muted: false });
}, 40_000);

test('the default background applies to default themes only', async () => {
  const c = core();
  const { imported } = await c.media.import([{ path: makeImage(join(tempDir(), 'a.png')) }]);
  c.settings.update({ defaultBackgroundMediaId: imported[0]!.id });
  expect(c.themes.forUse(null, 'song').background).toMatchObject({ type: 'image', mediaId: imported[0]!.id });
  expect(c.themes.forUse('builtin-bible', 'song').background.type).toBe('gradient');
  c.settings.update({ defaultBackgroundMediaId: 'gone' });
  expect(c.themes.forUse(null, 'song').background.type).toBe('gradient');
}, 20_000);

describe('services', () => {
  test('every kind of item resolves, missing ones warn, and the order is kept', async () => {
    const c = core();
    const { id: translationId } = await c.bible.importTranslation(smallBible());
    const s = c.songs.save(song({ title: 'Song A' }));
    const p = c.presentations.save(deck({ width: 1024, height: 768, slides: [slide('1', { elements: [{ ...textElement('wide'), width: 1024, height: 768 }] }), slide('2', { elements: [imageElement('gone')] })] }));
    c.announcements.save(announcement({ title: 'On the day', startsAt: '2025-01-05', expiresAt: '2025-01-05' })); c.announcements.save(announcement({ title: 'Other day', startsAt: '2025-02-01' }));
    const saved = c.services.save(service([
      { type: 'segment', ...itemBase('Welcome', 'welcome'), showTitle: true }, { type: 'segment', ...itemBase('Silence', 'opening-prayer'), showTitle: false },
      { type: 'song', ...itemBase('A'), songId: s.id, arrangementId: 'gone' }, { type: 'song', ...itemBase('Again'), songId: s.id, arrangementId: null }, { type: 'song', ...itemBase('Lost song'), songId: 'gone', arrangementId: null },
      { type: 'bible', secondTranslationId: null, ...itemBase('Reading', 'scripture'), passage: { translationId, book: 1, chapter: 1, verses: [1], to: null } }, { type: 'bible', secondTranslationId: null, ...itemBase('Lost reading'), passage: { translationId: 'gone', book: 1, chapter: 1, verses: [1], to: null } },
      { type: 'presentation', ...itemBase('Talk', 'sermon'), presentationId: p.id }, { type: 'presentation', ...itemBase('Lost talk'), presentationId: 'gone' }, { type: 'media', ...itemBase('Lost media'), mediaId: 'gone' },
      { type: 'announcement', ...itemBase('News', 'announcements'), announcementId: null }, { type: 'announcement', ...itemBase('Lost news'), announcementId: 'gone' },
    ]));
    const list = sound(c.playlists.service(saved.id));
    expect(list.groups.map((g) => [g.title, g.kind, g.count])).toEqual([
      ['Welcome', 'segment', 1], ['Silence', 'segment', 1], ['A', 'song', 2], ['Again', 'song', 2], ['Lost song', 'song', 1], ['Reading', 'bible', 1], ['Lost reading', 'bible', 1],
      ['Talk', 'presentation', 2], ['Lost talk', 'presentation', 1], ['Lost media', 'media', 1], ['News', 'announcement', 1], ['Lost news', 'announcement', 1],
    ]);
    const slideOf = (title: string) => list.slides[list.groups.find((g) => g.title === title)!.start]!;
    expect([text(slideOf('Welcome')), text(slideOf('Silence')), text(slideOf('News'))]).toEqual(['Welcome', '', 'On the day | Bring food']);
    expect(slideOf('Silence').background).toEqual(c.themes.get('builtin-prayer').background);
    expect(slideOf('Talk').elements[0]).toMatchObject({ x: 240, width: 1440, height: 1080 });
    expect(list.warnings).toHaveLength(7);
    for (const t of ['A:', 'Lost song:', 'Lost reading:', 'Talk:', 'Lost talk:', 'Lost media:', 'Lost news:']) expect(list.warnings.some((w) => w.startsWith(t))).toBe(true);
    expect(c.bible.saved()).toEqual([]);
    expect(c.playlists.service(saved.id).slides).toEqual(list.slides);
  });
  test('moving an item keeps the ids of its slides', () => {
    const c = core(); const s = c.songs.save(song());
    const [a, b] = [{ type: 'song' as const, ...itemBase('A'), songId: s.id, arrangementId: null }, { type: 'segment' as const, ...itemBase('B'), showTitle: true }];
    const saved = c.services.save(service([a, b]));
    const before = c.playlists.service(saved.id).slides.map((x) => x.id);
    c.services.save({ ...saved, items: [b, a] });
    expect(c.playlists.service(saved.id).slides.map((x) => x.id)).toEqual([before[2], before[0], before[1]]);
  });
  test('an empty service and an empty presentation still have a slide', () => {
    const c = core();
    expect(sound(c.playlists.service(c.services.save(service([])).id)).warnings).toEqual(['This service has no items yet.']);
    expect(sound(c.playlists.presentation(c.presentations.save(deck({})).id)).warnings).toEqual(['This presentation has no slides yet.']);
  });
});
