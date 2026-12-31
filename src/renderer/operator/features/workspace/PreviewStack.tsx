import { t } from '@shared/i18n';
import type { LiveState, Playlist } from '@shared/live';
import type { Slide } from '@shared/model';
import { mediaUrl } from '@shared/contract';
import { Overlays } from '../../../render/Overlays';
import { BackgroundLayer, SlideView, StageBox } from '../../../render/SlideView';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { shownLabel, slideNumber } from '@/lib/format';
import { useData } from '@/stores/data';
import { countdownCovers, isShowing, onAirSlide, openAudience, useLive, useReopenLabel } from '@/stores/live';
import { liveIndexIn, usePlaylist, useWorkspace } from '@/stores/workspace';

type Tone = 'live' | 'next' | 'covered' | 'off';
const badge: Record<Tone, string> = { live: 'bg-live text-black', next: 'bg-next text-black', covered: 'bg-warn text-black', off: 'text-muted' };

function Frame({ title, note, tone, children, width, height, testId }: { title: string; note: string; tone: Tone; children: React.ReactNode; width: number; height: number; testId: string }) {
  return (
    <figure className="min-w-0 flex-1" data-testid={testId}>
      <figcaption className="mb-1.5 flex h-5 flex-wrap items-center gap-x-2 overflow-hidden"><span className={cn('shrink-0 rounded-[3px] font-semibold', tone !== 'off' && 'px-1.5', badge[tone])}>{title}</span><span className="min-w-0 flex-1 basis-10 truncate text-xs leading-5 text-muted">{note}</span></figcaption>
      <div className={cn('relative overflow-hidden rounded-sm border-2 bg-black', { live: 'border-live', next: 'border-next', covered: 'border-warn', off: 'border-line' }[tone])} style={{ aspectRatio: `${width}/${height}` }}>{children}</div>
    </figure>
  );
}

/** Something hides the slide on air: a cover, or a countdown over the whole screen. */
export const isCovered = (s: LiveState | null): boolean => !!s && (s.screen !== 'slides' || countdownCovers(s));
/** The one name for what the audience gets, used by the preview and the notes beneath it. */
export function onAirTitle(s: LiveState | null, dark: boolean): string {
  if (dark) return t('Not showing');
  if (s?.screen === 'slides' && isCovered(s)) return t('Countdown');
  return { slides: t('On air'), black: t('Black screen'), logo: t('Logo showing'), clear: t('Text cleared') }[s?.screen ?? 'slides'];
}

function OnAir({ state }: { state: LiveState | null }) {
  const logo = useData((s) => s.settings.logoMediaId);
  const dark = useLive((s) => s.dark);
  const reopenLabel = useReopenLabel();
  const slide = onAirSlide(state);
  const w = state?.playlist?.width ?? state?.countdown?.look.width ?? 1920;
  const h = state?.playlist?.height ?? state?.countdown?.look.height ?? 1080;
  if (!state || !isShowing(state)) return <Frame title={t('Off air')} note={t('Nothing is live')} tone="off" width={w} height={h} testId="preview-live"><p className="grid h-full place-items-center text-xs text-muted">{t('Nothing is shown')}</p></Frame>;
  if (dark) {
    const waiting = state.output.health === 'recovering';
    const lost = state.output.disconnected;
    return (
      <Frame title={t('Not showing')} note={waiting ? t('Restarting') : lost ? t('Display disconnected') : t('Audience window closed')} tone="covered" width={w} height={h} testId="preview-live">
        <div className="flex h-full flex-col items-center justify-center gap-1 p-0.5">{lost && <p className="text-center text-xs leading-4 text-warn" data-testid="preview-disconnected">{t('Plug the display back in')}</p>}{waiting ? <p className="text-xs text-muted">{t('The audience window is restarting')}</p> : <Button className="h-auto min-h-7 whitespace-normal border-warn px-2 py-1" onClick={openAudience} data-testid="preview-open-window">{reopenLabel}</Button>}</div>
      </Frame>
    );
  }
  const { screen, live, message, countdown } = state;
  const covered = isCovered(state);
  const title = onAirTitle(state, dark);
  const note = live ? shownLabel(slide?.label ?? '') || slideNumber(state.index) : countdown ? t('Countdown') : t('Message');
  return (
    <Frame title={title} note={note} tone={covered ? 'covered' : 'live'} width={w} height={h} testId="preview-live">
      {screen === 'slides' && slide && <SlideView slide={slide} width={w} height={h} mode="preview" />}
      {screen === 'clear' && slide && <div className="relative h-full"><BackgroundLayer background={slide.background} mode="preview" /></div>}
      {screen === 'logo' && (logo ? <img src={mediaUrl(logo)} alt={t('Church logo')} className="size-full object-contain p-[12%]" /> : <p className="grid h-full place-items-center px-2 text-center text-xs text-muted">{t('No logo is set. Choose one in Settings.')}</p>)}
      {(message || countdown) && <div className="absolute inset-0"><StageBox width={w} height={h}><Overlays message={message} countdown={screen === 'logo' ? null : countdown} width={w} height={h} hidden={screen === 'black'} /></StageBox></div>}
    </Frame>
  );
}

export interface Upcoming { kind: 'next' | 'selected'; playlist: Playlist | null; index: number; slide: Slide | null }
export const upcomingTitle = (kind: Upcoming['kind']): string => (kind === 'next' ? t('Next') : t('Selected'));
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
    return { kind: 'next', playlist: live.playlist, index, slide: live.playlist.slides[index] ?? null };
  }
  return { kind: 'selected', playlist, index: cursor, slide: playlist?.slides[cursor] ?? null };
}

export function PreviewStack({ stacked }: { stacked: boolean }) {
  const state = useLive((s) => s.state);
  const { kind, playlist: size, index, slide } = useUpcoming();
  return (
    <div className={cn('flex gap-3 p-3', stacked && 'flex-col')}>
      <OnAir state={state} />
      <Frame title={upcomingTitle(kind)} note={slide ? shownLabel(slide.label) || slideNumber(index) : kind === 'next' ? t('End of the slides') : t('Nothing selected')} tone={slide ? 'next' : 'off'} width={size?.width ?? 1920} height={size?.height ?? 1080} testId="preview-next">
        {slide && size ? <SlideView slide={slide} width={size.width} height={size.height} mode="thumb" /> : <p className="grid h-full place-items-center text-xs text-muted">{kind === 'next' ? t('Last slide') : ''}</p>}
      </Frame>
    </div>
  );
}
