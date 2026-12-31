import { Component, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { OutputFrame } from '../../shared/live';
import { FONT_FAMILIES, type Slide } from '../../shared/model';
import { mediaUrl } from '../../shared/contract';
import { Overlays } from '../render/Overlays';
import { BackgroundLayer, ElementsLayer, StageBox } from '../render/SlideView';
import { EMPTY_STAGE, isMoving, present, settled, type Layer, type Stage } from './layers';
import { applyTransport, type Applied } from './playback';

/** The congregation sees black, never an error message. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? null : this.props.children; }
}

const animation = (l: Layer): { className: string; style: CSSProperties } => ({
  className: l.phase === 'idle' ? 'layer' : `layer anim ${l.transition.type}-${l.phase}`,
  style: { '--ms': `${l.transition.durationMs}ms` } as CSSProperties,
});
/** Backgrounds crossfade over the old one instead of both fading, which would dip to black in between. */
const backgroundAnimation = (l: Layer, all: Layer[]) => (l.phase === 'out' && l.transition.type === 'crossfade' && all.at(-1)!.slide.background.type !== 'none' ? { className: 'layer', style: {} } : animation(l));

type Action = { type: 'frame'; slide: Slide | null } | { type: 'settle'; run: number };
const reduce = (s: Stage, a: Action): Stage => (a.type === 'frame' ? present(s, a.slide) : a.run === s.run ? settled(s) : s);

/** Decodes the next slide's pictures ahead of time. References are kept until the slide after. */
function usePreload(next: Slide | null): void {
  const held = useRef<HTMLImageElement[]>([]);
  useEffect(() => {
    if (!next) return;
    const ids = [...(next.background.type === 'image' ? [next.background.mediaId] : []), ...next.elements.flatMap((e) => (e.type === 'image' ? [e.mediaId] : []))];
    held.current = ids.map((id) => {
      const img = new Image();
      img.src = mediaUrl(id);
      void img.decode().catch(() => undefined);
      return img;
    });
    const video = [next.background.type === 'video' ? next.background.mediaId : null, ...next.elements.map((e) => (e.type === 'video' ? e.mediaId : null))].find((id) => id !== null);
    if (!video) return;
    // Opens the file and reads its first seconds, so the disk is warm when it starts.
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = mediaUrl(video);
    return () => { v.removeAttribute('src'); v.load(); };
  }, [next]);
}

function useMediaProgress(root: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const el = root.current!;
    let last = 0;
    const report = (e: Event) => {
      const v = e.target;
      if (!(v instanceof HTMLVideoElement) || v.dataset.role !== 'content' || v.closest('[data-phase="out"]')) return;
      const now = performance.now();
      if (e.type === 'timeupdate' && now - last < 240) return;
      last = now;
      window.GracelandOutput.progress({ mediaId: v.dataset.mediaId ?? '', positionSec: v.currentTime, durationSec: Number.isFinite(v.duration) ? v.duration : 0, ended: v.ended });
    };
    // Media events do not bubble; capturing sees them anyway.
    const events = ['timeupdate', 'ended', 'loadedmetadata', 'seeked', 'pause'] as const;
    for (const name of events) el.addEventListener(name, report, true);
    return () => { for (const name of events) el.removeEventListener(name, report, true); };
  }, [root]);
}

export function OutputApp() {
  const [frame, setFrame] = useState<OutputFrame | null>(null);
  const [stage, act] = useReducer(reduce, EMPTY_STAGE);
  const [label, setLabel] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const applied = useRef<Applied>({ playing: true, nonce: 0 });
  const [logo, setLogo] = useState<string | null>(null);

  useEffect(() => {
    const offFrame = window.GracelandOutput.onFrame((f) => { setFrame(f); act({ type: 'frame', slide: f.live ? f.slide : null }); setLogo((old) => f.logoMediaId ?? (f.screen === 'logo' ? null : old)); });
    const offIdentify = window.GracelandOutput.onIdentify(setLabel);
    for (const family of FONT_FAMILIES) for (const face of ['400', '700', 'italic 400', 'italic 700']) void document.fonts.load(`${face} 40px "${family}"`, 'Aа').catch(() => undefined);
    window.GracelandOutput.ready();
    return () => { offFrame(); offIdentify(); };
  }, []);

  useEffect(() => {
    if (!isMoving(stage)) return;
    const ms = Math.max(...[...stage.backgrounds, ...stage.contents].map((l) => l.transition.durationMs));
    const timer = setTimeout(() => act({ type: 'settle', run: stage.run }), ms + 30);
    return () => clearTimeout(timer);
  }, [stage]);

  const live = frame?.live ?? false;
  const screen = frame?.screen ?? 'slides';
  useLayoutEffect(() => {
    if (frame && root.current) applied.current = applyTransport(root.current, frame.transport, frame.screen !== 'slides', applied.current);
  }, [frame, stage]);
  usePreload(frame?.next ?? null);
  useMediaProgress(root);

  // While the logo is up it covers the countdown, yet a message still shows: hence the logo below and no countdown.
  if (label !== null) return <div className="identify">{label}</div>;
  return (
    <div ref={root} data-testid="output" data-live={live} data-screen={screen} style={{ position: 'absolute', inset: 0 }}>
      <StageBox width={frame?.width ?? 1920} height={frame?.height ?? 1080}>
        {stage.backgrounds.map((l) => <div key={l.key} data-phase={l.phase} data-layer="background" {...backgroundAnimation(l, stage.backgrounds)}><Quiet><BackgroundLayer background={l.slide.background} mode="output" /></Quiet></div>)}
        <div className="elements" data-hidden={screen === 'clear'}>
          {stage.contents.map((l) => <div key={l.key} data-phase={l.phase} data-layer="content" data-slide-id={l.slide.id} {...animation(l)}><Quiet><ElementsLayer slide={l.slide} mode="output" /></Quiet></div>)}
        </div>
      </StageBox>
      <div className="cover" data-on={!live || screen === 'black' || screen === 'logo'} />
      <div className="cover" data-on={screen === 'logo'} data-testid="logo">{logo && <img alt="" src={mediaUrl(logo)} />}</div>
      {frame && (
        <div className="overlays">
          <Quiet>
            <StageBox width={frame.width} height={frame.height}>
              <Overlays message={frame.message} countdown={screen === 'logo' ? null : frame.countdown} width={frame.width} height={frame.height} hidden={screen === 'black'} />
            </StageBox>
          </Quiet>
        </div>
      )}
    </div>
  );
}
