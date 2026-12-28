import type { LiveState, Playlist } from '@shared/live';
import type { Slide } from '@shared/model';
import { mediaUrl } from '@shared/contract';
import { BackgroundLayer, SlideView } from '../../../render/SlideView';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { useData } from '@/stores/data';
import { onAirSlide, openAudience, useLive } from '@/stores/live';
import { liveIndexIn, usePlaylist, useWorkspace } from '@/stores/workspace';

type Tone = 'live' | 'next' | 'covered' | 'off';
const badge: Record<Tone, string> = { live: 'bg-live text-black', next: 'bg-next text-black', covered: 'bg-warn text-black', off: 'text-muted' };

function Frame({ title, note, tone, children, width, height, testId }: { title: string; note: string; tone: Tone; children: React.ReactNode; width: number; height: number; testId: string }) {
  return (
    <figure className="min-w-0 flex-1" data-testid={testId}>
      <figcaption className="mb-1.5 flex h-5 items-center gap-2"><span className={cn('shrink-0 rounded-[3px] font-semibold', tone !== 'off' && 'px-1.5', badge[tone])}>{title}</span><span className="truncate text-xs text-muted">{note}</span></figcaption>
      <div className={cn('relative overflow-hidden rounded-sm border-2 bg-black', { live: 'border-live', next: 'border-next', covered: 'border-warn', off: 'border-line' }[tone])} style={{ aspectRatio: `${width}/${height}` }}>{children}</div>
    </figure>
  );
}

function OnAir({ state }: { state: LiveState | null }) {
  const logo = useData((s) => s.settings.logoMediaId);
  const dark = useLive((s) => s.dark);
  const slide = onAirSlide(state);
  const w = state?.playlist?.width ?? 1920;
  const h = state?.playlist?.height ?? 1080;
  if (!state?.live) return <Frame title="Off air" note="Nothing is live" tone="off" width={w} height={h} testId="preview-live"><p className="grid h-full place-items-center text-xs text-muted">Nothing is shown</p></Frame>;
  if (dark) {
    const waiting = state.output.health === 'recovering';
    return (
      <Frame title="Not showing" note={waiting ? 'Restarting' : 'Audience window closed'} tone="covered" width={w} height={h} testId="preview-live">
        <div className="grid h-full place-items-center p-1">{waiting ? <p className="text-xs text-muted">The audience window is restarting</p> : <Button className="h-auto min-h-7 whitespace-normal border-warn px-2 py-1" onClick={openAudience} data-testid="preview-open-window">Open audience window</Button>}</div>
      </Frame>
    );
  }
  const { screen } = state;
  return (
    <Frame title={{ slides: 'On air', black: 'Black screen', logo: 'Logo showing', clear: 'Text cleared' }[screen]} note={slide?.label || `Slide ${state.index + 1}`} tone={screen === 'slides' ? 'live' : 'covered'} width={w} height={h} testId="preview-live">
      {screen === 'slides' && <SlideView slide={slide} width={w} height={h} mode="preview" />}
      {screen === 'clear' && slide && <div className="relative h-full"><BackgroundLayer background={slide.background} mode="preview" /></div>}
      {screen === 'logo' && (logo ? <img src={mediaUrl(logo)} alt="Church logo" className="size-full object-contain p-[12%]" /> : <p className="grid h-full place-items-center px-2 text-center text-xs text-muted">No logo is set. Choose one in Settings.</p>)}
    </Frame>
  );
}

export interface Upcoming { title: 'Next' | 'Selected'; playlist: Playlist | null; index: number; slide: Slide | null }
/** "Next" is what the Next button will show; anything else the operator has picked is "Selected". */
export function useUpcoming(): Upcoming {
  const state = useLive((s) => s.state);
  const playlist = usePlaylist();
  const cursor = useWorkspace((s) => s.cursor);
  const mode = useWorkspace((s) => s.mode);
  const live = state?.live ? state : null;
  const here = liveIndexIn(playlist, live);
  if (live?.playlist && here >= 0 && (mode === 'edit' || cursor === here || cursor === here + 1)) {
    // Announcement loops start again by themselves after the last slide.
    const last = live.index === live.playlist.slides.length - 1;
    const index = last && live.playlist.groups.every((g) => g.kind === 'announcement') ? 0 : live.index + 1;
    return { title: 'Next', playlist: live.playlist, index, slide: live.playlist.slides[index] ?? null };
  }
  return { title: 'Selected', playlist, index: cursor, slide: playlist?.slides[cursor] ?? null };
}

export function PreviewStack({ stacked }: { stacked: boolean }) {
  const state = useLive((s) => s.state);
  const { title, playlist: size, index, slide } = useUpcoming();
  return (
    <div className={cn('flex gap-3 p-3', stacked && 'flex-col')}>
      <OnAir state={state} />
      <Frame title={title} note={slide ? slide.label || `Slide ${index + 1}` : title === 'Next' ? 'End of the slides' : 'Nothing selected'} tone={slide ? 'next' : 'off'} width={size?.width ?? 1920} height={size?.height ?? 1080} testId="preview-next">
        {slide && size ? <SlideView slide={slide} width={size.width} height={size.height} mode="thumb" /> : <p className="grid h-full place-items-center text-xs text-muted">{title === 'Next' ? 'Last slide' : ''}</p>}
      </Frame>
    </div>
  );
}
