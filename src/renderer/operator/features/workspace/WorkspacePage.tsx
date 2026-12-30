import { t, tn } from '@shared/i18n';
import { Church, Clapperboard, Copy, ClipboardPaste, CopyPlus, CornerUpLeft, Grid2x2, Image, LayoutTemplate, Pencil, Plus, Redo2, Shapes, SquarePen, Trash2, Type, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { LiveGroup, Playlist } from '@shared/live';
import type { ServiceItem } from '@shared/model';
import { Canvas } from '@/components/Canvas';
import { ShrinkWatch } from '@/components/shrink';
import { Button, IconButton, keepFocus } from '@/components/ui/button';
import { CommitInput, Range, Select } from '@/components/ui/input';
import { Dropdown } from '@/components/ui/menu';
import { Empty, useResizable, Warning } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/toggle';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { reachedByKeyboard } from '@/lib/focus';
import { commands, hintOf, type CommandId } from '@/lib/commands';
import { clock, shownLabel, shownName, titles } from '@/lib/format';
import { useQuery } from '@/lib/query';
import { openDialog } from '@/stores/dialogs';
import { presentationDoc, type DocStore } from '@/stores/documents';
import { useLive } from '@/stores/live';
import { go } from '@/stores/nav';
import * as W from '@/stores/workspace';
import { useWorkspace } from '@/stores/workspace';
import { useServiceRefs } from '../services/refs';
import { ElementInspector, SlideInspector } from './Inspector';
import { onAirTitle, PreviewStack, upcomingTitle, useUpcoming } from './PreviewStack';
import { SlideGrid } from './SlideGrid';

export function SaveState<T>({ store }: { store: DocStore<T> }) {
  const status = store.use((s) => s.status);
  const error = store.use((s) => s.error);
  if (status === 'error') return <button type="button" onClick={() => void store.flush()} title={error ?? ''} className="text-warn underline underline-offset-2" data-testid="save-state">{t('Not saved. Try again')}</button>;
  return <span role="status" className="min-w-16 shrink-0 whitespace-nowrap text-muted" data-testid="save-state">{{ saved: t('Saved'), unsaved: t('Saving…'), saving: t('Saving…') }[status]}</span>;
}

export function CommandButton({ id, icon, testId }: { id: CommandId; icon: typeof Plus; testId?: string }) {
  const c: { label: () => string; enabled?: () => boolean; run: () => void } = commands[id];
  return <IconButton repeat icon={icon} label={c.label()} hint={hintOf(id)} disabled={c.enabled?.() === false} onClick={c.run} data-testid={testId ?? `tool-${id}`} {...keepFocus} />;
}
const Divider = () => <span className="mx-1 h-5 w-px shrink-0 bg-line" />;

function useTall(): boolean {
  const [tall, setTall] = useState(() => window.innerHeight >= 900);
  useEffect(() => { const f = () => setTall(window.innerHeight >= 900); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return tall;
}

function DocToolbar() {
  const doc = presentationDoc.use((s) => s.doc);
  const mode = useWorkspace((s) => s.mode);
  // Subscribed so the enabled state of the buttons stays current.
  presentationDoc.use((s) => s.past.length + s.future.length);
  useWorkspace((s) => s.clipboard);
  useWorkspace((s) => s.elements);
  if (!doc) return null;
  return (
    <div role="toolbar" aria-label={t('Slide tools')} className="flex min-h-11 flex-wrap items-center gap-1 border-b border-line bg-panel px-3 py-1.5">
      <Segmented label={t('View')} value={mode} onChange={(m) => (m === 'grid' ? commands.viewGrid.run() : commands.viewEdit.run())} options={[{ value: 'grid', label: t('Slide grid'), icon: <Grid2x2 size={15} />, testId: 'mode-grid' }, { value: 'edit', label: t('Edit slide'), icon: <Pencil size={15} />, testId: 'mode-edit' }]} />
      <Divider />
      <Button repeat variant="ghost" onClick={() => W.addSlide()} data-testid="slide-add"><Plus size={16} aria-hidden />{t('Slide')}</Button>
      <Dropdown trigger={<Button variant="ghost" className="-ml-1 px-1" aria-label={t('New slide layout')}>▾</Button>} entries={W.layouts().map(([l, label]) => ({ label, onSelect: () => W.addSlide(l) }))} />
      <CommandButton id="duplicate" icon={CopyPlus} testId="slide-duplicate" /><CommandButton id="remove" icon={Trash2} testId="slide-delete" />
      <Divider />
      <CommandButton id="copy" icon={Copy} /><CommandButton id="paste" icon={ClipboardPaste} />
      <Divider />
      <CommandButton id="undo" icon={Undo2} /><CommandButton id="redo" icon={Redo2} />
      <Divider />
      {mode === 'edit' && (
        <>
          <CommandButton id="insertText" icon={Type} testId="insert-text" /><CommandButton id="insertImage" icon={Image} testId="insert-image" /><CommandButton id="insertVideo" icon={Clapperboard} />
          <Dropdown trigger={<Button variant="ghost" size="icon" aria-label={t('Insert shape')} data-testid="insert-shape"><Shapes size={16} /></Button>} entries={[{ label: t('Rectangle'), onSelect: () => W.insertShape('rect') }, { label: t('Ellipse'), onSelect: () => W.insertShape('ellipse') }, { label: t('Line'), onSelect: () => W.insertShape('line') }]} />
          <CommandButton id="insertLogo" icon={Church} /><Divider />
        </>
      )}
      <Dropdown trigger={<Button variant="ghost" data-testid="slide-theme"><LayoutTemplate size={16} aria-hidden />{t('Theme')}</Button>} entries={[{ label: t('Apply to all slides…'), onSelect: commands.themeAll.run }, { label: t('Apply to selected slides…'), disabled: !doc.slides.length, onSelect: commands.themeSelected.run }]} />
      {mode === 'grid' && <ThumbSize />}
    </div>
  );
}
const ThumbSize = () => { const size = useWorkspace((s) => s.thumb); return <span className="ml-auto flex items-center gap-2 text-muted" title={t('Thumbnail size')}><Image size={12} aria-hidden /><Range aria-label={t('Thumbnail size')} className="w-24" min={140} max={380} step={20} value={size} onChange={W.setThumb} /><Image size={17} aria-hidden /></span>; };

/** Time on air for the current item, against its plan. */
function Elapsed({ planned }: { planned: number }) {
  const at = useLive((s) => s.since?.at);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const x1 = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(x1); }, []);
  if (at === undefined) return null;
  const sec = Math.max(0, (now - at) / 1000);
  const over = planned > 0 && sec > planned;
  return <span className={cn('tabular-nums', over && 'text-warn')}>{planned > 0 ? t('{time} of {planned}', { time: clock(sec), planned: clock(planned) }) : clock(sec)}{over && `, ${t('over time')}`}</span>;
}

function GroupHeader({ group: g, item, onAir, number, missing }: { group: LiveGroup; item?: ServiceItem; onAir: boolean; number: number; missing: boolean }) {
  const edit = missing ? null : item?.type === 'song' ? () => void go('songs', item.songId) : item?.type === 'presentation' ? () => void W.openPresentation(item.presentationId) : null;
  return (
    <header className="sticky top-4 self-start">
      <h2 className="flex gap-2 text-md font-semibold"><span className="shrink-0 font-normal tabular-nums text-muted">{number}</span><span className="line-clamp-3 min-w-0 break-words">{shownName(g.title)}</span></h2>
      <p className="mt-0.5 text-muted">{g.kind === 'segment' ? (g.segment && titles.segment[g.segment] !== shownName(g.title) ? titles.segment[g.segment] : t('Moment')) : titles.item[g.kind]}{g.count > 1 && `, ${tn(g.count, '{n} slide', '{n} slides')}`}</p>
      <p className="tabular-nums text-muted">{onAir ? <span className="text-ink"><Elapsed planned={item?.durationSec ?? 0} /></span> : !!item?.durationSec && clock(item.durationSec)}</p>
      {missing && <p className="mt-1 text-warn">{t('Deleted. A blank slide is shown.')}</p>}
      {g.notes && <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-line border-l-2 border-muted pl-2">{g.notes}</p>}
      {edit && <Button variant="ghost" className="-ml-2.5 mt-1" onClick={edit}><SquarePen size={14} aria-hidden />{item?.type === 'song' ? t('Edit song') : t('Edit slides')}</Button>}
    </header>
  );
}

function RunView({ playlist }: { playlist: Playlist }) {
  const { type, id } = playlist.source;
  const service = useQuery(`${type}:${id}`, ['services'], () => (type === 'service' ? api.services.get(id) : Promise.resolve(null)));
  const items = new Map((service.data?.items ?? []).map((i) => [i.id, i]));
  const { nameOf } = useServiceRefs();
  const missing = (gid: string) => { const i = items.get(gid); return !!i && nameOf(i) === null; };
  const cursor = useWorkspace((s) => s.cursor);
  const current = playlist.groups.find((g) => cursor >= g.start && cursor < g.start + g.count);
  const many = playlist.groups.length > 1;
  const jump = (gid: string, list: HTMLElement) => { const g = playlist.groups.find((x) => x.id === gid); if (g) { W.select(g.start); requestAnimationFrame(() => document.getElementById(`group-${gid}`)?.scrollIntoView({ block: 'start' })); } if (!reachedByKeyboard(list)) requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid=slide-thumb][data-selected=true]')?.focus({ preventScroll: true })); };
  const source = type === 'song' ? { label: t('Edit song'), run: () => go('songs', id) } : type === 'service' ? { label: t('Edit service'), run: () => go('services', id) } : null;
  return (
    <>
      <div role="toolbar" aria-label={t('Slide tools')} className="flex min-h-11 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
        {many && <Select aria-label={t('Jump to')} wrapClass="w-64" value={current?.id ?? ''} onChange={(v, list) => jump(v, list)} data-testid="quick-jump" options={playlist.groups.map((g, i) => [g.id, `${i + 1}. ${shownName(g.title)}`] as const)} />}
        {source && <Button variant="ghost" onClick={() => void source.run()}><SquarePen size={15} aria-hidden />{source.label}</Button>}
        <ThumbSize />
      </div>
      {playlist.warnings.length > 0 && <Warning className="mx-5 my-3 shrink-0"><p className="font-medium">{t('Check before you go live')}</p>{playlist.warnings.map((w) => <p key={w} className="text-muted">{w}</p>)}</Warning>}
      <SlideGrid playlist={playlist} editable={false} header={many || playlist.groups[0]?.notes ? (g, onAir) => <GroupHeader group={g} number={playlist.groups.indexOf(g) + 1} onAir={onAir} item={items.get(g.id)} missing={missing(g.id)} /> : undefined} />
    </>
  );
}

const groupAt = (p: Playlist, i: number) => p.groups.find((g) => i >= g.start && i < g.start + g.count);

/** Notes and details for what is on air and for the slide in the preview above, each under the same name as its preview. */
function RunInfo() {
  const state = useLive((s) => s.state);
  const dark = useLive((s) => s.dark);
  const { kind, playlist, index, slide } = useUpcoming();
  const now = onAirTitle(state, dark);
  const block = (name: string, p: Playlist | null, i: number) => {
    const s = p?.slides[i];
    const g = p && groupAt(p, i);
    const following = g && p.groups[p.groups.indexOf(g) + 1];
    return (
      <section className="border-b border-line px-4 py-3 last:border-b-0" aria-label={name} data-testid={name === now ? 'info-live' : 'info-next'}>
        <h2 className="flex items-baseline gap-2 font-semibold">{name}{s && <span className="font-normal tabular-nums text-muted">{t('slide {n} of {total}', { n: i + 1, total: p.slides.length })}</span>}</h2>
        {s && g ? (
          <>
            <p className="mt-1">{shownName(g.title)}{s.label && s.label !== g.title && <span className="text-muted">, {shownLabel(s.label)}</span>}</p>
            {s.notes && <p className="mt-1.5 whitespace-pre-line border-l-2 border-muted pl-2">{s.notes}</p>}
            {g.notes && <p className="mt-1.5 whitespace-pre-line border-l-2 border-muted pl-2">{g.notes}</p>}
            {s.autoAdvanceSec !== null && <p className="mt-1 text-muted">{tn(s.autoAdvanceSec, 'Moves on after {n} second', 'Moves on after {n} seconds')}</p>}
            {name !== now && following && <p className="mt-1 text-muted">{t('Then: {title}', { title: shownName(following.title) })}</p>}
          </>
        ) : <p className="mt-1 text-muted">{t('This was the last slide.')}</p>}
      </section>
    );
  };
  return <>{state?.live && state.playlist && block(now, state.playlist, state.index)}{(slide ?? state?.live) && block(upcomingTitle(kind), playlist, index)}</>;
}

function EditView({ playlist }: { playlist: Playlist }) {
  const cursor = useWorkspace((s) => s.cursor);
  const elements = useWorkspace((s) => s.elements);
  const editing = useWorkspace((s) => s.editingText);
  const slide = playlist.slides[cursor];
  const one = useMemo(() => (slide ? [slide] : []), [slide]);
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-40 shrink-0 flex-col border-r border-line min-[1500px]:w-52"><SlideGrid playlist={playlist} editable rail /></div>
      <div className="min-w-0 flex-1">
        {slide ? <ShrinkWatch slides={one} className="h-full pb-2" adviceClass="mx-3"><Canvas key={slide.id} slide={slide} width={playlist.width} height={playlist.height} selected={elements} onSelect={(ids) => useWorkspace.setState({ elements: ids })} editing={editing} onEditing={(id) => useWorkspace.setState({ editingText: id })} onEdit={(ids, change, key) => W.editElements(slide.id, ids, change, key)} /></ShrinkWatch>
          : <Empty title={t('No slides yet')}><Button variant="primary" onClick={() => W.addSlide()}>{t('Add a slide')}</Button></Empty>}
      </div>
    </div>
  );
}

export function WorkspacePage() {
  const playlist = W.usePlaylist();
  const loaded = useWorkspace((s) => s.loaded);
  const mode = useWorkspace((s) => s.mode);
  const open = useWorkspace((s) => s.inspector);
  const elements = useWorkspace((s) => s.elements);
  const doc = presentationDoc.use((s) => s.doc);
  const tall = useTall();
  const place = W.useInterrupted();
  const { width, handle } = useResizable('inspector', 340, 300, 520, 'left');
  if (!playlist) {
    return <Empty title={t('No slides loaded')} body={t('Open a presentation, start a service, or present a song or Bible passage. Its slides appear here.')}><Button variant="primary" onClick={() => void go('services')}>{t('Choose a service')}</Button><Button onClick={() => openDialog({ type: 'open' })}>{t('Open…')}</Button></Empty>;
  }
  const isDoc = loaded === 'doc' && !!doc;
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 shrink-0 items-center gap-3 border-b border-line px-5">
          {isDoc
            ? <><h1 className="sr-only">{doc.name}</h1><CommitInput required aria-label={t('Presentation name')} value={doc.name} maxLength={200} onCommit={(name) => presentationDoc.edit((d) => ({ ...d, name }))} title={doc.name} className="-ml-2 h-8 flex-1 truncate border-transparent bg-transparent text-lg font-semibold" /><SaveState store={presentationDoc} /></>
            : <h1 className="truncate text-lg font-semibold" title={shownName(playlist.title)}>{shownName(playlist.title)}</h1>}
          <span className="ml-auto shrink-0 text-muted tabular-nums">{tn(playlist.slides.length, '{n} slide', '{n} slides')}</span>
          {place && <Button size="md" className="max-w-72" onClick={() => void W.backToService()} data-testid="workspace-back" title={t('Back to {name}, slide {n}', { name: shownName(place.name), n: W.placeIndex(place) + 1 })}><CornerUpLeft size={15} aria-hidden /><span className="truncate">{t('Back to {name}', { name: shownName(place.name) })}</span><span className="shrink-0 text-muted">{t('slide {n}', { n: W.placeIndex(place) + 1 })}</span></Button>}
        </header>
        {isDoc ? <DocToolbar /> : null}
        {!isDoc ? <RunView playlist={playlist} /> : mode === 'edit' ? <EditView playlist={playlist} />
          : playlist.slides.length ? <SlideGrid playlist={playlist} editable />
            : <Empty title={t('This presentation is empty')} body={t('Add the first slide, or insert pictures and video from the media library.')}><Button variant="primary" onClick={() => { W.addSlide(); commands.viewEdit.run(); }}>{t('Add a slide')}</Button><Button onClick={() => void go('media')}>{t('Media library')}</Button></Empty>}
      </div>
      {open && (
        <>
          {handle}
          <aside aria-label={t('Preview and inspector')} className="flex shrink-0 flex-col bg-panel" style={{ width }}>
            <PreviewStack stacked={tall && mode === 'grid'} />
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-line" data-testid="inspector">{isDoc ? (mode === 'edit' && elements.length ? <ElementInspector /> : <SlideInspector />) : <RunInfo />}</div>
          </aside>
        </>
      )}
    </div>
  );
}
