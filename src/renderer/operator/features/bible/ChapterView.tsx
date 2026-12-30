import { Star } from 'lucide-react';
import { useEffect, useRef, type MouseEvent } from 'react';
import { t } from '@shared/i18n';
import { referenceOf } from '@shared/generate';
import type { BibleBook, BibleTranslation, BibleVerse, Passage } from '@shared/model';
import { Button, IconButton } from '@/components/ui/button';
import { LoadError } from '@/components/ui/misc';
import { api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useQuery, type Query } from '@/lib/query';
import { setPlace, usePlace } from './FindPanel';
import { between, passageOf, selectionOf, spotName, type Spot } from './passages';

const samePassage = (a: Passage, b: Passage): boolean => a.translationId === b.translationId && a.book === b.book && a.chapter === b.chapter && a.verses.join() === b.verses.join() && a.to?.chapter === b.to?.chapter && a.to?.verse === b.to?.verse;

export interface Jump { spot: Spot; nonce: number }

/** One chapter, or every chapter a longer reading runs through. */
export function ChapterView({ book, translation, second, from, to, verses, content, jump, onJump, onProblem }: {
  book: BibleBook | undefined; translation: BibleTranslation | undefined; second: BibleTranslation | null; from: number; to: number; verses: Query<BibleVerse[]>; content: BibleVerse[];
  jump: Jump | null; onJump: (s: Spot) => void; onProblem: (text: string | null) => void;
}) {
  const { selection, anchor } = usePlace();
  const box = useRef<HTMLOListElement>(null);
  const saved = useQuery('saved', ['bible'], () => api.bible.saved());
  const loading = verses.loading;
  // Bring the verse into view when a reference or search result opens, or the list around a clicked verse changes.
  useEffect(() => { if (jump && !loading) box.current?.querySelector(`[data-chapter="${jump.spot.chapter}"][data-verse="${jump.spot.verse}"]`)?.scrollIntoView({ block: 'center' }); }, [jump, loading]);

  const passage = translation && book ? passageOf(translation.id, book.number, content) : null;
  const favourite = !!passage && !!saved.data?.some((s) => s.favorite && samePassage(s.passage, passage));
  const where = book ? (from === to ? `${book.name} ${from}` : `${book.name} ${from}–${to}`) : '';
  const chosen = new Set(content.map((v) => `${v.chapter}:${v.verse}`));
  const open = (chapter: number) => { onProblem(null); setPlace({ chapter, selection: null }); box.current?.scrollTo(0, 0); };

  const extend = async (v: Spot) => {
    if (!translation || !book) return;
    const r = await between(translation.id, book.number, anchor ?? v, v);
    if (!r) return;
    onProblem(r.problem);
    const next = selectionOf(r.content);
    if (r.problem || !next) return;
    setPlace({ selection: next, chapter: next.chapter, anchor: anchor ?? v });
    if (next.to) onJump(v);
  };
  const pick = (e: MouseEvent, { chapter, verse }: BibleVerse) => {
    if (e.shiftKey) { void extend({ chapter, verse }); return; }
    onProblem(null);
    const here = selection && !selection.to && selection.chapter === chapter ? selection.verses : [];
    const several = e.ctrlKey || e.metaKey;
    const next = several ? (here.includes(verse) ? here.filter((x) => x !== verse) : [...here, verse].sort((a, b) => a - b)) : here.length === 1 && here[0] === verse ? [] : [verse];
    setPlace({ anchor: { chapter, verse }, chapter, selection: next.length ? { chapter, verses: next, to: null } : null });
    if (from !== to) onJump({ chapter, verse });
  };
  const row = (v: BibleVerse) => {
    const on = chosen.has(`${v.chapter}:${v.verse}`);
    return (
      <li key={`${v.chapter}:${v.verse}`}>
        {from !== to && v.verse === 1 && <h3 className={cn('px-2 pb-1 font-semibold', v.chapter > from && 'mt-3 border-t border-line pt-3')}>{t('Chapter {n}', { n: v.chapter })}</h3>}
        <button type="button" data-testid="bible-verse" data-chapter={v.chapter} data-verse={v.verse} aria-pressed={on} onClick={(e) => pick(e, v)} className={cn('flex w-full gap-3 rounded-sm px-2 py-1 text-left text-md leading-6 text-muted hover:bg-hover', on && 'bg-raised text-ink')}>
          <span className="w-6 shrink-0 text-right text-sm leading-6 tabular-nums">{v.verse}</span><span className={cn('max-w-[68ch]', !content.length && 'text-ink')}>{v.text}</span>
        </button>
      </li>
    );
  };
  const credits = [translation, second].filter((x) => !!x).map((x) => (x.copyright ? `${x.name}. ${x.copyright}` : x.name));
  return (
    <section aria-label={where || t('Chapter')} className="flex min-w-0 flex-1 flex-col">
      {book && (
        <nav aria-label={t('Chapters')} className="max-h-24 shrink-0 overflow-y-auto border-b border-line px-4 py-2">
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(32px,1fr))] gap-0.5">{Array.from({ length: book.chapterCount }, (_, i) => i + 1).map((c) => { const on = c >= from && c <= to; return <li key={c}><button type="button" data-testid="bible-chapter" aria-label={t('Chapter {n}', { n: c })} aria-current={on ? 'true' : undefined} onClick={() => open(c)} className={cn('h-7 w-full rounded-sm tabular-nums text-muted hover:bg-hover hover:text-ink', on && 'bg-raised font-semibold text-ink')}>{c}</button></li>; })}</ul>
        </nav>
      )}
      <div className="flex min-h-10 shrink-0 items-center gap-2 px-5"><h2 className="truncate font-semibold" data-testid="bible-heading">{book && content.length ? referenceOf(book.name, content) : where}</h2>
        {passage && <IconButton icon={Star} label={favourite ? t('Remove from favourites') : t('Add to favourites')} aria-pressed={favourite} className={cn(favourite && '[&_svg]:fill-current')} onClick={() => void attempt(api.bible.setFavorite(passage, !favourite))} data-testid="bible-favourite" />}
        <span className="ml-auto flex shrink-0 gap-1">{content.length > 0 && <Button variant="ghost" onClick={() => setPlace({ selection: null })}>{t('Clear')}</Button>}{from === to && <Button variant="ghost" onClick={() => setPlace({ selection: selectionOf(verses.data ?? []), anchor: { chapter: from, verse: 1 } })}>{t('Whole chapter')}</Button>}</span>
      </div>
      {book && anchor && !content.length && anchor.chapter !== from && <p className="shrink-0 px-5 pb-1.5 text-xs text-muted" data-testid="bible-extend-hint">{t('Shift-click a verse to read on from {reference}.', { reference: spotName(book.name, anchor) })}</p>}
      {verses.error ? <LoadError message={verses.error} onRetry={verses.reload} /> : <ol ref={box} aria-label={t('Verses')} className={cn('min-h-0 flex-1 overflow-y-auto px-3 pb-6', loading && 'opacity-50')}>{(verses.data ?? []).map(row)}</ol>}
      {(translation?.copyright || second) && <div className="shrink-0 border-t border-line px-5 py-1.5 text-xs text-muted" data-testid="bible-copyright">{credits.map((c) => <p key={c} className="truncate" title={c}>{c}</p>)}</div>}
    </section>
  );
}
