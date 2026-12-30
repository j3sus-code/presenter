import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ZipReader } from '../../src/main/core/zip';
import { uid, type Presentation } from '../../src/shared/model';
import { announcement, imageElement, itemBase, service, slide, song, textElement } from '../fixtures';
import { makeImage, makeZip, openApp, smallBible, tempDir, writeText } from './helpers';

const deck = (patch: Partial<Presentation>): Presentation => ({ id: uid(), name: 'Deck', kind: 'sermon', themeId: null, songId: null, width: 1920, height: 1080, slides: [], createdAt: '', updatedAt: '', ...patch });

describe('.chancel files', () => {
  test('a presentation arrives with its pictures and theme, and new ids', async () => {
    const dir = tempDir(); const [a, b] = [openApp(), openApp()];
    const picture = (await a.core.media.import([{ path: makeImage(join(dir, 'Logo.png')) }])).imported[0]!;
    a.core.media.update(picture.id, { name: 'Our logo', category: 'logo' });
    const theme = a.core.themes.save({ ...a.core.themes.duplicate('builtin-worship'), name: 'Ours', background: { type: 'image', mediaId: picture.id, fit: 'cover', dim: 0.5 } });
    const p = a.core.presentations.save(deck({ name: 'Talk: 1/2?', themeId: theme.id, slides: [slide('1', { elements: [textElement('hello'), imageElement(picture.id)], background: theme.background })] }));
    a.dialogs.save = join(dir, 'talk.chancel');
    expect(await a.call('presentations.export', p.id)).toEqual({ path: a.dialogs.save });
    expect(a.dialogs.suggested).toBe('Talk 1 2.chancel');

    b.dialogs.open = [a.dialogs.save];
    const r = (await b.call('presentations.import'))!;
    expect(r).toMatchObject({ imported: 1, names: ['Talk: 1/2?'], warnings: [] });
    const copy = b.core.presentations.get(r.ids[0]!);
    const media = b.core.media.list()[0]!;
    expect(media).toMatchObject({ name: 'Logo', originalName: 'Logo.png', category: 'logo', width: 64 });
    expect(copy.id).not.toBe(p.id);
    expect(copy.slides[0]).toMatchObject({ background: { mediaId: media.id }, elements: [{ text: 'hello' }, { mediaId: media.id }], notes: 'secret 1' });
    expect(b.core.themes.get(copy.themeId!)).toMatchObject({ name: 'Ours', background: { mediaId: media.id }, builtIn: false });
    expect(readFileSync(b.core.media.file(media.id, 'asset')!.path).equals(readFileSync(join(dir, 'Logo.png')))).toBe(true);
    expect(readdirSync(b.core.paths.temp)).toEqual([]);
    await b.call('presentations.import');
    expect(b.core.media.list()).toHaveLength(1);
    expect(b.core.presentations.list()).toHaveLength(2);
  }, 30_000);

  test('songs round-trip', async () => {
    const dir = tempDir(); const [a, b] = [openApp(), openApp()];
    const s = a.core.songs.save(song({ title: 'Дуу', arrangements: [{ id: 'x', name: 'Full', sectionIds: ['v1', 'c', 'v1'] }] }));
    a.dialogs.save = join(dir, 's.chancel'); await a.call('songs.export', [s.id]);
    b.dialogs.open = [a.dialogs.save];
    const { ids } = (await b.call('songs.import'))!;
    expect(b.core.songs.get(ids[0]!)).toEqual({ ...s, id: ids[0], createdAt: expect.any(String), updatedAt: expect.any(String) });
  });

  test('a service brings everything it uses; importing it twice does not duplicate songs or announcements', async () => {
    const dir = tempDir(); const [a, b] = [openApp(), openApp()];
    const picture = (await a.core.media.import([{ path: makeImage(join(dir, 'a.png')) }])).imported[0]!;
    const bibleA = await a.core.bible.importTranslation(smallBible()); const bibleB = await b.core.bible.importTranslation(smallBible());
    const s = a.core.songs.save(song({ arrangements: [{ id: 'arr', name: 'Full', sectionIds: ['c', 'v1'] }] }));
    const p = a.core.presentations.save(deck({ slides: [slide('1')] }));
    a.core.announcements.save(announcement({ title: 'News', imageMediaId: picture.id }));
    const passage = (translationId: string) => ({ translationId, book: 1, chapter: 1, verses: [1], to: null });
    const original = a.core.services.save(service([
      { type: 'song', ...itemBase('Song'), songId: s.id, arrangementId: 'arr' }, { type: 'presentation', ...itemBase('Talk'), presentationId: p.id }, { type: 'media', ...itemBase('Picture'), mediaId: picture.id },
      { type: 'bible', secondTranslationId: null, ...itemBase('Reading'), passage: passage(bibleA.id) }, { type: 'announcement', ...itemBase('News'), announcementId: null }, { type: 'song', ...itemBase('Gone'), songId: 'gone', arrangementId: null },
    ]));
    a.dialogs.save = join(dir, 'x.chancel'); await a.call('services.export', original.id);
    b.dialogs.open = [a.dialogs.save];
    const first = (await b.call('services.import'))!;
    expect(first.warnings).toEqual(['“Gone” refers to something that is not in the file.']);
    const list = b.core.playlists.service(first.ids[0]!);
    expect(list.groups.map((g) => [g.title, g.count])).toEqual([['Song', 2], ['Talk', 1], ['Picture', 1], ['Reading', 1], ['News', 1], ['Gone', 1]]);
    expect(list.slides[0]!.label).toBe('Chorus');
    expect(list.warnings).toHaveLength(1);
    const reading = b.core.services.get(first.ids[0]!).items[3]!;
    expect(reading.type === 'bible' && reading.passage.translationId).toBe(bibleB.id);
    const songs = b.core.songs.list().length;
    const announcements = b.core.announcements.list().length;
    const second = (await b.call('services.import'))!;
    expect(b.core.songs.list()).toHaveLength(songs);
    expect(b.core.announcements.list()).toHaveLength(announcements);
    expect(b.core.playlists.service(second.ids[0]!).groups.map((g) => g.count)).toEqual([2, 1, 1, 1, 1, 1]);
    expect(b.core.playlists.service(second.ids[0]!).slides[0]!.label).toBe('Chorus');
  }, 30_000);

  test('a file of another kind says where it belongs; cancelling does nothing', async () => {
    const dir = tempDir(); const a = openApp();
    a.dialogs.save = join(dir, 't.chancel'); await a.call('themes.export', 'builtin-easter');
    a.dialogs.open = [a.dialogs.save];
    await expect(a.call('songs.import')).rejects.toThrow('This file contains a theme. Import it from Templates.');
    expect(await a.call('themes.import')).toMatchObject({ imported: 1, names: ['First Light'] });
    a.dialogs.open = null; a.dialogs.save = null;
    expect([await a.call('themes.import'), await a.call('themes.export', 'builtin-easter')]).toEqual([null, null]);
  });
});

describe('hostile and damaged archives', () => {
  const manifest = (patch: object = {}) => JSON.stringify({ format: 'chancel', version: 1, type: 'presentation', exportedAt: '', presentations: [deck({ slides: [slide('1', { elements: [textElement('kept'), imageElement('m')], background: { type: 'image', mediaId: 'm', fit: 'cover', dim: 0 } })] })], ...patch });
  const media = [{ id: 'm', entry: 'media/1.png', name: 'x', originalName: 'x.png', category: 'general' }];
  const attempt = async (entries: Record<string, string | Buffer>, patch?: (b: Buffer) => Buffer) => {
    const a = openApp(); const file = await makeZip(join(tempDir(), 'x.chancel'), entries);
    if (patch) writeFileSync(file, patch(readFileSync(file)));
    a.dialogs.open = [file];
    return { a, file, run: () => a.call('presentations.import') };
  };
  test('names that climb out of the folder are refused and write nothing', async () => {
    const { a, file, run } = await attempt({ 'manifest.json': manifest(), 'media/aaaa.png': 'x' }, (b) => Buffer.from(b.toString('latin1').replaceAll('media/aaaa.png', '../../evil.png'), 'latin1'));
    await expect(run()).rejects.toThrow(/tampered/);
    expect([existsSync(join(file, '../../../evil.png')), existsSync(join(a.core.paths.root, '../evil.png')), readdirSync(a.core.paths.media).length]).toEqual([false, false, 0]);
  });
  test('missing media and disguised programs are left out with a warning, the words are kept', async () => {
    for (const [entries, reason] of [[{}, /could not be read/], [{ 'media/1.png': 'MZ not a picture' }, /not a picture/]] as const) {
      const { a, run } = await attempt({ 'manifest.json': manifest({ media }), ...entries });
      const r = (await run())!;
      expect(r.warnings[0]).toMatch(reason);
      expect(a.core.presentations.get(r.ids[0]!).slides[0]).toMatchObject({ background: { type: 'solid' }, elements: [{ text: 'kept' }] });
    }
  });
  test.each([
    ['not a zip', async () => writeText(join(tempDir(), 'x.chancel'), 'hello'), /damaged or is not the right kind/], ['no manifest', () => makeZip(join(tempDir(), 'x.chancel'), { a: 'b' }), /not a Chancel file/],
    ['broken JSON', () => makeZip(join(tempDir(), 'x.chancel'), { 'manifest.json': '{' }), /damaged/], ['another format', () => makeZip(join(tempDir(), 'x.chancel'), { 'manifest.json': '{"format":"other"}' }), /not a Chancel file/],
    ['invalid contents', () => makeZip(join(tempDir(), 'x.chancel'), { 'manifest.json': manifest({ presentations: [{ name: 5 }] }) }), /do not follow/], ['a newer version', () => makeZip(join(tempDir(), 'x.chancel'), { 'manifest.json': manifest({ version: 2 }) }), /newer version/],
  ])('%s', async (_name, make, message) => {
    const a = openApp(); a.dialogs.open = [await make()];
    await expect(a.call('presentations.import')).rejects.toThrow(message);
    expect(a.core.presentations.list()).toEqual([]);
  });
  test('a zip bomb and too many entries are refused before unpacking', async () => {
    const file = await makeZip(join(tempDir(), 'x.zip'), { a: Buffer.alloc(3_000_000), b: 'x', c: 'y' });
    await expect(ZipReader.open(file, { ratioFloor: 1_000_000 })).rejects.toThrow(/too large or has been tampered/);
    await expect(ZipReader.open(file, { entries: 2 })).rejects.toThrow(/too large/);
    await expect(ZipReader.open(file, { total: 1000 })).rejects.toThrow(/too large/);
  });
});

describe('song files', () => {
  test('text with and without a title line, several at once, one of them broken', async () => {
    const dir = tempDir(); const a = openApp();
    a.dialogs.open = [writeText(join(dir, 'File name.txt'), 'Verse 1\nline\n\nChorus\nsing'), writeText(join(dir, 'b.txt'), 'Title: Real title\nAuthor: Me\nCCLI: 42\nTempo: 72\n\nfirst\n\nsecond'), writeText(join(dir, 'c.txt'), '   ')];
    const r = (await a.call('songs.import'))!;
    expect(r).toMatchObject({ imported: 2, names: ['File name', 'Real title'], warnings: ['c.txt: The file has no lyrics in it.'] });
    expect(a.core.songs.get(r.ids[0]!).sections.map((s) => s.label)).toEqual(['Verse 1', 'Chorus']);
    expect(a.core.songs.get(r.ids[1]!)).toMatchObject({ author: 'Me', ccli: '42', tempo: 72, sections: [{ text: 'first' }, { text: 'second' }] });
  });
  test('OpenLyrics with chords, order and markup', async () => {
    const a = openApp();
    a.dialogs.open = [writeText(join(tempDir(), 'x.xml'), `<?xml version="1.0" encoding="UTF-8"?><song xmlns="http://openlyrics.info/namespace/2009/song" version="0.9"><properties><titles><title>Grace &amp; Truth</title><title>Alt</title></titles>
      <authors><author>A</author><author type="music">B</author></authors><copyright>PD</copyright><ccliNo>7</ccliNo><verseOrder>v1 c v1</verseOrder><key>G</key></properties>
      <lyrics><verse name="v1"><lines><chord name="G"/>Hello <chord name="D">wor</chord>ld<br/>second <comment>loud</comment>line</lines></verse><verse name="c"><lines>Sing</lines><lines>more</lines></verse></lyrics></song>`)];
    const { ids } = (await a.call('songs.import'))!;
    const s = a.core.songs.get(ids[0]!);
    expect(s).toMatchObject({ title: 'Grace & Truth', author: 'A, B', copyright: 'PD', ccli: '7', key: 'G', sections: [{ kind: 'verse', label: 'Verse 1', text: 'Hello world\nsecond line' }, { kind: 'chorus', text: 'Sing\nmore' }] });
    expect(s.arrangements[0]!.sectionIds).toEqual([s.sections[0]!.id, s.sections[1]!.id, s.sections[0]!.id]);
  });
  test('XML entities are refused', async () => {
    const a = openApp();
    a.dialogs.open = [writeText(join(tempDir(), 'x.xml'), '<!DOCTYPE song [<!ENTITY x SYSTEM "file:///c:/windows/win.ini">]><song><lyrics><verse name="v1"><lines>&x;</lines></verse></lyrics></song>')];
    await expect(a.call('songs.import')).rejects.toThrow(/entities/);
  });
});

describe('PowerPoint', () => {
  const ns = 'xmlns:a="a" xmlns:p="p" xmlns:r="r"';
  const rels = (...list: [string, string, string][]) => `<Relationships>${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const xfrm = (x: number, y: number, cx: number, cy: number) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
  const box = (body: string, spPr: string, ph = '') => `<p:sp><p:nvSpPr><p:cNvSpPr txBox="1"/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${spPr}</p:spPr><p:txBody><a:bodyPr anchor="ctr"/>${body}</p:txBody></p:sp>`;
  const files = (image: Buffer) => ({
    'ppt/presentation.xml': `<p:presentation ${ns}><p:sldIdLst><p:sldId id="1" r:id="rId2"/><p:sldId id="2" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(['rId1', 'slide', 'slides/slide1.xml'], ['rId2', 'slide', 'slides/slide2.xml']),
    'ppt/slides/slide1.xml': `<p:sld ${ns}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:bgPr></p:bg><p:spTree>
      ${box('<a:p><a:pPr algn="r"/><a:r><a:rPr sz="4000" b="1" i="1"><a:solidFill><a:srgbClr val="ff0000"/></a:solidFill></a:rPr><a:t>Бурхан &amp; </a:t></a:r><a:r><a:t>us</a:t></a:r></a:p><a:p><a:r><a:t>line 2</a:t></a:r></a:p>', xfrm(6096000, 0, 6096000, 685800))}
      <p:pic><p:blipFill><a:blip r:embed="img"/></p:blipFill><p:spPr>${xfrm(0, 3429000, 1219200, 685800)}</p:spPr></p:pic>
      <p:grpSp><p:grpSpPr><a:xfrm><a:off x="1219200" y="0"/><a:ext cx="1219200" cy="1219200"/><a:chOff x="0" y="0"/><a:chExt cx="2438400" cy="2438400"/></a:xfrm></p:grpSpPr><p:sp><p:spPr>${xfrm(1219200, 0, 1219200, 1219200)}<a:prstGeom prst="ellipse"/><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></p:spPr></p:sp></p:grpSp>
      <p:graphicFrame><a:graphic><a:graphicData uri="http://x/table"/></a:graphic></p:graphicFrame></p:spTree></p:cSld><p:timing/></p:sld>`,
    'ppt/slides/_rels/slide1.xml.rels': rels(['l', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['img', 'image', '../media/image1.png'], ['n', 'notesSlide', '../notesSlides/notesSlide1.xml'], ['evil', 'image', '../../../../etc/passwd']),
    'ppt/slides/slide2.xml': `<p:sld ${ns}><p:cSld><p:spTree>${box('<a:p><a:r><a:t>The title</a:t></a:r></a:p>', '', '<p:ph type="title"/>')}</p:spTree></p:cSld></p:sld>`,
    'ppt/slides/_rels/slide2.xml.rels': rels(['l', 'slideLayout', '../slideLayouts/slideLayout1.xml']),
    'ppt/slideLayouts/slideLayout1.xml': `<p:sldLayout ${ns}><p:cSld><p:spTree/></p:cSld></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels(['m', 'slideMaster', '../slideMasters/slideMaster1.xml']),
    'ppt/slideMasters/slideMaster1.xml': `<p:sldMaster ${ns}><p:cSld><p:spTree>${box('<a:p/>', xfrm(609600, 304800, 10972800, 1219200), '<p:ph type="title"/>')}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="5400"/></a:lvl1pPr></p:titleStyle></p:txStyles></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels(['t', 'theme', '../theme/theme1.xml']),
    'ppt/theme/theme1.xml': `<a:theme ${ns}><a:themeElements><a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:srgbClr val="EEEEEE"/></a:lt1><a:accent1><a:srgbClr val="123456"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`,
    'ppt/notesSlides/notesSlide1.xml': `<p:notes ${ns}><p:cSld><p:spTree>${box('<a:p><a:r><a:t>Remember</a:t></a:r></a:p>', '', '<p:ph type="body"/>')}</p:spTree></p:cSld></p:notes>`,
    'ppt/media/image1.png': image,
  });
  test('text, style, pictures, groups, inheritance, order and notes', async () => {
    const dir = tempDir(); const a = openApp();
    a.dialogs.open = [await makeZip(join(dir, 'Sermon.pptx'), files(readFileSync(makeImage(join(dir, 'a.png')))))];
    const r = (await a.call('presentations.import'))!;
    expect(r).toMatchObject({ imported: 1, names: ['Sermon'], warnings: ['Not imported: 1 table, 1 animation.'] });
    const p = a.core.presentations.get(r.ids[0]!);
    expect(p.slides.map((s) => s.label)).toEqual(['The title', 'Slide 2']);
    expect(p.slides[0]).toMatchObject({ background: { color: '#EEEEEE' }, elements: [{ role: 'title', x: 96, y: 48, width: 1728, height: 192, style: { fontSize: 108, align: 'center', vAlign: 'middle', color: '#111111' } }] });
    expect(p.slides[1]).toMatchObject({
      background: { type: 'solid', color: '#123456' }, notes: 'Remember',
      elements: [
        { type: 'text', text: 'Бурхан & us\nline 2', x: 960, y: 0, width: 960, height: 108, style: { fontSize: 80, bold: true, italic: true, color: '#FF0000', align: 'right', vAlign: 'middle' } },
        { type: 'image', x: 0, y: 540, width: 192, height: 108, mediaId: a.core.media.list()[0]!.id },
        { type: 'shape', shape: 'ellipse', fill: '#00FF00', x: 288, y: 0, width: 96, height: 96 },
      ],
    });
  }, 20_000);
  test('something else renamed to .pptx', async () => {
    const a = openApp();
    a.dialogs.open = [await makeZip(join(tempDir(), 'x.pptx'), { 'word/document.xml': '<a/>' })];
    await expect(a.call('presentations.import')).rejects.toThrow(/not a PowerPoint/);
  });
});

test('a PowerPoint file written by other software (python-pptx, default template)', async () => {
  const a = openApp();
  a.dialogs.open = [join(__dirname, 'files/python-pptx.pptx')];
  const r = (await a.call('presentations.import'))!;
  const p = a.core.presentations.get(r.ids[0]!);
  expect(r.warnings).toEqual(['Not imported: 1 table.']);
  expect([p.width, p.height]).toEqual([1440, 1080]);
  const texts = p.slides.map((x) => x.elements.map((e) => (e.type === 'text' ? `${e.role}: ${e.text}` : e.type)));
  expect(texts).toEqual([['title: Гэгээн ирээдүй', 'body: Sermon, part one'], ['title: Three points', 'body: Faith\nHope\nLove'], ['body: Styled', 'image']]);
  expect(p.slides[1]!.notes).toBe('Pause here');
  expect(p.slides[2]!.elements[0]).toMatchObject({ x: 144, y: 144, width: 864, style: { bold: true, fontSize: 80, color: '#FF0000' } });
});
