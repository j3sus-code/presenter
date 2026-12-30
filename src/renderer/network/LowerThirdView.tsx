/** The words at the bottom of a livestream picture. Drawn on 1920×1080 and scaled, by the page for OBS and by the preview in Settings. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { LowerThirdLook, SlideWords } from '@shared/network';

const LINE = 1.25;
const FADE_MS = 200;
/** Never smaller than this share of the chosen size, except for texts that would otherwise need a third line. */
const MIN = 0.42;

/** At most two lines: verses written in more are joined in halves. */
export function twoLines(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 2) return lines.join('\n');
  const half = Math.ceil(lines.length / 2);
  // A comma or full stop already shows where the line ended.
  const join = (part: string[]) => part.reduce((a, b) => `${a}${/[,.;:!?…—-]$/.test(a) ? ' ' : ' / '}${b}`);
  return [join(lines.slice(0, half)), join(lines.slice(half))].join('\n');
}

function Fitted({ text, size, style }: { text: string; size: number; style: CSSProperties }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    let gone = false;
    const fits = (k: number) => { node.style.fontSize = `${size * k}px`; return node.scrollHeight <= 2 * size * k * LINE + 2; };
    const fit = () => {
      if (gone || fits(1)) return;
      let [lo, hi] = [MIN, 1];
      for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      fits(lo);
    };
    fit();
    void document.fonts.ready.then(fit);
    return () => { gone = true; };
  }, [text, size, style.fontFamily]);
  return <p ref={ref} style={{ margin: 0, lineHeight: LINE, whiteSpace: 'pre-line', overflowWrap: 'break-word', ...style }}>{text}</p>;
}

function Block({ words, look, shown }: { words: SlideWords; look: LowerThirdLook; shown: boolean }) {
  const [text, second] = [twoLines(words.text), look.showTranslation ? twoLines(words.translation) : ''];
  const font: CSSProperties = { fontFamily: `"${look.fontFamily}", "Noto Sans", sans-serif`, color: '#fff', textAlign: look.align };
  const bar = look.background === 'bar';
  const shadow = bar ? 'none' : '0 0 6px #000, 0 2px 4px #000, 0 0 18px rgba(0,0,0,.85)';
  return (
    <div data-testid="lower-third" data-shown={shown} style={{ position: 'absolute', left: 96, right: 96, bottom: 60, display: 'flex', justifyContent: look.align === 'center' ? 'center' : 'flex-start', opacity: shown ? 1 : 0, transition: `opacity ${FADE_MS}ms linear` }}>
      <div style={{ maxWidth: '100%', boxSizing: 'border-box', padding: bar ? '20px 40px' : 0, borderRadius: 6, background: bar ? 'rgba(10,12,14,.86)' : 'none', textShadow: shadow }}>
        {text && <Fitted text={text} size={look.fontSize} style={{ ...font, fontWeight: 700 }} />}
        {second && <Fitted text={second} size={look.fontSize * (text ? 0.68 : 1)} style={{ ...font, fontWeight: text ? 500 : 700, marginTop: text ? 6 : 0, opacity: 0.92 }} />}
        {look.showReference && words.reference && <p style={{ ...font, margin: '8px 0 0', fontWeight: 500, fontSize: Math.max(22, look.fontSize * 0.46), lineHeight: LINE, opacity: 0.85 }}>{words.reference}</p>}
      </div>
    </div>
  );
}

const empty = (w: SlideWords | null, look: LowerThirdLook): boolean => !w || !(w.text.trim() || (look.showTranslation && w.translation.trim()));

/** Changes with a short fade: the old words go while the new ones come. */
export function LowerThirdView({ words: given, look }: { words: SlideWords | null; look: LowerThirdLook }) {
  const words = empty(given, look) ? null : given;
  const key = words ? JSON.stringify([words.text, words.translation, words.reference]) : '';
  const [layers, setLayers] = useState<{ key: string; words: SlideWords; shown: boolean }[]>([]);
  const latest = useRef(words);
  useLayoutEffect(() => { latest.current = words; });
  useEffect(() => {
    const now = latest.current;
    setLayers((old) => [...old.filter((l) => l.key !== key).map((l) => ({ ...l, shown: false })), ...(now ? [{ key, words: now, shown: false }] : [])]);
    // A moment later, so that the browser sees a change to fade.
    const show = setTimeout(() => setLayers((old) => old.map((l) => ({ ...l, shown: l.key === key }))), 20);
    const drop = setTimeout(() => setLayers((old) => old.filter((l) => l.key === key)), FADE_MS + 60);
    return () => { clearTimeout(show); clearTimeout(drop); };
  }, [key]);
  return <>{layers.map((l) => <Block key={l.key} words={l.words} look={look} shown={l.shown} />)}</>;
}
