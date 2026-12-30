import { t } from '@shared/i18n';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, StickyNote, Timer } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import type { LiveGroup, Playlist } from '@shared/live';
import type { Slide } from '@shared/model';
import { LazySlide } from '@/components/slides';
import { ContextMenu, type MenuEntry } from '@/components/ui/menu';
import { labelKind, shownLabel, shownName, slideNumber } from '@/lib/format';
import { cn } from '@/lib/cn';
import { hintOf } from '@/lib/commands';
import { doubleClicked } from '@/lib/overlays';
import { dragSpeech, sortableRole } from '@/lib/dnd';
import { useData } from '@/stores/data';
import { useLive } from '@/stores/live';
import * as W from '@/stores/workspace';
import { useWorkspace } from '@/stores/workspace';
import { isCovered } from './PreviewStack';

export function sectionTone(label: string): string {
  const kind = labelKind(label);
  return kind === 'verse' ? 'text-verse' : kind === 'chorus' || kind === 'pre-chorus' ? 'text-chorus' : kind === 'bridge' ? 'text-bridge' : 'text-muted';
}

interface ThumbProps { slide: Slide; index: number; width: number; height: number; live: boolean; covered: boolean; armed: boolean; next: boolean; selected: boolean; song: boolean; editable: boolean; rail: boolean }

const click = (e: MouseEvent, index: number) => {
  if (e.shiftKey) return W.select(index, 'range');
  if (e.ctrlKey || e.metaKey) return W.select(index, 'toggle');
  const live = useLive.getState().state;
  const send = useData.getState().settings.clickToLive && live?.live && useWorkspace.getState().mode === 'grid' && W.liveIndexIn(W.currentPlaylist(), live) >= 0;
  W.select(index);
  if (send) void W.sendSelected(index);
};

function menuFor(index: number, editable: boolean): MenuEntry[] {
  const send: MenuEntry = { label: t('Send to screen'), onSelect: () => void W.sendSelected(index) };
  if (!editable) return [send, { label: t('Copy slide'), onSelect: W.copy }];
  return [send, null, { label: t('Edit slide'), onSelect: () => useWorkspace.setState({ mode: 'edit' }) }, { label: t('Duplicate'), hint: hintOf('duplicate'), onSelect: W.duplicate }, { label: t('Copy'), hint: hintOf('copy'), onSelect: W.copy }, { label: t('Cut'), hint: hintOf('cut'), onSelect: W.cut },
    { label: t('Paste after'), hint: hintOf('paste'), disabled: !useWorkspace.getState().clipboard, onSelect: W.paste }, null, { label: t('Delete'), hint: hintOf('remove'), danger: true, onSelect: W.deleteSlides }];
}

const Thumb = memo(function Thumb({ slide, index, width, height, live, covered, armed, next, selected, song, editable, rail }: ThumbProps) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: slide.id, disabled: !editable, attributes: sortableRole() });
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (armed) ref.current?.scrollIntoView({ block: 'nearest' }); }, [armed]);
  const dark = useLive((s) => s.dark);
  // This is memoised, so it has to follow the language itself.
  useData((s) => s.settings.language);
  const badge = live ? (dark ? t('Not showing') : covered ? t('On air, covered') : t('On air')) : armed ? (next ? t('Next') : t('Selected')) : null;
  return (
    <ContextMenu entries={() => menuFor(index, editable)} onOpen={() => { if (!useWorkspace.getState().selection.includes(slide.id)) W.select(index); }}>
      <div ref={(n) => { setNodeRef(n); ref.current = n; }} role="option" aria-selected={selected || armed} aria-current={live ? 'true' : undefined} aria-label={[slideNumber(index), shownLabel(slide.label), badge].filter(Boolean).join(', ')}
        tabIndex={armed ? 0 : -1} data-testid="slide-thumb" data-index={index} data-live={live} data-selected={armed} data-slide-id={slide.id}
        onPointerDown={(e) => { if (e.target !== e.currentTarget.querySelector('[data-grip]')) listeners?.onPointerDown?.(e); }} onClick={(e) => click(e, index)} onDoubleClick={(e) => { if (!doubleClicked(e.currentTarget)) return; W.select(index); if (rail) return; void W.sendSelected(index); }}
        style={{ transform: CSS.Translate.toString(transform), transition }} className={cn('group relative scroll-my-4 rounded-sm outline-offset-2', isDragging && 'z-10 opacity-70')}>
        <div className={cn('relative overflow-hidden rounded-sm border-2 border-transparent', selected && 'border-ink', armed && 'border-next', live && (dark ? 'border-warn' : 'border-live'))}>
          <LazySlide slide={slide} width={width} height={height} hints={editable} />
        </div>
        <div className="mt-1 flex h-5 items-center gap-1.5 text-xs">
          <span className="min-w-4 tabular-nums text-muted">{index + 1}</span>
          <span className={cn('min-w-0 flex-1 truncate', song && sectionTone(slide.label))}>{song ? shownLabel(slide.label) : shownName(slide.label)}</span>
          {slide.notes && <StickyNote size={12} className="shrink-0 text-muted" aria-label={t('Has notes')} />}
          {slide.autoAdvanceSec !== null && <span className="flex shrink-0 items-center gap-0.5 tabular-nums text-muted"><Timer size={12} aria-label={t('Moves on automatically')} />{t('{n} s', { n: slide.autoAdvanceSec })}</span>}
          {badge && !(rail && !live) && <span className={cn('shrink-0 rounded-[3px] px-1 font-medium', live ? (dark ? 'bg-warn text-black' : 'bg-live text-black') : 'bg-next text-black')}>{badge}</span>}
        </div>
        {editable && <button type="button" data-grip ref={setActivatorNodeRef} {...attributes} tabIndex={armed ? 0 : -1} onKeyDown={(e) => listeners?.onKeyDown?.(e)} onPointerDown={(e) => listeners?.onPointerDown?.(e)} aria-label={t('Move slide {n}', { n: index + 1 })} className="absolute right-1 top-1 grid h-7 w-5 place-items-center rounded-[3px] bg-booth/85 text-ink opacity-0 focus-visible:opacity-100 group-hover:opacity-100"><GripVertical size={14} aria-hidden /></button>}
      </div>
    </ContextMenu>
  );
});

export function SlideGrid({ playlist, editable, rail = false, header }: { playlist: Playlist; editable: boolean; rail?: boolean; header?: (g: LiveGroup, onAir: boolean) => React.ReactNode }) {
  const { cursor, selection } = useWorkspace();
  const size = useWorkspace((s) => s.thumb);
  const state = useLive((s) => s.state);
  const liveIndex = W.liveIndexIn(playlist, state);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const ids = useMemo(() => playlist.slides.map((s) => s.id), [playlist.slides]);
  const picked = useMemo(() => new Set(selection), [selection]);
  const end = ({ active, over }: DragEndEvent) => { if (over && active.id !== over.id) W.moveSlides(String(active.id), String(over.id)); };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.ctrlKey || e.altKey || !(e.target as Element).closest('[role=option]') || (e.target as Element).closest('button')) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=option]')];
    const top = all[cursor]?.getBoundingClientRect();
    if (!top) return;
    let to = -1;
    if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = all.length - 1;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      let best = Infinity;
      all.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const dy = (r.top - top.top) * dir;
        if (dy <= 4) return;
        const score = dy * 1000 + Math.abs(r.left - top.left);
        if (score < best) { best = score; to = i; }
      });
    } else return;
    e.preventDefault();
    if (to >= 0) { W.select(to); all[to]?.focus({ preventScroll: true }); }
  };
  const thumb = (slide: Slide, index: number, song: boolean) => (
    <Thumb key={slide.id} slide={slide} index={index} width={playlist.width} height={playlist.height} live={index === liveIndex} covered={isCovered(state)} armed={index === cursor} next={liveIndex >= 0 && index === liveIndex + 1} selected={selection.length > 1 && picked.has(slide.id)} song={song} editable={editable} rail={rail} />
  );
  return (
    <DndContext accessibility={dragSpeech(ids)} sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
      <SortableContext items={ids} strategy={rail ? verticalListSortingStrategy : rectSortingStrategy} disabled={!editable}>
        <div role="listbox" aria-label={t('Slides')} aria-multiselectable={editable} onKeyDown={keys} data-testid="slide-grid" className={cn('min-h-0 flex-1 overflow-y-auto', 'overflow-x-hidden', rail ? 'p-3' : 'px-5', !rail && !header && 'py-4')}>
          {playlist.groups.map((g) => (
            <div key={g.id} role="group" aria-label={shownName(g.title)} id={`group-${g.id}`} className={cn(header ? 'grid grid-cols-[168px_minmax(0,1fr)] gap-x-5 border-b border-line py-4 last:border-b-0 min-[1500px]:grid-cols-[220px_minmax(0,1fr)]' : 'not-last:mb-6')}>
              {header?.(g, liveIndex >= g.start && liveIndex < g.start + g.count)}
              <div className="grid gap-x-4 gap-y-3" style={{ gridTemplateColumns: rail ? 'minmax(0, 1fr)' : `repeat(auto-fill, minmax(min(100%, ${size}px), 1fr))` }}>
                {playlist.slides.slice(g.start, g.start + g.count).map((s, i) => thumb(s, g.start + i, g.kind === 'song' || playlist.source.type === 'song'))}
              </div>
            </div>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
