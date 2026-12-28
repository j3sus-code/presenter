import { Music } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MediaAsset, Slide, Theme } from '@shared/model';
import { newSlide, newTextElement } from '@shared/model';
import { thumbnailUrl } from '@shared/contract';
import { BackgroundLayer, SlideView } from '../../render/SlideView';
import { cn } from '@/lib/cn';

/** A slide picture that is only rendered once it comes near the viewport. */
export function LazySlide({ slide, width, height, className }: { slide: Slide | null; width: number; height: number; className?: string }) {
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
    <div ref={ref} aria-hidden className={cn('w-full overflow-hidden bg-black', className)} style={{ aspectRatio: `${width}/${height}` }}>
      {near && <SlideView slide={slide} width={width} height={height} mode="thumb" />}
    </div>
  );
}

export function MediaThumb({ asset, className }: { asset: Pick<MediaAsset, 'id' | 'type' | 'hasThumbnail'> | undefined; className?: string }) {
  if (!asset?.hasThumbnail) return <div className={cn('grid place-items-center bg-booth text-muted', className)}>{asset?.type === 'audio' ? <Music size={24} aria-label="Audio" /> : <span className="text-xs">{asset ? 'No preview' : 'Missing'}</span>}</div>;
  return <img src={thumbnailUrl(asset.id)} alt="" loading="lazy" draggable={false} className={cn('object-contain', className)} />;
}

/**
 * A theme's text areas as one slide. Element ids are the part names, so the canvas can edit a theme directly.
 * Many worship themes centre both the title and the words; those are never used together, so only one is shown.
 */
export function themeSlide(theme: Theme, show: 'title' | 'body' = 'body', sample = { title: 'Theme title', body: 'The words of a song\nor the main text go here', caption: 'Reference or credit' }): Slide {
  const slide = newSlide(theme);
  const { title: a, body: b } = { title: theme.title.box, body: theme.body.box };
  const overlap = a.y < b.y + b.height && b.y < a.y + a.height && a.x < b.x + b.width && b.x < a.x + a.width;
  slide.elements = (['title', 'body', 'caption'] as const).filter((part) => !overlap || part === 'caption' || part === show).map((part) => ({ ...newTextElement(sample[part], theme[part], part === 'caption' ? 'reference' : part), id: part }));
  return slide;
}

export function BackgroundSwatch({ slide, width, height }: { slide: Pick<Slide, 'background'>; width: number; height: number }) {
  return <div className="checker relative w-full overflow-hidden rounded-sm border border-line" style={{ aspectRatio: `${width}/${height}` }}><BackgroundLayer background={slide.background} mode="thumb" /></div>;
}
