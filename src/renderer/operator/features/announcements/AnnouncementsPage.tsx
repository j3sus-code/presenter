import { ImagePlus, Play, Plus, Send, X } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { announcementSlide } from '@shared/generate';
import { uid, type Announcement } from '@shared/model';
import { ShrinkWatch } from '@/components/shrink';
import { LazySlide, MediaThumb } from '@/components/slides';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, NumberInput, Select, Textarea } from '@/components/ui/input';
import { Dropdown } from '@/components/ui/menu';
import { Empty, LoadError, Loading, useResizable } from '@/components/ui/misc';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDraft } from '@/lib/draft';
import { entries, fromLocalInput, shortDate, titles, toLocalInput } from '@/lib/format';
import { once } from '@/lib/once';
import { useQuery } from '@/lib/query';
import { findTheme, useData } from '@/stores/data';
import { confirm, pickMedia } from '@/stores/dialogs';
import { serviceDoc } from '@/stores/documents';
import { go, useNav } from '@/stores/nav';
import { loadRun } from '@/stores/workspace';
import { IconButtonTrigger } from '../presentations/PresentationsPage';
import { ListPicker, newItem } from '../services/add-items';

type Status = 'active' | 'scheduled' | 'expired';
export function statusOf(a: Announcement, now = Date.now()): Status {
  if (a.expiresAt && new Date(a.expiresAt).getTime() <= now) return 'expired';
  return a.startsAt && new Date(a.startsAt).getTime() > now ? 'scheduled' : 'active';
}
const statusText = { active: 'Active', scheduled: 'Scheduled', expired: 'Expired' };
function statusLine(a: Announcement): string {
  const s = statusOf(a);
  if (s === 'scheduled') return `Scheduled, starts ${shortDate(a.startsAt!)}`;
  if (s === 'expired') return `Expired ${shortDate(a.expiresAt!)}`;
  return a.expiresAt ? `Active until ${shortDate(a.expiresAt)}` : 'Active';
}
const blank = (isTemplate = false): Announcement => { const now = new Date().toISOString(); return { id: uid(), title: '', body: '', category: 'event', imageMediaId: null, themeId: null, displaySec: 10, startsAt: null, expiresAt: null, isTemplate, createdAt: now, updatedAt: now }; };

function AddToService({ announcement, onClose }: { announcement: Announcement; onClose: () => void }) {
  const services = useQuery('all', ['services'], () => api.services.list());
  const add = async (id: string, name: string) => {
    onClose();
    const item = newItem.announcement(announcement.id, announcement.title);
    if (serviceDoc.get()?.id === id) { serviceDoc.edit((s) => ({ ...s, items: [...s.items, item] })); if (await serviceDoc.flush()) toast.success(`Added to "${name}".`); return; }
    const service = await act(api.services.get(id));
    if (service) await act(api.services.save({ ...service, items: [...service.items, item] }), `Added to "${name}".`);
  };
  return <ListPicker title="Add to a service" empty="No services yet" items={services.data?.filter((s) => !s.isTemplate).map((s) => ({ id: s.id, name: s.name, note: s.date ? shortDate(s.date) : 'No date' }))} onPick={(id, name) => void add(id, name)} onClose={onClose} />;
}

function Editor({ source, isNew, onCopied }: { source: Announcement; isNew: boolean; onCopied: () => void }) {
  const { draft: a, dirty, saving, save, patch, reset } = useDraft(source, (d) => d.title.trim() || source.title || 'the new announcement', async (d) => {
    if (!d.title.trim()) { toast.error('Give the announcement a title before saving.'); return undefined; }
    if (d.startsAt && d.expiresAt && d.expiresAt <= d.startsAt) { toast.error('The end must be later than the start.'); return undefined; }
    const saved = await act(api.announcements.save(d));
    if (saved && isNew) useNav.setState((n) => (n.ids.announcements?.startsWith('new') ? { ids: { ...n.ids, announcements: saved.id } } : n));
    return saved;
  });
  const { themes, settings, media } = useData();
  const [adding, setAdding] = useState(false);
  const theme = findTheme(themes, a.themeId, settings.defaultThemes.announcement);
  const latest = useDeferredValue(a);
  const slide = useMemo(() => (theme ? announcementSlide(latest, theme) : null), [latest, theme]);
  const badRange = !!a.startsAt && !!a.expiresAt && a.expiresAt <= a.startsAt;
  const shown = useMemo(() => (slide ? [slide] : []), [slide]);
  const ready = !!a.title.trim() && !badRange;
  const right = useResizable('announcement-preview', 380, 280, 620, 'left');
  const image = media.find((m) => m.id === a.imageMediaId);
  const choose = async () => { const m = await pickMedia({ title: 'Choose a picture', types: ['image'] }); if (m) patch({ imageMediaId: m.id }); };
  const remove = async () => {
    if (!(await confirm({ title: `Delete "${source.title}"?`, body: 'It will no longer appear in services or the announcement loop.', confirm: 'Delete announcement', danger: true }))) return;
    reset();
    if (await attempt(api.announcements.remove(source.id), `Deleted "${source.title}".`)) useNav.setState((n) => ({ ids: { ...n.ids, announcements: undefined } }));
  };
  const copy = (isTemplate: boolean) => once('announcement-copy', async () => {
    const from = await save();
    if (!from) return;
    const now = new Date().toISOString();
    const made = await act(api.announcements.save({ ...from, id: uid(), isTemplate, title: isTemplate || from.isTemplate ? from.title : `${from.title} (copy)`, ...((isTemplate || from.isTemplate) && { startsAt: null, expiresAt: null }), createdAt: now, updatedAt: now }), isTemplate ? 'Saved as a template. Choose Templates in the list to see it.' : undefined);
    if (made && !isTemplate) onCopied();
    if (made && !isTemplate) await go('announcements', made.id);
  });
  const present = (live: boolean) => once('present', async () => { const saved = await save(); if (saved) await loadRun(() => api.announcements.toPlaylist(saved.id), live); });
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-5">
          <h2 className="mr-auto truncate text-md font-semibold">{isNew ? (a.isTemplate ? 'New template' : 'New announcement') : a.isTemplate ? 'Template' : statusLine(source)}</h2>
          {!isNew && <Dropdown align="end" trigger={<IconButtonTrigger name={source.title} />} entries={[...(a.isTemplate ? [{ label: 'Use this template', onSelect: () => void copy(false) }] : [{ label: 'Add to a service…', onSelect: () => void save().then((s) => s && setAdding(true)) }, { label: 'Duplicate', onSelect: () => void copy(false) }, { label: 'Save as template', onSelect: () => void copy(true) }]), null, { label: 'Delete…', danger: true, onSelect: () => void remove() }]} />}
          {dirty && !isNew && <Button variant="ghost" onClick={reset}>Discard</Button>}
          <Button disabled={!dirty || saving} onClick={() => void save()} data-testid="announcement-save">{saving ? 'Saving…' : dirty || isNew ? 'Save' : 'Saved'}</Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid max-w-2xl grid-cols-2 gap-3">
            <Field label="Title" className="col-span-2">{(id) => <Input id={id} autoFocus={isNew} className="h-9 text-md" value={a.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} data-testid="announcement-title" />}</Field>
            <Field label="Text" className="col-span-2">{(id) => <Textarea id={id} rows={4} value={a.body} maxLength={5000} onChange={(e) => patch({ body: e.target.value })} data-testid="announcement-body" />}</Field>
            <Field label="Category">{(id) => <Select id={id} value={a.category} onChange={(category) => patch({ category })} options={entries(titles.announcement)} />}</Field>
            <Field label="Theme">{(id) => <Select id={id} value={a.themeId ?? ''} onChange={(v) => patch({ themeId: v || null })} options={[['', `Default (${findTheme(themes, settings.defaultThemes.announcement)?.name ?? 'none'})`], ...themes.map((t) => [t.id, t.name] as const)]} />}</Field>
            {!a.isTemplate && <><Field label="Show from" hint="Empty means straight away">{(id) => <Input id={id} type="datetime-local" value={toLocalInput(a.startsAt)} onChange={(e) => patch({ startsAt: fromLocalInput(e.target.value) })} />}</Field>
              <Field label="Show until" hint="Empty means no end" error={badRange ? 'Must be later than the start' : null}>{(id) => <Input id={id} type="datetime-local" aria-invalid={badRange} value={toLocalInput(a.expiresAt)} onChange={(e) => patch({ expiresAt: fromLocalInput(e.target.value) })} />}</Field></>}
            <Field label="Seconds on screen">{(id) => <NumberInput id={id} value={a.displaySec} min={1} max={3600} onChange={(displaySec) => patch({ displaySec })} />}</Field>
            <div className="flex flex-col gap-1"><span className="text-xs text-muted">Picture</span>
              {a.imageMediaId ? <div className="flex items-center gap-2"><MediaThumb asset={image} className="h-10 w-16 rounded-sm bg-black" /><span className="min-w-0 flex-1 truncate">{image?.name ?? 'File is missing'}</span><Button onClick={() => void choose()}>Change</Button><IconButton icon={X} label="Remove picture" onClick={() => patch({ imageMediaId: null })} /></div> : <Button className="self-start" onClick={() => void choose()}><ImagePlus size={15} aria-hidden />Choose picture…</Button>}
            </div>
          </div>
        </div>
      </div>
      {right.handle}
      <aside aria-label="Announcement slide" className="flex shrink-0 flex-col gap-3 overflow-y-auto bg-panel p-3" style={{ width: right.width }}>
        {theme && <ShrinkWatch slides={shown} className="shrink-0"><LazySlide slide={slide} width={theme.width} height={theme.height} className="rounded-sm" /></ShrinkWatch>}
        {a.isTemplate ? <Button variant="primary" size="md" disabled={isNew} onClick={() => void copy(false)}>Use this template</Button>
          : <><Button variant="primary" size="md" disabled={!ready} title={ready ? undefined : 'Give it a title first'} onClick={() => void present(true)} data-testid="announcement-present"><Send size={15} aria-hidden />Present now</Button><Button disabled={!ready} onClick={() => void present(false)}>Load slide</Button></>}
      </aside>
      {adding && <AddToService announcement={source} onClose={() => setAdding(false)} />}
    </div>
  );
}

export function AnnouncementsPage() {
  const id = useNav((s) => s.ids.announcements);
  const list = useQuery('all', ['announcements'], () => api.announcements.list());
  const [filter, setFilter] = useState<Status | 'all' | 'templates'>('all');
  const [fresh, setFresh] = useState(() => blank());
  const { width, handle } = useResizable('announcements', 260, 210, 380, 'right');
  const all = list.data ?? [];
  const shown = all.filter((a) => (filter === 'templates' ? a.isTemplate : !a.isTemplate && (filter === 'all' || statusOf(a) === filter)));
  const active = all.filter((a) => !a.isTemplate && statusOf(a) === 'active').length;
  const start = async () => { const next = blank(filter === 'templates'); if (await go('announcements', `new-${next.id}`)) setFresh(next); };
  const isNew = !!id?.startsWith('new');
  const source = isNew ? (id === `new-${fresh.id}` ? fresh : null) : (all.find((a) => a.id === id) ?? (id === fresh.id ? fresh : null));
  return (
    <div className="flex min-h-0 flex-1">
      <aside aria-label="Announcement list" className="flex shrink-0 flex-col" style={{ width }}>
        <div className="flex h-13 shrink-0 items-center gap-2 border-b border-line pl-4 pr-3"><h1 className="mr-auto truncate text-lg font-semibold">Announcements</h1><Button onClick={() => void start()} data-testid="announcement-new"><Plus size={15} aria-hidden />New</Button></div>
        <div className="flex flex-col gap-2 p-3 pb-2">
          <Button size="md" disabled={!active} onClick={() => void loadRun(() => api.announcements.toPlaylist(null), true)} data-testid="announcements-present-all"><Play size={15} aria-hidden />Present all active ({active})</Button>
          <Select aria-label="Show" value={filter} onChange={setFilter} options={[['all', 'All announcements'], ['active', 'Active'], ['scheduled', 'Scheduled'], ['expired', 'Expired'], ['templates', 'Templates']]} />
        </div>
        {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : (
          <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {shown.map((a) => { const s = statusOf(a); return <li key={a.id}><button type="button" data-testid="announcement-row" aria-current={a.id === id ? 'true' : undefined} onClick={() => void go('announcements', a.id)} className={cn('w-full rounded-sm px-2 py-1.5 text-left hover:bg-hover', a.id === id && 'bg-raised', s === 'expired' && !a.isTemplate && 'text-muted')}><span className="block truncate font-medium">{a.title}</span><span className="block truncate text-xs text-muted">{a.isTemplate ? titles.announcement[a.category] : statusLine(a)}</span></button></li>; })}
            {!shown.length && <li className="px-2 py-6 text-muted">{filter === 'all' ? 'No announcements yet.' : filter === 'templates' ? 'No templates yet. Open an announcement and choose "Save as template".' : `Nothing is ${statusText[filter].toLowerCase()}.`}</li>}
          </ul>
        )}
      </aside>
      {handle}
      <section aria-label="Announcement" className="flex min-w-0 flex-1 flex-col">
        {source ? <Editor key={source.id} source={source} isNew={isNew} onCopied={() => setFilter('all')} /> : <Empty title="Choose an announcement" body="Each one shows for a set time. Dates decide when it joins and leaves the loop."><Button variant="primary" onClick={() => void start()}>New announcement</Button></Empty>}
      </section>
    </div>
  );
}
