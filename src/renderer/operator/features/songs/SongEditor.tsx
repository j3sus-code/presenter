import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ClipboardPaste, CopyPlus, GripVertical, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { parseLyrics } from '@shared/generate';
import { sectionKinds, uid, type Song, type SongSection } from '@shared/model';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, NumberInput, Select, Textarea } from '@/components/ui/input';
import { Dropdown } from '@/components/ui/menu';
import { Heading, useResizable } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDraft } from '@/lib/draft';
import { entries, plural, titles } from '@/lib/format';
import { exported } from '@/lib/importing';
import { confirm } from '@/stores/dialogs';
import { useNav } from '@/stores/nav';
import { IconButtonTrigger } from '../presentations/PresentationsPage';
import { sectionTone } from '../workspace/SlideGrid';
import { ArrangementEditor } from './ArrangementEditor';
import { SongPreview } from './SongPreview';

/** "Verse 3" when verses 1 and 2 exist; "Chorus" for the first of its kind. */
export function nextLabel(kind: SongSection['kind'], sections: SongSection[]): string {
  const n = sections.filter((s) => s.kind === kind).length + 1;
  return kind === 'verse' || n > 1 ? `${titles.section[kind]} ${n}` : titles.section[kind];
}

function SectionCard({ section: s, onChange, onDuplicate, onDelete }: { section: SongSection; onChange: (p: Partial<SongSection>) => void; onDuplicate: () => void; onDelete: () => void }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: s.id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} data-testid="song-section" className={cn('border-b border-line bg-booth py-2', isDragging && 'relative z-10')}>
      <div className="mb-1 flex items-center gap-1.5">
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Move ${s.label}`} className="-ml-1 grid h-7 w-5 shrink-0 cursor-grab place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink"><GripVertical size={14} aria-hidden /></button>
        <Input aria-label="Section name" value={s.label} maxLength={80} aria-invalid={!s.label.trim()} onChange={(e) => onChange({ label: e.target.value })} className={cn('w-32 border-transparent bg-transparent px-1 font-semibold', sectionTone(s.label))} />
        <Select aria-label={`Kind of ${s.label}`} wrapClass="w-28" value={s.kind} onChange={(kind) => onChange({ kind, ...(s.label.startsWith(titles.section[s.kind]) && { label: s.label.replace(titles.section[s.kind], titles.section[kind]) }) })} options={entries(titles.section)} />
        <span className="ml-auto flex"><IconButton icon={CopyPlus} label="Duplicate section" onClick={onDuplicate} /><IconButton icon={Trash2} label="Delete section" onClick={onDelete} /></span>
      </div>
      <Textarea aria-label={`Lyrics of ${s.label}`} value={s.text} maxLength={20000} placeholder="Type the lyrics. A blank line starts a new slide." rows={Math.max(2, s.text.split('\n').length)} onChange={(e) => onChange({ text: e.target.value })} className="resize-none text-md leading-6" data-testid="section-text" />
    </li>
  );
}

function PasteLyrics({ onClose, onUse, hasLyrics }: { onClose: () => void; onUse: (s: SongSection[], replace: boolean) => void; hasLyrics: boolean }) {
  const [text, setText] = useState('');
  const parsed = parseLyrics(text).map((s) => ({ ...s, label: s.label.slice(0, 80) }));
  return (
    <Dialog open onClose={onClose} title="Paste lyrics" description='Headings such as "Verse 1", "[Chorus]" or "Bridge:" start a section. Without headings, blank lines separate verses.' width={760} testId="paste-dialog"
      footer={<><Button size="md" onClick={onClose}>Cancel</Button>{hasLyrics && <Button size="md" disabled={!parsed.length} onClick={() => onUse(parsed, false)}>Add to the song</Button>}<Button size="md" variant="primary" disabled={!parsed.length} onClick={() => onUse(parsed, true)} data-testid="paste-use">{hasLyrics ? 'Replace lyrics' : 'Use lyrics'}</Button></>}>
      <div className="grid grid-cols-2 gap-4">
        <Textarea autoFocus aria-label="Lyrics" className="h-80 resize-none" value={text} onChange={(e) => setText(e.target.value)} data-testid="paste-text" />
        <div className="h-80 overflow-y-auto rounded-sm border border-line px-3" aria-label="Sections found">{parsed.length ? parsed.map((s) => <div key={s.id} className="border-b border-line py-2 last:border-0"><p className={cn('font-semibold', sectionTone(s.label))}>{s.label}</p><p className="whitespace-pre-line text-muted">{s.text}</p></div>) : <p className="py-3 text-muted">The sections found in the text are listed here.</p>}</div>
      </div>
    </Dialog>
  );
}

export function SongEditor({ source, isNew, categories }: { source: Song; isNew: boolean; categories: string[] }) {
  const { draft: song, dirty, saving, save, patch, set, reset } = useDraft(source, (s) => s.title.trim() || 'the new song', async (s) => {
    if (!s.title.trim()) { toast.error('Give the song a title before saving.'); return undefined; }
    if (s.sections.some((x) => !x.label.trim())) { toast.error('Every section needs a name.'); return undefined; }
    const saved = await act(api.songs.save({ ...s, favorite: isNew ? s.favorite : source.favorite }), `Saved "${s.title.trim()}".`);
    // Replaces the "new" id without leaving the editor.
    if (saved && isNew) useNav.setState((n) => (n.ids.songs === 'new' ? { ids: { ...n.ids, songs: saved.id } } : n));
    return saved;
  });
  const [pasting, setPasting] = useState(false);
  const [arrangementId, setArrangement] = useState<string | null>(null);
  const { width, handle } = useResizable('song-preview', 310, 270, 460, 'left');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const setSections = (change: (s: SongSection[]) => SongSection[]) => set((d) => ({ ...d, sections: change(d.sections) }));
  const removeSection = (id: string) => set((d) => ({ ...d, sections: d.sections.filter((s) => s.id !== id), arrangements: d.arrangements.map((a) => ({ ...a, sectionIds: a.sectionIds.filter((x) => x !== id) })) }));
  const hasLyrics = song.sections.some((s) => s.text.trim());
  const remove = async () => {
    if (!(await confirm({ title: `Delete "${source.title}"?`, body: 'The lyrics and arrangements will be deleted. Presentations already made from this song are kept. Services that use it will show a missing item.', confirm: 'Delete song', danger: true }))) return;
    reset();
    if (await attempt(api.songs.remove(source.id), `Deleted "${source.title}".`)) useNav.setState((n) => ({ ids: { ...n.ids, songs: undefined } }));
  };
  const duplicate = async () => {
    if (!(await save())) return;
    const ids = new Map(song.sections.map((s) => [s.id, uid()]));
    const copy = await act(api.songs.save({ ...song, id: uid(), title: `${song.title} (copy)`, favorite: false, sections: song.sections.map((s) => ({ ...s, id: ids.get(s.id)! })), arrangements: song.arrangements.map((a) => ({ ...a, id: uid(), sectionIds: a.sectionIds.map((x) => ids.get(x) ?? x) })) }));
    if (copy) useNav.setState((n) => ({ ids: { ...n.ids, songs: copy.id } }));
  };
  const text = (k: 'author' | 'key' | 'copyright' | 'ccli', label: string, max: number, className?: string) => <Field label={label} className={className}>{(id) => <Input id={id} value={song[k]} maxLength={max} onChange={(e) => patch({ [k]: e.target.value })} />}</Field>;
  return (
    <>
      <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-4">
        <Input aria-label="Song title" placeholder="Song title" autoFocus={isNew} value={song.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} className="-ml-2 h-8 flex-1 border-transparent bg-transparent text-lg font-semibold" data-testid="song-title" />
        {!isNew && <IconButton icon={Star} label={source.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={source.favorite} onClick={() => void attempt(api.songs.setFavorite(source.id, !source.favorite))} />}
        {!isNew && <Dropdown align="end" trigger={<IconButtonTrigger name={source.title} />} entries={[{ label: 'Duplicate', onSelect: () => void duplicate() }, { label: 'Export…', onSelect: () => void save().then((ok) => ok && exported(api.songs.export([source.id]))) }, null, { label: 'Delete song…', danger: true, onSelect: () => void remove() }]} />}
        {dirty && !isNew && <Button variant="ghost" onClick={reset}>Discard</Button>}
        <Button disabled={!dirty || saving} onClick={() => void save()} data-testid="song-save">{saving ? 'Saving…' : dirty || isNew ? 'Save' : 'Saved'}</Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-4 pb-8 pt-3">
          <div className="grid grid-cols-6 gap-2.5 border-b border-line pb-4">
            {text('author', 'Author', 300, 'col-span-3')}
            <Field label="Category" className="col-span-3">{(id) => <><Input id={id} list="song-categories" value={song.category} maxLength={80} onChange={(e) => patch({ category: e.target.value })} /><datalist id="song-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist></>}</Field>
            {text('copyright', 'Copyright', 500, 'col-span-3')}{text('ccli', 'CCLI', 40)}{text('key', 'Key', 12)}
            <Field label="Tempo">{(id) => <NumberInput id={id} value={song.tempo} min={20} max={300} placeholder="bpm" onChange={(tempo) => patch({ tempo })} />}</Field>
          </div>
          <Heading className="mt-4" action={<><Button variant="ghost" onClick={() => setPasting(true)} data-testid="song-paste"><ClipboardPaste size={15} aria-hidden />Paste lyrics</Button><Dropdown align="end" trigger={<Button data-testid="section-add"><Plus size={15} aria-hidden />Section</Button>} entries={sectionKinds.map((kind) => ({ label: titles.section[kind], onSelect: () => setSections((s) => [...s, { id: uid(), kind, label: nextLabel(kind, s), text: '' }]) }))} /></>}>Lyrics</Heading>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over && active.id !== over.id) setSections((x) => arrayMove(x, x.findIndex((i) => i.id === active.id), x.findIndex((i) => i.id === over.id))); }}>
            <SortableContext items={song.sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <ol>{song.sections.map((s) => <SectionCard key={s.id} section={s} onChange={(p) => setSections((all) => all.map((x) => (x.id === s.id ? { ...x, ...p } : x)))} onDuplicate={() => setSections((all) => all.flatMap((x) => (x.id === s.id ? [x, { ...x, id: uid(), label: nextLabel(x.kind, all) }] : [x])))} onDelete={() => removeSection(s.id)} />)}</ol>
            </SortableContext>
          </DndContext>
          {!song.sections.length && <p className="py-6 text-center text-muted">No lyrics yet. Paste them, or add a section.</p>}
          <ArrangementEditor song={song} selected={arrangementId} onSelect={setArrangement} onChange={(arrangements) => patch({ arrangements })} />
        </div>
        {handle}
        <SongPreview song={song} width={width} arrangementId={arrangementId} onArrangement={setArrangement} onTheme={(themeId) => patch({ themeId })} save={save} />
      </div>
      {pasting && <PasteLyrics hasLyrics={hasLyrics} onClose={() => setPasting(false)} onUse={(sections, replace) => { set((d) => (replace || !hasLyrics ? { ...d, sections, arrangements: d.arrangements.map((a) => ({ ...a, sectionIds: [] })) } : { ...d, sections: [...d.sections, ...sections] })); setPasting(false); toast.success(`${plural(sections.length, 'section')} added.`); }} />}
    </>
  );
}
