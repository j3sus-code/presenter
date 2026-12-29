import type { BibleBook } from './model';

const ALIASES: Record<string, string> = { psalm: 'psalms', ps: 'psalms', psa: 'psalms', song: 'songofsolomon', songofsongs: 'songofsolomon', sos: 'songofsolomon', jn: 'john', jhn: 'john', mt: 'matthew', mk: 'mark', mrk: 'mark', lk: 'luke', rm: 'romans', phil: 'philippians', phlm: 'philemon', phm: 'philemon', jas: 'james', jud: 'jude', dt: 'deuteronomy', ex: 'exodus', gn: 'genesis', lv: 'leviticus', nm: 'numbers', pr: 'proverbs', is: 'isaiah', ez: 'ezekiel', dn: 'daniel', rv: 'revelation', jdg: 'judges', php: 'philippians' };
const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/^\s*i\s+(?=\p{L})/u, '1').replace(/[\s.]/g, '').replace(/^(iii|third)(?=\p{L})/u, '3').replace(/^(ii|second)(?=\p{L})/u, '2').replace(/^(first)(?=\p{L})/u, '1');

export interface ParsedReference { book: BibleBook; chapter: number; /** null = whole chapter */ verses: number[] | null; /** Set when the reading runs into a later chapter; verses then holds only the first verse. */ to: { chapter: number; verse: number } | null }

/** Parses "John 3:16-18", "1 Cor 13", "ps 23:1,4-6", "John 3:36-4:3". Works with any translation's own book names. */
export function parseReference(input: string, books: BibleBook[]): ParsedReference | null {
  const across = /^\s*(.+?\s*\d+\s*[:.]\s*\d+)\s*[–-]\s*(\d+)\s*[:.]\s*(\d+)\s*$/u.exec(input);
  if (across) {
    const start = parseReference(across[1]!, books);
    const to = { chapter: Number(across[2]), verse: Number(across[3]) };
    if (!start?.verses || to.verse < 1 || to.verse > 300 || to.chapter < start.chapter || to.chapter > start.book.chapterCount) return null;
    if (to.chapter > start.chapter) return { ...start, to };
    return parseReference(`${across[1]}-${to.verse}`, books);
  }
  const m = /^\s*(.+?)\s*(\d+)(?:\s*[:.]\s*([\d\s,–-]+))?\s*$/u.exec(input);
  if (!m || !/\p{L}/u.test(m[1]!)) return null;
  const q = norm(m[1]!);
  const target = ALIASES[q] ?? q;
  const book = books.find((b) => norm(b.name) === target) ?? books.find((b) => norm(b.name).startsWith(target));
  const chapter = Number(m[2]);
  if (!book || chapter < 1 || chapter > book.chapterCount) return null;
  if (!m[3]?.trim()) return { book, chapter, verses: null, to: null };
  const verses = new Set<number>();
  for (const part of m[3].split(',')) {
    const r = /^\s*(\d+)(?:\s*[–-]\s*(\d+))?\s*$/.exec(part);
    if (!r) return null;
    const from = Number(r[1]);
    const to = Number(r[2] ?? r[1]);
    if (from < 1 || to < from || to > 300) return null;
    for (let v = from; v <= to; v++) verses.add(v);
  }
  return { book, chapter, verses: [...verses].sort((a, b) => a - b), to: null };
}
