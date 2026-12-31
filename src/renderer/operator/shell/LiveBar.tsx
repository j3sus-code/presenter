import { t } from '@shared/i18n';
import { ChevronLeft, ChevronRight, CircleStop, Church, Eraser, GalleryThumbnails, Monitor, Pause, Play, RefreshCw, Send, Square, Undo2, Volume2, VolumeX, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { LiveScreen, LiveState } from '@shared/live';
import type { ShortcutAction } from '@shared/model';
import { keepFocus } from '@/components/ui/button';
import { Range } from '@/components/ui/input';
import { Tip } from '@/components/ui/overlay';
import { cn } from '@/lib/cn';
import { hintOf } from '@/lib/commands';
import { clock, shownName } from '@/lib/format';
import { useData } from '@/stores/data';
import { canRestore, cover, endLive, isShowing, liveGroup, onAirSlide, openAudience, restore, send, slideMedia, useLive, useReopenLabel } from '@/stores/live';
import { go, useNav } from '@/stores/nav';
import { sendSelected, showLive, step, updateLive, usePlaylist, useWorkspace } from '@/stores/workspace';
import { OutputPopover } from './OutputPopover';
import { ToolStrip } from './tools/ToolStrip';

const covered = (): Record<Exclude<LiveScreen, 'slides'>, string> => ({ black: t('Black screen'), logo: t('Logo showing'), clear: t('Text cleared') });

interface Described { state: string; tone: 'off' | 'live' | 'covered' | 'dark'; what: string; at: string }
function describe(s: LiveState | null, dark: boolean): Described {
  if (!s || !isShowing(s)) return { state: t('Off air'), tone: 'off', what: t('Nothing is being shown'), at: '' };
  // Without slides a message or a countdown can still be up by itself.
  const overlay = s.countdown ? t('Countdown') : t('Message');
  const slides = s.live && s.playlist ? s.playlist : null;
  const what = slides ? shownName(liveGroup(s)?.title ?? slides.title) : overlay;
  const at = slides ? t('Slide {n} of {total}', { n: s.index + 1, total: slides.slides.length }) : '';
  if (dark && s.output.disconnected) return { state: t('Disconnected'), tone: 'dark', what: t('Plug the display back in'), at: [what, at].filter(Boolean).join(', ') };
  if (dark) return { state: t('Not showing'), tone: 'dark', what: { ok: t('The audience window is closed'), recovering: t('The audience window is restarting'), failed: t('The audience window has stopped') }[s.output.health], at: [what, at].filter(Boolean).join(', ') };
  if (s.screen !== 'slides') return { state: covered()[s.screen], tone: 'covered', what, at };
  if (slides && s.countdown?.mode === 'full') return { state: t('Countdown'), tone: 'covered', what, at };
  return { state: t('On air'), tone: 'live', what, at };
}

function BarButton({ icon: Icon, label, action, className, testId, ...props }: { icon: LucideIcon; label: string; action?: ShortcutAction; testId: string } & React.ComponentProps<'button'>) {
  useData((s) => s.settings.shortcuts);
  return (
    <Tip label={label} hint={action && hintOf(action)} side="top">
      <button type="button" data-testid={testId} {...keepFocus} {...props}
        className={cn('flex h-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-sm border border-line bg-raised px-0.5 text-xs hover:bg-hover disabled:text-muted/60 disabled:hover:bg-raised aria-pressed:border-warn aria-pressed:text-warn', className)}>
        <Icon size={18} aria-hidden />{label}
      </button>
    </Tip>
  );
}

function Transport({ state }: { state: LiveState }) {
  const el = slideMedia(onAirSlide(state));
  const progress = useLive((s) => s.progress);
  const media = useData((s) => s.media);
  const [drag, setDrag] = useState<number | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  if (!el) return null;
  const asset = media.find((m) => m.id === el.mediaId);
  const at = progress?.mediaId === el.mediaId ? progress : null;
  const duration = at?.durationSec || asset?.durationSec || 0;
  const pos = drag ?? at?.positionSec ?? 0;
  const { playing, muted, volume } = state.transport;
  const patch = (p: Extract<Parameters<typeof send>[0], { type: 'transport' }>['patch']) => void send({ type: 'transport', patch: p });
  const seekTo = (sec: number) => {
    const to = Math.min(Math.max(0, sec), duration);
    setDrag(to);
    patch({ seekSec: to });
    // Hold the new position until playback reports it, which takes longer while the clip is still loading.
    clearTimeout(settle.current);
    settle.current = setTimeout(() => setDrag(null), at ? 600 : 3000);
  };
  const seekKeys = (e: KeyboardEvent) => {
    const to = { ArrowRight: pos + 5, ArrowUp: pos + 5, ArrowLeft: pos - 5, ArrowDown: pos - 5, PageUp: pos + 30, PageDown: pos - 30, Home: 0, End: duration }[e.key];
    if (to !== undefined) { e.preventDefault(); seekTo(to); }
  };
  const button = 'grid size-11 shrink-0 place-items-center rounded-sm text-ink hover:bg-hover';
  return (
    <div role="group" aria-label={t('Media on this slide')} className="flex h-12 items-center gap-2 border-b border-line px-3" data-testid="transport">
      <button type="button" className={button} {...keepFocus} aria-label={playing ? t('Pause') : t('Play')} data-testid="transport-play" onClick={() => patch({ playing: !playing })}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
      <span className="w-44 truncate">{asset?.name ?? t('Media')}</span>
      <span className="w-12 text-right tabular-nums">{clock(pos)}</span>
      <Range aria-label={t('Position')} aria-valuetext={t('{time} of {planned}', { time: clock(pos), planned: clock(duration) })} className="h-11 flex-1" value={pos} max={duration || 1} step={0.1} disabled={!duration} data-testid="transport-seek"
        onChange={(v) => { clearTimeout(settle.current); setDrag(v); }} onKeyDown={seekKeys} onPointerUp={(e) => { if (drag !== null) seekTo(drag); e.currentTarget.blur(); }} />
      <span className="w-12 tabular-nums text-muted">{clock(duration)}</span>
      <button type="button" className={button} {...keepFocus} aria-label={muted ? t('Unmute') : t('Mute')} aria-pressed={muted} data-testid="transport-mute" onClick={() => patch({ muted: !muted })}>{muted ? <VolumeX size={18} className="text-warn" /> : <Volume2 size={18} />}</button>
      <Range aria-label={t('Volume')} className="h-11 w-28" step={0.05} value={volume} onChange={(v) => patch({ volume: v })} data-testid="transport-volume" />
    </div>
  );
}

/**
 * Every control has a fixed width and only the status area on the left flexes, so nothing the operator reaches for ever moves.
 */
export function LiveBar() {
  const state = useLive((s) => s.state);
  const dark = useLive((s) => s.dark);
  const reopenLabel = useReopenLabel();
  const pending = useWorkspace((s) => s.pending);
  const cursor = useWorkspace((s) => s.cursor);
  const here = useNav((s) => s.page === 'workspace');
  const playlist = usePlaylist();
  const d = describe(state, dark);
  const live = !!state?.live;
  const showing = isShowing(state);
  const count = live ? (state.playlist?.slides.length ?? 0) : (playlist?.slides.length ?? 0);
  const at = live ? state.index : cursor;
  const canSend = !!playlist?.slides[cursor];
  const elsewhere = !here && !!playlist;
  const toggle = (screen: Exclude<LiveScreen, 'slides'>, label: string, icon: LucideIcon) => (
    <BarButton icon={icon} label={label} action={screen} testId={`live-${screen}`} className="w-14" disabled={screen === 'clear' ? !live : !showing} aria-pressed={showing && state?.screen === screen} onClick={(e) => { if (e.detail < 2) void cover(screen); }} />
  );
  // Announced a moment later, so fast stepping reads out only the slide it ends on.
  const [spoken, setSpoken] = useState('');
  const sentence = [d.state, d.what, d.at].filter(Boolean).join('. ');
  useEffect(() => { const x1 = setTimeout(() => setSpoken(sentence), 300); return () => clearTimeout(x1); }, [sentence]);
  const reopen = dark && state?.output.health !== 'recovering';
  const slot = 'flex h-11 shrink-0 items-center gap-2 rounded-sm border border-warn px-2.5 font-medium hover:bg-hover';
  return (
    <section aria-label={t('Live controls')} className={cn('shrink-0 border-t-2 border-line bg-panel', d.tone === 'live' && 'border-live', (d.tone === 'covered' || d.tone === 'dark') && 'border-warn')} data-testid="live-bar">
      <p role="status" className="sr-only">{spoken}</p>
      {state && live && <Transport state={state} />}
      <ToolStrip />
      <div className="flex h-18 items-center gap-2 px-3">
        <div className="flex min-w-0 flex-1 basis-0 items-center gap-2">
          <button type="button" {...keepFocus} onClick={() => void showLive()} disabled={!live} data-testid="live-status" data-state={d.tone} title={live ? [d.what, d.at].join('. ') : undefined}
            className="flex h-12 min-w-0 items-center gap-2.5 rounded-sm px-1 text-left enabled:hover:bg-hover">
            <span className={cn('flex min-h-7 shrink-0 items-center rounded-sm border border-line px-2.5 font-semibold text-muted', reopen && 'max-[1399px]:max-w-28 max-[1399px]:px-2 max-[1399px]:leading-4', d.tone === 'live' && 'border-live bg-live text-black', (d.tone === 'covered' || d.tone === 'dark') && 'border-warn bg-warn text-black')}>{d.state}</span>
            <span className={cn('min-w-0', reopen && 'max-[1399px]:hidden')}><span className="block truncate">{d.what}</span>{d.at && <span className="block truncate text-xs tabular-nums text-muted">{d.at}</span>}</span>
          </button>
          {reopen ? <button type="button" {...keepFocus} onClick={openAudience} data-testid="live-open-window" className={slot}><Monitor size={16} className="text-warn max-[1279px]:hidden" aria-hidden /><span className="max-w-32 text-left leading-4 min-[1400px]:max-w-none">{reopenLabel}</span></button>
            : pending && live && <button type="button" {...keepFocus} onClick={() => void updateLive()} data-testid="live-update" title={t('Edited since going live')} className={slot}><RefreshCw size={16} className="text-warn max-[1279px]:hidden" aria-hidden /><span className="max-w-20 text-left leading-4 min-[1400px]:max-w-none">{t('Update live')}</span></button>}
        </div>
        <div className="flex shrink-0 gap-1.5">
          <BarButton icon={ChevronLeft} label={t('Previous')} action="previous" testId="live-prev" className="w-16" disabled={!count || at <= 0} onClick={() => step(-1)} />
          <BarButton icon={ChevronRight} label={t('Next')} action="next" testId="live-next" className="w-22" disabled={!count || at >= count - 1} onClick={() => step(1)} />
          <Tip label={elsewhere ? t('Go back to the slides of {title}', { title: playlist.title }) : live ? t('Send the selected slide to the screen') : t('Show the selected slide to the audience')} hint={elsewhere ? undefined : hintOf('goLive')} side="top">
            <button type="button" {...keepFocus} disabled={!elsewhere && !canSend} onClick={() => void (elsewhere ? go('workspace') : sendSelected())} data-testid="live-go" data-action={elsewhere ? 'open' : 'send'}
              className={cn('flex h-12 w-32 items-center justify-center gap-2 rounded-sm bg-live px-1.5 text-left leading-4 font-semibold text-black hover:bg-live/90 disabled:bg-raised disabled:text-muted/60', elsewhere && 'border border-line bg-raised text-ink hover:bg-hover')}>
              {elsewhere ? <GalleryThumbnails size={17} aria-hidden /> : <Send size={17} aria-hidden />}{elsewhere ? t('Go to slides') : live ? t('Send slide') : t('Go live')}
            </button>
          </Tip>
        </div>
        <div className="mx-1 h-10 w-px shrink-0 bg-line" />
        <div role="group" aria-label={t('Cover the screen')} className="flex shrink-0 gap-1.5">
          {toggle('black', t('Black'), Square)}{toggle('clear', t('Clear'), Eraser)}{toggle('logo', t('Logo'), Church)}
          <BarButton icon={Undo2} label={t('Restore')} action="restore" testId="live-restore" className="w-15" disabled={!canRestore(state)} onClick={restore} />
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1.5">
          <OutputPopover />
          <BarButton icon={CircleStop} label={t('End')} testId="live-end" className="w-14" disabled={!showing} onClick={() => void endLive()} />
        </div>
      </div>
    </section>
  );
}
