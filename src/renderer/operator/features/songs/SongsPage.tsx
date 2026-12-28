import { FileInput, Plus, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { uid, type Song } from '@shared/model';
import { Button, IconButton } from '@/components/ui/button';
import { SearchInput, Select } from '@/components/ui/input';
import { Empty, LoadError, Loading, useResizable, VirtualList } from '@/components/ui/misc';
import { api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { commands } from '@/lib/commands';
import { plural } from '@/lib/format';
import { useDebounced, useQuery } from '@/lib/query';
import { go, useNav } from '@/stores/nav';
import { SongEditor } from './SongEditor';

export const blankSong = (): Song => {
  const now = new Date().toISOString();
  return { id: uid(), title: '', author: '', copyright: '', ccli: '', key: '', tempo: null, category: '', favorite: false, themeId: null, sections: [{ id: uid(), kind: 'verse', label: 'Verse 1', text: '' }], arrangements: [], createdAt: now, updatedAt: now };
};

export function SongsPage() {
  const id = useNav((s) => s.ids.songs);
  const intent = useNav((s) => s.intent);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [favorites, setFavorites] = useState(false);
  const q = useDebounced(query.trim());
  const list = useQuery(`${q}|${category}|${favorites}`, ['songs'], () => api.songs.list({ ...(q && { query: q }), ...(category && { category }), ...(favorites && { favorites }) }));
  const everything = useQuery('all', ['songs'], () => api.songs.list({}));
  const categories = useMemo(() => [...new Set((everything.data ?? []).map((s) => s.category).filter(Boolean))].sort(), [everything.data]);
  const song = useQuery(`song:${id}`, ['songs'], () => (id && id !== 'new' ? api.songs.get(id) : Promise.resolve(null)));
  const [blank, setBlank] = useState(blankSong);
  const [seenId, setSeenId] = useState(id);
  if (id !== seenId) { setSeenId(id); if (id === 'new') setBlank(blankSong()); }
  const { width, handle } = useResizable('songs', 250, 210, 380, 'right');
  useEffect(() => { if (intent === 'search') { search.current?.focus(); useNav.setState({ intent: null }); } }, [intent]);
  const rows = list.data ?? [];
  const source = id === 'new' ? blank : song.data?.id === id ? song.data : blank.id === id ? blank : null;
  return (
    <div className="flex min-h-0 flex-1">
      <aside aria-label="Song list" className="flex shrink-0 flex-col" style={{ width }}>
        <div className="flex h-13 shrink-0 items-center gap-1 border-b border-line pl-4 pr-3"><h1 className="mr-auto text-lg font-semibold">Songs</h1>
          <IconButton icon={FileInput} label="Import songs" onClick={commands.importSongs.run} />
          <Button onClick={() => void go('songs', 'new')} data-testid="song-new"><Plus size={15} aria-hidden />New</Button>
        </div>
        <div className="flex flex-col gap-2 p-3 pb-2">
          <SearchInput ref={search} label="Search title, author or lyrics" value={query} onChange={setQuery} data-testid="song-search" />
          <div className="flex gap-2">
            <Select aria-label="Category" wrapClass="flex-1" value={category} onChange={setCategory} options={[['', 'All categories'], ...categories.map((c) => [c, c] as const)]} />
            <IconButton icon={Star} label="Favourites only" variant="ghost" aria-pressed={favorites} onClick={() => setFavorites((f) => !f)} />
          </div>
          <p className="text-xs text-muted">{plural(rows.length, 'song')}</p>
        </div>
        {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : !rows.length ? (
          <Empty className="h-auto" title={everything.data?.length ? 'No songs match' : 'No songs yet'} body={everything.data?.length ? undefined : 'Add your own, or import text and OpenLyrics files.'} />
        ) : (
          <VirtualList items={rows} rowHeight={46} label="Songs" className="px-2 pb-3" activeIndex={rows.findIndex((s) => s.id === id)} render={(s) => (
            <div className={cn('group flex h-[44px] items-center rounded-sm hover:bg-hover', s.id === id && 'bg-raised')}>
              <button type="button" data-testid="song-row" aria-current={s.id === id ? 'true' : undefined} onClick={() => void go('songs', s.id)} className="h-full min-w-0 flex-1 rounded-sm px-2 text-left"><span className="block truncate font-medium">{s.title}</span><span className="block truncate text-xs text-muted">{s.author || 'Unknown author'}</span></button>
              <button type="button" aria-label={s.favorite ? `Remove ${s.title} from favourites` : `Add ${s.title} to favourites`} aria-pressed={s.favorite} onClick={() => void attempt(api.songs.setFavorite(s.id, !s.favorite))} className={cn('mr-1 grid size-7 shrink-0 place-items-center rounded-sm text-muted hover:text-ink focus-visible:opacity-100', !s.favorite && 'opacity-0 group-hover:opacity-100')}><Star size={14} fill={s.favorite ? 'currentColor' : 'none'} aria-hidden /></button>
            </div>
          )} />
        )}
      </aside>
      {handle}
      <section className="flex min-w-0 flex-1 flex-col" aria-label="Song">
        {source ? <SongEditor key={source.id} source={source} isNew={id === 'new'} categories={categories} />
          : id && song.error ? <Empty title="This song no longer exists" body="Choose another from the list." />
            : id ? <Loading /> : <Empty title="Choose a song" body="Its lyrics, arrangements and slides open here. You can present it straight away or build a presentation from it."><Button variant="primary" onClick={() => void go('songs', 'new')}>New song</Button><Button onClick={commands.importSongs.run}>Import songs…</Button></Empty>}
      </section>
    </div>
  );
}
