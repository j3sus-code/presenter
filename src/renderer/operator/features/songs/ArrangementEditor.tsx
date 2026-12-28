import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { uid, type Song } from '@shared/model';
import { Button, IconButton } from '@/components/ui/button';
import { Heading } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/toggle';
import { cn } from '@/lib/cn';
import { confirm, prompt } from '@/stores/dialogs';
import { sectionTone } from '../workspace/SlideGrid';

function Step({ id, label, onRemove }: { id: string; label: string; onRemove: () => void }) {
  const { setNodeRef, attributes, listeners, transform, transition } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className="flex h-7 items-center rounded-sm border border-line bg-raised">
      <button type="button" {...attributes} {...listeners} aria-label={`Move ${label}`} className={cn('h-full cursor-grab rounded-sm pl-2.5 pr-1 font-medium', sectionTone(label))}>{label}</button>
      <button type="button" onClick={onRemove} aria-label={`Remove ${label} from the arrangement`} className="grid h-full w-6 place-items-center rounded-sm text-muted hover:text-ink"><X size={13} aria-hidden /></button>
    </li>
  );
}

/** Named running orders. The same section may appear several times. */
export function ArrangementEditor({ song, selected, onSelect, onChange }: { song: Song; selected: string | null; onSelect: (id: string | null) => void; onChange: (a: Song['arrangements']) => void }) {
  const current = song.arrangements.find((a) => a.id === selected);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const setIds = (sectionIds: string[]) => onChange(song.arrangements.map((a) => (a.id === current?.id ? { ...a, sectionIds } : a)));
  const label = (id: string) => song.sections.find((s) => s.id === id)?.label ?? 'Missing';
  const create = async () => {
    const name = await prompt({ title: 'New arrangement', label: 'Name', initial: `Arrangement ${song.arrangements.length + 1}`, confirm: 'Create' });
    if (!name) return;
    const a = { id: uid(), name, sectionIds: song.sections.map((s) => s.id) };
    onChange([...song.arrangements, a]);
    onSelect(a.id);
  };
  const rename = async () => { const name = current && (await prompt({ title: 'Rename arrangement', label: 'Name', initial: current.name, confirm: 'Rename' })); if (name) onChange(song.arrangements.map((a) => (a.id === current!.id ? { ...a, name } : a))); };
  const remove = async () => { if (current && (await confirm({ title: `Delete the arrangement "${current.name}"?`, body: 'The lyrics are kept.', confirm: 'Delete arrangement', danger: true }))) { onChange(song.arrangements.filter((a) => a.id !== current.id)); onSelect(null); } };
  const ids = current?.sectionIds ?? [];
  const keys = ids.map((id, i) => `${i}:${id}`);
  return (
    <section className="mt-6" aria-label="Arrangements">
      <Heading action={<>{current && <><IconButton icon={Pencil} label="Rename arrangement" onClick={() => void rename()} /><IconButton icon={Trash2} label="Delete arrangement" onClick={() => void remove()} /></>}<Button onClick={() => void create()} disabled={!song.sections.length || song.arrangements.length >= 30} data-testid="arrangement-new"><Plus size={15} aria-hidden />Arrangement</Button></>}>Arrangements</Heading>
      <Segmented label="Arrangement" className="mt-2 h-auto max-w-full flex-wrap [&_button]:h-6" value={current?.id ?? ''} onChange={(v) => onSelect(v || null)} options={[{ value: '', label: 'Whole song in order' }, ...song.arrangements.map((a) => ({ value: a.id, label: a.name }))]} />
      {current && (
        <div className="mt-3">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over && active.id !== over.id) setIds(arrayMove(ids, keys.indexOf(String(active.id)), keys.indexOf(String(over.id)))); }}>
            <SortableContext items={keys} strategy={rectSortingStrategy}>
              <ol aria-label={`Order of ${current.name}`} className="flex min-h-8 flex-wrap gap-1.5">{ids.map((id, i) => <Step key={keys[i]} id={keys[i]!} label={label(id)} onRemove={() => setIds(ids.filter((_, n) => n !== i))} />)}{!ids.length && <li className="text-muted">Empty: the whole song is used in order. Add sections below.</li>}</ol>
            </SortableContext>
          </DndContext>
          <div className="mt-2 flex flex-wrap items-center gap-1"><span className="mr-1 text-muted">Add</span>{song.sections.map((s) => <Button repeat key={s.id} variant="ghost" className={cn('px-1.5', sectionTone(s.label))} onClick={() => setIds([...ids, s.id])}><Plus size={12} aria-hidden />{s.label}</Button>)}</div>
        </div>
      )}
    </section>
  );
}
