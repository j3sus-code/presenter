import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { BookOpen, ChevronDown, CircleDot, DoorOpen, Film, GripVertical, Hand, HandHeart, Megaphone, Mic, Sunrise, Music2, Play, Plus, Presentation, Redo2, TriangleAlert, Undo2, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { segmentKinds, uid, type Service, type ServiceItem } from '@shared/model';
import { Button } from '@/components/ui/button';
import { CommitInput, Field, Input, Select, Textarea } from '@/components/ui/input';
import { Dropdown, type MenuEntry } from '@/components/ui/menu';
import { Empty, Warning } from '@/components/ui/misc';
import { Switch } from '@/components/ui/toggle';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { clock, entries, parseClock, parseDate, plural, timeOf, titles } from '@/lib/format';
import { exported } from '@/lib/importing';
import { confirm, pickMedia, prompt } from '@/stores/dialogs';
import { serviceDoc } from '@/stores/documents';
import { go } from '@/stores/nav';
import { loadService, openPresentation } from '@/stores/workspace';
import { IconButtonTrigger } from '../presentations/PresentationsPage';
import { CommandButton, SaveState } from '../workspace/WorkspacePage';
import { useServiceRefs, type ServiceRefs } from './refs';
import { AnnouncementPicker, BiblePicker, newItem, PresentationPicker, SongPicker } from './add-items';

const icons: Record<ServiceItem['type'], LucideIcon> = { segment: CircleDot, song: Music2, bible: BookOpen, presentation: Presentation, media: Film, announcement: Megaphone };
const segmentIcons: Partial<Record<ServiceItem['segment'], LucideIcon>> = { opening: DoorOpen, welcome: Hand, 'opening-prayer': HandHeart, 'closing-prayer': HandHeart, worship: Music2, scripture: BookOpen, announcements: Megaphone, sermon: Mic, benediction: Sunrise };
const editItem = (id: string, change: (i: ServiceItem) => ServiceItem, key?: string) => serviceDoc.edit((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? change(i) : i)) }), key && `${key}:${id}`);

function DurationInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => { const v = text === null ? null : text.trim() === '' ? 0 : parseClock(text); if (v !== null && v !== value) onChange(v); setText(null); };
  return <Input aria-label={label} title="Minutes, or minutes:seconds" className="w-18 text-right tabular-nums" value={text ?? (value ? clock(value) : '')} placeholder="0:00" onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />;
}

function Row({ item, start, refs, open, first, last, onToggle, onReplace, onMove, addMenu }: { item: ServiceItem; start: string | null; refs: ServiceRefs; open: boolean; first: boolean; last: boolean; onToggle: () => void; onReplace: () => void; onMove: (by: 1 | -1) => void; addMenu: MenuEntry[] }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: item.id });
  const Icon = item.type === 'segment' ? (segmentIcons[item.segment] ?? CircleDot) : icons[item.type];
  let detail: string = titles.segment[item.segment] !== item.title ? titles.segment[item.segment] : item.type === 'segment' && !item.showTitle ? 'Screen stays blank' : 'Shows its title';
  let missing: string | null = null;
  const kind = { segment: '', song: 'Song', bible: 'Bible', presentation: 'Presentation', media: 'Media', announcement: 'Announcement' }[item.type];
  const found = refs.nameOf(item);
  if (found === null) missing = `The ${{ bible: 'translation', media: 'file' }[item.type as string] ?? kind.toLowerCase()} was deleted`;
  else if (item.type === 'announcement' && !item.announcementId) detail = 'All active announcements';
  else if (item.type !== 'segment') detail = found === undefined || found === item.title ? kind : `${kind}: ${found}`;
  const arrangements = item.type === 'song' ? refs.arrangementsOf(item.songId) : [];
  const jump = item.type === 'song' && !missing ? () => void go('songs', item.songId) : item.type === 'presentation' && !missing ? () => void openPresentation(item.presentationId, 'edit') : null;
  return (
    <li ref={setNodeRef} id={`item-${item.id}`} style={{ transform: CSS.Translate.toString(transform), transition }} data-testid="service-item" className={cn('border-b border-line bg-booth', isDragging && 'relative z-10 bg-raised')}>
      <div className="flex min-h-12 items-center gap-2 pr-2">
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Move ${item.title}`} className="grid h-9 w-6 shrink-0 cursor-grab place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink"><GripVertical size={15} aria-hidden /></button>
        <span className="w-16 shrink-0 whitespace-nowrap tabular-nums text-muted">{start}</span>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-sm px-1.5 text-left hover:bg-hover">
          <Icon size={17} strokeWidth={1.8} className="shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{item.title}</span>
            <span className={cn('block truncate text-xs text-muted', missing && 'text-warn')}>{missing && <TriangleAlert size={12} className="mr-1 inline align-[-1px]" aria-hidden />}{missing ?? detail}{item.notes && !open && <span className="text-muted">{`. ${item.notes.split('\n')[0]}`}</span>}</span></span>
          <ChevronDown size={15} className={cn('shrink-0 text-muted transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
        {missing && <Button onClick={onReplace}>Replace…</Button>}
        <DurationInput label={`Length of ${item.title}`} value={item.durationSec} onChange={(durationSec) => editItem(item.id, (i) => ({ ...i, durationSec }))} />
        <Dropdown align="end" trigger={<IconButtonTrigger name={item.title} />} entries={[
          ...(jump ? [{ label: item.type === 'song' ? 'Edit song' : 'Edit presentation', onSelect: jump }] : []), ...(item.type !== 'segment' ? [{ label: 'Replace…', onSelect: onReplace }] : []),
          { label: 'Add after this', items: addMenu }, null, { label: 'Move up', disabled: first, onSelect: () => onMove(-1) }, { label: 'Move down', disabled: last, onSelect: () => onMove(1) },
          { label: 'Duplicate', onSelect: () => serviceDoc.edit((s) => ({ ...s, items: s.items.flatMap((i) => (i.id === item.id ? [i, { ...structuredClone(i), id: uid() }] : [i])) })) }, null,
          { label: 'Remove from service', danger: true, onSelect: () => serviceDoc.edit((s) => ({ ...s, items: s.items.filter((i) => i.id !== item.id) })) }]} />
      </div>
      {open && (
        <div className="grid grid-cols-2 gap-3 pb-4 pl-28 pr-12 pt-1">
          <Field label="Title">{(id) => <CommitInput id={id} required maxLength={200} value={item.title} onCommit={(title) => editItem(item.id, (i) => ({ ...i, title }))} />}</Field>
          {item.type === 'song'
            ? <Field label="Arrangement">{(id) => <Select id={id} value={item.arrangementId ?? ''} onChange={(v) => editItem(item.id, (i) => (i.type === 'song' ? { ...i, arrangementId: v || null } : i))} options={[['', 'Whole song in order'], ...arrangements.map((a) => [a.id, a.name] as const)]} />}</Field>
            : <Field label="Part of the service">{(id) => <Select id={id} value={item.segment} onChange={(segment) => editItem(item.id, (i) => ({ ...i, segment }))} options={entries(titles.segment)} />}</Field>}
          {item.type === 'segment' && <div className="col-span-2"><Switch label="Show the title on screen" hint="When off, the screen stays blank during this item." checked={item.showTitle} onChange={(showTitle) => editItem(item.id, (i) => (i.type === 'segment' ? { ...i, showTitle } : i))} /></div>}
          <Field label="Operator notes" className="col-span-2">{(id) => <Textarea id={id} rows={2} value={item.notes} maxLength={20000} placeholder="Cues for you. The congregation never sees them." onChange={(e) => { const notes = e.target.value; editItem(item.id, (i) => ({ ...i, notes }), 'notes'); }} />}</Field>
        </div>
      )}
    </li>
  );
}

/** after: the item to add behind; undefined means wherever the operator is working. */
type Adding = { type: 'song' | 'bible' | 'presentation' | 'announcement'; replace: string | null; after?: string; initial?: string } | null;

/** Behind the given item, or else before the prayer and blessing that close the service. */
function placeItem(items: ServiceItem[], item: ServiceItem, after: string | null): ServiceItem[] {
  let at = items.findIndex((i) => i.id === after) + 1;
  if (!at) {
    at = items.length;
    while (at > 0 && ['closing-prayer', 'benediction'].includes(items[at - 1]!.segment)) at--;
  }
  return [...items.slice(0, at), item, ...items.slice(at)];
}

export function ServiceEditor({ service: s }: { service: Service }) {
  const refs = useServiceRefs();
  const [openId, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<Adding>(null);
  serviceDoc.use((d) => d.past.length + d.future.length);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const total = s.items.reduce((n, i) => n + i.durationSec, 0);
  const day = s.date?.slice(0, 10) ?? '';
  const time = s.date && s.date.length > 10 ? s.date.slice(11, 16) : '';
  const begin = s.date && time ? parseDate(s.date) : null;
  const starts = s.items.map((_, n) => (begin ? timeOf(new Date(begin.getTime() + s.items.slice(0, n).reduce((a, i) => a + i.durationSec, 0) * 1000)) : null));
  const setDate = (d: string, t: string) => serviceDoc.edit((x) => ({ ...x, date: d ? (t ? `${d}T${t}` : d) : null }));
  // The expanded item is the one being worked on; a new item opens, so it is found at once and the next one follows it.
  const insert = (item: ServiceItem, after: string | null = openId) => { serviceDoc.edit((x) => ({ ...x, items: placeItem(x.items, item, after) })); setOpen(item.id); };
  useEffect(() => { if (openId) document.getElementById(`item-${openId}`)?.scrollIntoView({ block: 'nearest' }); }, [openId]);
  const put = (item: ServiceItem) => {
    const replace = adding?.replace;
    if (replace) editItem(replace, (old) => ({ ...item, id: old.id, durationSec: old.durationSec, notes: old.notes, segment: old.segment }));
    else insert(item, adding?.after);
    setAdding(null);
  };
  const addMedia = async (replace: string | null, after?: string) => {
    const m = await pickMedia({ title: 'Add media', types: ['image', 'video', 'audio'] });
    if (!m) return;
    const item = newItem.media(m.id, m.name, m.durationSec);
    if (replace) editItem(replace, (old) => ({ ...item, id: old.id, durationSec: old.durationSec, notes: old.notes, segment: old.segment }));
    else insert(item, after);
  };
  const move = (id: string, by: 1 | -1) => serviceDoc.edit((x) => { const from = x.items.findIndex((i) => i.id === id); const to = from + by; return from < 0 || to < 0 || to >= x.items.length ? x : { ...x, items: arrayMove(x.items, from, to) }; });
  const addMenu = (after: string): MenuEntry[] => [
    { label: 'Song…', onSelect: () => setAdding({ type: 'song', replace: null, after }) }, { label: 'Bible passage…', onSelect: () => setAdding({ type: 'bible', replace: null, after }) }, { label: 'Presentation…', onSelect: () => setAdding({ type: 'presentation', replace: null, after }) },
    { label: 'Media…', onSelect: () => void addMedia(null, after) }, { label: 'Announcements…', onSelect: () => setAdding({ type: 'announcement', replace: null, after }) }, null,
    { label: 'Moment', items: segmentKinds.map((k) => ({ label: titles.segment[k], onSelect: () => insert(newItem.segment(k), after) })) },
  ];
  const replace = (i: ServiceItem) => { if (i.type === 'media') void addMedia(i.id); else if (i.type !== 'segment') setAdding({ type: i.type, replace: i.id, ...(i.type === 'bible' && { initial: i.title }) }); };
  const missing = s.items.filter((i) => refs.nameOf(i) === null);

  const copy = async (asTemplate: boolean) => {
    const name = await prompt({ title: asTemplate ? 'Save as template' : 'Duplicate service', label: 'Name', initial: asTemplate ? s.name : `${s.name} (copy)`, confirm: asTemplate ? 'Save template' : 'Duplicate' });
    if (!name || !(await serviceDoc.flush())) return;
    const made = await act(api.services.duplicate(s.id, { asTemplate, name }), asTemplate ? `"${name}" is now in Templates.` : undefined);
    if (made && !asTemplate) await go('services', made.id);
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete "${s.name}"?`, body: 'The plan and its notes will be deleted. The songs, presentations and media in it are kept.', confirm: s.isTemplate ? 'Delete template' : 'Delete service', danger: true }))) return;
    await serviceDoc.flush();
    if (await attempt(api.services.remove(s.id), `Deleted "${s.name}".`)) { await go('services', null); serviceDoc.close(); }
  };
  const add = (type: NonNullable<Adding>['type'], label: string, Icon: LucideIcon): ReactNode => <Button variant="ghost" onClick={() => setAdding({ type, replace: null })} data-testid={`service-add-${type}`}><Icon size={15} aria-hidden />{label}</Button>;
  return (
    <>
      <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-5">
        <h2 className="sr-only">{s.name}</h2>
        <CommitInput required aria-label="Service name" value={s.name} maxLength={200} onCommit={(name) => serviceDoc.edit((x) => ({ ...x, name }))} title={s.name} className="-ml-2 h-8 flex-1 truncate border-transparent bg-transparent text-lg font-semibold" />
        <SaveState store={serviceDoc} />
        <CommandButton id="undo" icon={Undo2} /><CommandButton id="redo" icon={Redo2} />
        <Dropdown align="end" trigger={<IconButtonTrigger name={s.name} />} entries={[{ label: 'Duplicate…', onSelect: () => void copy(false) }, ...(s.isTemplate ? [] : [{ label: 'Save as template…', onSelect: () => void copy(true) }]), { label: 'Export…', onSelect: () => void serviceDoc.flush().then((ok) => ok && exported(api.services.export(s.id))) }, null, { label: s.isTemplate ? 'Delete template…' : 'Delete service…', danger: true, onSelect: () => void remove() }]} />
        {!s.isTemplate && <Button variant="primary" size="md" disabled={!s.items.length} onClick={() => void loadService(s.id)} data-testid="service-start"><Play size={15} aria-hidden />Start service</Button>}
      </header>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-5 py-2">
        {!s.isTemplate && <><label className="flex items-center gap-2 text-muted">Date<Input type="date" value={day} onChange={(e) => setDate(e.target.value, time)} className="w-34" /></label><label className="flex items-center gap-2 text-muted">Starts<Input type="time" disabled={!day} value={time} onChange={(e) => setDate(day, e.target.value)} className="w-31" /></label></>}
        <p className="ml-auto tabular-nums" data-testid="service-total">{plural(s.items.length, 'item')}, {clock(total)}{begin && total > 0 && <span className="text-muted">, ends {timeOf(new Date(begin.getTime() + total * 1000))}</span>}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel px-4 py-1.5" role="toolbar" aria-label="Add to service">
        <Dropdown trigger={<Button data-testid="service-add-segment"><Plus size={15} aria-hidden />Add moment</Button>} entries={segmentKinds.map((k) => ({ label: titles.segment[k], onSelect: () => insert(newItem.segment(k)) }))} />
        {add('song', 'Song', Music2)}{add('bible', 'Bible passage', BookOpen)}{add('presentation', 'Presentation', Presentation)}
        <Button variant="ghost" onClick={() => void addMedia(null)} data-testid="service-add-media"><Film size={15} aria-hidden />Media</Button>{add('announcement', 'Announcements', Megaphone)}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {missing.length > 0 && <Warning className="mt-3">{plural(missing.length, 'item')} can no longer be found. Replace or remove {missing.length === 1 ? 'it' : 'them'} before the service: {missing.map((i, n) => <span key={i.id}>{n > 0 && ', '}<button type="button" data-testid="missing-item" className="font-medium underline underline-offset-2" onClick={() => { setOpen(i.id); document.getElementById(`item-${i.id}`)?.scrollIntoView({ block: 'center' }); }}>{s.items.indexOf(i) + 1}. {i.title}</button></span>)}</Warning>}
        {!s.items.length ? <Empty title="This service is empty" body="Add moments such as the welcome and sermon, then songs, readings and slides. Drag to reorder." /> : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over && active.id !== over.id) serviceDoc.edit((x) => ({ ...x, items: arrayMove(x.items, x.items.findIndex((i) => i.id === active.id), x.items.findIndex((i) => i.id === over.id)) })); }}>
            <SortableContext items={s.items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <ol aria-label="Order of service">{s.items.map((i, n) => <Row key={i.id} item={i} start={starts[n] ?? null} refs={refs} first={n === 0} last={n === s.items.length - 1} onMove={(by) => move(i.id, by)} addMenu={addMenu(i.id)} open={openId === i.id} onToggle={() => setOpen(openId === i.id ? null : i.id)} onReplace={() => replace(i)} />)}</ol>
            </SortableContext>
          </DndContext>
        )}
        <Field label="Notes for the whole service" className="mt-5 max-w-2xl px-2">{(id) => <Textarea id={id} rows={3} value={s.notes} maxLength={20000} onChange={(e) => { const notes = e.target.value; serviceDoc.edit((x) => ({ ...x, notes }), 'service-notes'); }} />}</Field>
      </div>
      {adding?.type === 'song' && <SongPicker onClose={() => setAdding(null)} onPick={(id, name) => put(newItem.song(id, name))} />}
      {adding?.type === 'presentation' && <PresentationPicker onClose={() => setAdding(null)} onPick={(id, name) => put(newItem.presentation(id, name))} />}
      {adding?.type === 'announcement' && <AnnouncementPicker onClose={() => setAdding(null)} onPick={(id, name) => put(newItem.announcement(id, name))} />}
      {adding?.type === 'bible' && <BiblePicker initial={adding.initial} onClose={() => setAdding(null)} onPick={(p, title) => put(newItem.bible(p, title))} />}
    </>
  );
}
