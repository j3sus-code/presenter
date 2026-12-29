import { parseBible } from '../../src/main/modules/bible-formats';
import { openCore, smallBible } from './helpers';

const core = () => openCore(undefined, { ffmpeg: false });
const xml = (s: string) => parseBible(Buffer.from(s), 'fallback');

describe('library', () => {
  test('books, chapters and omitted verses', async () => {
    const { bible } = core();
    const t = await bible.importTranslation(smallBible());
    expect(t).toMatchObject({ code: 'TST', verseCount: 4, bundled: false });
    expect(bible.books(t.id)).toEqual([{ number: 1, name: 'Эхлэл', chapterCount: 2 }, { number: 43, name: 'Иохан', chapterCount: 1 }]);
    expect(bible.chapter(t.id, 1, 1).map((v) => v.verse)).toEqual([1, 2]);
  });
  test('search folds Cyrillic case, needs every word, completes the last, and stays in one translation', async () => {
    const { bible } = core();
    const t = await bible.importTranslation(smallBible());
    await bible.importTranslation(smallBible({ code: 'TWO' }));
    const refs = (q: string) => bible.search(t.id, q).map((h) => `${h.bookName} ${h.chapter}:${h.verse}`);
    expect(refs('БУРХАН тэн')).toEqual(['Эхлэл 1:1']);
    expect(refs('байг')).toEqual(['Эхлэл 1:2']);
    expect(refs('БАЙГАЛЬ')).toEqual(['Эхлэл 1:2']);
    expect(refs('бурхан тогтов')).toEqual([]);
    for (const hostile of ['"', '* OR *', 'NEAR(', '-', 'a" OR "b', '^']) expect(() => bible.search(t.id, hostile)).not.toThrow();
  });
  test('resolving drops verses that do not exist, records history, and keeps favourites when it is cleared', async () => {
    const { bible } = core();
    const { id } = await bible.importTranslation(smallBible());
    const p = { translationId: id, book: 1, chapter: 1, verses: [1, 2, 3, 99], to: null };
    expect(bible.resolve(p)).toMatchObject({ reference: 'Эхлэл 1:1–2', verses: [1, 2], translationCode: 'TST' });
    bible.resolve(p); bible.resolve({ ...p, book: 43, verses: [1] });
    bible.setFavorite(p, true);
    expect(bible.saved().map((s) => [s.reference, s.favorite])).toEqual([['Иохан 1:1', false], ['Эхлэл 1:1–2', true]]);
    bible.clearHistory();
    expect(bible.saved().map((s) => s.reference)).toEqual(['Эхлэл 1:1–2']);
    bible.setFavorite(p, false);
    expect(bible.saved()).toEqual([]);
    expect(() => bible.resolve({ ...p, verses: [99] })).toThrow('Эхлэл 1:99 is not in Test Bible.');
  });
  test('removing a translation removes its verses, index and saved passages', async () => {
    const { bible, db } = core();
    const { id } = await bible.importTranslation(smallBible());
    bible.resolve({ translationId: id, book: 1, chapter: 1, verses: [1], to: null });
    bible.removeTranslation(id);
    expect([bible.translations(), bible.saved(), db.all('SELECT rowid FROM bible_fts WHERE bible_fts MATCH ?', 'Бурхан')]).toEqual([[], [], []]);
    expect(() => bible.resolve({ translationId: id, book: 1, chapter: 1, verses: [1], to: null })).toThrow(/not installed/);
  });
  test('an interrupted bundled import is hidden, resumes without duplicates, and a removed one stays removed', async () => {
    const { bible, db } = core();
    let calls = 0;
    await expect(bible.importTranslation(smallBible(), { id: 'bible-tst', bundled: true, cancelled: () => ++calls > 1 })).rejects.toThrow(/interrupted/);
    expect(bible.translations()).toEqual([]);
    expect(bible.needsBundled('bible-tst')).toBe(true);
    await bible.importTranslation(smallBible(), { id: 'bible-tst', bundled: true });
    expect(bible.translations()[0]).toMatchObject({ verseCount: 4, bundled: true });
    expect(db.get('SELECT count(*) AS n FROM bible_verses')).toMatchObject({ n: 4 });
    expect(bible.needsBundled('bible-tst')).toBe(false);
    bible.removeTranslation('bible-tst');
    expect(bible.needsBundled('bible-tst')).toBe(false);
  });
  test('a failed import leaves no trace, and one code cannot be installed twice', async () => {
    const { bible, db } = core();
    await expect(bible.importTranslation(smallBible({ books: [{ number: 1, name: 'A', chapters: [['']] }] }))).rejects.toThrow('No verses');
    expect(db.get('SELECT 1 FROM bible_translations')).toBeUndefined();
    await bible.importTranslation(smallBible());
    await expect(bible.importTranslation(smallBible({ code: 'tst' }))).rejects.toThrow(/already installed/);
  });
});

describe('file formats', () => {
  test('OSIS with verse containers, notes, line breaks and entities', async () => {
    const b = await xml(`<?xml version="1.0"?><osis xmlns="x"><osisText osisIDWork="ABC" xml:lang="en"><header><work osisWork="ABC"><title>A Bible</title><rights>© Someone</rights></work></header>
      <div type="book" osisID="John"><title type="main">Gospel of John</title><chapter osisID="John.1"><title>Heading</title>
      <verse osisID="John.1.1">In the <note>skip me</note>beginning<lb/>was &amp; is</verse><verse osisID="John.1.3">Third</verse></chapter></div></osisText></osis>`);
    expect(b).toMatchObject({ code: 'ABC', name: 'A Bible', copyright: '© Someone', language: 'en', books: [{ number: 43, name: 'Gospel of John', chapters: [['In the beginning was & is', '', 'Third']] }] });
  });
  test('OSIS with milestone verses and a book outside the 66', async () => {
    const b = await xml(`<osis><osisText osisIDWork="M"><div type="book" osisID="Gen"><chapter sID="g1" osisID="Gen.1"/><p><verse sID="Gen.1.1" osisID="Gen.1.1"/>First <w lemma="x">word</w><verse eID="Gen.1.1"/> outside <verse sID="Gen.1.2" osisID="Gen.1.2"/>Second<verse eID="Gen.1.2"/></p></div>
      <div type="book" osisID="Tob"><chapter osisID="Tob.1"><verse osisID="Tob.1.1">Tobit</verse></chapter></div></osisText></osis>`);
    expect(b.books).toEqual([{ number: 1, name: 'Genesis', chapters: [['First word', 'Second']] }, { number: 67, name: 'Tob', chapters: [['Tobit']] }]);
  });
  test('Zefania', async () => {
    const b = await xml(`<XMLBIBLE biblename="x"><INFORMATION><title>Zef</title><identifier>ZEF</identifier><rights>PD</rights></INFORMATION>
      <BIBLEBOOK bnumber="1" bname="Эхлэл"><CHAPTER cnumber="1"><VERS vnumber="1">Эхэндээ <NOTE>no</NOTE><gr str="1">Бурхан</gr></VERS><VERS vnumber="2">Хоёр</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`);
    expect(b).toMatchObject({ code: 'ZEF', name: 'Zef', copyright: 'PD', books: [{ number: 1, name: 'Эхлэл', chapters: [['Эхэндээ Бурхан', 'Хоёр']] }] });
  });
  test('entity bombs, wrong files and absurd numbers are refused in plain words', async () => {
    await expect(xml('<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><osis><osisText>&b;</osisText></osis>')).rejects.toThrow(/entities/);
    await expect(xml('<html><body>hi</body></html>')).rejects.toThrow(/not a Bible/);
    await expect(xml('{"format":"other"}')).rejects.toThrow(/Bible format/);
    await expect(xml('{broken')).rejects.toThrow(/damaged/);
    await expect(xml('<XMLBIBLE><BIBLEBOOK bnumber="1"><CHAPTER cnumber="1"><VERS vnumber="999999999">x</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>')).rejects.toThrow(/make no sense/);
  });
});
