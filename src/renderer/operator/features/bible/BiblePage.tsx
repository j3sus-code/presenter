import { BookPlus, Send, Star, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { create } from 'zustand';
import { parseReference } from '@shared/bible-ref';
import { bibleSlides, formatReference } from '@shared/generate';
import type { BibleBook, BibleOptions, Passage, SavedPassage } from '@shared/model';
import { LazySlide } from '@/components/slides';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, NumberInput, SearchInput, Select } from '@/components/ui/input';
import { Empty, LoadError, Loading, useResizable, VirtualList } from '@/components/ui/misc';
import { Segmented, Switch } from '@/components/ui/toggle';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { commands } from '@/lib/commands';
import { ago, plural } from '@/lib/format';
import { once } from '@/lib/once';
import { useDebounced, useQuery } from '@/lib/query';
import { findTheme, updateSettings, useData } from '@/stores/data';
import { confirm } from '@/stores/dialogs';
import { useNav } from '@/stores/nav';
import { loadRun, openPresentation } from '@/stores/workspace';
import { useTranslation } from '../services/add-items';

type Tab = 'books' | 'search' | 'saved';
/** Kept outside the page so the operator returns to the same place. */
interface Place { translation: string | null; book: number; chapter: number; verses: number[]; anchor: number; tab: Tab; query: string }
const usePlace = create<Place>(() => ({ translation: null, book: 43, chapter: 3, verses: [], anchor: 1, tab: 'books', query: '' }));
const setPlace = usePlace.setState;

export function BibleOptionsEditor({ options: o, onChange }: { options: BibleOptions; onChange: (p: Partial<BibleOptions>) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Verses per slide">{(id) => <NumberInput id={id} value={o.versesPerSlide} min={1} max={10} onChange={(versesPerSlide) => onChange({ versesPerSlide })} />}</Field>
        <Field label="Max characters">{(id) => <NumberInput id={id} value={o.maxChars} min={60} max={1200} step={20} onChange={(maxChars) => onChange({ maxChars })} />}</Field>
      </div>
      <Switch label="Verse numbers" checked={o.showVerseNumbers} onChange={(showVerseNumbers) => onChange({ showVerseNumbers })} />
      <Switch label="Show the reference" checked={o.showReference} onChange={(showReference) => onChange({ showReference })} />
    </div>
  );
}

function BookList({ books, current, onPick }: { books: BibleBook[]; current: number; onPick: (n: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [current, books]);
  return (
    <div ref={box} className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      <ul>{books.map((b) => <li key={b.number} className={cn(b.number === 40 && books.length === 66 && 'mt-2 border-t border-line pt-2')}><button type="button" data-testid="bible-book" aria-current={b.number === current ? 'true' : undefined} onClick={() => onPick(b.number)} className={cn('flex h-7 w-full items-center rounded-sm px-2 text-left hover:bg-hover', b.number === current && 'bg-raised font-medium')}><span className="truncate">{b.name}</span></button></li>)}</ul>
    </div>
  );
}

function Results({ translationId, onPick }: { translationId: string; onPick: (book: number, chapter: number, verse: number) => void }) {
  const query = usePlace((s) => s.query);
  const q = useDebounced(query.trim(), 250);
  const hits = useQuery(`${translationId}|${q}`, ['bible'], () => (q.length > 1 ? api.bible.search(translationId, q) : Promise.resolve([])));
  const input = useRef<HTMLInputElement>(null);
  const intent = useNav((s) => s.intent);
  useEffect(() => { if (intent === 'search') { input.current?.focus(); useNav.setState({ intent: null }); } }, [intent]);
  return (
    <>
      <div className="px-3 pb-2"><SearchInput ref={input} label="Words in the text" value={query} onChange={(v) => setPlace({ query: v })} data-testid="bible-search" /></div>
      {hits.error ? <LoadError message={hits.error} onRetry={hits.reload} /> : q.length < 2 ? <p className="px-4 py-2 text-muted">Type a word or phrase, such as "living water".</p> : hits.loading && !hits.data?.length ? <Loading label="Searching" /> : !hits.data?.length ? <p className="px-4 py-2 text-muted">No verse contains "{q}".</p> : (
        <><p role="status" className="px-4 pb-1 text-xs text-muted">{plural(hits.data.length, 'verse')} found</p>
          <VirtualList items={hits.data} rowHeight={74} label="Search results" className="px-2" render={(h) => <button type="button" data-testid="bible-hit" onClick={() => onPick(h.book, h.chapter, h.verse)} className="h-[72px] w-full rounded-sm px-2 py-1 text-left hover:bg-hover"><span className="block font-medium">{formatReference(h.bookName, h.chapter, [h.verse])}</span><span className="line-clamp-2 text-muted">{h.text}</span></button>} /></>
      )}
    </>
  );
}

function Saved({ onPick }: { onPick: (p: Passage) => void }) {
  const saved = useQuery('saved', ['bible'], () => api.bible.saved());
  const favourites = saved.data?.filter((s) => s.favorite) ?? [];
  const history = saved.data?.filter((s) => !s.favorite) ?? [];
  const row = (s: SavedPassage) => (
    <li key={s.id} className="group flex items-center rounded-sm hover:bg-hover">
      <button type="button" onClick={() => onPick(s.passage)} className="min-w-0 flex-1 rounded-sm px-2 py-1.5 text-left"><span className="block truncate">{s.reference}</span><span className="text-xs text-muted">{s.translationCode}, {ago(s.usedAt)}</span></button>
      <button type="button" aria-label={s.favorite ? `Remove ${s.reference} from favourites` : `Add ${s.reference} to favourites`} aria-pressed={s.favorite} onClick={() => void attempt(api.bible.setFavorite(s.passage, !s.favorite))} className={cn('mr-1 grid size-7 place-items-center rounded-sm text-muted hover:text-ink focus-visible:opacity-100', !s.favorite && 'opacity-0 group-hover:opacity-100')}><Star size={14} fill={s.favorite ? 'currentColor' : 'none'} aria-hidden /></button>
    </li>
  );
  if (saved.error) return <LoadError message={saved.error} onRetry={saved.reload} />;
  if (!saved.data) return <Loading />;
  if (!saved.data.length) return <p className="px-4 py-2 text-muted">Passages you present or mark with a star are listed here.</p>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      {favourites.length > 0 && <><h3 className="px-2 pb-1 pt-1 font-semibold">Favourites</h3><ul>{favourites.map(row)}</ul></>}
      {history.length > 0 && <><div className="flex items-center px-2 pb-1 pt-3"><h3 className="mr-auto font-semibold">Recent</h3><Button variant="ghost" className="h-6 px-1.5" onClick={() => void attempt(api.bible.clearHistory())}>Clear</Button></div><ul>{history.map(row)}</ul></>}
    </div>
  );
}

export function BiblePage() {
  const place = usePlace();
  const settings = useData((s) => s.settings);
  const themes = useData((s) => s.themes);
  const intent = useNav((s) => s.intent);
  const refInput = useRef<HTMLInputElement>(null);
  const versesBox = useRef<HTMLOListElement>(null);
  const [text, setText] = useState('');
  const [bad, setBad] = useState<string | null>(null);
  const [themeId, setThemeId] = useState<string | null>(null);
  const [custom, setCustom] = useState<Partial<BibleOptions>>({});
  const left = useResizable('bible', 230, 190, 340, 'right');
  const right = useResizable('bible-preview', 310, 270, 460, 'left');

  const translations = useQuery('all', ['bible'], () => api.bible.translations());
  const t = useTranslation(translations.data, place.translation);
  const books = useQuery(`books:${t?.id}`, ['bible'], () => (t ? api.bible.books(t.id) : Promise.resolve([])));
  const book = books.data?.find((b) => b.number === place.book) ?? books.data?.[0];
  const chapter = Math.min(place.chapter, book?.chapterCount ?? 1);
  const chapterKey = `${t?.id}:${book?.number}:${chapter}`;
  const verses = useQuery(chapterKey, ['bible'], () => (t && book ? api.bible.chapter(t.id, book.number, chapter) : Promise.resolve([])));
  const saved = useQuery('saved', ['bible'], () => api.bible.saved());

  useEffect(() => {
    // On the first start this field gives way to a notice until the included Bibles are installed, so the request stays until there is one.
    if (intent === 'reference' && t && refInput.current) { refInput.current.focus(); refInput.current.select(); useNav.setState({ intent: null }); }
    if (intent === 'search') setPlace({ tab: 'search' });
    if (intent === 'saved') { setPlace({ tab: 'saved' }); useNav.setState({ intent: null }); }
  }, [intent, t]);
  const first = place.verses[0];
  // Bring the first chosen verse into view when a reference or search result opens.
  const [jump, setJump] = useState(place.verses.length ? 1 : 0);
  useEffect(() => { if (jump && first && !verses.loading) versesBox.current?.querySelector(`[data-verse="${first}"]`)?.scrollIntoView({ block: 'center' }); }, [jump, verses.loading, first]);

  const show = (b: number, c: number, v: number[]) => { setPlace({ book: b, chapter: c, verses: v, anchor: v[0] ?? 1 }); setJump((n) => n + 1); };
  const lookup = async () => {
    if (!t) return;
    // The first look-up may come before the list of books has arrived.
    const r = parseReference(text, books.data?.length ? books.data : ((await act(api.bible.books(t.id))) ?? []));
    if (!r) { setBad('Not found in this Bible'); return; }
    const all = (await act(api.bible.chapter(t.id, r.book.number, r.chapter)))?.map((v) => v.verse);
    if (!all) return;
    const found = r.verses?.filter((v) => all.includes(v)) ?? all;
    setBad(r.verses && found.length < r.verses.length ? `${r.book.name} ${r.chapter} has ${plural(all.at(-1) ?? 0, 'verse')}` : null);
    show(r.book.number, r.chapter, found);
  };
  const pick = (e: MouseEvent, v: number) => {
    const all = verses.data?.map((x) => x.verse) ?? [];
    if (e.shiftKey) { const [a, b] = [Math.min(place.anchor, v), Math.max(place.anchor, v)]; setPlace({ verses: all.filter((x) => x >= a && x <= b) }); }
    else if (e.ctrlKey || e.metaKey) setPlace({ anchor: v, verses: place.verses.includes(v) ? place.verses.filter((x) => x !== v) : [...place.verses, v].sort((a, b) => a - b) });
    else setPlace({ anchor: v, verses: place.verses.length === 1 && place.verses[0] === v ? [] : [v] });
  };

  const options = useMemo(() => ({ versesPerSlide: settings.bible.versesPerSlide, maxChars: settings.bible.maxChars, showVerseNumbers: settings.bible.showVerseNumbers, showReference: settings.bible.showReference, ...custom }), [settings.bible, custom]);
  const theme = findTheme(themes, themeId, settings.defaultThemes.bible);
  const content = useMemo(() => (verses.loading ? [] : (verses.data ?? []).filter((v) => place.verses.includes(v.verse)).slice(0, 200)), [verses.data, verses.loading, place.verses]);
  const passage: Passage | null = t && book && content.length ? { translationId: t.id, book: book.number, chapter, verses: content.map((v) => v.verse) } : null;
  const reference = book && content.length ? formatReference(book.name, chapter, content.map((v) => v.verse)) : null;
  const slides = useMemo(() => (t && book && theme && content.length ? bibleSlides({ translationId: t.id, book: book.number, chapter, verses: content.map((v) => v.verse), bookName: book.name, translationCode: t.code, copyright: t.copyright, reference: '', content }, theme, options) : []), [t, book, theme, content, chapter, options]);
  const favourite = !!passage && !!saved.data?.some((s) => s.favorite && s.passage.translationId === passage.translationId && s.passage.book === passage.book && s.passage.chapter === passage.chapter && s.passage.verses.join() === passage.verses.join());
  const make = { themeId, options };

  const removeTranslation = async () => {
    if (!t || !(await confirm({ title: `Remove "${t.name}"?`, body: 'Service items that use this translation will show a missing item. You can import the file again later.', confirm: 'Remove translation', danger: true }))) return;
    if (await attempt(api.bible.removeTranslation(t.id), `Removed ${t.name}.`)) setPlace({ translation: null });
  };
  if (translations.error) return <LoadError message={translations.error} onRetry={translations.reload} />;
  if (translations.data && !t) return <Empty title="No Bible is installed" body="On the first start the included Bibles take a moment to appear. You can also import a translation from a Chancel JSON, OSIS or Zefania XML file."><Button variant="primary" onClick={commands.bibleImport.run}>Import a translation…</Button></Empty>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-5">
        <h1 className="mr-3 text-lg font-semibold">Bible</h1>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void lookup(); }}>
          <Input ref={refInput} aria-label="Go to a reference" aria-invalid={!!bad} placeholder="John 3:16-18" value={text} onFocus={(e) => e.target.select()} onChange={(e) => { setText(e.target.value); setBad(null); }} className="h-8 w-52" data-testid="bible-reference" />
          <Button type="submit" size="md" disabled={!text.trim()}>Go</Button>
          {bad && <p role="alert" className="truncate text-warn">{bad}</p>}
        </form>
        <Select aria-label="Translation" wrapClass="ml-auto w-60" value={t?.id ?? ''} onChange={(translation) => { setPlace({ translation }); void updateSettings({ bible: { ...settings.bible, translationId: translation } }); }} options={(translations.data ?? []).map((x) => [x.id, `${x.name} (${x.code})`] as const)} data-testid="bible-translation" />
        <IconButton icon={BookPlus} label="Import a translation" onClick={commands.bibleImport.run} />
        {t && !t.bundled && <IconButton icon={Trash2} label="Remove this translation" onClick={() => void removeTranslation()} />}
      </header>
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Find a passage" className="flex shrink-0 flex-col" style={{ width: left.width }}>
          <div className="p-3 pb-2"><Segmented stretch label="Find by" value={place.tab} onChange={(tab) => setPlace({ tab })} options={[{ value: 'books', label: 'Books' }, { value: 'search', label: 'Search', testId: 'bible-tab-search' }, { value: 'saved', label: 'Saved' }]} /></div>
          {place.tab === 'books' && <BookList books={books.data ?? []} current={book?.number ?? 0} onPick={(n) => { setPlace({ book: n, chapter: 1, verses: [], anchor: 1 }); versesBox.current?.scrollTo(0, 0); }} />}
          {place.tab === 'search' && t && <Results translationId={t.id} onPick={(b, c, v) => show(b, c, [v])} />}
          {place.tab === 'saved' && <Saved onPick={(p) => { setPlace({ translation: p.translationId }); show(p.book, p.chapter, p.verses); }} />}
        </aside>
        {left.handle}
        <section aria-label={book ? `${book.name} ${chapter}` : 'Chapter'} className="flex min-w-0 flex-1 flex-col">
          {book && (
            <nav aria-label="Chapters" className="max-h-24 shrink-0 overflow-y-auto border-b border-line px-4 py-2">
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(32px,1fr))] gap-0.5">{Array.from({ length: book.chapterCount }, (_, i) => i + 1).map((c) => <li key={c}><button type="button" data-testid="bible-chapter" aria-label={`Chapter ${c}`} aria-current={c === chapter ? 'true' : undefined} onClick={() => { setPlace({ chapter: c, verses: [], anchor: 1 }); versesBox.current?.scrollTo(0, 0); }} className={cn('h-7 w-full rounded-sm tabular-nums text-muted hover:bg-hover hover:text-ink', c === chapter && 'bg-raised font-semibold text-ink')}>{c}</button></li>)}</ul>
            </nav>
          )}
          <div className="flex h-10 shrink-0 items-center gap-2 px-5"><h2 className="truncate font-semibold">{reference ?? (book ? `${book.name} ${chapter}` : '')}</h2>
            {passage && <IconButton icon={Star} label={favourite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={favourite} className={cn(favourite && '[&_svg]:fill-current')} onClick={() => void attempt(api.bible.setFavorite(passage, !favourite))} />}
            <span className="ml-auto flex shrink-0 gap-1">{place.verses.length > 0 && <Button variant="ghost" onClick={() => setPlace({ verses: [] })}>Clear</Button>}<Button variant="ghost" onClick={() => setPlace({ verses: verses.data?.map((v) => v.verse) ?? [], anchor: 1 })}>Whole chapter</Button></span>
          </div>
          {verses.error ? <LoadError message={verses.error} onRetry={verses.reload} /> : (
            <ol ref={versesBox} aria-label="Verses" className={cn('min-h-0 flex-1 overflow-y-auto px-3 pb-6', verses.loading && 'opacity-50')}>
              {(verses.data ?? []).map((v) => { const on = place.verses.includes(v.verse); return (
                <li key={v.verse}><button type="button" data-testid="bible-verse" data-verse={v.verse} aria-pressed={on} onClick={(e) => pick(e, v.verse)} className={cn('flex w-full gap-3 rounded-sm px-2 py-1 text-left text-md leading-6 text-muted hover:bg-hover', on && 'bg-raised text-ink')}><span className="w-6 shrink-0 text-right text-sm leading-6 tabular-nums">{v.verse}</span><span className={cn('max-w-[68ch]', !place.verses.length && 'text-ink')}>{v.text}</span></button></li>); })}
            </ol>
          )}
          {t?.copyright && <p className="shrink-0 truncate border-t border-line px-5 py-1.5 text-xs text-muted" title={t.copyright}>{t.name}. {t.copyright}</p>}
        </section>
        {right.handle}
        <aside aria-label="Passage slides" className="flex shrink-0 flex-col bg-panel" style={{ width: right.width }}>
          <div className="flex shrink-0 flex-col gap-2 border-b border-line p-3">
            <Button variant="primary" size="md" disabled={!passage} onClick={() => passage && void loadRun(() => api.bible.toPlaylist(passage, make), true)} data-testid="bible-present"><Send size={15} aria-hidden />Present now</Button>
            <div className="grid grid-cols-2 gap-2"><Button disabled={!passage} onClick={() => passage && void loadRun(() => api.bible.toPlaylist(passage, make))} data-testid="bible-load">Load slides</Button>
              <Button disabled={!passage} data-testid="bible-create-presentation" onClick={() => passage && void once('bible-presentation', async () => { const d = await act(api.bible.createPresentation(passage, make), (x) => `Created the presentation "${x.name}".`); if (d) await openPresentation(d.id); })}>Make presentation</Button></div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-2.5 border-b border-line p-3">
              <Field label="Theme">{(id) => <Select id={id} value={themeId ?? ''} onChange={(v) => setThemeId(v || null)} options={[['', `Default (${findTheme(themes, settings.defaultThemes.bible)?.name ?? 'none'})`], ...themes.map((x) => [x.id, x.name] as const)]} />}</Field>
              <BibleOptionsEditor options={options} onChange={(p) => setCustom((c) => ({ ...c, ...p }))} />
              {Object.keys(custom).length > 0 && <div className="flex gap-2"><Button onClick={() => void updateSettings({ bible: { ...settings.bible, ...options } }).then(() => setCustom({}))}>Use every time</Button><Button variant="ghost" onClick={() => setCustom({})}>Reset</Button></div>}
            </div>
            <div className="p-3">
              {slides.length && theme ? <><p className="mb-2 text-muted">{plural(slides.length, 'slide')}</p><ol className="grid gap-3" data-testid="bible-slides">{slides.map((s, i) => <li key={i}><LazySlide slide={s} width={theme.width} height={theme.height} className="rounded-sm" /><p className="mt-1 text-xs"><span className="tabular-nums text-muted">{i + 1}</span> {s.label}</p></li>)}</ol></>
                : <p className="py-4 text-muted">Choose verses to see their slides. Click one, Shift-click to take a range, Ctrl-click to add single verses.</p>}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
