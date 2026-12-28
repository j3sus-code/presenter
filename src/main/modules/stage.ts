import type { Box, Slide, SlideElement, TextStyle, Theme } from '../../shared/model';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function scaleStyle(s: TextStyle, k: number): TextStyle {
  return {
    ...s, fontSize: clamp(s.fontSize * k, 8, 400), letterSpacing: clamp(s.letterSpacing * k, -20, 100),
    shadow: { ...s.shadow, x: clamp(s.shadow.x * k, -100, 100), y: clamp(s.shadow.y * k, -100, 100), blur: clamp(s.shadow.blur * k, 0, 100) },
    outline: { ...s.outline, width: clamp(s.outline.width * k, 0, 40) },
  };
}

/** How a stage of one size is centred, undistorted, inside another. */
function placement(from: { width: number; height: number }, to: { width: number; height: number }) {
  const k = Math.min(to.width / from.width, to.height / from.height);
  const dx = (to.width - from.width * k) / 2;
  const dy = (to.height - from.height * k) / 2;
  const box = (b: Box): Box => ({ x: clamp(b.x * k + dx, -8000, 8000), y: clamp(b.y * k + dy, -8000, 8000), width: clamp(b.width * k, 1, 16000), height: clamp(b.height * k, 1, 16000) });
  return { k, box };
}

/** Fits a slide made for another stage size, so one service can mix 4:3 and 16:9 material. */
export function fitSlide(slide: Slide, from: { width: number; height: number }, to: { width: number; height: number }): Slide {
  if (from.width === to.width && from.height === to.height) return slide;
  const { k, box } = placement(from, to);
  const element = (e: SlideElement): SlideElement => {
    const placed = { ...e, ...box(e) };
    if (placed.type === 'text') return { ...placed, style: scaleStyle(placed.style, k) };
    if (placed.type === 'image') return { ...placed, radius: clamp(placed.radius * k, 0, 1000) };
    if (placed.type === 'shape') return { ...placed, radius: clamp(placed.radius * k, 0, 1000), strokeWidth: clamp(placed.strokeWidth * k, 0, 100) };
    return placed;
  };
  return { ...slide, elements: slide.elements.map(element) };
}

export function scaleTheme(t: Theme, width: number, height: number): Theme {
  if (t.width === width && t.height === height) return t;
  const { k, box } = placement(t, { width, height });
  const part = (p: Theme['body']) => ({ box: box(p.box), style: scaleStyle(p.style, k) });
  return { ...t, width, height, title: part(t.title), body: part(t.body), caption: part(t.caption) };
}
