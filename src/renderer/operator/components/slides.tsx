import { t } from '@shared/i18n';
import { Music } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MediaAsset, Slide, Theme } from '@shared/model';
import { newSlide, newTextElement } from '@shared/model';
import { thumbnailUrl } from '@shared/contract';
import { BackgroundLayer, SlideView, StageBox } from '../../render/SlideView';
import { cn } from '@/lib/cn';

/** Prompts drawn over empty text boxes for the operator only. They are never part of the slide, so they cannot reach the audience. */
export function EmptyHints({ slide, width, height, editing, prompt = false }: { slide: Slide; width: number; height: number; editing?: string | null; prompt?: boolean }) {
  const empty = slide.elements.flatMap((e) => (e.type === 'text' && !e.text.trim() && e.id !== editing ? [e] : []));
  if (!empty.length) return null;
  return (
    <div aria-hidden data-testid="empty-hint" className="pointer-events-none absolute inset-0">
      <StageBox width={width} height={height}>
        {empty.map(({ style: s, ...e }) => (
          <div key={e.id} style={{ position: 'absolute', left: e.x, top: e.y, width: e.width, height: e.height, transform: `rotate(${e.rotation}deg)`, opacity: 0.55, outline: `3px dashed ${s.color}`, display: 'flex', flexDirection: 'column', justifyContent: { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[s.vAlign], color: s.color, fontFamily: `"${s.fontFamily}"`, fontSize: Math.min(s.fontSize, prompt ? 64 : 120), fontStyle: 'italic', lineHeight: 1.25, textAlign: s.align, overflow: 'hidden' }}>
            {e.role === 'title' ? (prompt ? t('Double-click to add a title') : t('Title')) : prompt ? t('Double-click to add text') : t('Text')}
          </div>
        ))}
      </StageBox>
    </div>
  );
}

/** A slide picture that is only rendered once it comes near the viewport. */
export function LazySlide({ slide, width, height, className, hints }: { slide: Slide | null; width: number; height: number; className?: string; hints?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return (
    <div ref={ref} aria-hidden className={cn('relative w-full overflow-hidden bg-black', className)} style={{ aspectRatio: `${width}/${height}` }}>
      {near && <SlideView slide={slide} width={width} height={height} mode="thumb" />}
      {near && hints && slide && <EmptyHints slide={slide} width={width} height={height} />}
    </div>
  );
}

export function MediaThumb({ asset, className }: { asset: Pick<MediaAsset, 'id' | 'type' | 'hasThumbnail'> | undefined; className?: string }) {
  if (!asset?.hasThumbnail) return <div className={cn('grid place-items-center bg-booth text-muted', className)}>{asset?.type === 'audio' ? <Music size={24} aria-label={t('Audio')} /> : <span className="text-xs">{asset ? t('No preview') : t('Missing')}</span>}</div>;
  return <img src={thumbnailUrl(asset.id)} alt="" loading="lazy" draggable={false} className={cn('object-contain', className)} />;
}

/**
 * A theme's text areas as one slide. Element ids are the part names, so the canvas can edit a theme directly.
 * Many worship themes centre both the title and the words; those are never used together, so only one is shown.
 */
export function themeSlide(theme: Theme, show: 'title' | 'body' = 'body'): Slide {
  const sample = { title: t('Theme title'), body: t('The words of a song\nor the main text go here'), caption: t('Reference or credit') };
  const slide = newSlide(theme);
  const { title: a, body: b } = { title: theme.title.box, body: theme.body.box };
  const overlap = a.y < b.y + b.height && b.y < a.y + a.height && a.x < b.x + b.width && b.x < a.x + a.width;
  slide.elements = (['title', 'body', 'caption'] as const).filter((part) => !overlap || part === 'caption' || part === show).map((part) => ({ ...newTextElement(sample[part], theme[part], part === 'caption' ? 'reference' : part), id: part }));
  return slide;
}

export function BackgroundSwatch({ slide, width, height }: { slide: Pick<Slide, 'background'>; width: number; height: number }) {
  return <div className="checker relative w-full overflow-hidden rounded-sm border border-line" style={{ aspectRatio: `${width}/${height}` }}><BackgroundLayer background={slide.background} mode="thumb" /></div>;
}
