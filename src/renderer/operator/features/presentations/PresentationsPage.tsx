import { t, tn } from '@shared/i18n';
import { Ellipsis, FileInput, Plus } from 'lucide-react';
import { useState } from 'react';
import { presentationKinds, type PresentationSummary } from '@shared/model';
import { LazySlide } from '@/components/slides';
import { Button } from '@/components/ui/button';
import { SearchInput, Select } from '@/components/ui/input';
import { Dropdown, type MenuEntry } from '@/components/ui/menu';
import { Empty, LoadError, Loading, PageHeader } from '@/components/ui/misc';
import { api, attempt, act } from '@/lib/api';
import { commands } from '@/lib/commands';
import { ago, entries, titles } from '@/lib/format';
import { exported } from '@/lib/importing';
import { once } from '@/lib/once';
import { useDebounced, useQuery } from '@/lib/query';
import { confirm, openDialog, prompt } from '@/stores/dialogs';
import { presentationDoc } from '@/stores/documents';
import { loadRun, openPresentation, unload, useWorkspace } from '@/stores/workspace';

async function rename(p: PresentationSummary) {
  const name = await prompt({ title: t('Rename presentation'), label: t('Name'), initial: p.name, confirm: t('Rename') });
  if (!name || name === p.name) return;
  if (presentationDoc.get()?.id === p.id) { presentationDoc.edit((d) => ({ ...d, name })); await presentationDoc.flush(); return; }
  const full = await act(api.presentations.get(p.id));
  if (full) await act(api.presentations.save({ ...full, name }));
}
async function remove(p: PresentationSummary) {
  if (!(await confirm({ title: t('Delete "{name}"?', { name: p.name }), body: tn(p.slideCount, 'Its {n} slide will be deleted. Services that use it will show a missing item.', 'Its {n} slides will be deleted. Services that use it will show a missing item.'), confirm: t('Delete presentation'), danger: true }))) return;
  if (presentationDoc.get()?.id === p.id) { presentationDoc.close(); if (useWorkspace.getState().loaded === 'doc') unload(); }
  await attempt(api.presentations.remove(p.id), t('Deleted "{name}".', { name: p.name }));
}

export function PresentationsPage() {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | (typeof presentationKinds)[number]>('all');
  const q = useDebounced(query.trim());
  const list = useQuery(`${q}|${kind}`, ['presentations'], () => api.presentations.list({ ...(q && { query: q }), ...(kind !== 'all' && { kind }) }));
  const openId = presentationDoc.use((s) => s.doc?.id);
  const menu = (p: PresentationSummary): MenuEntry[] => [
    { label: t('Edit'), onSelect: () => void openPresentation(p.id, 'edit') }, { label: t('Present now'), disabled: !p.slideCount, onSelect: () => void loadRun(() => api.presentations.toPlaylist(p.id), true).then((ok) => ok && openPresentation(p.id)) }, null,
    { label: t('Rename…'), onSelect: () => void rename(p) }, { label: t('Duplicate'), onSelect: () => void once('presentation-copy', () => act(api.presentations.duplicate(p.id), (d) => t('Created "{name}".', { name: d.name }))) }, { label: t('Export…'), onSelect: () => void exported(api.presentations.export(p.id)) }, null,
    { label: t('Delete…'), danger: true, onSelect: () => void remove(p) },
  ];
  return (
    <>
      <PageHeader title={t('Presentations')}>
        <SearchInput label={t('Search presentations')} value={query} onChange={setQuery} className="w-56" />
        <Select aria-label={t('Type')} wrapClass="w-36" value={kind} onChange={setKind} options={[['all', t('All types')], ...entries(titles.presentation)]} />
        <Button onClick={commands.importPresentation.run}><FileInput size={15} aria-hidden />{t('Import')}</Button>
        <Button variant="primary" onClick={() => openDialog({ type: 'new-presentation' })} data-testid="presentation-new"><Plus size={15} aria-hidden />{t('New presentation')}</Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : !list.data.length ? (
          q || kind !== 'all' ? <Empty title={t('No presentations match')} body={t('Try another word or show all types.')} /> : <Empty title={t('No presentations yet')} body={t('Make one for a sermon or a welcome loop, or import a PowerPoint file. Only text and pictures come across from PowerPoint.')}><Button onClick={() => openDialog({ type: 'new-presentation' })}>{t('New presentation')}</Button><Button onClick={commands.importPresentation.run}>{t('Import…')}</Button></Empty>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-x-4 gap-y-5">
            {list.data.map((p) => (
              <li key={p.id} data-testid="presentation-card" className="min-w-0">
                <button type="button" onClick={() => void openPresentation(p.id)} aria-label={t('Open {name}', { name: p.name })} className="block w-full rounded-sm border border-line hover:border-muted"><LazySlide slide={p.firstSlide} width={p.width} height={p.height} className="rounded-[3px]" /></button>
                <div className="mt-1 flex items-start gap-1">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{p.name}</p><p className="truncate text-xs text-muted">{titles.presentation[p.kind]}, {tn(p.slideCount, '{n} slide', '{n} slides')}, {p.id === openId ? t('open now') : ago(p.updatedAt)}</p></div>
                  <Dropdown align="end" trigger={<IconButtonTrigger name={p.name} />} entries={menu(p)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
export const IconButtonTrigger = ({ name, ...props }: { name: string } & Partial<React.ComponentProps<'button'>>) => <Button variant="ghost" size="icon" aria-label={t('Actions for {name}', { name })} data-testid="more-actions" {...props}><Ellipsis size={16} aria-hidden /></Button>;
