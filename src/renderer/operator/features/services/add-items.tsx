import { t, tn } from '@shared/i18n';
import { useState } from 'react';
import { uid, type Announcement, type Passage, type ServiceItem, type segmentKinds } from '@shared/model';
import { SearchInput } from '@/components/ui/input';
import { Empty } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { compare, titles } from '@/lib/format';
import { useQuery, useSongsWith } from '@/lib/query';

type Segment = (typeof segmentKinds)[number];
export const newItem = {
  segment: (segment: Segment): ServiceItem => ({ type: 'segment', id: uid(), title: segment === 'custom' ? t('New item') : titles.segment[segment], segment, durationSec: segment === 'sermon' ? 1500 : 180, notes: '', music: null, showTitle: segment !== 'custom' }),
  song: (songId: string, title: string): ServiceItem => ({ type: 'song', id: uid(), title, segment: 'worship', durationSec: 240, notes: '', music: null, songId, arrangementId: null }),
  bible: (passage: Passage, title: string, secondTranslationId: string | null = null): ServiceItem => ({ type: 'bible', id: uid(), title, segment: 'scripture', durationSec: 120, notes: '', music: null, passage, secondTranslationId }),
  presentation: (presentationId: string, title: string): ServiceItem => ({ type: 'presentation', id: uid(), title, segment: 'sermon', durationSec: 600, notes: '', music: null, presentationId }),
  media: (mediaId: string, title: string, sec: number | null): ServiceItem => ({ type: 'media', id: uid(), title, segment: 'custom', durationSec: Math.round(sec ?? 60), notes: '', music: null, mediaId }),
  announcement: (announcementId: string | null, title: string): ServiceItem => ({ type: 'announcement', id: uid(), title, segment: 'announcements', durationSec: 180, notes: '', music: null, announcementId }),
};

/** A searchable list to choose one document from. */
export function ListPicker({ title, items, onPick, onClose, empty, songs = false }: { title: string; /** The items are songs, so their lyrics are searched too. */ songs?: boolean; items: { id: string; name: string; note: string }[] | undefined; onPick: (id: string, name: string) => void; onClose: () => void; empty: string }) {
  const [query, setQuery] = useState('');
  const lyrics = useSongsWith(songs ? query : '');
  const named = (x: { name: string; note: string }) => `${x.name} ${x.note}`.toLowerCase().includes(query.trim().toLowerCase());
  const shown = [...(items ?? []).filter(named), ...(items ?? []).filter((x) => lyrics.ids.has(x.id) && !named(x))].slice(0, 200);
  return (
    <Dialog open onClose={onClose} title={title} width={520} testId="list-picker">
      <form onSubmit={(e) => { e.preventDefault(); if (shown[0]) onPick(shown[0].id, shown[0].name); }}><SearchInput autoFocus label={songs ? t('Search title, author or lyrics') : t('Search')} value={query} onChange={setQuery} /></form>
      <ul className="mt-2 h-80 overflow-y-auto">
        {shown.map((x) => <li key={x.id}><button type="button" data-testid="list-pick" onClick={() => onPick(x.id, x.name)} className="flex h-9 w-full items-center gap-4 rounded-sm px-2 text-left hover:bg-hover"><span className="min-w-0 flex-1 truncate">{x.name}</span><span className="max-w-[45%] truncate text-muted">{x.note}</span></button></li>)}
        {items && !shown.length && !lyrics.pending && <li><Empty title={items.length ? t('Nothing matches') : empty} /></li>}
      </ul>
    </Dialog>
  );
}
export function SongPicker(p: { onPick: (id: string, name: string) => void; onClose: () => void }) {
  const { data } = useQuery('all', ['songs'], () => api.songs.names({}));
  return <ListPicker songs title={t('Add a song')} empty={t('No songs yet')} items={data && [...data].sort((a, b) => compare(a.title, b.title)).map((s) => ({ id: s.id, name: s.title, note: s.author }))} {...p} />;
}
export function PresentationPicker(p: { onPick: (id: string, name: string) => void; onClose: () => void }) {
  const { data } = useQuery('all', ['presentations'], () => api.presentations.list({}));
  return <ListPicker title={t('Add a presentation')} empty={t('No presentations yet')} items={data?.map((s) => ({ id: s.id, name: s.name, note: tn(s.slideCount, '{n} slide', '{n} slides') }))} {...p} />;
}
export function AnnouncementPicker({ onPick, onClose }: { onPick: (id: string | null, name: string) => void; onClose: () => void }) {
  const { data } = useQuery('all', ['announcements'], () => api.announcements.list());
  const items = data && [{ id: '*', name: t('All announcements active on the day'), note: t('One after another') }, ...data.filter((a: Announcement) => !a.isTemplate).map((a) => ({ id: a.id, name: a.title, note: titles.announcement[a.category] }))];
  return <ListPicker title={t('Add announcements')} empty={t('No announcements yet')} items={items} onPick={(id, name) => onPick(id === '*' ? null : id, id === '*' ? t('Announcements') : name)} onClose={onClose} />;
}
