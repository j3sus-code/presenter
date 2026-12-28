import type { MediaTransport } from '../../shared/live';

/** What was last applied, so volume changes do not restart a finished clip and one seek runs once. */
export interface Applied { playing: boolean; nonce: number }

/** Clips made only for sound have a one-pixel picture; they play on behind a cover. */
const isSoundOnly = (v: HTMLVideoElement): boolean => v.offsetWidth <= 2;

export function applyTransport(root: ParentNode, t: MediaTransport, covered: boolean, last: Applied): Applied {
  for (const v of root.querySelectorAll<HTMLVideoElement>('[data-phase]:not([data-phase="out"]) video[data-role="content"]')) {
    v.volume = t.volume;
    v.muted = t.muted || v.dataset.muted === 'true';
    if (t.seek && t.seek.nonce !== last.nonce) v.currentTime = Math.min(t.seek.toSec, Number.isFinite(v.duration) ? v.duration : t.seek.toSec);
    const play = t.playing && (!covered || isSoundOnly(v));
    if (!play) v.pause();
    else if (v.paused && (!v.ended || !last.playing)) void v.play().catch(() => undefined);
  }
  for (const v of root.querySelectorAll<HTMLVideoElement>('[data-phase="out"] video[data-role="content"]')) v.pause();
  return { playing: t.playing, nonce: t.seek?.nonce ?? last.nonce };
}
