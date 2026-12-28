/** Direct manipulation of a slide's elements. Geometry is computed in stage pixels; only the overlay uses screen pixels. */
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { Box, Slide, SlideElement, TextElement } from '@shared/model';
import { SlideView } from '../../render/SlideView';
import { cn } from '@/lib/cn';
import { EmptyHints } from './slides';

const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const;
const SNAP = 7;
const MARGIN = 0.05;
type Edit = (ids: string[], change: (e: SlideElement) => SlideElement, key: string) => void;
interface Guides { x: number[]; y: number[] }

const nearest = (points: number[], targets: number[], tolerance: number) => {
  let best: { delta: number; at: number } | null = null;
  for (const p of points) for (const t of targets) if (Math.abs(t - p) <= tolerance && (!best || Math.abs(t - p) < Math.abs(best.delta))) best = { delta: t - p, at: t };
  return best;
};
const cursorFor = (hx: number, hy: number, rotation: number) => ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round((Math.atan2(hy, hx) * 180) / Math.PI + rotation) + 720 + 22) % 180) / 45 | 0];
export const elementName = (e: SlideElement): string => (e.type === 'text' ? `Text: ${e.text.split('\n')[0]?.slice(0, 40) || 'empty'}` : e.type === 'shape' ? { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line' }[e.shape] : e.role === 'logo' ? 'Logo' : e.type === 'image' ? 'Picture' : 'Video');

export function Canvas({ slide, width, height, selected, onSelect, onEdit, editing = null, onEditing, rotatable = true }: {
  slide: Slide; width: number; height: number; selected: string[]; onSelect: (ids: string[]) => void; onEdit: Edit;
  editing?: string | null; onEditing?: (id: string | null) => void; rotatable?: boolean;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [guides, setGuides] = useState<Guides>({ x: [], y: [] });
  useLayoutEffect(() => {
    const el = outer.current!;
    const measure = () => setScale(Math.max(0.05, Math.min((el.clientWidth - 48) / width, (el.clientHeight - 48) / height)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);

  const shown = useMemo(() => (editing ? { ...slide, elements: slide.elements.map((e) => (e.id === editing ? { ...e, opacity: 0 } : e)) } : slide), [slide, editing]);
  const targets = (skip: string[]): Guides => {
    const rest = slide.elements.filter((e) => !skip.includes(e.id) && !e.rotation);
    return {
      x: [width / 2, width * MARGIN, width * (1 - MARGIN), 0, width, ...rest.flatMap((e) => [e.x, e.x + e.width / 2, e.x + e.width])],
      y: [height / 2, height * MARGIN, height * (1 - MARGIN), 0, height, ...rest.flatMap((e) => [e.y, e.y + e.height / 2, e.y + e.height])],
    };
  };

  /** Follows the pointer until release. One drag is one undo step. */
  const track = (e: ReactPointerEvent, onMove: (dx: number, dy: number, ev: PointerEvent, key: string) => void) => {
    const start = { x: e.clientX, y: e.clientY };
    const key = `drag:${Date.now()}`;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      onMove(dx / scale, dy / scale, ev, key);
    };
    const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); setGuides({ x: [], y: [] }); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const startMove = (e: ReactPointerEvent, el: SlideElement) => {
    if (e.button !== 0 || editing === el.id) return;
    e.stopPropagation();
    stage.current?.focus({ preventScroll: true });
    const ids = e.shiftKey ? (selected.includes(el.id) ? selected.filter((x) => x !== el.id) : [...selected, el.id]) : selected.includes(el.id) ? selected : [el.id];
    onSelect(ids);
    if (!ids.includes(el.id)) return;
    const from = new Map(slide.elements.filter((x) => ids.includes(x.id)).map((x) => [x.id, { x: x.x, y: x.y }]));
    const goal = targets(ids);
    track(e, (rawX, rawY, ev, key) => {
      let dx = rawX;
      let dy = rawY;
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const sx = ev.altKey ? null : nearest([el.x + dx, el.x + dx + el.width / 2, el.x + dx + el.width], goal.x, SNAP / scale);
      const sy = ev.altKey ? null : nearest([el.y + dy, el.y + dy + el.height / 2, el.y + dy + el.height], goal.y, SNAP / scale);
      dx += sx?.delta ?? 0;
      dy += sy?.delta ?? 0;
      setGuides({ x: sx ? [sx.at] : [], y: sy ? [sy.at] : [] });
      onEdit(ids, (x) => { const o = from.get(x.id); return o ? { ...x, x: Math.round(o.x + dx), y: Math.round(o.y + dy) } : x; }, key);
    });
  };

  const startResize = (e: ReactPointerEvent, el: SlideElement, hx: number, hy: number) => {
    e.stopPropagation();
    e.preventDefault();
    const rad = (el.rotation * Math.PI) / 180;
    const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
    const goal = targets([el.id]);
    const keepsRatio = (el.type === 'image' || el.type === 'video') && hx !== 0 && hy !== 0;
    track(e, (wx, wy, ev, key) => {
      let dx = wx * cos + wy * sin;
      let dy = -wx * sin + wy * cos;
      const g: Guides = { x: [], y: [] };
      if (!el.rotation && !ev.altKey) {
        const sx = hx ? nearest([hx > 0 ? el.x + el.width + dx : el.x + dx], goal.x, SNAP / scale) : null;
        const sy = hy ? nearest([hy > 0 ? el.y + el.height + dy : el.y + dy], goal.y, SNAP / scale) : null;
        if (sx) { dx += sx.delta; g.x = [sx.at]; }
        if (sy) { dy += sy.delta; g.y = [sy.at]; }
      }
      let w = Math.max(20, el.width + hx * dx);
      let h = Math.max(20, el.height + hy * dy);
      if (keepsRatio !== ev.shiftKey && hx && hy) {
        const k = Math.max(w / el.width, h / el.height);
        w = el.width * k; h = el.height * k;
        g.x = []; g.y = [];
      }
      // Keep the opposite edge where it is, also when the element is rotated.
      const lx = (hx * (w - el.width)) / 2;
      const ly = (hy * (h - el.height)) / 2;
      const cx = el.x + el.width / 2 + lx * cos - ly * sin;
      const cy = el.y + el.height / 2 + lx * sin + ly * cos;
      setGuides(g);
      const box: Box = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), width: Math.round(w), height: Math.round(h) };
      onEdit([el.id], (x) => ({ ...x, ...box }), key);
    });
  };

  const startRotate = (e: ReactPointerEvent, el: SlideElement) => {
    e.stopPropagation();
    e.preventDefault();
    const rect = stage.current!.getBoundingClientRect();
    const cx = rect.left + (el.x + el.width / 2) * scale;
    const cy = rect.top + (el.y + el.height / 2) * scale;
    track(e, (_x, _y, ev, key) => {
      let deg = Math.round((Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90);
      const step = ev.shiftKey ? 15 : 0;
      if (step) deg = Math.round(deg / step) * step;
      else if (Math.abs(((deg + 540) % 90) - 45) > 42) deg = Math.round(deg / 90) * 90;
      onEdit([el.id], (x) => ({ ...x, rotation: ((deg + 540) % 360) - 180 }), key);
    });
  };

  const keys = (e: KeyboardEvent) => {
    if (editing) return;
    const nudge = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (nudge && selected.length && !e.ctrlKey) {
      e.preventDefault();
      const by = e.shiftKey ? 20 : 2;
      onEdit(selected, (x) => ({ ...x, x: x.x + nudge[0]! * by, y: x.y + nudge[1]! * by }), 'nudge');
    } else if (e.key === 'Escape' && selected.length) { e.preventDefault(); onSelect([]); }
    else if (e.key === 'Enter' && selected.length === 1 && slide.elements.find((x) => x.id === selected[0])?.type === 'text' && onEditing) { e.preventDefault(); onEditing(selected[0]!); }
    else if (e.key === 'Tab' && slide.elements.length && !e.ctrlKey) {
      const i = slide.elements.findIndex((x) => x.id === selected[0]);
      const next = slide.elements[i < 0 ? (e.shiftKey ? slide.elements.length - 1 : 0) : i + (e.shiftKey ? -1 : 1)];
      if (next) { e.preventDefault(); onSelect([next.id]); }
    }
  };

  const frame = (el: Box & { rotation: number }): CSSProperties => ({ position: 'absolute', left: el.x * scale, top: el.y * scale, width: el.width * scale, height: el.height * scale, transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined });
  const single = selected.length === 1 ? slide.elements.find((e) => e.id === selected[0]) : undefined;
  const editor = editing ? slide.elements.find((e): e is TextElement => e.id === editing && e.type === 'text') : undefined;
  return (
    <div ref={outer} className="grid h-full min-h-0 place-items-center overflow-hidden" onPointerDown={() => { onEditing?.(null); onSelect([]); }}>
      <div ref={stage} tabIndex={0} role="application" aria-label="Slide canvas. Tab chooses an object, arrow keys move it, Enter edits text." data-testid="canvas" onKeyDown={keys} className="relative outline-offset-4" style={{ width: width * scale, height: height * scale }}>
        <div className="checker absolute inset-0"><SlideView slide={shown} width={width} height={height} mode="preview" /><EmptyHints slide={slide} width={width} height={height} editing={editing} prompt /></div>
        {slide.elements.map((el) => (
          <div key={el.id} role="button" aria-label={elementName(el)} aria-pressed={selected.includes(el.id)} data-testid="canvas-element" data-element={el.id} style={frame(el)} onPointerDown={(e) => startMove(e, el)} onDoubleClick={() => { if (el.type === 'text') { onSelect([el.id]); onEditing?.(el.id); } }}
            className={cn('cursor-move outline-1 outline-transparent hover:outline-ink/60', selected.includes(el.id) && 'outline-2 outline-ink hover:outline-ink', editing === el.id && 'pointer-events-none')} />
        ))}
        {guides.x.map((x) => <div key={`x${x}`} className="pointer-events-none absolute inset-y-0 w-px bg-focus" style={{ left: x * scale }} />)}
        {guides.y.map((y) => <div key={`y${y}`} className="pointer-events-none absolute inset-x-0 h-px bg-focus" style={{ top: y * scale }} />)}
        {single && !editor && (
          <div style={frame(single)} className="pointer-events-none">
            {HANDLES.map(([hx, hy]) => <div key={`${hx}${hy}`} data-testid={`handle-${hx}-${hy}`} onPointerDown={(e) => startResize(e, single, hx, hy)} className="pointer-events-auto absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center" style={{ left: `${(hx + 1) * 50}%`, top: `${(hy + 1) * 50}%`, cursor: cursorFor(hx, hy, single.rotation) }}><span className="size-2.5 rounded-[2px] border border-booth bg-ink" /></div>)}
            {rotatable && <div title="Rotate" onPointerDown={(e) => startRotate(e, single)} className="pointer-events-auto absolute -top-7 left-1/2 grid size-5 -translate-x-1/2 cursor-grab place-items-center"><span className="size-3 rounded-full border-2 border-ink bg-booth" /></div>}
          </div>
        )}
        {editor && <InlineText key={editor.id} el={editor} scale={scale} onText={(text) => onEdit([editor.id], (x) => (x.type === 'text' ? { ...x, text } : x), 'text')} onDone={() => { onEditing?.(null); stage.current?.focus({ preventScroll: true }); }} />}
      </div>
    </div>
  );
}

/** Types straight onto the slide, with the element's own font and position. */
function InlineText({ el, scale, onText, onDone }: { el: TextElement; scale: number; onText: (t: string) => void; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(el.text);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.textContent = first.current;
    node.focus({ preventScroll: true });
    getSelection()?.selectAllChildren(node);
  }, []);
  const s = el.style;
  return (
    <div onPointerDown={(e) => e.stopPropagation()} className="absolute left-0 top-0 outline-2 outline-focus"
      style={{ width: el.width, height: el.height, transform: `translate(${el.x * scale}px, ${el.y * scale}px) scale(${scale}) rotate(${el.rotation}deg)`, transformOrigin: '0 0', outlineWidth: 2 / scale, display: 'flex', flexDirection: 'column', justifyContent: { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[s.vAlign], ...(el.rotation && { transformOrigin: 'center', left: (el.x + el.width / 2) * scale - el.width / 2, top: (el.y + el.height / 2) * scale - el.height / 2, transform: `rotate(${el.rotation}deg) scale(${scale})` }) }}>
      <div ref={ref} contentEditable="plaintext-only" role="textbox" aria-multiline aria-label="Slide text" spellCheck={false} data-testid="canvas-text" suppressContentEditableWarning
        onInput={(e) => onText(e.currentTarget.innerText.replace(/\n$/, ''))} onBlur={onDone} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); } }}
        style={{ outline: 'none', minHeight: '1em', fontFamily: `"${s.fontFamily}", "Noto Sans", sans-serif`, fontSize: s.fontSize, fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : 'normal', textDecoration: s.underline ? 'underline' : 'none', textTransform: s.uppercase ? 'uppercase' : 'none', color: s.color, textAlign: s.align, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing, whiteSpace: 'pre-wrap', overflowWrap: 'break-word', textShadow: s.shadow.enabled ? `${s.shadow.x}px ${s.shadow.y}px ${s.shadow.blur}px ${s.shadow.color}` : undefined, WebkitTextStroke: s.outline.enabled ? `${s.outline.width * 2}px ${s.outline.color}` : undefined, paintOrder: 'stroke fill' }} />
    </div>
  );
}
