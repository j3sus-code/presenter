import type { LiveState } from '@shared/live';
import type { Slide } from '@shared/model';
import { mediaUrl } from '@shared/contract';
import { BackgroundLayer, SlideView } from '../../../render/SlideView';
import { cn } from '@/lib/cn';
import { useData } from '@/stores/data';
import { onAirSlide, useLive } from '@/stores/live';
import { liveIndexIn, usePlaylist, useWorkspace } from '@/stores/workspace';

function Frame({ title, note, tone, children, width, height, testId }: { title: string; note: string; tone: 'live' | 'next' | 'covered' | 'off'; children: React.ReactNode; width: number; height: number; testId: string }) {
  return (
    <figure className="min-w-0 flex-1" data-testid={testId}>
      <figcaption className="mb-1 flex items-baseline gap-2"><span className={cn('shrink-0 font-semibold', tone === 'live' && 'text-live', tone === 'next' && 'text-next', tone === 'covered' && 'text-warn', tone === 'off' && 'text-muted')}>{title}</span><span className="truncate text-xs text-muted">{note}</span></figcaption>
      <div className={cn('overflow-hidden rounded-sm border-2 bg-black', { live: 'border-live', next: 'border-next', covered: 'border-warn', off: 'border-line' }[tone])} style={{ aspectRatio: `${width}/${height}` }}>{children}</div>
    </figure>
  );
}

function OnAir({ state }: { state: LiveState | null }) {
  const logo = useData((s) => s.settings.logoMediaId);
  const slide = onAirSlide(state);
  const w = state?.playlist?.width ?? 1920;
  const h = state?.playlist?.height ?? 1080;
  if (!state?.live) return <Frame title="On air" note="Nothing is live" tone="off" width={w} height={h} testId="preview-live"><p className="grid h-full place-items-center text-xs text-muted">Off air</p></Frame>;
  const { screen } = state;
  return (
    <Frame title={{ slides: 'On air', black: 'Black screen', logo: 'Logo showing', clear: 'Text cleared' }[screen]} note={slide?.label || `Slide ${state.index + 1}`} tone={screen === 'slides' ? 'live' : 'covered'} width={w} height={h} testId="preview-live">
      {screen === 'slides' && <SlideView slide={slide} width={w} height={h} mode="preview" />}
      {screen === 'clear' && slide && <div className="relative h-full"><BackgroundLayer background={slide.background} mode="preview" /></div>}
      {screen === 'logo' && (logo ? <img src={mediaUrl(logo)} alt="Church logo" className="size-full object-contain p-[12%]" /> : <p className="grid h-full place-items-center px-2 text-center text-xs text-muted">No logo is set. Choose one in Settings.</p>)}
    </Frame>
  );
}

export function PreviewStack({ stacked }: { stacked: boolean }) {
  const state = useLive((s) => s.state);
  const playlist = usePlaylist();
  const cursor = useWorkspace((s) => s.cursor);
  const mode = useWorkspace((s) => s.mode);
  const live = state?.live ? state : null;
  const here = liveIndexIn(playlist, live);
  // Announcement loops start again by themselves after the last slide.
  const loops = !!live?.playlist?.groups.every((g) => g.kind === 'announcement');
  const count = live?.playlist?.slides.length ?? 0;
  const after = !live ? -1 : loops && live.index === count - 1 ? 0 : live.index + 1;
  // "Next" is what the Next button will show; anything else the operator has picked is "Selected".
  const isNext = !!live && here >= 0 && (mode === 'edit' || cursor === here || cursor === here + 1);
  const slide: Slide | null = isNext ? (live.playlist?.slides[after] ?? null) : (playlist?.slides[cursor] ?? null);
  const index = isNext ? after : cursor;
  const size = isNext ? live.playlist : playlist;
  return (
    <div className={cn('flex gap-3 p-3', stacked && 'flex-col')}>
      <OnAir state={state} />
      <Frame title={isNext ? 'Next' : 'Selected'} note={slide ? slide.label || `Slide ${index + 1}` : isNext ? 'End of the slides' : 'Nothing selected'} tone={slide ? 'next' : 'off'} width={size?.width ?? 1920} height={size?.height ?? 1080} testId="preview-next">
        {slide && size ? <SlideView slide={slide} width={size.width} height={size.height} mode="thumb" /> : <p className="grid h-full place-items-center text-xs text-muted">{isNext ? 'Last slide' : ''}</p>}
      </Frame>
    </div>
  );
}
