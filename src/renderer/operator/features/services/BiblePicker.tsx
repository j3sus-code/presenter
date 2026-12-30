import { useMemo, useState } from 'react';
import { t, tn } from '@shared/i18n';
import { parseReference } from '@shared/bible-ref';
import { bibleSlides } from '@shared/generate';
import type { Passage } from '@shared/model';
import { LazySlide } from '@/components/slides';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Empty } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/query';
import { themeFor, useData } from '@/stores/data';
import { SecondTranslation } from '../bible/BibleOptionsEditor';
import { chapters, exampleBook, passageOf, readReference, secondOf, useResolved, useTranslation } from '../bible/passages';

/** Chooses a passage for the service plan by its reference. */
export function BiblePicker({ onPick, onClose, initial, initialSecond }: { onPick: (p: Passage, title: string, second: string | null) => void; onClose: () => void; initial?: string; /** What a replaced item had. Undefined starts with the setting. */ initialSecond?: string | null }) {
  const [text, setText] = useState(initial ?? '');
  const [chosen, setChosen] = useState<string | null>(null);
  const settings = useData((s) => s.settings.bible);
  const translations = useQuery('all', ['bible'], () => api.bible.translations());
  const tr = useTranslation(translations.data, chosen);
  const [secondId, setSecond] = useState(initialSecond === undefined ? settings.secondTranslationId : initialSecond);
  const second = secondOf(translations.data, tr?.id, secondId);
  const books = useQuery(`books:${tr?.id}`, ['bible'], () => (tr ? api.bible.books(tr.id) : Promise.resolve([])));
  const john = exampleBook(books.data);
  const ref = useMemo(() => parseReference(text, books.data ?? []), [text, books.data]);
  const verses = useQuery(`${tr?.id}:${ref?.book.number}:${ref?.chapter}-${ref?.to?.chapter}`, ['bible'], () => (tr && ref ? chapters(tr.id, ref.book.number, ref.chapter, ref.to?.chapter ?? ref.chapter) : Promise.resolve([])));
  const found = useMemo(() => (ref && !verses.loading && verses.data?.length ? readReference(ref, verses.data) : null), [ref, verses.loading, verses.data]);
  const content = useMemo(() => found?.content ?? [], [found]);
  const passage = tr && ref ? passageOf(tr.id, ref.book.number, content) : null;
  const resolved = useResolved({ translation: tr, book: ref?.book.number, bookName: ref?.book.name, content, second });
  const theme = themeFor('bible');
  const slides = useMemo(() => (resolved && theme ? bibleSlides(resolved, theme, settings) : []), [resolved, theme, settings]);
  const problem = text.trim().length <= 3 || verses.loading ? null : (found?.problem ?? (passage ? null : t('No such passage. Try "{example}".', { example: `${john} 3:16-18` })));
  const add = () => { if (passage && resolved) onPick(passage, resolved.reference, second?.id ?? null); };
  return (
    <Dialog open onClose={onClose} title={t('Add a Bible passage')} width={560} testId="bible-picker" footer={<><Button size="md" onClick={onClose}>{t('Cancel')}</Button><Button size="md" variant="primary" disabled={!passage || !resolved} onClick={add} data-testid="bible-pick-add">{t('Add passage')}</Button></>}>
      <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <Field label={t('Reference')} error={problem} className="col-span-2">{(id) => <Input id={id} autoFocus value={text} placeholder={`${john} 3:36-4:3`} onChange={(e) => setText(e.target.value)} data-testid="bible-pick-reference" />}</Field>
        <Field label={t('Translation')}>{(id) => <Select id={id} value={tr?.id ?? ''} onChange={setChosen} options={(translations.data ?? []).map((x) => [x.id, x.name] as const)} />}</Field>
        <SecondTranslation translations={translations.data ?? []} firstId={tr?.id} value={secondId} onChange={setSecond} testId="bible-pick-second" />
      </form>
      <div className="mt-4 h-52 overflow-y-auto">
        {slides.length > 0 && resolved && theme ? <><p className="mb-2 text-muted">{tn(slides.length, '{reference}, {n} slide', '{reference}, {n} slides', { reference: resolved.reference })}</p><div className="grid grid-cols-3 gap-2">{slides.slice(0, 12).map((s) => <LazySlide key={s.id} slide={s} width={theme.width} height={theme.height} className="rounded-sm" />)}</div></> : <Empty title={t('Type a reference')} body={t('For example "{first}" or "{second}".', { first: `${john} 3:16-18`, second: `${john} 3:36-4:3` })} />}
      </div>
    </Dialog>
  );
}
