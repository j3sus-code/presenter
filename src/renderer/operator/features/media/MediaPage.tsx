import { CirclePlay, FolderPlus, Music, Pencil, Send, Star, TriangleAlert, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { mediaUrl, thumbnailUrl } from '@shared/contract';
import { mediaCategories, type MediaAsset, type MediaCollection } from '@shared/model';
import { MediaThumb } from '@/components/slides';
import { Button, IconButton } from '@/components/ui/button';
import { CommitInput, Field, SearchInput, Select } from '@/components/ui/input';
import { Empty, LoadError, Loading, PageHeader } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { Checkbox } from '@/components/ui/toggle';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { bytes, clock, entries, plural, shortDate, titles } from '@/lib/format';
import { importMedia } from '@/lib/importing';
import { useDebounced, useQuery } from '@/lib/query';
import { updateSettings, useData } from '@/stores/data';
import { confirm, prompt } from '@/stores/dialogs';
import { presentationDoc } from '@/stores/documents';
import { addMediaSlide, loadRun } from '@/stores/workspace';

type Type = MediaAsset['type'];
interface Filter { type: Type | null; favorites: boolean; collection: string | null }

function Preview({ asset, onClose }: { asset: MediaAsset; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title={asset.name} width={960} testId="media-preview">
      {asset.type === 'image' && <img src={mediaUrl(asset.id)} alt={asset.name} className="mx-auto max-h-[68vh] rounded-sm bg-black object-contain" />}
      {asset.type === 'video' && <video src={mediaUrl(asset.id)} poster={thumbnailUrl(asset.id)} controls autoPlay className="mx-auto max-h-[68vh] w-full rounded-sm bg-black" />}
      {asset.type === 'audio' && <div className="flex items-center gap-4 py-6"><Music size={28} className="text-muted" aria-hidden /><audio src={mediaUrl(asset.id)} controls autoPlay className="flex-1" /></div>}
      <p className="mt-3 text-xs text-muted">This plays only on your screen, not to the audience.</p>
    </Dialog>
  );
}

async function removeAsset(a: MediaAsset): Promise<boolean> {
  const usage = await act(api.media.usage(a.id));
  if (!usage) return false;
  const body = usage.length ? `It is used in:\n${usage.slice(0, 12).map((u) => `• ${u}`).join('\n')}${usage.length > 12 ? `\nand ${usage.length - 12} more` : ''}\n\nThose slides will show an empty space instead.` : 'It is not used anywhere. Your original file is not touched.';
  if (!(await confirm({ title: `Delete "${a.name}"?`, body, confirm: 'Delete file', danger: true }))) return false;
  return attempt(api.media.remove(a.id), `Deleted "${a.name}".`);
}

function Details({ asset: a, collections, onClose, onPreview }: { asset: MediaAsset; collections: MediaCollection[]; onClose: () => void; onPreview: () => void }) {
  const settings = useData((s) => s.settings);
  const doc = presentationDoc.use((s) => s.doc);
  const update = (p: Parameters<typeof api.media.update>[1]) => void act(api.media.update(a.id, p));
  const facts = [titles.media[a.category], a.width && a.height ? `${a.width}×${a.height}` : null, a.durationSec ? clock(a.durationSec) : null, bytes(a.size), `added ${shortDate(a.createdAt)}`].filter(Boolean).join(', ');
  return (
    <aside aria-label="File details" className="flex w-76 shrink-0 flex-col overflow-y-auto border-l border-line bg-panel" data-testid="media-details">
      <div className="relative">
        <button type="button" onClick={onPreview} aria-label={`Preview ${a.name}`} className="group block w-full"><MediaThumb asset={a} className="aspect-video w-full bg-black" />{a.type !== 'image' && <CirclePlay size={36} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-ink opacity-80 group-hover:opacity-100" aria-hidden />}</button>
        <Button size="icon" className="absolute right-2 top-2" aria-label="Close details" onClick={onClose}><X size={15} /></Button>
      </div>
      <div className="flex flex-col gap-3 p-4">
        {!a.available && <p className="flex gap-2 text-warn"><TriangleAlert size={15} className="mt-px shrink-0" aria-hidden />The file is missing from the library folder. Restore a backup that includes media, or import it again.</p>}
        <Field label="Name">{(id) => <CommitInput id={id} key={a.id} required maxLength={200} value={a.name} onCommit={(name) => update({ name })} data-testid="media-name" />}</Field>
        <p className="text-xs text-muted">{facts}{a.converted && '. Converted so it can play here'}</p>
        <Button variant="primary" size="md" disabled={!a.available} onClick={() => void loadRun(() => api.media.toPlaylist(a.id), true)} data-testid="media-present"><Send size={15} aria-hidden />Present now</Button>
        <Button disabled={!a.available} onClick={() => void loadRun(() => api.media.toPlaylist(a.id))}>Load slide</Button>
        {doc && <Button disabled={!a.available} onClick={() => { addMediaSlide(a); void presentationDoc.flush(); }} title={`Adds a slide to "${doc.name}"`} data-testid="media-add"><span className="truncate">Add to "{doc.name}"</span></Button>}
        <Field label="Category">{(id) => <Select id={id} value={a.category} onChange={(category) => update({ category })} options={entries(titles.media).filter(([k]) => mediaCategories.includes(k))} />}</Field>
        <fieldset><legend className="text-xs text-muted">Collections</legend>{collections.map((c) => <Checkbox key={c.id} label={c.name} checked={a.collectionIds.includes(c.id)} onChange={(on) => update({ collectionIds: on ? [...a.collectionIds, c.id] : a.collectionIds.filter((x) => x !== c.id) })} />)}{!collections.length && <p className="mt-1 text-muted">Make a collection on the left to group files.</p>}</fieldset>
        {a.type === 'image' && <Button aria-pressed={settings.logoMediaId === a.id} onClick={() => void updateSettings({ logoMediaId: settings.logoMediaId === a.id ? null : a.id })}>{settings.logoMediaId === a.id ? 'This is the church logo. Remove' : 'Use as church logo'}</Button>}
        {a.type !== 'audio' && <Button aria-pressed={settings.defaultBackgroundMediaId === a.id} onClick={() => void updateSettings({ defaultBackgroundMediaId: settings.defaultBackgroundMediaId === a.id ? null : a.id })}>{settings.defaultBackgroundMediaId === a.id ? 'This is the default background. Remove' : 'Use as default background'}</Button>}
        <Button variant="danger" onClick={() => void removeAsset(a).then((ok) => ok && onClose())} data-testid="media-delete">Delete…</Button>
      </div>
    </aside>
  );
}

export function MediaPage() {
  const all = useData((s) => s.media);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>({ type: null, favorites: false, collection: null });
  const [category, setCategory] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const q = useDebounced(query.trim());
  const list = useQuery(JSON.stringify([q, filter, category]), ['media'], () => api.media.list({ ...(q && { query: q }), ...(filter.type && { type: filter.type }), ...(filter.favorites && { favorites: true }), ...(filter.collection && { collectionId: filter.collection }), ...(category && { category }) }));
  const collections = useQuery('all', ['media'], () => api.media.collections());
  const active = all.find((a) => a.id === picked);
  const shown = all.find((a) => a.id === preview);
  const none = { type: null, favorites: false, collection: null };
  useEffect(() => { if (filter.collection && collections.data && !collections.data.some((c) => c.id === filter.collection)) setFilter({ type: null, favorites: false, collection: null }); }, [collections.data, filter.collection]);
  const nameCollection = async (c: MediaCollection | null) => { const name = await prompt({ title: c ? 'Rename collection' : 'New collection', label: 'Name', initial: c?.name ?? '', confirm: c ? 'Rename' : 'Create' }); if (name) await act(api.media.saveCollection({ id: c?.id ?? null, name })); };
  const removeCollection = async (c: MediaCollection) => { if (await confirm({ title: `Delete the collection "${c.name}"?`, body: 'The files in it stay in the library.', confirm: 'Delete collection', danger: true })) await attempt(api.media.removeCollection(c.id)); };
  const item = (label: string, on: boolean, to: Filter, count?: number) => <button type="button" aria-pressed={on} onClick={() => setFilter(to)} className={cn('flex h-8 min-w-0 flex-1 items-center rounded-sm px-2 text-left text-muted hover:bg-hover hover:text-ink', on && 'bg-raised text-ink')}><span className="truncate">{label}</span>{count !== undefined && <span className="ml-auto pl-2 text-xs tabular-nums text-muted">{count}</span>}</button>;
  const type = (t: Type, label: string) => <li className="flex">{item(label, filter.type === t, { ...none, type: t }, all.filter((a) => a.type === t).length)}</li>;
  const filtered = !!q || !!category || filter.type || filter.favorites || filter.collection;
  return (
    <>
      <PageHeader title="Media Library">
        <SearchInput label="Search media" value={query} onChange={setQuery} className="w-56" />
        <Select aria-label="Category" wrapClass="w-36" value={category} onChange={setCategory} options={[['', 'All categories'], ...entries(titles.media)] as [string, string][]} />
        <Button variant="primary" onClick={() => void importMedia()} data-testid="media-import"><Upload size={15} aria-hidden />Import files</Button>
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Filter media" className="w-46 shrink-0 overflow-y-auto border-r border-line p-2">
          <ul><li className="flex">{item('Everything', !filter.type && !filter.favorites && !filter.collection, none, all.length)}</li>{type('image', 'Pictures')}{type('video', 'Videos')}{type('audio', 'Audio')}<li className="flex">{item('Favourites', filter.favorites, { ...none, favorites: true }, all.filter((a) => a.favorite).length)}</li></ul>
          <div className="mt-4 flex items-center pl-2"><h2 className="mr-auto font-semibold">Collections</h2><IconButton icon={FolderPlus} label="New collection" onClick={() => void nameCollection(null)} /></div>
          <ul>{(collections.data ?? []).map((c) => <li key={c.id} className="group flex items-center">{item(c.name, filter.collection === c.id, { ...none, collection: c.id }, c.count)}{filter.collection === c.id && <><IconButton icon={Pencil} iconSize={13} label={`Rename ${c.name}`} onClick={() => void nameCollection(c)} /><IconButton icon={X} iconSize={14} label={`Delete collection ${c.name}`} onClick={() => void removeCollection(c)} /></>}</li>)}</ul>
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto p-4">
          {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : !list.data.length ? (
            filtered ? <Empty title="No files match" body="Change the filter or search for something else." /> : <Empty title="Your library is empty" body="Drop pictures, video or audio anywhere in this window. Chancel keeps its own copy, so slides keep working if you move the original."><Button variant="primary" onClick={() => void importMedia()}>Import files…</Button></Empty>
          ) : (
            <ul aria-label={plural(list.data.length, 'file')} className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
              {list.data.map((a) => (
                <li key={a.id} data-testid="media-card" className={cn('group relative rounded-sm border border-transparent p-1 hover:bg-hover', a.id === picked && 'border-ink bg-raised')}>
                  <button type="button" onClick={() => setPicked(a.id)} onDoubleClick={() => setPreview(a.id)} aria-pressed={a.id === picked} aria-label={`${a.name}, ${a.type}`} className="block w-full rounded-sm text-left">
                    <span className="relative block"><MediaThumb asset={a} className="aspect-video w-full rounded-[3px] bg-black" />{a.durationSec !== null && <span className="absolute bottom-1 right-1 rounded-[3px] bg-black/80 px-1 text-xs tabular-nums">{clock(a.durationSec)}</span>}</span>
                    <span className="mt-1 flex h-5 items-center gap-1 px-0.5"><span className="truncate">{a.name}</span>{!a.available && <TriangleAlert size={13} className="ml-auto shrink-0 text-warn" aria-label="File missing" />}</span>
                  </button>
                  <button type="button" aria-label={a.favorite ? `Remove ${a.name} from favourites` : `Add ${a.name} to favourites`} aria-pressed={a.favorite} onClick={() => void act(api.media.update(a.id, { favorite: !a.favorite }))} className={cn('absolute left-2 top-2 grid size-7 place-items-center rounded-sm bg-booth/80 text-ink focus-visible:opacity-100', !a.favorite && 'opacity-0 group-hover:opacity-100')}><Star size={14} fill={a.favorite ? 'currentColor' : 'none'} aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {active && <Details asset={active} collections={collections.data ?? []} onClose={() => setPicked(null)} onPreview={() => setPreview(active.id)} />}
      </div>
      {shown && <Preview asset={shown} onClose={() => setPreview(null)} />}
    </>
  );
}
