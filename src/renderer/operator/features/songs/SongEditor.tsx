import { t } from '@shared/i18n';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { ClipboardPaste, Plus, Star } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { sectionKinds, uid, type Song, type SongSection } from '@shared/model';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, NumberInput } from '@/components/ui/input';
import { Dropdown } from '@/components/ui/menu';
import { Heading, useResizable } from '@/components/ui/misc';
import { Checkbox } from '@/components/ui/toggle';
import { act, api, attempt } from '@/lib/api';
import { dragSpeech } from '@/lib/dnd';
import { useDraft } from '@/lib/draft';
import { titles } from '@/lib/format';
import { once } from '@/lib/once';
import { exported } from '@/lib/importing';
import { confirm } from '@/stores/dialogs';
import { useNav } from '@/stores/nav';
import { IconButtonTrigger } from '../presentations/PresentationsPage';
import { ArrangementEditor } from './ArrangementEditor';
import { PasteLyrics } from './PasteLyrics';
import { nextLabel, SectionCard } from './SectionCard';
import { SongPreview } from './SongPreview';

export function SongEditor({ source, isNew, categories }: { source: Song; isNew: boolean; categories: string[] }) {
  const { draft: song, dirty, saving, save, patch, set, reset } = useDraft(source, (s) => s.title.trim() || source.title || t('the new song'), async (s) => {
    if (!s.title.trim()) { toast.error(t('Give the song a title before saving.')); return undefined; }
    if (s.sections.some((x) => !x.label.trim())) { toast.error(t('Every section needs a name.')); return undefined; }
    const saved = await act(api.songs.save({ ...s, favorite: isNew ? s.favorite : source.favorite }));
    // Replaces the "new" id without leaving the editor.
    if (saved && isNew) useNav.setState((n) => (n.ids.songs === 'new' ? { ids: { ...n.ids, songs: saved.id } } : n));
    return saved;
  });
  const [pasting, setPasting] = useState(false);
  const [asked, setAsked] = useState(false);
  // A song with a translation always shows it; the switch is only remembered while it is still empty.
  const two = asked || song.sections.some((s) => s.translation.trim());
  const [arrangementId, setArrangement] = useState<string | null>(null);
  const { width, handle } = useResizable('song-preview', 310, 270, 460, 'left');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const setSections = (change: (s: SongSection[]) => SongSection[]) => set((d) => ({ ...d, sections: change(d.sections) }));
  const removeSection = (id: string) => set((d) => ({ ...d, sections: d.sections.filter((s) => s.id !== id), arrangements: d.arrangements.map((a) => ({ ...a, sectionIds: a.sectionIds.filter((x) => x !== id) })) }));
  const toggleSecond = async (on: boolean) => {
    if (!on && song.sections.some((s) => s.translation.trim()) && !(await confirm({ title: t('Remove the second language from this song?'), body: t('Its text is deleted from every section. To keep it but not show it, use "Show second language" in the slide options.'), confirm: t('Remove second language'), danger: true }))) return;
    if (!on) setSections((all) => all.map((s) => ({ ...s, translation: '' })));
    setAsked(on);
  };
  const remove = async () => {
    if (!(await confirm({ title: t('Delete "{title}"?', { title: source.title }), body: t('The lyrics and arrangements will be deleted. Presentations already made from this song are kept. Services that use it will show a missing item.'), confirm: t('Delete song'), danger: true }))) return;
    reset();
    if (await attempt(api.songs.remove(source.id), t('Deleted "{title}".', { title: source.title }))) useNav.setState((n) => ({ ids: { ...n.ids, songs: undefined } }));
  };
  const duplicate = () => once('song-copy', async () => {
    if (!(await save())) return;
    const ids = new Map(song.sections.map((s) => [s.id, uid()]));
    const copy = await act(api.songs.save({ ...song, id: uid(), title: t('{title} (copy)', { title: song.title }), favorite: false, sections: song.sections.map((s) => ({ ...s, id: ids.get(s.id)! })), arrangements: song.arrangements.map((a) => ({ ...a, id: uid(), sectionIds: a.sectionIds.map((x) => ids.get(x) ?? x) })) }));
    if (copy) useNav.setState((n) => ({ ids: { ...n.ids, songs: copy.id } }));
  });
  const text = (k: 'author' | 'key' | 'copyright' | 'ccli', label: string, max: number, className?: string) => <Field label={label} className={className}>{(id) => <Input id={id} value={song[k]} maxLength={max} onChange={(e) => patch({ [k]: e.target.value })} />}</Field>;
  return (
    <>
      <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-4">
        <Input aria-label={t('Song title')} placeholder={t('Song title')} autoFocus={isNew} value={song.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} title={song.title} className="-ml-2 h-8 flex-1 truncate border-transparent bg-transparent text-lg font-semibold" data-testid="song-title" />
        {!isNew && <IconButton icon={Star} label={source.favorite ? t('Remove from favourites') : t('Add to favourites')} aria-pressed={source.favorite} onClick={() => void attempt(api.songs.setFavorite(source.id, !source.favorite))} />}
        {!isNew && <Dropdown align="end" trigger={<IconButtonTrigger name={source.title} />} entries={[{ label: t('Duplicate'), onSelect: () => void duplicate() }, { label: t('Export…'), onSelect: () => void save().then((ok) => ok && exported(api.songs.export([source.id]))) }, null, { label: t('Delete song…'), danger: true, onSelect: () => void remove() }]} />}
        {dirty && !isNew && <Button variant="ghost" onClick={reset}>{t('Discard')}</Button>}
        <Button disabled={!dirty || saving} onClick={() => void save()} data-testid="song-save">{saving ? t('Saving…') : dirty || isNew ? t('Save') : t('Saved')}</Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-4 pb-8 pt-3">
          <div className="grid grid-cols-6 gap-2.5 border-b border-line pb-4">
            {text('author', t('Author'), 300, 'col-span-3')}
            <Field label={t('Category')} className="col-span-3">{(id) => <><Input id={id} list="song-categories" value={song.category} maxLength={80} onChange={(e) => patch({ category: e.target.value })} /><datalist id="song-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist></>}</Field>
            {text('copyright', t('Copyright'), 500, 'col-span-3')}{text('ccli', 'CCLI', 40)}{text('key', t('Key'), 12)}
            <Field label={t('Tempo')}>{(id) => <NumberInput id={id} value={song.tempo} min={20} max={300} placeholder={t('bpm')} onChange={(tempo) => patch({ tempo })} />}</Field>
          </div>
          <Heading className="mt-4 flex-wrap" action={<><Checkbox className="mr-1" label={t('Second language')} checked={two} onChange={(on) => void toggleSecond(on)} testId="song-second" /><Button variant="ghost" onClick={() => setPasting(true)} data-testid="song-paste"><ClipboardPaste size={15} aria-hidden />{t('Paste lyrics')}</Button><Dropdown align="end" trigger={<Button data-testid="section-add"><Plus size={15} aria-hidden />{t('Section')}</Button>} entries={sectionKinds.map((kind) => ({ label: titles.section[kind], onSelect: () => setSections((s) => [...s, { id: uid(), kind, label: nextLabel(kind, s), text: '', translation: '' }]) }))} /></>}>{t('Lyrics')}</Heading>
          <DndContext accessibility={dragSpeech(song.sections.map((s) => s.id))} sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over && active.id !== over.id) setSections((x) => arrayMove(x, x.findIndex((i) => i.id === active.id), x.findIndex((i) => i.id === over.id))); }}>
            <SortableContext items={song.sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <ol>{song.sections.map((s) => <SectionCard key={s.id} section={s} two={two} onChange={(p) => setSections((all) => all.map((x) => (x.id === s.id ? { ...x, ...p } : x)))} onDuplicate={() => setSections((all) => all.flatMap((x) => (x.id === s.id ? [x, { ...x, id: uid(), label: nextLabel(x.kind, all) }] : [x])))} onDelete={() => removeSection(s.id)} />)}</ol>
            </SortableContext>
          </DndContext>
          {!song.sections.length && <p className="py-6 text-center text-muted">{t('No lyrics yet. Paste them, or add a section.')}</p>}
          <ArrangementEditor song={song} selected={arrangementId} onSelect={setArrangement} onChange={(arrangements) => patch({ arrangements })} />
        </div>
        {handle}
        <SongPreview song={song} width={width} arrangementId={arrangementId} onArrangement={setArrangement} onTheme={(themeId) => patch({ themeId })} save={save} />
      </div>
      {pasting && <PasteLyrics sections={song.sections} onClose={() => setPasting(false)}
        onTranslation={(texts) => { setSections((all) => all.map((s, i) => (texts[i] === undefined ? s : { ...s, translation: texts[i] }))); setPasting(false); }}
        onUse={(sections, replace) => { set((d) => (replace || !d.sections.some((s) => s.text.trim()) ? { ...d, sections, arrangements: d.arrangements.map((a) => ({ ...a, sectionIds: [] })) } : { ...d, sections: [...d.sections, ...sections] })); setPasting(false); }} />}
    </>
  );
}
