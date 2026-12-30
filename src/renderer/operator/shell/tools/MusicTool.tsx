import { ListMusic, Music4, Pause, Play, Repeat, Repeat1, SkipBack, SkipForward, TrendingDown } from 'lucide-react';
import { useState } from 'react';
import { t } from '@shared/i18n';
import type { MusicState } from '@shared/live';
import { Button, IconButton, keepFocus } from '@/components/ui/button';
import { Range } from '@/components/ui/input';
import { Tip } from '@/components/ui/overlay';
import { Segmented } from '@/components/ui/toggle';
import { cn } from '@/lib/cn';
import { clock } from '@/lib/format';
import { chooseMusic, music, playMusic, useMusic } from '@/stores/music';
import { closeTool } from '@/stores/tools';
import { focusTool, ToolPanel } from './parts';

export function musicStatus(m: MusicState): string {
  if (m.problem) return m.problem;
  if (m.fading) return t('Fading out');
  if (m.playing && m.ducked) return t('Quieter during a clip');
  return m.playing ? t('Playing') : t('Paused');
}

const square = 'grid size-11 shrink-0 place-items-center rounded-sm text-ink hover:bg-hover disabled:text-muted/60 disabled:hover:bg-transparent';

function Seek({ m }: { m: MusicState }) {
  const [drag, setDrag] = useState<number | null>(null);
  const pos = drag ?? m.positionSec;
  const go = (sec: number) => { const to = Math.min(Math.max(0, sec), m.durationSec); setDrag(to); void music.seek(to).then(() => setDrag(null)); };
  return (
    <div className="flex items-center gap-2 tabular-nums">
      <span className="w-10 text-right">{clock(pos)}</span>
      <Range aria-label={t('Position in the music')} aria-valuetext={t('{time} of {planned}', { time: clock(pos), planned: clock(m.durationSec) })} className="flex-1" value={pos} max={m.durationSec || 1} step={0.5} disabled={!m.durationSec} data-testid="music-seek"
        onChange={setDrag} onPointerUp={(e) => { if (drag !== null) go(drag); e.currentTarget.blur(); }}
        onKeyDown={(e) => { const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 }[e.key]; if (by) { e.preventDefault(); go(pos + by); } }} />
      <span className="w-10 text-muted">{clock(m.durationSec)}</span>
    </div>
  );
}

function Panel({ m }: { m: MusicState }) {
  return (
    <>
      <p className={cn('-mt-2 text-muted', m.problem && 'text-warn')} role="status">{musicStatus(m)}</p>
      <Seek m={m} />
      <ol aria-label={t('Music queue')} className="max-h-52 overflow-y-auto rounded-sm border border-line">
        {m.tracks.map((track, i) => (
          <li key={`${i}:${track.mediaId}`} className="border-b border-line last:border-b-0">
            <button type="button" aria-current={i === m.index ? 'true' : undefined} onClick={() => void playMusic(m.tracks.map((x) => x.mediaId), i)} data-testid="music-track" className={cn('flex h-8 w-full items-center gap-2 px-2 text-left text-muted hover:bg-hover hover:text-ink', i === m.index && 'bg-raised font-medium text-ink')}>
              <span className="w-5 shrink-0 text-right tabular-nums">{i === m.index ? <Music4 size={13} className="ml-auto" aria-hidden /> : i + 1}</span><span className="min-w-0 flex-1 truncate">{track.name}</span>{track.durationSec !== null && <span className="shrink-0 text-xs tabular-nums">{clock(track.durationSec)}</span>}
            </button>
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-2">
        <IconButton repeat icon={SkipBack} label={t('Previous track')} onClick={() => void music.previous()} data-testid="music-previous" />
        <Segmented label={t('Repeat')} className="ml-auto" value={m.repeat} onChange={(r) => void music.repeat(r)} options={[{ value: 'off', label: t('Play once') }, { value: 'all', label: t('Repeat all'), icon: <Repeat size={15} aria-hidden /> }, { value: 'one', label: t('Repeat one'), icon: <Repeat1 size={15} aria-hidden /> }]} />
      </div>
      <div className="flex justify-between gap-2">
        <Button size="md" variant="ghost" onClick={() => { closeTool(); void music.stop().then(() => focusTool('music')); }} data-testid="music-stop">{t('Close the music')}</Button>
        <Button size="md" onClick={() => { closeTool(); void chooseMusic().then(() => focusTool('music')); }} data-testid="music-choose"><ListMusic size={15} aria-hidden />{t('Choose music…')}</Button>
      </div>
    </>
  );
}

/** Fixed width, with or without music, so nothing beside it moves. */
export function MusicTool() {
  const m = useMusic((s) => s.state);
  const [volume, setVolume] = useState<number | null>(null);
  const loaded = !!m?.tracks.length;
  const track = m?.tracks[m.index];
  return (
    <section aria-label={t('Background music')} data-testid="music-player" data-playing={!!m?.playing} className="flex w-[400px] shrink-0 items-center min-[1400px]:w-[480px]">
      {!loaded || !m ? (
        <button type="button" {...keepFocus} data-tool="music" onClick={() => void chooseMusic().then(() => focusTool('music'))} data-testid="music-choose" className="flex h-11 min-w-0 items-center gap-2 rounded-sm px-2.5 text-left hover:bg-hover">
          <Music4 size={17} className="shrink-0 text-muted" aria-hidden /><span className="min-w-0"><span className="block truncate">{t('Background music')}</span>{m?.problem && <span className="block truncate text-xs text-warn">{m.problem}</span>}</span>
        </button>
      ) : (
        <>
          <Tip label={m.playing ? t('Pause the music') : t('Play the music')} side="top"><button type="button" {...keepFocus} className={square} aria-label={m.playing ? t('Pause the music') : t('Play the music')} onClick={() => void music.toggle()} data-testid="music-toggle">{m.playing ? <Pause size={17} aria-hidden /> : <Play size={17} aria-hidden />}</button></Tip>
          <ToolPanel tool="music" title={t('Background music')} label={t('Background music: {name}. {state}', { name: track?.name ?? '', state: musicStatus(m) })} className="flex-1" trigger={<><Music4 size={17} className="shrink-0 text-muted" aria-hidden />
            <span className="min-w-0"><span className="block truncate font-medium">{track?.name}</span><span className={cn('block truncate text-xs text-muted', m.problem && 'text-warn')} data-testid="music-status">{musicStatus(m)}</span></span></>}>
            <Panel m={m} />
          </ToolPanel>
          <Tip label={t('Next track')} side="top"><button type="button" {...keepFocus} className={square} aria-label={t('Next track')} onClick={() => void music.next()} data-testid="music-next"><SkipForward size={17} aria-hidden /></button></Tip>
          <Tip label={t('Fade the music out')} side="top"><button type="button" {...keepFocus} className={square} aria-label={t('Fade the music out')} disabled={!m.playing || m.fading} onClick={() => void music.fadeOut()} data-testid="music-fade"><TrendingDown size={17} aria-hidden /></button></Tip>
          <Music4 size={14} className="ml-1 shrink-0 text-muted" aria-hidden />
          <Range aria-label={t('Music volume')} className="ml-1.5 h-11 w-16 shrink-0 min-[1400px]:w-28" step={0.05} value={volume ?? m.volume} onChange={(v) => { setVolume(v); void music.volume(v).then(() => setVolume(null)); }} data-testid="music-volume" />
        </>
      )}
    </section>
  );
}
