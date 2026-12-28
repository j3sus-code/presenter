import { useState } from 'react';
import { bibleSlides, formatReference } from '@shared/generate';
import { parseReference } from '@shared/bible-ref';
import { uid, type Announcement, type BibleTranslation, type Passage, type ServiceItem, type segmentKinds } from '@shared/model';
import { LazySlide } from '@/components/slides';
import { Button } from '@/components/ui/button';
import { Field, Input, SearchInput, Select } from '@/components/ui/input';
import { Empty } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { plural, titles } from '@/lib/format';
import { useQuery } from '@/lib/query';
import { themeFor, useData } from '@/stores/data';

type Segment = (typeof segmentKinds)[number];
export const newItem = {
  segment: (segment: Segment): ServiceItem => ({ type: 'segment', id: uid(), title: segment === 'custom' ? 'New item' : titles.segment[segment], segment, durationSec: segment === 'sermon' ? 1500 : 180, notes: '', showTitle: segment !== 'custom' }),
  song: (songId: string, title: string): ServiceItem => ({ type: 'song', id: uid(), title, segment: 'worship', durationSec: 240, notes: '', songId, arrangementId: null }),
  bible: (passage: Passage, title: string): ServiceItem => ({ type: 'bible', id: uid(), title, segment: 'scripture', durationSec: 120, notes: '', passage }),
  presentation: (presentationId: string, title: string): ServiceItem => ({ type: 'presentation', id: uid(), title, segment: 'sermon', durationSec: 600, notes: '', presentationId }),
  media: (mediaId: string, title: string, sec: number | null): ServiceItem => ({ type: 'media', id: uid(), title, segment: 'custom', durationSec: Math.round(sec ?? 60), notes: '', mediaId }),
  announcement: (announcementId: string | null, title: string): ServiceItem => ({ type: 'announcement', id: uid(), title, segment: 'announcements', durationSec: 180, notes: '', announcementId }),
};

/** A searchable list to choose one document from. */
export function ListPicker({ title, items, onPick, onClose, empty }: { title: string; items: { id: string; name: string; note: string }[] | undefined; onPick: (id: string, name: string) => void; onClose: () => void; empty: string }) {
  const [query, setQuery] = useState('');
  const shown = (items ?? []).filter((x) => `${x.name} ${x.note}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 200);
  return (
    <Dialog open onClose={onClose} title={title} width={520} testId="list-picker">
      <form onSubmit={(e) => { e.preventDefault(); if (shown[0]) onPick(shown[0].id, shown[0].name); }}><SearchInput autoFocus label="Search" value={query} onChange={setQuery} /></form>
      <ul className="mt-2 h-80 overflow-y-auto">
        {shown.map((x) => <li key={x.id}><button type="button" data-testid="list-pick" onClick={() => onPick(x.id, x.name)} className="flex h-9 w-full items-center gap-4 rounded-sm px-2 text-left hover:bg-hover"><span className="min-w-0 flex-1 truncate">{x.name}</span><span className="max-w-[45%] truncate text-muted">{x.note}</span></button></li>)}
        {items && !shown.length && <li><Empty title={items.length ? 'Nothing matches' : empty} /></li>}
      </ul>
    </Dialog>
  );
}
export function SongPicker(p: { onPick: (id: string, name: string) => void; onClose: () => void }) {
  const { data } = useQuery('all', ['songs'], () => api.songs.list({}));
  return <ListPicker title="Add a song" empty="No songs yet" items={data?.map((s) => ({ id: s.id, name: s.title, note: s.author }))} {...p} />;
}
export function PresentationPicker(p: { onPick: (id: string, name: string) => void; onClose: () => void }) {
  const { data } = useQuery('all', ['presentations'], () => api.presentations.list({}));
  return <ListPicker title="Add a presentation" empty="No presentations yet" items={data?.map((s) => ({ id: s.id, name: s.name, note: plural(s.slideCount, 'slide') }))} {...p} />;
}
export function AnnouncementPicker({ onPick, onClose }: { onPick: (id: string | null, name: string) => void; onClose: () => void }) {
  const { data } = useQuery('all', ['announcements'], () => api.announcements.list());
  const items = data && [{ id: '*', name: 'All announcements active on the day', note: 'One after another' }, ...data.filter((a: Announcement) => !a.isTemplate).map((a) => ({ id: a.id, name: a.title, note: titles.announcement[a.category] }))];
  return <ListPicker title="Add announcements" empty="No announcements yet" items={items} onPick={(id, name) => onPick(id === '*' ? null : id, id === '*' ? 'Announcements' : name)} onClose={onClose} />;
}

export const useTranslation = (translations: BibleTranslation[] | undefined, chosen: string | null) => {
  const saved = useData((s) => s.settings.bible.translationId);
  return translations?.find((t) => t.id === chosen) ?? translations?.find((t) => t.id === saved) ?? translations?.[0];
};

export function BiblePicker({ onPick, onClose, initial }: { onPick: (p: Passage, title: string) => void; onClose: () => void; initial?: string }) {
  const [text, setText] = useState(initial ?? '');
  const [chosen, setChosen] = useState<string | null>(null);
  const translations = useQuery('all', ['bible'], () => api.bible.translations());
  const t = useTranslation(translations.data, chosen);
  const books = useQuery(`books:${t?.id}`, ['bible'], () => (t ? api.bible.books(t.id) : Promise.resolve([])));
  const settings = useData((s) => s.settings.bible);
  const ref = parseReference(text, books.data ?? []);
  const verses = useQuery(`${t?.id}:${ref?.book.number}:${ref?.chapter}`, ['bible'], () => (t && ref ? api.bible.chapter(t.id, ref.book.number, ref.chapter) : Promise.resolve([])));
  const content = ref && !verses.loading ? (verses.data ?? []).filter((v) => !ref.verses || ref.verses.includes(v.verse)) : [];
  const theme = themeFor('bible');
  const nums = content.map((v) => v.verse);
  const reference = ref && nums.length ? formatReference(ref.book.name, ref.chapter, nums) : null;
  const passage = t && ref && nums.length ? { translationId: t.id, book: ref.book.number, chapter: ref.chapter, verses: nums } : null;
  const slides = passage && reference && t && ref && theme ? bibleSlides({ ...passage, bookName: ref.book.name, translationCode: t.code, copyright: t.copyright, reference, content }, theme, settings) : [];
  const last = verses.data?.at(-1)?.verse ?? 0;
  const beyond = !!ref?.verses && !verses.loading && last > 0 && ref.verses.some((v) => v > last);
  const problem = text.trim().length <= 3 || verses.loading ? null : beyond ? `${ref.book.name} ${ref.chapter} has ${plural(last, 'verse')}.` : reference ? null : 'No such passage. Try "John 3:16-18".';
  const add = () => { if (passage && reference) onPick(passage, reference); };
  return (
    <Dialog open onClose={onClose} title="Add a Bible passage" width={560} testId="bible-picker" footer={<><Button size="md" onClick={onClose}>Cancel</Button><Button size="md" variant="primary" disabled={!passage} onClick={add} data-testid="bible-pick-add">Add passage</Button></>}>
      <form className="grid grid-cols-[1fr_220px] gap-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <Field label="Reference" error={problem}>{(id) => <Input id={id} autoFocus value={text} placeholder="John 3:16-18" onChange={(e) => setText(e.target.value)} data-testid="bible-pick-reference" />}</Field>
        <Field label="Translation">{(id) => <Select id={id} value={t?.id ?? ''} onChange={setChosen} options={(translations.data ?? []).map((x) => [x.id, x.name] as const)} />}</Field>
      </form>
      <div className="mt-4 h-56 overflow-y-auto">
        {slides.length > 0 && theme ? <><p className="mb-2 text-muted">{reference}, {plural(slides.length, 'slide')}</p><div className="grid grid-cols-3 gap-2">{slides.slice(0, 12).map((s) => <LazySlide key={s.id} slide={s} width={theme.width} height={theme.height} className="rounded-sm" />)}</div></> : <Empty title="Type a reference" body='For example "Psalm 23" or "1 Cor 13:4-7".' />}
      </div>
    </Dialog>
  );
}
