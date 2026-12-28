import type { LucideIcon } from 'lucide-react';
import { LoaderCircle, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type UIEvent } from 'react';
import { cn } from '@/lib/cn';
import { Button } from './button';

export function Empty({ title, body, children, className }: { title: string; body?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex h-full min-h-40 flex-col items-center justify-center gap-1 px-6 py-8 text-center', className)}>
      <p className="text-md font-medium">{title}</p>
      {body && <p className="max-w-sm text-muted">{body}</p>}
      {children && <div className="mt-3 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <Empty title="This could not be loaded" body={message}><Button onClick={onRetry}>Try again</Button></Empty>;
}

/** Appears only if loading takes noticeably long, so quick loads do not flicker. */
export function Loading({ label = 'Loading' }: { label?: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setShow(true), 250); return () => clearTimeout(t); }, []);
  return <div role="status" className="flex h-full min-h-24 items-center justify-center gap-2 text-muted">{show && <><LoaderCircle size={16} className="animate-spin" aria-hidden />{label}</>}</div>;
}

export function Warning({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2 rounded-sm border border-warn/50 px-3 py-1.5 text-ink', className)}>
      <TriangleAlert size={15} className="shrink-0 text-warn" aria-hidden /><div className="min-w-0 flex-1">{children}</div>{action}
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return <header className="flex min-h-13 shrink-0 flex-wrap items-center gap-2 border-b border-line px-5 py-2"><div className="mr-auto flex min-w-0 items-baseline gap-3"><h1 className="truncate text-lg font-semibold">{title}</h1>{subtitle && <p className="truncate text-muted">{subtitle}</p>}</div>{children}</header>;
}

export function Heading({ children, action, icon: Icon, className }: { children: ReactNode; action?: ReactNode; icon?: LucideIcon; className?: string }) {
  return <div className={cn('flex min-h-7 items-center gap-2', className)}>{Icon && <Icon size={15} className="text-muted" aria-hidden />}<h2 className="mr-auto truncate font-semibold">{children}</h2>{action}</div>;
}

/** Fixed-height rows, so lists of thousands stay smooth. */
export function VirtualList<T>({ items, rowHeight, render, label, className, activeIndex = -1, testId }: { items: T[]; rowHeight: number; render: (item: T, i: number) => ReactNode; label: string; className?: string; activeIndex?: number; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, h: 800 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView((v) => ({ ...v, h: el.clientHeight })));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || activeIndex < 0) return;
    const y = activeIndex * rowHeight;
    if (y < el.scrollTop || y + rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = y - el.clientHeight / 2;
  }, [activeIndex, rowHeight]);
  const from = Math.max(0, Math.floor(view.top / rowHeight) - 8);
  const to = Math.min(items.length, Math.ceil((view.top + view.h) / rowHeight) + 8);
  return (
    <div ref={ref} className={cn('min-h-0 flex-1 overflow-y-auto', className)} onScroll={(e: UIEvent<HTMLDivElement>) => { const top = e.currentTarget.scrollTop; setView((v) => ({ ...v, top })); }}>
      <ul aria-label={label} data-testid={testId} style={{ height: items.length * rowHeight, position: 'relative' }}>
        {items.slice(from, to).map((item, i) => <li key={from + i} style={{ position: 'absolute', top: (from + i) * rowHeight, height: rowHeight, left: 0, right: 0 }}>{render(item, from + i)}</li>)}
      </ul>
    </div>
  );
}

/** Drag or use the arrow keys to change the width of the panel beside it. */
export function useResizable(key: string, initial: number, min: number, max: number, side: 'left' | 'right') {
  const [width, setWidth] = useState(() => Math.min(max, Math.max(min, Number(localStorage.getItem(`w:${key}`)) || initial)));
  const set = (w: number) => { const v = Math.round(Math.min(max, Math.max(min, w))); setWidth(v); localStorage.setItem(`w:${key}`, String(v)); };
  const sign = side === 'right' ? 1 : -1;
  const handle = (
    <div role="separator" aria-orientation="vertical" aria-label="Resize panel" aria-valuenow={width} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      className="relative z-10 -mx-1 w-2 shrink-0 cursor-col-resize after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-line hover:after:w-0.5 hover:after:bg-muted"
      onPointerDown={(e) => {
        e.preventDefault();
        const x0 = e.clientX;
        const w0 = width;
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => set(w0 + sign * (ev.clientX - x0));
        target.addEventListener('pointermove', move);
        target.addEventListener('lostpointercapture', () => target.removeEventListener('pointermove', move), { once: true });
      }}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); set(width + sign * (e.key === 'ArrowRight' ? 16 : -16)); } }} />
  );
  return { width, handle };
}
