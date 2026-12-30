import { BookPlus, Send, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { t, tn } from '@shared/i18n';
import { parseReference } from '@shared/bible-ref';
import { bibleSlides } from '@shared/generate';
import type { BibleOptions } from '@shared/model';
import { LazySlide } from '@/components/slides';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Empty, LoadError, useResizable } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/toggle';
import { act, api, attempt } from '@/lib/api';
import { commands } from '@/lib/commands';
import { once } from '@/lib/once';
import { useQuery } from '@/lib/query';
import { defaultThemeOption, themeOptions } from '@/lib/themes';
import { findTheme, updateSettings, useData } from '@/stores/data';
import { confirm } from '@/stores/dialogs';
import { useNav } from '@/stores/nav';
import { loadRun, openPresentation } from '@/stores/workspace';
import { BibleOptionsEditor } from './BibleOptionsEditor';
import { ChapterView, type Jump } from './ChapterView';
import { BookList, Results, Saved, setPlace, usePlace } from './FindPanel';
import { chapters, chosenVerses, exampleBook, readReference, secondOf, selectionOf, useResolved, useTranslation, type Selection, type Spot } from './passages';

const noVerses: never[] = [];

export function BiblePage() {
  const place = usePlace();
  const settings = useData((s) => s.settings);
  const themes = useData((s) => s.themes);
  const intent = useNav((s) => s.intent);
  const refInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [themeId, setThemeId] = useState<string | null>(null);
  const [custom, setCustom] = useState<Partial<BibleOptions>>({});
  const [jump, setJump] = useState<Jump | null>(() => { const s = place.selection; return s?.verses[0] ? { spot: { chapter: s.chapter, verse: s.verses[0] }, nonce: 0 } : null; });
  const left = useResizable('bible', 230, 190, 340, 'right');
  const right = useResizable('bible-preview', 310, 270, 460, 'left');

  const translations = useQuery('all', ['bible'], () => api.bible.translations());
  const tr = useTranslation(translations.data, place.translation);
  const second = secondOf(translations.data, tr?.id, settings.bible.secondTranslationId);
  const books = useQuery(`books:${tr?.id}`, ['bible'], () => (tr ? api.bible.books(tr.id) : Promise.resolve([])));
  const book = books.data?.find((b) => b.number === place.book) ?? books.data?.[0];
  const last = book?.chapterCount ?? 1;
  const from = Math.min(place.chapter, last);
  const to = Math.max(from, Math.min(place.selection?.to?.chapter ?? from, last));
  const verses = useQuery(`${tr?.id}:${book?.number}:${from}-${to}`, ['bible'], () => (tr && book ? chapters(tr.id, book.number, from, to) : Promise.resolve([])));

  useEffect(() => {
    // On the first start this field gives way to a notice until the included Bibles are installed, so the request stays until there is one.
    if (intent === 'reference' && tr && refInput.current) { refInput.current.focus(); refInput.current.select(); useNav.setState({ intent: null }); }
    if (intent === 'search') setPlace({ tab: 'search' });
    if (intent === 'saved') { setPlace({ tab: 'saved' }); useNav.setState({ intent: null }); }
  }, [intent, tr]);

  const jumpTo = (spot: Spot) => setJump((j) => ({ spot, nonce: (j?.nonce ?? 0) + 1 }));
  const show = (bookNumber: number, chapter: number, selection: Selection | null) => {
    const spot = { chapter, verse: selection?.verses[0] ?? 1 };
    setPlace({ book: bookNumber, chapter, selection, anchor: selection ? spot : null });
    jumpTo(spot);
  };
  const lookup = async () => {
    if (!tr) return;
    // The first look-up may come before the list of books has arrived.
    const r = parseReference(text, books.data?.length ? books.data : ((await act(api.bible.books(tr.id))) ?? []));
    if (!r) { setProblem(t('Not found in this Bible')); return; }
    const all = await act(chapters(tr.id, r.book.number, r.chapter, r.to?.chapter ?? r.chapter));
    if (!all) return;
    const found = readReference(r, all);
    setProblem(found.problem);
    show(r.book.number, r.chapter, selectionOf(found.content));
  };

  const options = useMemo((): BibleOptions => {
    const { versesPerSlide, maxChars, showVerseNumbers, showReference } = settings.bible;
    return { versesPerSlide, maxChars, showVerseNumbers, showReference, ...custom, secondTranslationId: second?.id ?? null };
  }, [settings.bible, custom, second?.id]);
  const theme = findTheme(themes, themeId, settings.defaultThemes.bible);
  const content = useMemo(() => (verses.loading || !place.selection ? noVerses : chosenVerses(verses.data ?? [], place.selection)), [verses.data, verses.loading, place.selection]);
  const resolved = useResolved({ translation: tr, book: book?.number, bookName: book?.name, content, second });
  const slides = useMemo(() => (resolved && theme ? bibleSlides(resolved, theme, options) : []), [resolved, theme, options]);
  const passage = tr && book && resolved ? { translationId: tr.id, book: book.number, chapter: resolved.chapter, verses: resolved.verses, to: resolved.to } : null;
  const make = { themeId, options };
  const change = ({ secondTranslationId, ...rest }: Partial<BibleOptions>) => {
    // The second language is a lasting choice; the others are for this passage until "Use every time".
    if (secondTranslationId !== undefined) void updateSettings({ bible: { ...settings.bible, secondTranslationId } });
    if (Object.keys(rest).length) setCustom((c) => ({ ...c, ...rest }));
  };

  const removeTranslation = async () => {
    if (!tr || !(await confirm({ title: t('Remove "{name}"?', { name: tr.name }), body: t('Service items that use this translation will show a missing item. You can import the file again later.'), confirm: t('Remove translation'), danger: true }))) return;
    if (await attempt(api.bible.removeTranslation(tr.id), t('Removed "{name}".', { name: tr.name }))) setPlace({ translation: null });
  };
  if (translations.error) return <LoadError message={translations.error} onRetry={translations.reload} />;
  if (translations.data && !tr) return <Empty title={t('No Bible is installed')} body={t('On the first start the included Bibles take a moment to appear. You can also import a translation from a Chancel JSON, OSIS or Zefania XML file.')}><Button variant="primary" onClick={commands.bibleImport.run}>{t('Import a translation…')}</Button></Empty>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-5">
        <h1 className="mr-3 text-lg font-semibold">{t('Bible')}</h1>
        <form className="flex min-w-0 items-center gap-2" onSubmit={(e) => { e.preventDefault(); void lookup(); }}>
          <Input ref={refInput} aria-label={t('Go to a reference')} aria-invalid={!!problem} placeholder={`${exampleBook(books.data)} 3:36-4:3`} value={text} onFocus={(e) => e.target.select()} onChange={(e) => { setText(e.target.value); setProblem(null); }} className="h-8 w-52 shrink-0" data-testid="bible-reference" />
          <Button type="submit" size="md" disabled={!text.trim()}>{t('Go')}</Button>
          {problem && <p role="alert" title={problem} className="line-clamp-2 min-w-0 leading-4 text-warn">{problem}</p>}
        </form>
        <Select aria-label={t('Translation')} wrapClass="ml-auto w-60 shrink-0" value={tr?.id ?? ''} onChange={(translation) => { setPlace({ translation }); void updateSettings({ bible: { ...settings.bible, translationId: translation } }); }} options={(translations.data ?? []).map((x) => [x.id, `${x.name} (${x.code})`] as const)} data-testid="bible-translation" />
        <IconButton icon={BookPlus} label={t('Import a translation')} onClick={commands.bibleImport.run} />
        {tr && !tr.bundled && <IconButton icon={Trash2} label={t('Remove this translation')} onClick={() => void removeTranslation()} />}
      </header>
      <div className="flex min-h-0 flex-1">
        <aside aria-label={t('Find a passage')} className="flex shrink-0 flex-col" style={{ width: left.width }}>
          <div className="p-3 pb-2"><Segmented stretch label={t('Find by')} value={place.tab} onChange={(tab) => setPlace({ tab })} options={[{ value: 'books', label: t('Books') }, { value: 'search', label: t('Search'), testId: 'bible-tab-search' }, { value: 'saved', label: t('Saved'), testId: 'bible-tab-saved' }]} /></div>
          {place.tab === 'books' && <BookList books={books.data ?? []} current={book?.number ?? 0} onPick={(n) => { setProblem(null); show(n, 1, null); }} />}
          {place.tab === 'search' && tr && <Results translationId={tr.id} onPick={(b, chapter, verse) => { setProblem(null); show(b, chapter, { chapter, verses: [verse], to: null }); }} />}
          {place.tab === 'saved' && <Saved onPick={(p) => { setProblem(null); setPlace({ translation: p.translationId }); show(p.book, p.chapter, { chapter: p.chapter, verses: p.verses, to: p.to }); }} />}
        </aside>
        {left.handle}
        <ChapterView book={book} translation={tr} second={second} from={from} to={to} verses={verses} content={content} jump={jump} onJump={jumpTo} onProblem={setProblem} />
        {right.handle}
        <aside aria-label={t('Passage slides')} className="flex shrink-0 flex-col bg-panel" style={{ width: right.width }}>
          <div className="flex shrink-0 flex-col gap-2 border-b border-line p-3">
            <Button variant="primary" size="md" disabled={!passage} onClick={() => passage && void loadRun(() => api.bible.toPlaylist(passage, make), true)} data-testid="bible-present"><Send size={15} aria-hidden />{t('Present now')}</Button>
            <div className="grid grid-cols-2 gap-2"><Button disabled={!passage} onClick={() => passage && void loadRun(() => api.bible.toPlaylist(passage, make))} data-testid="bible-load">{t('Load slides')}</Button>
              <Button disabled={!passage} data-testid="bible-create-presentation" onClick={() => passage && void once('bible-presentation', async () => { const d = await act(api.bible.createPresentation(passage, make), (x) => t('Created the presentation "{name}".', { name: x.name })); if (d) await openPresentation(d.id); })}>{t('Make presentation')}</Button></div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-2.5 border-b border-line p-3">
              <Field label={t('Theme')}>{(id) => <Select id={id} value={themeId ?? ''} onChange={(v) => setThemeId(v || null)} options={[defaultThemeOption(findTheme(themes, settings.defaultThemes.bible)), ...themeOptions(themes)]} />}</Field>
              <BibleOptionsEditor options={options} onChange={change} translations={translations.data ?? []} firstId={tr?.id} />
              {Object.keys(custom).length > 0 && <div className="flex gap-2"><Button onClick={() => void updateSettings({ bible: { ...settings.bible, ...custom } }).then(() => setCustom({}))}>{t('Use every time')}</Button><Button variant="ghost" onClick={() => setCustom({})}>{t('Reset')}</Button></div>}
            </div>
            <div className="p-3">
              {slides.length && theme ? <><p className="mb-2 text-muted">{tn(slides.length, '{n} slide', '{n} slides')}</p><ol className="grid gap-3" data-testid="bible-slides">{slides.map((s, i) => <li key={i}><LazySlide slide={s} width={theme.width} height={theme.height} className="rounded-sm" /><p className="mt-1 text-xs"><span className="tabular-nums text-muted">{i + 1}</span> {s.label}</p></li>)}</ol></>
                : <p className="py-4 text-muted">{t('Choose verses to see their slides. Click one, Shift-click to take a range, also in a later chapter, Ctrl-click to add single verses.')}</p>}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
