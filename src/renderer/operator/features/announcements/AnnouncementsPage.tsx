import { t } from '@shared/i18n';
import { ImagePlus, Play, Plus, Send, X } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { announcementSlide } from '@shared/generate';
import { uid, type Announcement } from '@shared/model';
import { ShrinkWatch } from '@/components/shrink';
import { LazySlide, MediaThumb } from '@/components/slides';
import { Button, IconButton } from '@/components/ui/button';
import { DateTimeInput } from '@/components/ui/datetime';
import { Field, Input, NumberInput, Select, Textarea } from '@/components/ui/input';
import { Dropdown } from '@/components/ui/menu';
import { Empty, LoadError, Loading, useResizable } from '@/components/ui/misc';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDraft } from '@/lib/draft';
import { entries, fromLocalInput, shortDate, titles, toLocalInput } from '@/lib/format';
import { once } from '@/lib/once';
import { useQuery } from '@/lib/query';
import { defaultThemeOption, themeOptions } from '@/lib/themes';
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
function statusLine(a: Announcement): string {
  const s = statusOf(a);
  if (s === 'scheduled') return t('Scheduled, starts {date}', { date: shortDate(a.startsAt!) });
  if (s === 'expired') return t('Expired {date}', { date: shortDate(a.expiresAt!) });
  return a.expiresAt ? t('Active until {date}', { date: shortDate(a.expiresAt) }) : t('Active');
}
const blank = (isTemplate = false): Announcement => { const now = new Date().toISOString(); return { id: uid(), title: '', body: '', category: 'event', imageMediaId: null, themeId: null, displaySec: 10, startsAt: null, expiresAt: null, isTemplate, createdAt: now, updatedAt: now }; };

function AddToService({ announcement, onClose }: { announcement: Announcement; onClose: () => void }) {
  const services = useQuery('all', ['services'], () => api.services.list());
  const add = async (id: string, name: string) => {
    onClose();
    const item = newItem.announcement(announcement.id, announcement.title);
    if (serviceDoc.get()?.id === id) { serviceDoc.edit((s) => ({ ...s, items: [...s.items, item] })); if (await serviceDoc.flush()) toast.success(t('Added to "{name}".', { name })); return; }
    const service = await act(api.services.get(id));
    if (service) await act(api.services.save({ ...service, items: [...service.items, item] }), t('Added to "{name}".', { name }));
  };
  return <ListPicker title={t('Add to a service')} empty={t('No services yet')} items={services.data?.filter((s) => !s.isTemplate).map((s) => ({ id: s.id, name: s.name, note: s.date ? shortDate(s.date) : t('No date') }))} onPick={(id, name) => void add(id, name)} onClose={onClose} />;
}

function Editor({ source, isNew, onCopied }: { source: Announcement; isNew: boolean; onCopied: () => void }) {
  const { draft: a, dirty, saving, save, patch, reset } = useDraft(source, (d) => d.title.trim() || source.title || t('the new announcement'), async (d) => {
    if (!d.title.trim()) { toast.error(t('Give the announcement a title before saving.')); return undefined; }
    if (d.startsAt && d.expiresAt && d.expiresAt <= d.startsAt) { toast.error(t('The end must be later than the start.')); return undefined; }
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
  const choose = async () => { const m = await pickMedia({ title: t('Choose a picture'), types: ['image'] }); if (m) patch({ imageMediaId: m.id }); };
  const remove = async () => {
    if (!(await confirm({ title: t('Delete "{title}"?', { title: source.title }), body: t('It will no longer appear in services or the announcement loop.'), confirm: t('Delete announcement'), danger: true }))) return;
    reset();
    if (await attempt(api.announcements.remove(source.id), t('Deleted "{title}".', { title: source.title }))) useNav.setState((n) => ({ ids: { ...n.ids, announcements: undefined } }));
  };
  const copy = (isTemplate: boolean) => once('announcement-copy', async () => {
    const from = await save();
    if (!from) return;
    const now = new Date().toISOString();
    const made = await act(api.announcements.save({ ...from, id: uid(), isTemplate, title: isTemplate || from.isTemplate ? from.title : t('{title} (copy)', { title: from.title }), ...((isTemplate || from.isTemplate) && { startsAt: null, expiresAt: null }), createdAt: now, updatedAt: now }), isTemplate ? t('Saved as a template. Choose Templates in the list to see it.') : undefined);
    if (made && !isTemplate) onCopied();
    if (made && !isTemplate) await go('announcements', made.id);
  });
  const present = (live: boolean) => once('present', async () => { const saved = await save(); if (saved) await loadRun(() => api.announcements.toPlaylist(saved.id), live); });
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-5">
          <h2 className="mr-auto truncate text-md font-semibold">{isNew ? (a.isTemplate ? t('New template') : t('New announcement')) : a.isTemplate ? t('Template') : statusLine(source)}</h2>
          {!isNew && <Dropdown align="end" trigger={<IconButtonTrigger name={source.title} />} entries={[...(a.isTemplate ? [{ label: t('Use this template'), onSelect: () => void copy(false) }] : [{ label: t('Add to a service…'), onSelect: () => void save().then((s) => s && setAdding(true)) }, { label: t('Duplicate'), onSelect: () => void copy(false) }, { label: t('Save as template'), onSelect: () => void copy(true) }]), null, { label: t('Delete…'), danger: true, onSelect: () => void remove() }]} />}
          {dirty && !isNew && <Button variant="ghost" onClick={reset}>{t('Discard')}</Button>}
          <Button disabled={!dirty || saving} onClick={() => void save()} data-testid="announcement-save">{saving ? t('Saving…') : dirty || isNew ? t('Save') : t('Saved')}</Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid max-w-2xl grid-cols-2 gap-3">
            <Field label={t('Title')} className="col-span-2">{(id) => <Input id={id} autoFocus={isNew} className="h-9 text-md" value={a.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} data-testid="announcement-title" />}</Field>
            <Field label={t('Text')} className="col-span-2">{(id) => <Textarea id={id} rows={4} value={a.body} maxLength={5000} onChange={(e) => patch({ body: e.target.value })} data-testid="announcement-body" />}</Field>
            <Field label={t('Category')}>{(id) => <Select id={id} value={a.category} onChange={(category) => patch({ category })} options={entries(titles.announcement)} />}</Field>
            <Field label={t('Theme')}>{(id) => <Select id={id} value={a.themeId ?? ''} onChange={(v) => patch({ themeId: v || null })} options={[defaultThemeOption(findTheme(themes, settings.defaultThemes.announcement)), ...themeOptions(themes)]} />}</Field>
            {!a.isTemplate && <><Field label={t('Show from')} hint={t('Empty means straight away')}>{(id) => <DateTimeInput id={id} value={toLocalInput(a.startsAt)} onChange={(v) => patch({ startsAt: fromLocalInput(v) })} />}</Field>
              <Field label={t('Show until')} hint={t('Empty means no end')} error={badRange ? t('Must be later than the start') : null}>{(id) => <DateTimeInput id={id} aria-invalid={badRange} value={toLocalInput(a.expiresAt)} onChange={(v) => patch({ expiresAt: fromLocalInput(v) })} />}</Field></>}
            <Field label={t('Seconds on screen')}>{(id) => <NumberInput id={id} value={a.displaySec} min={1} max={3600} onChange={(displaySec) => patch({ displaySec })} />}</Field>
            <div className="flex flex-col gap-1"><span className="text-xs text-muted">{t('Picture')}</span>
              {a.imageMediaId ? <div className="flex items-center gap-2"><MediaThumb asset={image} className="h-10 w-16 rounded-sm bg-black" /><span className="min-w-0 flex-1 truncate">{image?.name ?? t('File is missing')}</span><Button onClick={() => void choose()}>{t('Change')}</Button><IconButton icon={X} label={t('Remove picture')} onClick={() => patch({ imageMediaId: null })} /></div> : <Button className="self-start" onClick={() => void choose()}><ImagePlus size={15} aria-hidden />{t('Choose picture…')}</Button>}
            </div>
          </div>
        </div>
      </div>
      {right.handle}
      <aside aria-label={t('Announcement slide')} className="flex shrink-0 flex-col gap-3 overflow-y-auto bg-panel p-3" style={{ width: right.width }}>
        {theme && <ShrinkWatch slides={shown} className="shrink-0"><LazySlide slide={slide} width={theme.width} height={theme.height} className="rounded-sm" /></ShrinkWatch>}
        {a.isTemplate ? <Button variant="primary" size="md" disabled={isNew} onClick={() => void copy(false)}>{t('Use this template')}</Button>
          : <><Button variant="primary" size="md" disabled={!ready} title={ready ? undefined : t('Give it a title first')} onClick={() => void present(true)} data-testid="announcement-present"><Send size={15} aria-hidden />{t('Present now')}</Button><Button disabled={!ready} onClick={() => void present(false)}>{t('Load slide')}</Button></>}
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
      <aside aria-label={t('Announcement list')} className="flex shrink-0 flex-col" style={{ width }}>
        <div className="flex h-13 shrink-0 items-center gap-2 border-b border-line pl-4 pr-3"><h1 className="mr-auto truncate text-lg font-semibold">{t('Announcements')}</h1><Button onClick={() => void start()} data-testid="announcement-new"><Plus size={15} aria-hidden />{t('New')}</Button></div>
        <div className="flex flex-col gap-2 p-3 pb-2">
          <Button size="md" disabled={!active} onClick={() => void loadRun(() => api.announcements.toPlaylist(null), true)} data-testid="announcements-present-all"><Play size={15} aria-hidden />{t('Present all active ({n})', { n: active })}</Button>
          <Select aria-label={t('Show')} value={filter} onChange={setFilter} options={[['all', t('All announcements')], ['active', t('Active')], ['scheduled', t('Scheduled')], ['expired', t('Expired')], ['templates', t('Templates')]]} />
        </div>
        {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : (
          <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {shown.map((a) => { const s = statusOf(a); return <li key={a.id}><button type="button" data-testid="announcement-row" aria-current={a.id === id ? 'true' : undefined} onClick={() => void go('announcements', a.id)} className={cn('w-full rounded-sm px-2 py-1.5 text-left hover:bg-hover', a.id === id && 'bg-raised', s === 'expired' && !a.isTemplate && 'text-muted')}><span className="block truncate font-medium">{a.title}</span><span className="block truncate text-xs text-muted">{a.isTemplate ? titles.announcement[a.category] : statusLine(a)}</span></button></li>; })}
            {!shown.length && <li className="px-2 py-6 text-muted">{filter === 'all' ? t('No announcements yet.') : filter === 'templates' ? t('No templates yet. Open an announcement and choose "Save as template".') : { active: t('No announcement is active now.'), scheduled: t('Nothing is scheduled.'), expired: t('Nothing has expired.') }[filter]}</li>}
          </ul>
        )}
      </aside>
      {handle}
      <section aria-label={t('Announcement')} className="flex min-w-0 flex-1 flex-col">
        {source ? <Editor key={source.id} source={source} isNew={isNew} onCopied={() => setFilter('all')} /> : <Empty title={t('Choose an announcement')} body={t('Each one shows for a set time. Dates decide when it joins and leaves the loop.')}><Button variant="primary" onClick={() => void start()}>{t('New announcement')}</Button></Empty>}
      </section>
    </div>
  );
}
