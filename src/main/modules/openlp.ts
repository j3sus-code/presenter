import { DatabaseSync } from 'node:sqlite';
import { headingKind } from '../../shared/generate';
import { uid, type Song, type SongSection } from '../../shared/model';
import { UserError } from '../core/errors';
import { child, childrenOf, parseXml, textOf } from '../core/xml';
import { sectionOf } from './song-formats';
import { blankSong } from './songs';
import { t } from '../../shared/i18n';

interface Row { id: number; song_book_id: number | null; title: string | null; alternate_title: string | null; lyrics: string | null; verse_order: string | null; copyright: string | null; ccli_number: string | null; song_number: string | null }

const MAX_SONGS = 50_000;
/** Chords are sometimes typed with Cyrillic letters that look the same. */
const LOOKALIKES: Record<string, string> = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', с: 'C', м: 'm', т: 'm' };
const latin = (s: string): string => s.replace(/[АВСЕНсмт]/g, (c) => LOOKALIKES[c]!);
const CHORDS = /^(?:[A-H](?:[#b♯♭]|maj|min|sus|dim|aug|add|du|us|mi|ma|m|M|[\d()+])*|[\d/\-–.,:+*x°ø() ])*$/;
const BARE = /^[A-H](?:[#b]|maj|min|sus|dim|add|m|\d)*(?:\/[A-H][#b]?)?$/;
const BAND_NOTE = /^\W*(?:intro|inrto|interlude|instruments?|instrumental|bridge|outro|ending)\b/i;
const NOT_LATIN = /[^\P{L}A-Za-z]/u;
const LOWER_CHORD = /^[a-h](?:#|m|sus|maj|\d)*$/;
/** Directions to the band or the leader: "to chorus", "Дх", "2-р бадгийн дараа", "V1". */
const CUE = /дахил|бадг|бадаг|гүүр|^д\/?х(?!\p{L})|припев|куплет|chorus|verse|bridge|instrumental|intro|outro|^v\d/iu;
const isMusic = (s: string): boolean => CHORDS.test(latin(s)) || LOWER_CHORD.test(latin(s));

/** "[F#m]", "[С]" and "[Chorus]" are for the band and the leader. Anything else in brackets is kept as words. */
export function withoutChords(line: string): string {
  let words = line.replace(/\{\/?[a-z]{1,3}\}/g, '');
  // Twice, for a bracket inside a bracket.
  for (let i = 0; i < 2; i++) words = words.replace(/\[([^\][]{0,120})\]/g, (all, inner: string) => (isMusic(inner.trim()) || CUE.test(inner.trim()) || headingKind(inner) ? '' : all));
  words = words.replace(/\s+/g, ' ').trim();
  const tokens = words.split(/[\s,]+/);
  const foreign = NOT_LATIN.test(words);
  if (!foreign && tokens.some((t) => BARE.test(t)) && (BAND_NOTE.test(words) || tokens.filter((t) => BARE.test(t)).length > 2)) return '';
  // Chords typed without brackets. Latin A, B, C, E and H alone could be Cyrillic letters, so they count only beside a certain one.
  if (/[A-H]/.test(latin(words)) && CHORDS.test(latin(words))) return '';
  const certain = tokens.some((t) => BARE.test(t) && !/^[ABCEH]$/.test(t));
  return certain && foreign ? words.split(' ').filter((t) => !BARE.test(t)).join(' ') : words;
}

const MONGOLIAN = /[\p{Script=Cyrillic}\p{Script=Mongolian}]/u;
/** Translated songs often start with the original's title, in its own language, typed as if it were lyrics. */
function withoutForeignTitle(texts: string[]): string[] {
  if (!texts.some((t) => MONGOLIAN.test(t))) return texts;
  const lines = texts[0]!.split('\n');
  const from = lines.findIndex((l) => MONGOLIAN.test(l));
  return [from < 0 ? '' : lines.slice(from).join('\n'), ...texts.slice(1)];
}

function sectionsOf(source: string): { sections: SongSection[]; byName: Map<string, string> } {
  const byName = new Map<string, string>();
  const verses = childrenOf(child(parseXml(source), 'lyrics'), 'verse');
  const typeOf = (type: string | undefined) => (type ?? 'v').charAt(0).toLowerCase();
  const counts = new Map<string, Set<string>>();
  for (const v of verses) counts.set(typeOf(v.attrs.type), (counts.get(typeOf(v.attrs.type)) ?? new Set()).add(v.attrs.label ?? '1'));
  // A line left with punctuation only held nothing but chords.
  const texts = withoutForeignTitle(verses.map((v) => textOf(v).split(/\r?\n/).map((l) => (l.trim() === '[---]' ? '' : withoutChords(l) || null))
    .filter((l) => l === '' || (l !== null && /[\p{L}\p{N}]/u.test(l))).join('\n').trim()));
  const numbers = new Map<string, number>();
  const sections = verses.flatMap((v, i): SongSection[] => {
    const text = texts[i];
    if (!text) return [];
    const type = typeOf(v.attrs.type);
    // Counted afresh, so a song never starts at "Verse 2".
    const n = (numbers.get(type) ?? 0) + 1;
    numbers.set(type, n);
    const number = type === 'v' || counts.get(type)!.size > 1 ? String(n) : '';
    const section: SongSection = { id: uid(), ...(sectionOf(type, number) ?? sectionOf('o', number)!), text, translation: '' };
    byName.set(`${type}${v.attrs.label ?? '1'}`, section.id);
    return [section];
  });
  return { sections, byName };
}

/** The title people look for, the number they call out, and the original title when the song is a translation. */
function titleOf(row: Row, sections: SongSection[]): string {
  const title = row.title?.trim() || sections[0]!.text.split('\n')[0]!;
  const other = row.alternate_title?.trim();
  const number = row.song_number?.trim();
  return `${title}${number ? ` (${number})` : ''}${other && other.toLowerCase() !== title.toLowerCase() ? ` · ${other}` : ''}`.slice(0, 200);
}

export const isSqlite = (head: Uint8Array): boolean => Buffer.from(head.subarray(0, 16)).toString('latin1') === 'SQLite format 3\0';

/** Songs of an OpenLP 2 or 3 database (songs.sqlite). The file is only read. */
export function songsFromOpenLp(path: string): { songs: Song[]; skipped: number } {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    db.exec('PRAGMA trusted_schema = OFF');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)));
    if (!['songs', 'authors', 'authors_songs'].every((t) => tables.has(t))) throw new UserError(t('This database does not contain OpenLP songs.'));
    const books = new Map(tables.has('song_books') ? db.prepare('SELECT id, name FROM song_books').all().map((r) => [Number(r.id), String(r.name ?? '').trim()]) : []);
    const authors = new Map<number, string[]>();
    for (const r of db.prepare('SELECT DISTINCT s.song_id AS song, a.display_name AS name FROM authors_songs s JOIN authors a ON a.id = s.author_id').all()) {
      if (typeof r.name === 'string' && r.name.trim()) authors.set(Number(r.song), [...(authors.get(Number(r.song)) ?? []), r.name.trim()]);
    }
    const songs: Song[] = [];
    let skipped = 0;
    for (const raw of db.prepare('SELECT * FROM songs ORDER BY id LIMIT ?').iterate(MAX_SONGS)) {
      const row = raw as unknown as Row;
      try {
        const { sections, byName } = sectionsOf(row.lyrics ?? '');
        if (!sections.length) { skipped++; continue; }
        const order = (row.verse_order ?? '').toLowerCase().split(/\s+/).map((n) => byName.get(n)).filter((id): id is string => !!id).slice(0, 300);
        songs.push(blankSong({
          title: titleOf(row, sections), author: (authors.get(Number(row.id)) ?? []).join(', ').slice(0, 300), copyright: (row.copyright ?? '').trim().slice(0, 500),
          ccli: String(row.ccli_number ?? '').slice(0, 40), category: (books.get(Number(row.song_book_id)) ?? '').slice(0, 80), sections,
          arrangements: order.length ? [{ id: uid(), name: t('Sung order'), sectionIds: order }] : [],
        }));
      } catch { skipped++; }
    }
    return { songs, skipped };
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError(t('This song database is damaged or could not be read.'));
  } finally { db?.close(); }
}
