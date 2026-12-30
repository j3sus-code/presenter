import { t, tn } from '@shared/i18n';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Slide } from '@shared/model';
import { cn } from '@/lib/cn';
import { Warning } from './ui/misc';

/** Below this share of its set size, or this many stage pixels, text is hard to read from the back of a hall. */
const MIN_SHARE = 0.6;
const MIN_PX = 40;

/** Watches the slides drawn inside it and advises when the renderer had to shrink text too far to fit it. */
export function ShrinkWatch({ slides, className, children, note = 'below', adviceClass }: { adviceClass?: string; slides: Slide[]; className?: string; children: ReactNode; note?: 'above' | 'below' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [small, setSmall] = useState<{ slides: number; px: number } | null>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const sizes = new Map(slides.flatMap((s, i) => s.elements.flatMap((e) => (e.type === 'text' ? [[e.id, { size: e.style.fontSize, slide: i }] as const] : []))));
    const read = () => {
      const hit = new Set<number>();
      let px = Infinity;
      for (const node of box.querySelectorAll<HTMLElement>('[data-shrink]')) {
        const el = sizes.get(node.closest<HTMLElement>('[data-element-id]')?.dataset.elementId ?? '');
        const share = Number(node.dataset.shrink);
        if (!el || (share >= MIN_SHARE && share * el.size >= MIN_PX)) continue;
        hit.add(el.slide);
        px = Math.min(px, share * el.size);
      }
      // Two languages are given a smaller size from the start when they would not fit otherwise.
      slides.forEach((s, i) => { if (s.elements.some((e) => e.role === 'translation')) for (const e of s.elements) if (e.type === 'text' && e.text.trim() && e.role !== 'reference' && e.role !== 'label' && e.style.fontSize < MIN_PX) { hit.add(i); px = Math.min(px, e.style.fontSize); } });
      setSmall((old) => (!hit.size ? null : old?.slides === hit.size && old.px === Math.round(px) ? old : { slides: hit.size, px: Math.round(px) }));
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-shrink'] });
    return () => mo.disconnect();
  }, [slides]);
  const advice = small && (
    <div data-testid="shrink-advisory" className="shrink-0"><Warning className={adviceClass}><p>{slides.length > 1 ? tn(small.slides, '{n} slide has very small text ({px} of 1080 pixels high).', '{n} slides have very small text ({px} of 1080 pixels high).', { px: small.px }) : t('The text is very small ({px} of 1080 pixels high).', { px: small.px })}</p><p className="text-muted">{t('It was shrunk to fit. Shorten it or split it, so the back row can read it.')}</p></Warning></div>
  );
  return <div className={cn('flex flex-col gap-2', className)}>{note === 'above' && advice}<div ref={ref} className="min-h-0 flex-1">{children}</div>{note === 'below' && advice}</div>;
}
