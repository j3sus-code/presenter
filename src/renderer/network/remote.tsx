import { StrictMode, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { LiveScreen } from '@shared/live';
import type { RemoteCommand, RemoteView } from '@shared/network';
import { clockText, msLeft, phaseOf, useNow } from './clock';
import { openConnection, type SendResult } from './connection';
import { t } from './i18n';
import { Pairing, useConnection, useOnce, Waiting } from './shared';
import './base.css';
import './remote.css';

// The list of slides comes only when it has changed, so the last one is kept.
const connection = openConnection<RemoteView>('remote', (before, next) => (next.slides ? next : { ...next, slides: before?.show === next.show ? before.slides : null }));

type Slides = NonNullable<RemoteView['slides']>;
const covers = (): [LiveScreen, string][] => [['black', t('Black')], ['clear', t('Clear')], ['logo', t('Logo')]];
const stateWords = (screen: LiveScreen): string => ({ slides: t('On air'), black: t('Black screen'), clear: t('Words cleared'), logo: t('Logo showing') })[screen];
/** Why the audience does not see the slide that is on air, or null when they do. */
const hiddenBy = (v: RemoteView): string | null => (!v.live ? null : v.unseen === 'window' ? t('The audience screen is not showing. Look at the computer. These words are hidden:') : v.unseen === 'countdown' ? t('A countdown covers the slide. These words are hidden:')
  : { slides: null, black: t('The screen is black. These words are hidden:'), logo: t('The logo is showing. These words are hidden:'), clear: t('Only the background is showing. These words are hidden:') }[v.screen]);
const badgeWords = (v: RemoteView): string => (!v.live ? t('Off air') : v.unseen === 'window' ? t('Not showing') : v.unseen === 'countdown' ? t('Countdown') : stateWords(v.screen));
const lineOf = (s: Slides[number]): string => s.text.trim() || s.translation.trim() || s.label || t('No words');

/** Two columns on a tablet or a phone held sideways. */
function useShape(): { wide: boolean; tall: boolean } {
  const read = () => ({ wide: innerWidth >= 700 || (innerWidth > innerHeight && innerWidth >= 560), tall: innerHeight >= 560 });
  const [shape, setShape] = useState(read);
  useEffect(() => { const f = () => setShape(read()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return shape;
}

/** A nervous second tap on the same button counts as one. */
const MOVE_MS = 350;
const COVER_MS = 600;
function useTaps(): (what: string, ms: number) => boolean {
  const last = useRef({ what: '', at: -Infinity });
  return (what, ms) => {
    const at = performance.now();
    if (last.current.what === what && at - last.current.at < ms) return false;
    last.current = { what, at };
    return true;
  };
}

/** Sends one command and says in words when it did not arrive. */
function useSend(): { send: (c: RemoteCommand) => void; problem: string | null } {
  const [problem, setProblem] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const report = (r: SendResult) => {
    if (r === 'busy') return;
    clearTimeout(timer.current);
    setProblem(r === 'changed' ? t('The slides were changed on the computer. Nothing was sent. Look again, then press.') : r === 'failed' ? t('That did not reach the computer. Press again.') : null);
    if (r !== 'ok') timer.current = setTimeout(() => setProblem(null), 5000);
  };
  return { send: (c) => { navigator.vibrate?.(12); void connection.send(c).then(report); }, problem };
}

function Now({ view, lost }: { view: RemoteView; lost: boolean }) {
  const now = useNow() + connection.get().clockOffset;
  const current = view.live ? view.slides?.[view.index] : undefined;
  const next = view.live ? view.slides?.[view.index + 1] : undefined;
  const covered = hiddenBy(view);
  return (
    <section className={`now ${lost || covered ? 'cover' : view.live ? '' : 'off'}`} aria-label={t('On air')} data-testid="now">
      {view.live && <p className="place num"><span>{current?.label}</span><span>{t('Slide {n} of {total}', { n: view.index + 1, total: view.count })}</span></p>}
      {covered && <p className="warn" data-testid="hidden">{covered}</p>}
      {current ? <><p className="words" data-testid="now-words">{lineOf(current)}</p>{current.text && current.translation && <p className="second">{current.translation}</p>}</>
        : <p className="words muted" data-testid="now-words">{view.live ? '…' : t('Nothing is on air.')}</p>}
      {!view.live && <p className="muted">{t('The slides appear here as soon as they are started on the computer.')}</p>}
      {view.live && <p className="upnext" data-testid="next-words">{next ? <><b>{t('Next')}: </b>{lineOf(next).replace(/\s*\n\s*/g, ' / ')}</> : t('This is the last slide.')}</p>}
      {view.message && <p className="extra">{t('Message on the screen')}: {view.message}</p>}
      {view.countdown && <p className="extra num">{t('Countdown on the screen')}: {clockText(Math.max(0, msLeft(view.countdown, now)))}</p>}
    </section>
  );
}

/**
 * Showing a slide takes two touches in two places of attention: choose the row, then press Show. The new button does
 * nothing for a moment, so a double tap or a finger that was scrolling cannot reach it.
 */
const GUARD_MS = 700;
const FORGET_MS = 8000;
function SlideList({ view, slides, enabled, onShow }: { view: RemoteView; slides: Slides; enabled: boolean; onShow: (index: number) => void }) {
  const [picked, setPicked] = useState<{ index: number; armed: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef(0);
  const { index, live } = view;
  const at = picked?.index;
  useEffect(() => {
    if (at === undefined) return;
    const arm = setTimeout(() => setPicked({ index: at, armed: true }), GUARD_MS);
    const forget = setTimeout(() => setPicked(null), FORGET_MS);
    return () => { clearTimeout(arm); clearTimeout(forget); };
  }, [at]);
  // Follows the show, except while somebody is reading further on.
  useEffect(() => {
    if (Date.now() - touched.current < 6000) return;
    const list = box.current;
    const row = list?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (list && row) list.scrollTop = row.offsetTop - list.offsetTop - list.clientHeight / 4;
  }, [index, slides]);
  const groups = useMemo(() => {
    const out: { name: string; rows: { slide: Slides[number]; index: number }[] }[] = [];
    slides.forEach((slide, i) => { const last = out.at(-1); if (last?.name === slide.group) last.rows.push({ slide, index: i }); else out.push({ name: slide.group, rows: [{ slide, index: i }] }); });
    return out;
  }, [slides]);
  const touch = () => { touched.current = Date.now(); };
  return (
    <div className="list" ref={box} onTouchMove={touch} onWheel={touch} data-testid="slide-list" role="region" aria-label={t('All slides')}>
      {groups.map((g, k) => (
        <section key={k} aria-label={g.name}><h3>{g.name}</h3><ol>
          {g.rows.map(({ slide, index: i }) => {
            const on = live && i === index;
            const choosing = picked?.index === i && !on;
            return (
              <li key={i} data-index={i} className={`row ${on ? 'on' : live && i === index + 1 ? 'next' : ''} ${choosing ? 'picked' : ''}`} aria-current={on ? 'true' : undefined}>
                <button type="button" className="pick" aria-pressed={choosing} onClick={() => { touch(); setPicked(choosing || on ? null : { index: i, armed: false }); }} data-testid="slide-row">
                  <span className="n num">{i + 1}</span>
                  <span><span className="tag">{on ? <b>{t('On air')} </b> : live && i === index + 1 && <b>{t('Next')} </b>}{slide.label}{slide.hasClip && `, ${t('video or sound')}`}</span><span className="text">{lineOf(slide)}</span></span>
                </button>
                {choosing && <button type="button" className="show" disabled={!enabled || !picked.armed} onClick={() => { onShow(i); setPicked(null); touched.current = 0; }} data-testid="slide-show">{t('Show')}</button>}
              </li>
            );
          })}
        </ol></section>
      ))}
    </div>
  );
}

function SermonTimer({ view, enabled, send }: { view: RemoteView; enabled: boolean; send: (c: RemoteCommand) => void }) {
  const [open, setOpen] = useState(false);
  const now = useNow() + connection.get().clockOffset;
  const timer = view.stageTimer;
  const ms = timer ? msLeft(timer, now) : 0;
  const phase = timer ? phaseOf(timer, ms) : 'normal';
  const paused = timer?.endsAt === null;
  const words = !timer ? t('Start') : paused ? t('Paused') : { normal: '', warn: t('Nearly over'), over: t('Over time') }[phase];
  const act = (what: 'pause' | 'resume' | 'stop' | 'plus' | 'minus') => send({ type: 'sermonTimer', do: what });
  return (
    <>
      {open && (
        <div className="sheet" role="group" aria-label={t('Sermon timer')}>
          {timer ? <>
            <button type="button" disabled={!enabled} onClick={() => act('minus')} aria-label={t('Take one minute away')} data-testid="timer-minus">−1 {t('min')}</button>
            <button type="button" disabled={!enabled} onClick={() => act('plus')} aria-label={t('Add one minute')} data-testid="timer-plus">+1 {t('min')}</button>
            <button type="button" disabled={!enabled} onClick={() => act(paused ? 'resume' : 'pause')} data-testid="timer-pause">{paused ? t('Go on') : t('Pause')}</button>
            <button type="button" disabled={!enabled} onClick={() => { act('stop'); setOpen(false); }} data-testid="timer-stop">{t('Stop')}</button>
          </> : [20, 30, 40, 50].map((minutes) => <button key={minutes} type="button" disabled={!enabled} onClick={() => { send({ type: 'sermonTimerStart', minutes }); setOpen(false); }} data-testid={`timer-start-${minutes}`}>{t('{n} min', { n: minutes })}</button>)}
        </div>
      )}
      <div className={`timer ${timer ? phase : ''}`}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="timer-open"><span>{t('Sermon timer')}{words && `: ${words}`}</span>{timer && <span className="big num">{clockText(ms)}</span>}</button>
      </div>
    </>
  );
}

function Tip({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return <div className="note"><p>{children}</p><button type="button" onClick={onClose} data-testid="tip-close">{t('Got it')}</button></div>;
}

function Remote({ view, lost }: { view: RemoteView; lost: boolean }) {
  const { wide, tall } = useShape();
  const { send, problem } = useSend();
  const counts = useTaps();
  const [tip, closeTip] = useOnce('screen-tip');
  const { show, live, screen, index, count } = view;
  const ready = !lost && live && show !== null;
  const cover = (to: LiveScreen, button: string) => { if (show && counts(button, COVER_MS)) send({ type: 'screen', show, screen: to }); };
  const move = (type: 'next' | 'previous') => { if (show && counts(type, MOVE_MS)) send({ type, show }); };
  const nowOn = <Now view={view} lost={lost} />;
  const list = view.slides?.length ? <SlideList key={show} view={view} slides={view.slides} enabled={ready} onShow={(i) => { if (show) send({ type: 'select', show, index: i }); }} /> : <div className="list"><p className="empty">{live ? t('The list of slides is on its way.') : t('No slides yet.')}</p></div>;
  const controls = (
    <div className="controls">
      {/* One line of its own height at most, above the buttons, so the buttons never move. */}
      {lost ? <p className="note warn" role="alert" data-testid="lost"><span>{problem && <span data-testid="problem">{problem} </span>}{t('No connection to the computer. The buttons work again as soon as it is back.')}</span></p> : problem ? <p className="note warn" role="alert" data-testid="problem">{problem}</p>
        : tip && <Tip onClose={closeTip}>{t('Keep this screen on: set the phone\'s screen timeout to its longest, and plug it in if you can.')}</Tip>}
      <SermonTimer view={view} enabled={!lost} send={send} />
      <div className="covers" role="group" aria-label={t('Cover the screen')}>
        {covers().map(([s, label]) => <button key={s} type="button" disabled={!ready} aria-pressed={live && screen === s} onClick={() => cover(live && screen === s ? 'slides' : s, s)} data-testid={`cover-${s}`}>{label}</button>)}
        <button type="button" disabled={!ready || (screen === 'slides' && view.unseen !== 'countdown')} onClick={() => cover('slides', 'restore')} data-testid="cover-restore">{t('Restore')}</button>
      </div>
      <div className="move">
        <button type="button" disabled={!ready || index <= 0} onClick={() => move('previous')} data-testid="previous">{t('Previous')}</button>
        <button type="button" className="go" disabled={!ready || index >= count - 1} onClick={() => move('next')} data-testid="next">{t('Next')}</button>
      </div>
    </div>
  );
  return (
    <main className={`remote ${wide ? 'wide' : ''} ${tall ? 'tall' : 'short'}`} data-testid="remote" data-phase={lost ? 'lost' : 'connected'}>
      <header className="bar">
        <span className={`badge ${lost ? 'lost' : !live ? 'off' : hiddenBy(view) ? 'cover' : ''}`} data-testid="state">{lost ? t('No connection') : badgeWords(view)}</span>
        <h1 className="title">{view.title}</h1>
        <span className="link" role="status" data-testid="link">{lost ? t('Trying again…') : t('Connected')}</span>
      </header>
      {wide ? <><div className="side">{nowOn}{controls}</div>{list}</> : <><div className="middle">{nowOn}{list}</div>{controls}</>}
    </main>
  );
}

function App() {
  const s = useConnection(connection);
  if (s.phase === 'pairing') return <Pairing connection={connection} title={t('Remote for Graceland')} churchName={s.churchName} code={s.code} removed={s.removed} />;
  return s.view ? <Remote view={s.view} lost={s.phase !== 'connected'} /> : <Waiting />;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
