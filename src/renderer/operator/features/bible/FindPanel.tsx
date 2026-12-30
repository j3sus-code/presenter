import { Star } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { t, tn } from '@shared/i18n';
import { formatReference } from '@shared/generate';
import type { BibleBook, Passage, SavedPassage } from '@shared/model';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/input';
import { LoadError, Loading, VirtualList } from '@/components/ui/misc';
import { api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ago } from '@/lib/format';
import { useDebounced, useQuery } from '@/lib/query';
import { useNav } from '@/stores/nav';
import type { Selection, Spot } from './passages';

type Tab = 'books' | 'search' | 'saved';
/** Kept outside the page so the operator returns to the same place. anchor is the verse last clicked: Shift-click reads on from it, also from another chapter. */
interface Place { translation: string | null; book: number; chapter: number; selection: Selection | null; anchor: Spot | null; tab: Tab; query: string }
export const usePlace = create<Place>(() => ({ translation: null, book: 43, chapter: 3, selection: null, anchor: null, tab: 'books', query: '' }));
export const setPlace = usePlace.setState;

export function BookList({ books, current, onPick }: { books: BibleBook[]; current: number; onPick: (n: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [current, books]);
  return (
    <div ref={box} className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      <ul>{books.map((b) => <li key={b.number} className={cn(b.number === 40 && books.length === 66 && 'mt-2 border-t border-line pt-2')}><button type="button" data-testid="bible-book" aria-current={b.number === current ? 'true' : undefined} onClick={() => onPick(b.number)} className={cn('flex h-7 w-full items-center rounded-sm px-2 text-left hover:bg-hover', b.number === current && 'bg-raised font-medium')}><span className="truncate">{b.name}</span></button></li>)}</ul>
    </div>
  );
}

export function Results({ translationId, onPick }: { translationId: string; onPick: (book: number, chapter: number, verse: number) => void }) {
  const query = usePlace((s) => s.query);
  const q = useDebounced(query.trim(), 250);
  const hits = useQuery(`${translationId}|${q}`, ['bible'], () => (q.length > 1 ? api.bible.search(translationId, q) : Promise.resolve([])));
  const input = useRef<HTMLInputElement>(null);
  const intent = useNav((s) => s.intent);
  useEffect(() => { if (intent === 'search') { input.current?.focus(); useNav.setState({ intent: null }); } }, [intent]);
  return (
    <>
      <div className="px-3 pb-2"><SearchInput ref={input} label={t('Words in the text')} value={query} onChange={(v) => setPlace({ query: v })} data-testid="bible-search" /></div>
      {hits.error ? <LoadError message={hits.error} onRetry={hits.reload} /> : q.length < 2 ? <p className="px-4 py-2 text-muted">{t('Type a word or phrase, such as "living water".')}</p> : hits.loading && !hits.data?.length ? <Loading label={t('Searching')} /> : !hits.data?.length ? <p className="px-4 py-2 text-muted">{t('No verse contains "{text}".', { text: q })}</p> : (
        <><p role="status" className="px-4 pb-1 text-xs text-muted">{tn(hits.data.length, '{n} verse found', '{n} verses found')}</p>
          <VirtualList items={hits.data} rowHeight={74} label={t('Search results')} className="px-2" render={(h) => <button type="button" data-testid="bible-hit" onClick={() => onPick(h.book, h.chapter, h.verse)} className="h-[72px] w-full rounded-sm px-2 py-1 text-left hover:bg-hover"><span className="block font-medium">{formatReference(h.bookName, h.chapter, [h.verse])}</span><span className="line-clamp-2 text-muted">{h.text}</span></button>} /></>
      )}
    </>
  );
}

export function Saved({ onPick }: { onPick: (p: Passage) => void }) {
  const saved = useQuery('saved', ['bible'], () => api.bible.saved());
  const favourites = saved.data?.filter((s) => s.favorite) ?? [];
  const history = saved.data?.filter((s) => !s.favorite) ?? [];
  const row = (s: SavedPassage) => (
    <li key={s.id} className="group flex items-center rounded-sm hover:bg-hover">
      <button type="button" onClick={() => onPick(s.passage)} className="min-w-0 flex-1 rounded-sm px-2 py-1.5 text-left"><span className="block truncate">{s.reference}</span><span className="text-xs text-muted">{s.translationCode}, {ago(s.usedAt)}</span></button>
      <button type="button" aria-label={s.favorite ? t('Remove {reference} from favourites', { reference: s.reference }) : t('Add {reference} to favourites', { reference: s.reference })} aria-pressed={s.favorite} onClick={() => void attempt(api.bible.setFavorite(s.passage, !s.favorite))} className={cn('mr-1 grid size-7 place-items-center rounded-sm text-muted hover:text-ink focus-visible:opacity-100', !s.favorite && 'opacity-0 group-hover:opacity-100')}><Star size={14} fill={s.favorite ? 'currentColor' : 'none'} aria-hidden /></button>
    </li>
  );
  if (saved.error) return <LoadError message={saved.error} onRetry={saved.reload} />;
  if (!saved.data) return <Loading />;
  if (!saved.data.length) return <p className="px-4 py-2 text-muted">{t('Passages you present or mark with a star are listed here.')}</p>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      {favourites.length > 0 && <><h3 className="px-2 pb-1 pt-1 font-semibold">{t('Favourites')}</h3><ul>{favourites.map(row)}</ul></>}
      {history.length > 0 && <><div className="flex items-center px-2 pb-1 pt-3"><h3 className="mr-auto font-semibold">{t('Recent')}</h3><Button variant="ghost" className="h-6 px-1.5" onClick={() => void attempt(api.bible.clearHistory())}>{t('Clear')}</Button></div><ul>{history.map(row)}</ul></>}
    </div>
  );
}
