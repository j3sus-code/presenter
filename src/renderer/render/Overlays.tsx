/**
 * Messages and the audience countdown, drawn over a slide in stage pixels: place it inside a StageBox, above
 * everything else including the logo. Pass countdown={null} while the logo is shown (it covers the countdown but
 * not a message) and hidden while the screen is black. Used by the audience window and the operator's preview.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { TICKER_SPEED, type Countdown, type LiveMessage, type TimerCore } from '../../shared/live';
import type { TextStyle } from '../../shared/model';
import { BackgroundLayer } from './SlideView';

const BAR: CSSProperties = { position: 'absolute', left: 0, right: 0, boxSizing: 'border-box', overflow: 'hidden', background: '#0B0D0F', color: '#F7F5EF' };
const fonts = (first: string): string => `"${first}", "Noto Sans", "Mongolian Baiti", "Noto Sans Mongolian", sans-serif`;

/** Milliseconds left; below zero once the time has passed. */
export const timeLeft = (t: Pick<TimerCore, 'endsAt' | 'remainingMs'>): number => (t.endsAt === null ? t.remainingMs : t.endsAt - Date.now());

/** mm:ss, or h:mm:ss from an hour up. Overtime gets a minus sign. 5:00 stays for a whole second before 4:59. */
export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const s = Math.abs(total);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${total < 0 ? '−' : ''}${h ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** The time left, rendered again exactly when the shown second changes. */
export function useTimeLeft(t: Pick<TimerCore, 'endsAt' | 'remainingMs'>): number {
  const { endsAt, remainingMs } = t;
  const [, tick] = useState(0);
  useEffect(() => {
    if (endsAt === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const part = (((endsAt - Date.now()) % 1000) + 1000) % 1000;
      timer = setTimeout(() => { tick((n) => n + 1); next(); }, (part || 1000) + 4);
    };
    next();
    return () => clearTimeout(timer);
  }, [endsAt]);
  return timeLeft({ endsAt, remainingMs });
}

/** Every digit gets the same width, whatever the font offers, so the clock never jitters. */
function Digits({ text }: { text: string }) {
  return <>{[...text].map((c, i) => (/\d/.test(c) ? <span key={i} style={{ display: 'inline-block', width: '1.04ch', textAlign: 'center' }}>{c}</span> : <span key={i}>{c}</span>))}</>;
}

/** Wraps to at most `lines` lines, then shrinks until it fits. */
function FitText({ text, size, lines, style }: { text: string; size: number; lines: number; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const lineHeight = 1.25;
  const font = `${style?.fontWeight ?? 400} 40px ${style?.fontFamily ?? 'sans-serif'}`;
  useLayoutEffect(() => {
    const node = ref.current!;
    let cancelled = false;
    const fits = (k: number) => {
      node.style.fontSize = `${size * k}px`;
      return node.scrollHeight <= lines * size * k * lineHeight + 2 && node.scrollWidth <= node.clientWidth + 1;
    };
    const fit = () => {
      if (cancelled || fits(1)) return;
      let [lo, hi] = [0.1, 1];
      for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      fits(lo);
    };
    fit();
    // Bundled fonts come from disk on first use, one file per script. Measure again whenever one arrives.
    void document.fonts.load(font, text).then(fit, () => undefined);
    document.fonts.addEventListener('loadingdone', fit);
    return () => { cancelled = true; document.fonts.removeEventListener('loadingdone', fit); };
  }, [text, size, lines, font]);
  return <div ref={ref} style={{ lineHeight, overflowWrap: 'anywhere', textWrap: 'balance', ...style }}>{text}</div>;
}

function Ticker({ text, width, size, until, onOver }: { text: string; width: number; size: number; until: number | null; onOver: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [length, setLength] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current!;
    // offsetWidth is in stage pixels: the stage's own scaling does not change it.
    const observer = new ResizeObserver(() => setLength(node.offsetWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, [text]);
  const pass = (width + length) / TICKER_SPEED;
  // Only whole passes: a text that comes in again and vanishes half-way looks like a fault. The end is fixed when the pass length is known.
  const passes = useMemo(() => (until === null ? 'infinite' : Math.max(1, Math.floor((until - Date.now()) / 1000 / pass + 0.02))), [until, pass]);
  const run: CSSProperties = length ? { animation: `overlay-ticker ${pass}s linear ${passes} both` } : { visibility: 'hidden' };
  return (
    <>
      <style>{'@keyframes overlay-ticker { from { transform: translateX(var(--from)); } to { transform: translateX(var(--to)); } }'}</style>
      <div ref={ref} onAnimationEnd={onOver} style={{ width: 'max-content', whiteSpace: 'nowrap', fontSize: size, lineHeight: 1.25, willChange: 'transform', '--from': `${width}px`, '--to': `${-length}px`, ...run } as CSSProperties}>{text}</div>
    </>
  );
}

function Message({ message: m, width, height }: { message: LiveMessage; width: number; height: number }) {
  const u = height / 1080;
  // Its last pass is over a moment before its time is up: an empty bar would hide the slide for nothing.
  const [over, setOver] = useState(false);
  if (over) return null;
  const edge = `${6 * u}px solid #F3BE45`;
  const style: CSSProperties = {
    ...BAR, [m.position]: 0, ...(m.position === 'top' ? { borderBottom: edge } : { borderTop: edge }),
    padding: m.style === 'bar' ? `${26 * u}px ${80 * u}px` : `${26 * u}px 0`, fontFamily: fonts('Noto Sans'), fontWeight: 700,
  };
  return (
    <div data-testid="message" data-style={m.style} data-position={m.position} style={style}>
      {m.style === 'ticker'
        ? <Ticker text={m.text} width={width} size={62 * u} until={m.until} onOver={() => setOver(true)} />
        : <FitText text={m.text} size={62 * u} lines={2} style={{ fontFamily: fonts('Noto Sans'), fontWeight: 700, textAlign: 'center' }} />}
    </div>
  );
}

const lettering = (s: TextStyle): CSSProperties => ({
  fontFamily: fonts(s.fontFamily), fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : 'normal', color: s.color, textTransform: s.uppercase ? 'uppercase' : 'none',
  textShadow: s.shadow.enabled ? `${s.shadow.x}px ${s.shadow.y}px ${s.shadow.blur}px ${s.shadow.color}` : undefined,
});

function CountdownView({ countdown: c, width, height, avoidTop }: { countdown: Countdown; width: number; height: number; avoidTop: boolean }) {
  const ms = useTimeLeft(c);
  const done = ms <= 0;
  if (done && !c.doneText) return null;
  const clock = formatClock(Math.max(0, ms));
  const u = height / 1080;
  const digits: CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', lineHeight: 1.1 };
  if (c.mode === 'corner') {
    return (
      <div data-testid="countdown" data-mode="corner" data-done={done} style={{
        position: 'absolute', right: 40 * u, ...(avoidTop ? { bottom: 40 * u } : { top: 40 * u }), maxWidth: width * 0.4, boxSizing: 'border-box', padding: `${14 * u}px ${30 * u}px`, borderRadius: 14 * u,
        background: '#0B0D0F', color: '#F7F5EF', textAlign: 'center', fontFamily: fonts('Montserrat'), fontWeight: 700,
      }}>
        {done
          ? <FitText text={c.doneText} size={44 * u} lines={2} />
          : <>{c.label && <FitText text={c.label} size={30 * u} lines={2} style={{ fontWeight: 400 }} />}<div style={{ ...digits, fontSize: 72 * u }}><Digits text={clock} /></div></>}
      </div>
    );
  }
  const { background, title, caption } = c.look;
  return (
    <div data-testid="countdown" data-mode="full" data-done={done} style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#000' }}>
      <BackgroundLayer background={background} mode="output" />
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 20 * u, padding: `0 ${width * 0.08}px`, textAlign: 'center' }}>
        {done
          ? <FitText text={c.doneText} size={150 * u} lines={3} style={lettering(title.style)} />
          : <>
            {c.label && <FitText text={c.label} size={72 * u} lines={2} style={lettering(caption.style)} />}
            <div style={{ ...lettering(title.style), ...digits, fontSize: Math.min(340 * u, width * 0.19) }}><Digits text={clock} /></div>
          </>}
      </div>
    </div>
  );
}

export const Overlays = memo(function Overlays({ message, countdown, width, height, hidden }: { message: LiveMessage | null; countdown: Countdown | null; width: number; height: number; hidden: boolean }) {
  const corner = countdown?.mode === 'corner' ? countdown : null;
  const full = countdown?.mode === 'full' ? countdown : null;
  return (
    <div data-overlays style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', visibility: hidden ? 'hidden' : 'visible', opacity: hidden ? 0 : 1, transition: `opacity 200ms linear, visibility 0s ${hidden ? 200 : 0}ms` }}>
      {corner && <CountdownView key={corner.id} countdown={corner} width={width} height={height} avoidTop={message?.position === 'top'} />}
      {full && <CountdownView key={full.id} countdown={full} width={width} height={height} avoidTop={false} />}
      {/* Last, so an urgent message is seen before the service as well. */}
      {message && <Message key={message.id} message={message} width={width} height={height} />}
    </div>
  );
});
