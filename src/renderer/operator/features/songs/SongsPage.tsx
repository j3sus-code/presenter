import { t, tn } from '@shared/i18n';
import { FileInput, Plus, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { uid, type Song } from '@shared/model';
import { Button, IconButton } from '@/components/ui/button';
import { SearchInput, Select } from '@/components/ui/input';
import { Empty, LoadError, Loading, useResizable, VirtualList } from '@/components/ui/misc';
import { api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { commands } from '@/lib/commands';
import { compare, sectionLabel, shownName } from '@/lib/format';
import { useDebounced, useQuery } from '@/lib/query';
import { go, useNav } from '@/stores/nav';
import { SongEditor } from './SongEditor';

export const blankSong = (): Song => {
  const now = new Date().toISOString();
  return { id: uid(), title: '', author: '', copyright: '', ccli: '', key: '', tempo: null, category: '', favorite: false, themeId: null, sections: [{ id: uid(), kind: 'verse', label: sectionLabel('verse', 1), text: '', translation: '' }], arrangements: [], createdAt: now, updatedAt: now };
};

export function SongsPage() {
  const id = useNav((s) => s.ids.songs);
  const intent = useNav((s) => s.intent);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [favorites, setFavorites] = useState(false);
  const q = useDebounced(query.trim());
  const list = useQuery(`${q}|${category}|${favorites}`, ['songs'], () => api.songs.names({ ...(q && { query: q }), ...(category && { category }), ...(favorites && { favorites }) }));
  const everything = useQuery('all', ['songs'], () => api.songs.names({}));
  const categories = useMemo(() => [...new Set((everything.data ?? []).map((s) => s.category).filter(Boolean))].sort(compare), [everything.data]);
  const song = useQuery(`song:${id}`, ['songs'], () => (id && id !== 'new' ? api.songs.get(id) : Promise.resolve(null)));
  const [blank, setBlank] = useState(blankSong);
  const [seenId, setSeenId] = useState(id);
  if (id !== seenId) { setSeenId(id); if (id === 'new') setBlank(blankSong()); }
  const { width, handle } = useResizable('songs', 250, 210, 380, 'right');
  useEffect(() => { if (intent === 'search') { search.current?.focus(); useNav.setState({ intent: null }); } }, [intent]);
  // A search puts titles that match first; otherwise the alphabet of the current language decides.
  const rows = q ? (list.data ?? []) : [...(list.data ?? [])].sort((a, b) => compare(a.title, b.title));
  const source = id === 'new' ? blank : song.data?.id === id ? song.data : blank.id === id ? blank : null;
  return (
    <div className="flex min-h-0 flex-1">
      <aside aria-label={t('Song list')} className="flex shrink-0 flex-col" style={{ width }}>
        <div className="flex h-13 shrink-0 items-center gap-1 border-b border-line pl-4 pr-3"><h1 className="mr-auto text-lg font-semibold">{t('Songs')}</h1>
          <IconButton icon={FileInput} label={t('Import songs')} onClick={commands.importSongs.run} />
          <Button onClick={() => void go('songs', 'new')} data-testid="song-new"><Plus size={15} aria-hidden />{t('New')}</Button>
        </div>
        <div className="flex flex-col gap-2 p-3 pb-2">
          <SearchInput ref={search} label={t('Search title, author or lyrics')} value={query} onChange={setQuery} data-testid="song-search" />
          <div className="flex gap-2">
            <Select aria-label={t('Category')} wrapClass="flex-1" value={category} onChange={setCategory} options={[['', t('All categories')], ...categories.map((c) => [c, shownName(c)] as const)]} />
            <IconButton icon={Star} label={t('Favourites only')} variant="ghost" aria-pressed={favorites} onClick={() => setFavorites((f) => !f)} />
          </div>
          <p className="text-xs text-muted">{tn(rows.length, '{n} song', '{n} songs')}</p>
        </div>
        {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : !rows.length ? (
          <Empty className="h-auto" title={everything.data?.length ? t('No songs match') : t('No songs yet')} body={everything.data?.length ? undefined : t('Add your own, or import text and OpenLyrics files.')} />
        ) : (
          <VirtualList items={rows} rowHeight={46} label={t('Songs')} className="px-2 pb-3" activeIndex={rows.findIndex((s) => s.id === id)} render={(s) => (
            <div className={cn('group flex h-[44px] items-center rounded-sm hover:bg-hover', s.id === id && 'bg-raised')}>
              <button type="button" data-testid="song-row" aria-current={s.id === id ? 'true' : undefined} onClick={() => void go('songs', s.id)} className="h-full min-w-0 flex-1 rounded-sm px-2 text-left"><span className="block truncate font-medium">{s.title}</span><span className="block truncate text-xs text-muted">{s.author || t('Unknown author')}</span></button>
              <button type="button" aria-label={s.favorite ? t('Remove {title} from favourites', { title: s.title }) : t('Add {title} to favourites', { title: s.title })} aria-pressed={s.favorite} onClick={() => void attempt(api.songs.setFavorite(s.id, !s.favorite))} className={cn('mr-1 grid size-7 shrink-0 place-items-center rounded-sm text-muted hover:text-ink focus-visible:opacity-100', !s.favorite && 'opacity-0 group-hover:opacity-100')}><Star size={14} fill={s.favorite ? 'currentColor' : 'none'} aria-hidden /></button>
            </div>
          )} />
        )}
      </aside>
      {handle}
      <section className="flex min-w-0 flex-1 flex-col" aria-label={t('Song')}>
        {source ? <SongEditor key={source.id} source={source} isNew={id === 'new'} categories={categories} />
          : id && song.error ? <Empty title={t('This song no longer exists')} body={t('Choose another from the list.')} />
            : id ? <Loading /> : <Empty title={t('Choose a song')} body={t('Its lyrics, arrangements and slides open here. You can present it straight away or build a presentation from it.')}><Button variant="primary" onClick={() => void go('songs', 'new')}>{t('New song')}</Button><Button onClick={commands.importSongs.run}>{t('Import songs…')}</Button></Empty>}
      </section>
    </div>
  );
}
