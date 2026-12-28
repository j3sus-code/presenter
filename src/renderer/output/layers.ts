import type { Background, Slide, Transition } from '../../shared/model';

/** One mounted layer. The key decides whether React keeps the DOM (and a playing video) or replaces it. */
export interface Layer { key: string; slide: Slide; phase: 'idle' | 'in' | 'out'; transition: Transition }
export interface Stage { backgrounds: Layer[]; contents: Layer[]; /** Changes when a new transition starts. */ run: number }

export const EMPTY_STAGE: Stage = { backgrounds: [], contents: [], run: 0 };

/** Same key = same thing on screen. Only the dimming of a picture or video may change without a restart. */
export const backgroundKey = (b: Background): string => JSON.stringify('dim' in b ? { ...b, dim: 0 } : b);

const current = (layers: Layer[]): Layer | undefined => layers.find((l) => l.phase !== 'out');
export const settled = (s: Stage): Stage => ({ ...s, backgrounds: s.backgrounds.filter((l) => l.phase !== 'out').map(idle), contents: s.contents.filter((l) => l.phase !== 'out').map(idle) });
const idle = (l: Layer): Layer => (l.phase === 'idle' ? l : { ...l, phase: 'idle' });
export const isMoving = (s: Stage): boolean => [...s.backgrounds, ...s.contents].some((l) => l.phase !== 'idle');

/**
 * The stage after a new slide arrives. A transition still running is finished at once, so a fast
 * operator always sees the last slide asked for and never a queue.
 */
export function present(stage: Stage, slide: Slide | null): Stage {
  const base = settled(stage);
  if (!slide) return { ...EMPTY_STAGE, run: stage.run + 1 };
  const content = current(base.contents);
  const background = current(base.backgrounds);
  const bgKey = backgroundKey(slide.background);
  if (content?.slide.id === slide.id) {
    // An edit of the slide on screen: replace in place, without a transition.
    return {
      ...stage, contents: stage.contents.map((l) => (l.slide.id === slide.id && l.phase !== 'out' ? { ...l, slide } : l)),
      backgrounds: background?.key.startsWith(`${bgKey}@`) ? stage.backgrounds.map((l) => (l.key === background.key ? { ...l, slide } : l)) : [{ key: `${bgKey}@${stage.run + 1}`, slide, phase: 'idle', transition: slide.transition }],
      run: background?.key.startsWith(`${bgKey}@`) ? stage.run : stage.run + 1,
    };
  }
  const run = stage.run + 1;
  const t = slide.transition;
  const animate = t.type !== 'cut' && t.durationMs > 0 && !!content;
  const enter = (key: string): Layer => ({ key, slide, phase: animate ? 'in' : 'idle', transition: t });
  const leave = (l: Layer | undefined): Layer[] => (animate && l ? [{ ...l, phase: 'out', transition: t }] : []);
  return {
    run,
    contents: [...leave(content), enter(`${slide.id}@${run}`)],
    backgrounds: background?.key.startsWith(`${bgKey}@`) ? [{ ...background, slide }] : [...leave(background), enter(`${bgKey}@${run}`)],
  };
}
