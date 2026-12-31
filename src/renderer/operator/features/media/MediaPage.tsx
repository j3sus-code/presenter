import { t, tn } from '@shared/i18n';
import { CirclePlay, FolderPlus, Music, Music4, Pencil, Send, Star, TriangleAlert, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { mediaUrl, thumbnailUrl } from '@shared/contract';
import { mediaCategories, type MediaAsset, type MediaCollection } from '@shared/model';
import { audioOf } from '@/components/MusicPicker';
import { MediaThumb } from '@/components/slides';
import { Button, IconButton } from '@/components/ui/button';
import { CommitInput, Field, SearchInput, Select } from '@/components/ui/input';
import { Empty, LoadError, Loading, PageHeader } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { Checkbox } from '@/components/ui/toggle';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { bytes, clock, entries, shortDate, titles } from '@/lib/format';
import { importMedia } from '@/lib/importing';
import { useDebounced, useQuery } from '@/lib/query';
import { updateSettings, useData } from '@/stores/data';
import { confirm, prompt } from '@/stores/dialogs';
import { playMusic } from '@/stores/music';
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
      <p className="mt-3 text-xs text-muted">{t('This plays only on your screen, not to the audience.')}</p>
    </Dialog>
  );
}

async function removeAsset(a: MediaAsset): Promise<boolean> {
  const usage = await act(api.media.usage(a.id));
  if (!usage) return false;
  const body = usage.length ? [t('It is used in:'), ...usage.slice(0, 12).map((u) => `• ${u}`), ...(usage.length > 12 ? [t('and {n} more', { n: usage.length - 12 })] : []), '', t('Those slides will show an empty space instead.')].join('\n') : t('It is not used anywhere. Your original file is not touched.');
  if (!(await confirm({ title: t('Delete "{name}"?', { name: a.name }), body, confirm: t('Delete file'), danger: true }))) return false;
  return attempt(api.media.remove(a.id), t('Deleted "{name}".', { name: a.name }));
}

function Details({ asset: a, collections, onClose, onPreview }: { asset: MediaAsset; collections: MediaCollection[]; onClose: () => void; onPreview: () => void }) {
  const settings = useData((s) => s.settings);
  const doc = presentationDoc.use((s) => s.doc);
  const update = (p: Parameters<typeof api.media.update>[1]) => void act(api.media.update(a.id, p));
  const facts = [titles.media[a.category], a.width && a.height ? `${a.width}×${a.height}` : null, a.durationSec ? clock(a.durationSec) : null, bytes(a.size), t('added {date}', { date: shortDate(a.createdAt) }), a.converted ? t('converted so it can play here') : null].filter(Boolean).join(', ');
  return (
    <aside aria-label={t('File details')} className="flex w-76 shrink-0 flex-col overflow-y-auto border-l border-line bg-panel" data-testid="media-details">
      <div className="relative">
        <button type="button" onClick={onPreview} aria-label={t('Preview {name}', { name: a.name })} className="group block w-full"><MediaThumb asset={a} className="aspect-video w-full bg-black" />{a.type !== 'image' && <CirclePlay size={36} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-ink opacity-80 group-hover:opacity-100" aria-hidden />}</button>
        <Button size="icon" className="absolute right-2 top-2" aria-label={t('Close details')} onClick={onClose}><X size={15} /></Button>
      </div>
      <div className="flex flex-col gap-3 p-4">
        {!a.available && <p className="flex gap-2 text-warn"><TriangleAlert size={15} className="mt-px shrink-0" aria-hidden />{t('The file is missing from the library folder. Restore a backup that includes media, or import it again.')}</p>}
        <Field label={t('Name')}>{(id) => <CommitInput id={id} key={a.id} required maxLength={200} value={a.name} onCommit={(name) => update({ name })} data-testid="media-name" />}</Field>
        <p className="text-xs text-muted">{facts}</p>
        <Button variant="primary" size="md" disabled={!a.available} onClick={() => void loadRun(() => api.media.toPlaylist(a.id), true)} data-testid="media-present"><Send size={15} aria-hidden />{t('Present now')}</Button>
        {a.type === 'audio' && <Button size="md" disabled={!a.available} onClick={() => void playMusic([a.id])} data-testid="media-play-music"><Music4 size={15} aria-hidden />{t('Play as background music')}</Button>}
        <Button disabled={!a.available} onClick={() => void loadRun(() => api.media.toPlaylist(a.id))}>{t('Load slide')}</Button>
        {doc && <Button disabled={!a.available} onClick={() => { addMediaSlide(a); void presentationDoc.flush(); }} title={t('Adds a slide to "{name}"', { name: doc.name })} data-testid="media-add"><span className="truncate">{t('Add to "{name}"', { name: doc.name })}</span></Button>}
        <Field label={t('Category')}>{(id) => <Select id={id} value={a.category} onChange={(category) => update({ category })} options={entries(titles.media).filter(([k]) => mediaCategories.includes(k))} />}</Field>
        <fieldset><legend className="text-xs text-muted">{t('Collections')}</legend>{collections.map((c) => <Checkbox key={c.id} label={c.name} checked={a.collectionIds.includes(c.id)} onChange={(on) => update({ collectionIds: on ? [...a.collectionIds, c.id] : a.collectionIds.filter((x) => x !== c.id) })} />)}{!collections.length && <p className="mt-1 text-muted">{t('Make a collection on the left to group files.')}</p>}</fieldset>
        {a.type === 'image' && <Button aria-pressed={settings.logoMediaId === a.id} onClick={() => void updateSettings({ logoMediaId: settings.logoMediaId === a.id ? null : a.id })}>{settings.logoMediaId === a.id ? t('This is the church logo. Remove') : t('Use as church logo')}</Button>}
        {a.type !== 'audio' && <Button aria-pressed={settings.defaultBackgroundMediaId === a.id} onClick={() => void updateSettings({ defaultBackgroundMediaId: settings.defaultBackgroundMediaId === a.id ? null : a.id })}>{settings.defaultBackgroundMediaId === a.id ? t('This is the default background. Remove') : t('Use as default background')}</Button>}
        <Button variant="danger" onClick={() => void removeAsset(a).then((ok) => ok && onClose())} data-testid="media-delete">{t('Delete…')}</Button>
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
  const tracks = filter.collection ? audioOf(all, filter.collection).map((m) => m.id) : [];
  const none = { type: null, favorites: false, collection: null };
  useEffect(() => { if (filter.collection && collections.data && !collections.data.some((c) => c.id === filter.collection)) setFilter({ type: null, favorites: false, collection: null }); }, [collections.data, filter.collection]);
  const nameCollection = async (c: MediaCollection | null) => { const name = await prompt({ title: c ? t('Rename collection') : t('New collection'), label: t('Name'), initial: c?.name ?? '', confirm: c ? t('Rename') : t('Create') }); if (name) await act(api.media.saveCollection({ id: c?.id ?? null, name })); };
  const removeCollection = async (c: MediaCollection) => { if (await confirm({ title: t('Delete the collection "{name}"?', { name: c.name }), body: t('The files in it stay in the library.'), confirm: t('Delete collection'), danger: true })) await attempt(api.media.removeCollection(c.id)); };
  const item = (label: string, on: boolean, to: Filter, count?: number) => <button type="button" aria-pressed={on} onClick={() => setFilter(to)} className={cn('flex h-8 min-w-0 flex-1 items-center rounded-sm px-2 text-left text-muted hover:bg-hover hover:text-ink', on && 'bg-raised text-ink')}><span className="truncate">{label}</span>{count !== undefined && <span className="ml-auto pl-2 text-xs tabular-nums text-muted">{count}</span>}</button>;
  const type = (x1: Type, label: string) => <li className="flex">{item(label, filter.type === x1, { ...none, type: x1 }, all.filter((a) => a.type === x1).length)}</li>;
  const filtered = !!q || !!category || filter.type || filter.favorites || filter.collection;
  return (
    <>
      <PageHeader title={t('Media Library')}>
        <SearchInput label={t('Search media')} value={query} onChange={setQuery} className="w-56" />
        <Select aria-label={t('Category')} wrapClass="w-36" value={category} onChange={setCategory} options={[['', t('All categories')], ...entries(titles.media)] as [string, string][]} />
        <Button variant="primary" onClick={() => void importMedia()} data-testid="media-import"><Upload size={15} aria-hidden />{t('Import files')}</Button>
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <nav aria-label={t('Filter media')} className="w-46 shrink-0 overflow-y-auto border-r border-line p-2">
          <ul><li className="flex">{item(t('Everything'), !filter.type && !filter.favorites && !filter.collection, none, all.length)}</li>{type('image', t('Pictures'))}{type('video', t('Videos'))}{type('audio', t('Audio'))}<li className="flex">{item(t('Favourites'), filter.favorites, { ...none, favorites: true }, all.filter((a) => a.favorite).length)}</li></ul>
          <div className="mt-4 flex items-center pl-2"><h2 className="mr-auto font-semibold">{t('Collections')}</h2><IconButton icon={FolderPlus} label={t('New collection')} onClick={() => void nameCollection(null)} /></div>
          <ul>{(collections.data ?? []).map((c) => <li key={c.id} className="group flex items-center">{item(c.name, filter.collection === c.id, { ...none, collection: c.id }, c.count)}{filter.collection === c.id && <><IconButton icon={Pencil} iconSize={13} label={t('Rename {name}', { name: c.name })} onClick={() => void nameCollection(c)} /><IconButton icon={X} iconSize={14} label={t('Delete collection {name}', { name: c.name })} onClick={() => void removeCollection(c)} /></>}</li>)}</ul>
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto p-4">
          {tracks.length > 0 && <Button className="mb-3" onClick={() => void playMusic(tracks)} data-testid="collection-play-music"><Music4 size={15} aria-hidden />{tn(tracks.length, 'Play {n} track as background music', 'Play {n} tracks as background music')}</Button>}
          {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : !list.data.length ? (
            filtered ? <Empty title={t('No files match')} body={t('Change the filter or search for something else.')} /> : <Empty title={t('Your library is empty')} body={t('Drop pictures, video or audio anywhere in this window. Graceland keeps its own copy, so slides keep working if you move the original.')}><Button variant="primary" onClick={() => void importMedia()}>{t('Import files…')}</Button></Empty>
          ) : (
            <ul aria-label={tn(list.data.length, '{n} file', '{n} files')} className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
              {list.data.map((a) => (
                <li key={a.id} data-testid="media-card" className={cn('group relative rounded-sm border border-transparent p-1 hover:bg-hover', a.id === picked && 'border-ink bg-raised')}>
                  <button type="button" onClick={() => setPicked(a.id)} onDoubleClick={() => setPreview(a.id)} aria-pressed={a.id === picked} aria-label={`${a.name}, ${{ image: t('Picture'), video: t('Video'), audio: t('Audio') }[a.type]}`} className="block w-full rounded-sm text-left">
                    <span className="relative block"><MediaThumb asset={a} className="aspect-video w-full rounded-[3px] bg-black" />{a.durationSec !== null && <span className="absolute bottom-1 right-1 rounded-[3px] bg-black/80 px-1 text-xs tabular-nums">{clock(a.durationSec)}</span>}</span>
                    <span className="mt-1 flex h-5 items-center gap-1 px-0.5"><span className="truncate">{a.name}</span>{!a.available && <TriangleAlert size={13} className="ml-auto shrink-0 text-warn" aria-label={t('File missing')} />}</span>
                  </button>
                  <button type="button" aria-label={a.favorite ? t('Remove {name} from favourites', { name: a.name }) : t('Add {name} to favourites', { name: a.name })} aria-pressed={a.favorite} onClick={() => void act(api.media.update(a.id, { favorite: !a.favorite }))} className={cn('absolute left-2 top-2 grid size-7 place-items-center rounded-sm bg-booth/80 text-ink focus-visible:opacity-100', !a.favorite && 'opacity-0 group-hover:opacity-100')}><Star size={14} fill={a.favorite ? 'currentColor' : 'none'} aria-hidden /></button>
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
