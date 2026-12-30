import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SlideWords, SpeakerView } from '@shared/network';
import { clockText, msLeft, phaseOf, useNow } from './clock';
import { openConnection, stored } from './connection';
import { t } from './i18n';
import { Pairing, useConnection, Waiting } from './shared';
import './base.css';
import './speaker.css';

const connection = openConnection<SpeakerView>('speaker');
const SIZES = [16, 19, 22, 26, 31, 37, 44];

function useUpright(): boolean {
  const [upright, setUpright] = useState(() => innerHeight > innerWidth);
  useEffect(() => { const f = () => setUpright(innerHeight > innerWidth); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return upright;
}

function Timer({ view }: { view: SpeakerView }) {
  const here = useNow();
  const timer = view.stageTimer;
  const now = new Date(here);
  const ms = timer ? msLeft(timer, here + connection.get().clockOffset) : 0;
  const phase = timer ? phaseOf(timer, ms) : 'normal';
  const words = timer?.endsAt === null ? t('Paused') : { normal: '', warn: t('Nearly over'), over: t('Over time') }[phase];
  return (
    <header className={`top ${timer ? '' : 'no-timer'}`}>
      <div className={`timer-face ${timer ? phase : ''}`} data-testid="speaker-timer" data-phase={timer ? phase : 'none'}>
        <span className="digits">{timer ? clockText(ms) : t('No timer')}</span>
        {timer && words && <span className="state" role="status">{words}</span>}
      </div>
      <p className="clock"><b data-testid="speaker-clock">{now.getHours()}:{String(now.getMinutes()).padStart(2, '0')}</b>{t('Time now')}</p>
    </header>
  );
}

const Words = ({ words }: { words: SlideWords }) => (
  <><h2>{words.label || words.reference}</h2><p className="current" data-testid="speaker-current">{words.text || words.label || t('No words')}</p>{words.translation && <p className="second">{words.translation}</p>}</>
);

function Notes({ notes }: { notes: string }) {
  const [size, setSize] = useState(() => { const n = Number(stored.get('notes-size')); return SIZES.includes(n) ? n : 22; });
  const at = SIZES.indexOf(size);
  const change = (by: 1 | -1) => { const next = SIZES[at + by]; if (next) { setSize(next); stored.set('notes-size', String(next)); } };
  return (
    <section className="notes" aria-label={t('Notes')} data-testid="speaker-notes">
      <header><h2>{t('Notes')}</h2>
        <button type="button" disabled={at === 0} aria-label={t('Smaller notes')} onClick={() => change(-1)} data-testid="notes-smaller">A−</button>
        <button type="button" disabled={at === SIZES.length - 1} aria-label={t('Larger notes')} onClick={() => change(1)} data-testid="notes-larger">A+</button>
      </header>
      <p className="body" style={{ fontSize: size }}>{notes}</p>
    </section>
  );
}

/** Read from two metres: the words are as large as the free space allows. Below MIN it scrolls instead. */
const [MAX, MIN, STEP] = [2.8, 0.5, 0.05];
const readable = (): number => (Math.min(innerWidth, innerHeight) < 600 ? 40 : 64);
function useFit(key: string) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!;
    const largest = (): void => {
      // While measuring, a word too long for the line counts as not fitting, so that no word is broken just to be larger.
      box.classList.add('measuring');
      for (let k = MAX; k >= MIN - 0.001; k -= STEP) {
        box.style.setProperty('--k', k.toFixed(2));
        if (box.scrollHeight <= box.clientHeight + 1 && (k <= 1 || box.scrollWidth <= box.clientWidth + 1)) break;
      }
      box.classList.remove('measuring');
    };
    const fit = () => {
      box.classList.remove('short-next');
      largest();
      const words = box.querySelector('.current');
      // What is said now matters more than what comes next.
      if (words && parseFloat(getComputedStyle(words).fontSize) < readable()) { box.classList.add('short-next'); largest(); }
    };
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [key]);
  return ref;
}

function Speaker({ view, lost }: { view: SpeakerView; lost: boolean }) {
  const upright = useUpright();
  const covered = view.live && (view.screen !== 'slides' || view.unseen !== null);
  const area = useFit(JSON.stringify([view.current, view.next, covered, lost, upright, !!view.notes, !!view.stageTimer]));
  return (
    <main className={`speaker ${upright ? 'upright' : ''} ${view.notes ? 'with-notes' : ''}`} data-testid="speaker">
      <Timer view={view} />
      <section ref={area} className="words-area" aria-label={t('On air')}>
        {lost && <p className="lost-line" role="alert" data-testid="lost">{t('No connection to the computer. This may be out of date.')}</p>}
        {covered && <p className="hidden-now">{t('Hidden from the congregation right now')}</p>}
        {view.live && view.current ? <Words words={view.current} /> : <p className="current muted" data-testid="speaker-current">{view.live ? t('No words') : t('Nothing is on air.')}</p>}
        {view.live && <div className="after"><h2>{t('Next')}</h2><p data-testid="speaker-next">{view.next ? view.next.text || view.next.label || t('No words') : t('This is the last slide.')}</p></div>}
      </section>
      {view.notes && <Notes key={view.notes} notes={view.notes} />}
      <footer className="items"><p data-testid="speaker-item">{view.item || view.title}</p><p className="muted">{view.nextItem && t('Then: {title}', { title: view.nextItem })}</p></footer>
    </main>
  );
}

function App() {
  const s = useConnection(connection);
  if (s.phase === 'pairing') return <Pairing connection={connection} title={t('Speaker view')} churchName={s.churchName} code={s.code} removed={s.removed} />;
  return s.view ? <Speaker view={s.view} lost={s.phase !== 'connected'} /> : <Waiting />;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
