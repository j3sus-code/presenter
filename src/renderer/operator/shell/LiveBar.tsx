import { ChevronLeft, ChevronRight, CircleStop, Church, Eraser, Pause, Play, RefreshCw, Send, Square, Undo2, Volume2, VolumeX, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LiveScreen, LiveState } from '@shared/live';
import type { ShortcutAction } from '@shared/model';
import { keepFocus } from '@/components/ui/button';
import { Range } from '@/components/ui/input';
import { Tip } from '@/components/ui/overlay';
import { cn } from '@/lib/cn';
import { hintOf } from '@/lib/commands';
import { clock } from '@/lib/format';
import { useData } from '@/stores/data';
import { cover, endLive, liveGroup, onAirSlide, restore, send, slideMedia, useLive } from '@/stores/live';
import { sendSelected, showLive, step, updateLive, usePlaylist, useWorkspace } from '@/stores/workspace';
import { OutputPopover } from './OutputPopover';

const covered: Record<Exclude<LiveScreen, 'slides'>, string> = { black: 'Black screen', logo: 'Logo showing', clear: 'Text cleared' };

function describe(s: LiveState | null): { state: string; tone: 'off' | 'live' | 'covered'; what: string; at: string } {
  if (!s?.live || !s.playlist) return { state: 'Off air', tone: 'off', what: 'Nothing is being shown', at: '' };
  const what = liveGroup(s)?.title ?? s.playlist.title;
  const at = `Slide ${s.index + 1} of ${s.playlist.slides.length}`;
  return s.screen === 'slides' ? { state: 'On air', tone: 'live', what, at } : { state: covered[s.screen], tone: 'covered', what, at };
}

function BarButton({ icon: Icon, label, action, className, testId, ...props }: { icon: LucideIcon; label: string; action?: ShortcutAction; testId: string } & React.ComponentProps<'button'>) {
  useData((s) => s.settings.shortcuts);
  return (
    <Tip label={label} hint={action && hintOf(action)} side="top">
      <button type="button" data-testid={testId} {...keepFocus} {...props}
        className={cn('flex h-12 min-w-14 flex-col items-center justify-center gap-0.5 rounded-sm border border-line bg-raised px-2 text-xs hover:bg-hover disabled:text-muted/60 disabled:hover:bg-raised aria-pressed:border-warn aria-pressed:text-warn', className)}>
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
  if (!el) return null;
  const asset = media.find((m) => m.id === el.mediaId);
  const at = progress?.mediaId === el.mediaId ? progress : null;
  const duration = at?.durationSec || asset?.durationSec || 0;
  const pos = drag ?? at?.positionSec ?? 0;
  const { playing, muted, volume } = state.transport;
  const patch = (p: Extract<Parameters<typeof send>[0], { type: 'transport' }>['patch']) => void send({ type: 'transport', patch: p });
  const button = 'grid size-11 shrink-0 place-items-center rounded-sm text-ink hover:bg-hover';
  return (
    <div role="group" aria-label="Media on this slide" className="flex h-12 items-center gap-2 border-b border-line px-3" data-testid="transport">
      <button type="button" className={button} {...keepFocus} aria-label={playing ? 'Pause' : 'Play'} data-testid="transport-play" onClick={() => patch({ playing: !playing })}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
      <span className="w-44 truncate">{asset?.name ?? 'Media'}</span>
      <span className="w-12 text-right tabular-nums">{clock(pos)}</span>
      <Range aria-label="Position" aria-valuetext={`${clock(pos)} of ${clock(duration)}`} className="h-11 flex-1" value={pos} max={duration || 1} step={0.1} disabled={!duration} data-testid="transport-seek"
        onChange={setDrag} onPointerUp={(e) => { if (drag !== null) patch({ seekSec: drag }); setDrag(null); e.currentTarget.blur(); }} onKeyUp={() => { if (drag !== null) patch({ seekSec: drag }); setDrag(null); }} />
      <span className="w-12 tabular-nums text-muted">{clock(duration)}</span>
      <button type="button" className={button} {...keepFocus} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} data-testid="transport-mute" onClick={() => patch({ muted: !muted })}>{muted ? <VolumeX size={18} className="text-warn" /> : <Volume2 size={18} />}</button>
      <Range aria-label="Volume" className="h-11 w-28" value={volume} onChange={(v) => patch({ volume: v })} data-testid="transport-volume" />
    </div>
  );
}

export function LiveBar() {
  const state = useLive((s) => s.state);
  const pending = useWorkspace((s) => s.pending);
  const cursor = useWorkspace((s) => s.cursor);
  const playlist = usePlaylist();
  const d = describe(state);
  const live = !!state?.live;
  const count = live ? (state.playlist?.slides.length ?? 0) : (playlist?.slides.length ?? 0);
  const at = live ? state.index : cursor;
  const canSend = !!playlist?.slides[cursor];
  const toggle = (screen: Exclude<LiveScreen, 'slides'>, label: string, icon: LucideIcon) => (
    <BarButton icon={icon} label={label} action={screen} testId={`live-${screen}`} disabled={!live} aria-pressed={live && state.screen === screen} onClick={() => cover(screen)} />
  );
  // Announced a moment later, so fast stepping reads out only the slide it ends on.
  const [spoken, setSpoken] = useState('');
  const sentence = [d.state, d.what, d.at].filter(Boolean).join('. ');
  useEffect(() => { const t = setTimeout(() => setSpoken(sentence), 300); return () => clearTimeout(t); }, [sentence]);
  return (
    <section aria-label="Live controls" className={cn('shrink-0 border-t-2 border-line bg-panel', d.tone === 'live' && 'border-live', d.tone === 'covered' && 'border-warn')} data-testid="live-bar">
      <p role="status" className="sr-only">{spoken}</p>
      {state && live && <Transport state={state} />}
      <div className="flex h-18 items-center gap-2 px-3">
        <div className="flex min-w-40 flex-1 basis-0"><button type="button" {...keepFocus} onClick={() => void showLive()} disabled={!live} data-testid="live-status" data-state={d.tone} title={live ? 'Show what is on air' : undefined}
          className="flex h-12 min-w-0 items-center gap-3 rounded-sm px-1.5 text-left enabled:hover:bg-hover">
          <span className={cn('flex h-7 shrink-0 items-center rounded-sm border border-line px-2.5 font-semibold text-muted', d.tone === 'live' && 'border-live bg-live text-black', d.tone === 'covered' && 'border-warn bg-warn text-black')}>{d.state}</span>
          <span className="min-w-0"><span className="block truncate">{d.what}</span>{d.at && <span className="block truncate text-xs tabular-nums text-muted">{d.at}</span>}</span>
        </button></div>
        {pending && live && <button type="button" {...keepFocus} onClick={() => void updateLive()} data-testid="live-update" className="flex h-12 shrink-0 items-center gap-2 rounded-sm border border-warn px-3 text-left hover:bg-hover"><RefreshCw size={16} className="text-warn" aria-hidden /><span><span className="block font-medium">Update live</span><span className="block text-xs text-muted max-[1279px]:hidden">Edited since going live</span></span></button>}
        <div className="flex shrink-0 gap-1.5">
          <BarButton icon={ChevronLeft} label="Previous" action="previous" testId="live-prev" className="min-w-18" disabled={!count || at <= 0} onClick={() => step(-1)} />
          <BarButton icon={ChevronRight} label="Next" action="next" testId="live-next" className="min-w-22" disabled={!count || at >= count - 1} onClick={() => step(1)} />
          <Tip label={live ? 'Send the selected slide to the screen' : 'Show the selected slide to the audience'} hint={hintOf('goLive')} side="top">
            <button type="button" {...keepFocus} disabled={!canSend} onClick={() => void sendSelected()} data-testid="live-go"
              className="flex h-12 min-w-30 items-center justify-center gap-2 rounded-sm bg-live px-4 text-md font-semibold text-black hover:bg-live/90 disabled:bg-raised disabled:text-muted/60">
              <Send size={17} aria-hidden />{live ? 'Send slide' : 'Go live'}
            </button>
          </Tip>
        </div>
        <div className="mx-1 h-10 w-px shrink-0 bg-line" />
        <div role="group" aria-label="Cover the screen" className="flex shrink-0 gap-1.5">
          {toggle('black', 'Black', Square)}{toggle('clear', 'Clear', Eraser)}{toggle('logo', 'Logo', Church)}
          <BarButton icon={Undo2} label="Restore" action="restore" testId="live-restore" disabled={!live || state.screen === 'slides'} onClick={restore} />
        </div>
        <div className="flex min-w-0 flex-[0.8] basis-0 items-center justify-end gap-1.5 max-[1279px]:flex-none">
          <OutputPopover />
          <BarButton icon={CircleStop} label="End" testId="live-end" disabled={!live} onClick={() => void endLive()} />
        </div>
      </div>
    </section>
  );
}
