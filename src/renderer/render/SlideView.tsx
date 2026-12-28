/**
 * The one slide renderer. Operator thumbnails, previews, the editor canvas and the audience window all
 * use it, laid out in stage pixels and scaled with a transform, so what the operator sees is what the
 * congregation sees.
 */
import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Background, Slide, SlideElement, TextElement } from '../../shared/model';
import { mediaUrl, thumbnailUrl } from '../../shared/contract';

/** thumb: stills only. preview: muted, looping video. output: real playback, driven by the audience window. */
export type RenderMode = 'thumb' | 'preview' | 'output';

const fill: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' };

export function StageBox({ width, height, children, className, style }: { width: number; height: number; children: ReactNode; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = Math.min(box.w / width, box.h / height);
  return (
    <div ref={ref} className={className} style={{ position: 'relative', overflow: 'hidden', width: '100%', height: '100%', ...style }}>
      {scale > 0 && (
        <div data-stage style={{ position: 'absolute', left: (box.w - width * scale) / 2, top: (box.h - height * scale) / 2, width, height, transform: `scale(${scale})`, transformOrigin: '0 0', overflow: 'hidden' }}>
          {children}
        </div>
      )}
    </div>
  );
}

export function BackgroundLayer({ background: b, mode }: { background: Background; mode: RenderMode }) {
  if (b.type === 'none') return null;
  if (b.type === 'solid') return <div style={{ ...fill, background: b.color }} />;
  if (b.type === 'gradient') {
    return <div style={{ ...fill, background: `linear-gradient(${b.angle}deg, ${b.stops.map((s) => `${s.color} ${s.at}%`).join(', ')})` }} />;
  }
  return (
    <div style={fill}>
      {b.type === 'image' || mode === 'thumb'
        ? <img alt="" draggable={false} src={mode === 'thumb' ? thumbnailUrl(b.mediaId) : mediaUrl(b.mediaId)} style={{ ...fill, objectFit: b.fit }} />
        : <video src={mediaUrl(b.mediaId)} poster={thumbnailUrl(b.mediaId)} autoPlay muted loop={b.loop} playsInline data-media-id={b.mediaId} data-role="background" style={{ ...fill, objectFit: b.fit }} />}
      {b.dim > 0 && <div style={{ ...fill, background: `rgba(0,0,0,${b.dim})` }} />}
    </div>
  );
}

const MIN_SHRINK = 0.35;
/** Traditional Mongolian is written top to bottom, in columns from left to right. */
const isVertical = (text: string): boolean => (text.match(/\p{Script=Mongolian}/gu)?.length ?? 0) > text.replace(/\s/g, '').length / 2;

/** Renders text at its set size and shrinks it only when it would overflow its box. */
export function TextContent({ el }: { el: TextElement }) {
  const { style: s } = el;
  const ref = useRef<HTMLDivElement>(null);
  const [shrink, setShrink] = useState(1);
  const vertical = isVertical(el.text);
  const key = `${el.text}|${el.width}|${el.height}|${JSON.stringify(s)}`;
  useLayoutEffect(() => {
    const node = ref.current!;
    let cancelled = false;
    const fit = () => {
      if (cancelled) return;
      const fits = (k: number) => {
        node.style.fontSize = `${s.fontSize * k}px`;
        return node.scrollHeight <= el.height + 1 && node.scrollWidth <= el.width + 1;
      };
      let k = 1;
      if (!fits(1)) {
        let lo = MIN_SHRINK;
        let hi = 1;
        for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
        k = lo;
      }
      node.style.fontSize = `${s.fontSize * k}px`;
      setShrink(k);
    };
    fit();
    // Bundled fonts load from disk on first use; measure again once this face is ready.
    const face = `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} 40px "${s.fontFamily}"`;
    if (!document.fonts.check(face, el.text)) void document.fonts.load(face, el.text).then(fit, () => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key covers every input that affects layout
  }, [key]);
  const place = { left: 'flex-start', center: 'center', right: 'flex-end', justify: 'center', top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const;
  // In columns the two alignments swap roles: "left" places the columns, "top" starts each one.
  const columns: CSSProperties = vertical ? { writingMode: 'vertical-lr', height: '100%', flexShrink: 0, textAlign: ({ top: 'start', middle: 'center', bottom: 'end' } as const)[s.vAlign] } : {};
  return (
    <div style={{ ...fill, display: 'flex', flexDirection: vertical ? 'row' : 'column', justifyContent: place[vertical ? s.align : s.vAlign] }}>
      <div
        ref={ref}
        data-shrink={shrink < 1 ? shrink.toFixed(2) : undefined}
        style={{
          fontFamily: `"${s.fontFamily}", "Noto Sans", "Mongolian Baiti", "Noto Sans Mongolian", sans-serif`, fontSize: s.fontSize * shrink, fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : 'normal',
          textDecoration: s.underline ? 'underline' : 'none', textTransform: s.uppercase ? 'uppercase' : 'none', color: s.color, textAlign: s.align, lineHeight: s.lineHeight,
          letterSpacing: s.letterSpacing, whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
          textShadow: s.shadow.enabled ? `${s.shadow.x}px ${s.shadow.y}px ${s.shadow.blur}px ${s.shadow.color}` : undefined,
          WebkitTextStroke: s.outline.enabled ? `${s.outline.width * 2}px ${s.outline.color}` : undefined, paintOrder: 'stroke fill', ...columns,
        }}
      >
        {el.text}
      </div>
    </div>
  );
}

export function ElementView({ el, mode }: { el: SlideElement; mode: RenderMode }) {
  const frame: CSSProperties = { position: 'absolute', left: el.x, top: el.y, width: el.width, height: el.height, opacity: el.opacity, transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined };
  switch (el.type) {
    case 'text': return <div style={frame} data-element-id={el.id}><TextContent el={el} /></div>;
    case 'image': return <img alt="" draggable={false} data-element-id={el.id} src={mode === 'thumb' ? thumbnailUrl(el.mediaId) : mediaUrl(el.mediaId)} style={{ ...frame, objectFit: el.fit, borderRadius: el.radius }} />;
    case 'video': return mode === 'thumb'
      ? <img alt="" draggable={false} data-element-id={el.id} src={thumbnailUrl(el.mediaId)} style={{ ...frame, objectFit: el.fit }} />
      : <video data-element-id={el.id} data-media-id={el.mediaId} data-role="content" data-muted={el.muted} src={mediaUrl(el.mediaId)} poster={thumbnailUrl(el.mediaId)} autoPlay loop={el.loop} muted={mode === 'preview' || el.muted} playsInline style={{ ...frame, objectFit: el.fit }} />;
    case 'shape':
      if (el.shape === 'line') return <div data-element-id={el.id} style={{ ...frame, height: Math.max(1, el.strokeWidth), top: el.y + (el.height - el.strokeWidth) / 2, background: el.stroke }} />;
      return <div data-element-id={el.id} style={{ ...frame, boxSizing: 'border-box', background: el.fill, border: el.strokeWidth ? `${el.strokeWidth}px solid ${el.stroke}` : undefined, borderRadius: el.shape === 'ellipse' ? '50%' : el.radius }} />;
  }
}

export function ElementsLayer({ slide, mode }: { slide: Slide; mode: RenderMode }) {
  return <>{slide.elements.map((el) => <ElementView key={el.id} el={el} mode={mode} />)}</>;
}

/** A complete slide, letterboxed into its parent. The parent decides the size. */
export const SlideView = memo(function SlideView({ slide, width, height, mode = 'thumb', className }: { slide: Slide | null; width: number; height: number; mode?: RenderMode; className?: string }) {
  return (
    <StageBox width={width} height={height} className={className} style={{ background: '#000' }}>
      {slide && <><BackgroundLayer background={slide.background} mode={mode} /><ElementsLayer slide={slide} mode={mode} /></>}
    </StageBox>
  );
});
