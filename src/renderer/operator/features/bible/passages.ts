/** Choosing verses, also across chapters. Slides are made here exactly as the main process makes them when presenting. */
import { useMemo } from 'react';
import { t, tn } from '@shared/i18n';
import type { ParsedReference } from '@shared/bible-ref';
import { formatReference, referenceOf } from '@shared/generate';
import { MAX_PASSAGE_VERSES, type BibleBook, type BibleTranslation, type BibleVerse, type Passage, type ResolvedPassage } from '@shared/model';
import { act, api } from '@/lib/api';
import { useQuery } from '@/lib/query';
import { useData } from '@/stores/data';

export type Selection = Pick<Passage, 'chapter' | 'verses' | 'to'>;
export type Spot = Pick<BibleVerse, 'chapter' | 'verse'>;
export const isAfter = (a: Spot, b: Spot): boolean => a.chapter > b.chapter || (a.chapter === b.chapter && a.verse > b.verse);
export const tooLong = (): string => t('A reading can have at most {n} verses. Split it into shorter ones.', { n: MAX_PASSAGE_VERSES });

export const useTranslation = (translations: BibleTranslation[] | undefined, chosen: string | null) => {
  const saved = useData((s) => s.settings.bible.translationId);
  return translations?.find((x) => x.id === chosen) ?? translations?.find((x) => x.id === saved) ?? translations?.[0];
};

/** Whole chapters, one after another. A slip such as "Psalm 1:1-150:6" stops as soon as it is certainly too long. */
export async function chapters(translationId: string, book: number, from: number, to: number): Promise<BibleVerse[]> {
  const out: BibleVerse[] = [];
  let whole = 0;
  for (let c = from; c <= to && whole <= MAX_PASSAGE_VERSES; c++) {
    const verses = await api.bible.chapter(translationId, book, c);
    if (c > from && c < to) whole += verses.length;
    out.push(...verses);
  }
  return out;
}

/** The chosen verses that really exist. */
export function chosenVerses(all: BibleVerse[], s: Selection): BibleVerse[] {
  const { to } = s;
  if (!to) return all.filter((v) => v.chapter === s.chapter && s.verses.includes(v.verse));
  const start = { chapter: s.chapter, verse: s.verses[0] ?? 1 };
  return all.filter((v) => !isAfter(start, v) && !isAfter(v, to));
}

export function selectionOf(content: Spot[]): Selection | null {
  const [first, last] = [content[0], content.at(-1)];
  if (!first || !last) return null;
  return first.chapter === last.chapter ? { chapter: first.chapter, verses: content.map((v) => v.verse), to: null } : { chapter: first.chapter, verses: [first.verse], to: { chapter: last.chapter, verse: last.verse } };
}

/** What a typed reference stands for in this translation, and what to tell the operator when it does not quite fit. */
export function readReference(r: ParsedReference, all: BibleVerse[]): { content: BibleVerse[]; problem: string | null } {
  const content = r.verses ? chosenVerses(all, { chapter: r.chapter, verses: r.verses, to: r.to }) : all;
  if (content.length > MAX_PASSAGE_VERSES) return { content: [], problem: tooLong() };
  const asked = [...(r.verses ?? []).map((verse) => ({ chapter: r.chapter, verse })), ...(r.to ? [r.to] : [])];
  const beyond = asked.find((a) => !all.some((v) => v.chapter === a.chapter && v.verse === a.verse));
  if (!beyond) return { content, problem: null };
  const n = all.filter((v) => v.chapter === beyond.chapter).at(-1)?.verse ?? 0;
  return { content, problem: tn(n, '{chapter} has {n} verse', '{chapter} has {n} verses', { chapter: `${r.book.name} ${beyond.chapter}` }) };
}

export const passageOf = (translationId: string, book: number, content: BibleVerse[]): Passage | null => {
  const s = selectionOf(content);
  return s && { translationId, book, ...s };
};

/** The translation shown underneath, when one is chosen, installed and not the same as the first. */
export const secondOf = (translations: BibleTranslation[] | undefined, firstId: string | undefined, id: string | null): BibleTranslation | null =>
  (id && id !== firstId ? (translations?.find((x) => x.id === id) ?? null) : null);

export interface Reading { translation: BibleTranslation; book: number; bookName: string; content: BibleVerse[]; second: BibleTranslation | null }
/** Everything the slides need. null while the second translation is still being read, so no half-finished slides appear. */
export function useResolved({ translation, book, bookName, content, second }: Partial<Reading> & Pick<Reading, 'content' | 'second'>): ResolvedPassage | null {
  const [from, to] = [content[0]?.chapter, content.at(-1)?.chapter];
  const other = useQuery(`second:${second?.id}:${book}:${from}-${to}`, ['bible'], () => (second && book && from && to ? chapters(second.id, book, from, to) : Promise.resolve([])));
  const waiting = !!second && other.loading;
  return useMemo(() => {
    const passage = translation && book ? passageOf(translation.id, book, content) : null;
    if (!passage || !translation || !bookName || waiting) return null;
    const wanted = new Set(content.map((v) => `${v.chapter}:${v.verse}`));
    const same = second ? (other.data ?? []).filter((v) => wanted.has(`${v.chapter}:${v.verse}`)) : [];
    return {
      ...passage, bookName, translationCode: translation.code, copyright: translation.copyright, reference: referenceOf(bookName, content), content,
      second: second && same.length ? { translationCode: second.code, copyright: second.copyright, content: same } : null,
    };
  }, [translation, book, bookName, content, second, waiting, other.data]);
}

/** Verses from one spot to another, or a message when that is too much. */
export async function between(translationId: string, book: number, a: Spot, b: Spot): Promise<{ content: BibleVerse[]; problem: string | null } | null> {
  const [from, to] = isAfter(a, b) ? [b, a] : [a, b];
  const all = await act(chapters(translationId, book, from.chapter, to.chapter));
  if (!all) return null;
  const content = all.filter((v) => !isAfter(from, v) && !isAfter(v, to));
  return content.length > MAX_PASSAGE_VERSES ? { content: [], problem: tooLong() } : { content, problem: null };
}
export const spotName = (bookName: string, s: Spot): string => formatReference(bookName, s.chapter, [s.verse]);
/** Examples use the names of the Bible that is open, or typing one would not find anything. */
export const exampleBook = (books: BibleBook[] | undefined): string => books?.find((b) => b.number === 43)?.name ?? 'John';
