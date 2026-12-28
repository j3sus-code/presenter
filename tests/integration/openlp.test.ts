import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { songsFromOpenLp, withoutChords } from '../../src/main/modules/openlp';
import { openApp, tempDir, writeText } from './helpers';

/** The tables OpenLP 3 writes, with invented words. */
function openLpFile(): string {
  const path = join(tempDir(), 'songs.sqlite');
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE song_books (id INTEGER PRIMARY KEY, name TEXT, publisher TEXT);
    CREATE TABLE authors (id INTEGER PRIMARY KEY, display_name TEXT);
    CREATE TABLE authors_songs (author_id INT, song_id INT, author_type TEXT);
    CREATE TABLE songs (id INTEGER PRIMARY KEY, song_book_id INT, title TEXT, alternate_title TEXT, lyrics TEXT, verse_order TEXT, copyright TEXT, ccli_number TEXT, song_number TEXT);
    INSERT INTO song_books VALUES (1, 'Туршилтын дуу', NULL);
    INSERT INTO authors VALUES (1, 'А. Зохиогч'), (2, 'B. Writer');
    INSERT INTO authors_songs VALUES (1, 1, 'words'), (2, 1, 'music'), (1, 1, 'music');`);
  const xml = (...v: [string, number, string][]) => `<?xml version='1.0' encoding='UTF-8'?><song version="1.0"><lyrics>${v.map(([t, n, x]) => `<verse type="${t}" label="${n}"><![CDATA[${x}]]></verse>`).join('')}</lyrics></song>`;
  const add = db.prepare('INSERT INTO songs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  add.run(1, 1, 'Өглөөний туршилт', 'Morning test', xml(['v', 1, 'Нэ[F#m]гдүгээр [С]мөр\n[G] - [D/F#]\nХоёр[Am7 D]дугаар мөр [Дахилт]'], ['c', 1, 'Дахил[E]тын мөр'], ['v', 2, 'Гурав']), 'v1 c1 v2 c1', '© Тест', null, '12');
  add.run(2, null, '', '', xml(['v', 1, 'Нэргүй дуу\nхоёр']), '', null, null, null);
  add.run(5, null, 'Орчуулга', 'Test Song', xml(['v', 1, 'Test Song - 시험'], ['v', 2, 'Нэг\nHallelujah'], ['v', 3, 'Хоёр']), 'v1 v3 v2', null, null, null);
  add.run(3, null, 'Only chords', null, xml(['v', 1, '[G] [C]']), '', null, null, null);
  add.run(4, null, 'Broken', null, '<song><lyrics>', '', null, null, null);
  db.close();
  return path;
}

test('chords and cues go, words and other notes stay', () => {
  expect(withoutChords('Му[Bm7/A]жийн [C#m-B]ту[С]рш[GCGCGCF]илт[-]')).toBe('Мужийн туршилт');
  expect(withoutChords('үг [Chorus] [Припев] [2 удаа]')).toBe('үг [2 удаа]');
  expect(withoutChords('[Bbmaj7]үг[F(4)] [Дх:] [(F#m7 D гүүр хэсэг рүү)] [asus4]дуу [To Chorus] [E7sus4] [Д/х] [Em7(b5)]')).toBe('үг дуу');
  expect([withoutChords('Am  F#m7 - D/F#'), withoutChords('А С'), withoutChords('А, Эзэн минь')]).toEqual(['', '', 'А, Эзэн минь']);
  expect([withoutChords('G Эзэн C минь D/F#'), withoutChords('A Эзэн минь'), withoutChords('G is for grace')]).toEqual(['Эзэн минь', 'A Эзэн минь', 'G is for grace']);
  expect(['Intro: Gm Eb F/x2', '(Intro: PIANO - G Em C)', '[[G]V1]', 'C F G Am or C Am'].map(withoutChords)).toEqual(['', '', '', '']);
  expect(withoutChords('A Mighty Fortress')).toBe('A Mighty Fortress');
  expect(withoutChords('{st}Үг{/st} [Амен]')).toBe('Үг [Амен]');
});

test('an OpenLP database becomes songs with book, number, authors and sung order', () => {
  const { songs, skipped } = songsFromOpenLp(openLpFile());
  expect(skipped).toBe(2);
  expect(songs.map((s) => s.title)).toEqual(['Өглөөний туршилт (12) · Morning test', 'Нэргүй дуу', 'Орчуулга · Test Song']);
  expect(songs[2]!.sections.map((x) => [x.label, x.text])).toEqual([['Verse 1', 'Нэг\nHallelujah'], ['Verse 2', 'Хоёр']]);
  expect(songs[2]!.arrangements[0]!.sectionIds).toHaveLength(2);
  const s = songs[0]!;
  expect(s).toMatchObject({ category: 'Туршилтын дуу', copyright: '© Тест', author: 'А. Зохиогч, B. Writer' });
  expect(s.sections.map((x) => [x.kind, x.label, x.text])).toEqual([['verse', 'Verse 1', 'Нэгдүгээр мөр\nХоёрдугаар мөр'], ['chorus', 'Chorus', 'Дахилтын мөр'], ['verse', 'Verse 2', 'Гурав']]);
  const label = (id: string) => s.sections.find((x) => x.id === id)!.label;
  expect(s.arrangements[0]!.sectionIds.map(label)).toEqual(['Verse 1', 'Chorus', 'Verse 2', 'Chorus']);
});

test('importing through the app: found by number and original title, never added twice, other files refused', async () => {
  const a = openApp();
  const before = a.core.songs.list().length;
  a.dialogs.open = [openLpFile()];
  expect(await a.call('songs.import')).toMatchObject({ imported: 3, warnings: ['2 without usable lyrics, left out.'] });
  expect(a.core.songs.list({ query: '12' }).map((s) => s.author)).toEqual(['А. Зохиогч, B. Writer']);
  expect(a.core.songs.list({ query: 'morning ӨГЛӨӨ' })).toHaveLength(1);
  await expect(a.call('songs.import')).rejects.toThrow('3 already in the library');
  expect(a.core.songs.list()).toHaveLength(before + 3);

  const other = join(tempDir(), 'other.sqlite');
  const db = new DatabaseSync(other); db.exec('CREATE TABLE t (x)'); db.close();
  a.dialogs.open = [other];
  await expect(a.call('songs.import')).rejects.toThrow('does not contain OpenLP songs');
  a.dialogs.open = [writeText(join(tempDir(), 'bad.sqlite'), 'SQLite format 3\u0000 and then rubbish')];
  await expect(a.call('songs.import')).rejects.toThrow('damaged or could not be read');
});
