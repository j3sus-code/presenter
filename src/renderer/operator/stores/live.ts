import { t } from '@shared/i18n';
import { create } from 'zustand';
import type { DisplayInfo, LiveCommand, LiveScreen, LiveState, MediaProgress } from '@shared/live';
import type { Slide } from '@shared/model';
import { act, api } from '@/lib/api';
import { confirm } from './dialogs';

export interface PreviousSession { title: string; index: number; slideCount: number; savedAt: string }
interface LiveStore {
  state: LiveState | null; displays: DisplayInfo[]; progress: MediaProgress | null; previous: PreviousSession | null;
  /** When the current service item went on air, for the elapsed time. */
  since: { group: string; at: number } | null;
  /** Live, but the audience window is not showing it. Settles for a moment, so opening the window does not flash a warning. */
  dark: boolean;
}
export const useLive = create<LiveStore>(() => ({ state: null, displays: [], progress: null, previous: null, since: null, dark: false }));

export const liveGroup = (s: LiveState | null) => s?.playlist?.groups.find((g) => s.index >= g.start && s.index < g.start + g.count) ?? null;
export const onAirSlide = (s: LiveState | null): Slide | null => (s?.live ? (s.playlist?.slides[s.index] ?? null) : null);
/** The media the transport controls act on: foreground video or audio, not a background loop. */
export const slideMedia = (slide: Slide | null) => slide?.elements.find((e) => e.type === 'video') ?? null;

/** Something is meant for the audience: slides, a message or a countdown. */
export const isShowing = (s: LiveState | null | undefined): boolean => !!s && (s.live || !!s.message || !!s.countdown);
const unseen = (s: LiveState | null): boolean => !!s && isShowing(s) && (!s.output.open || s.output.health !== 'ok');
let darkTimer: ReturnType<typeof setTimeout> | undefined;
function watchOutput(): void {
  const { state, dark } = useLive.getState();
  if (unseen(state) === dark) { clearTimeout(darkTimer); darkTimer = undefined; return; }
  if (dark) { useLive.setState({ dark: false }); return; }
  darkTimer ??= setTimeout(() => { darkTimer = undefined; if (unseen(useLive.getState().state)) useLive.setState({ dark: true }); }, 400);
}
export const openAudience = (): void => void output(api.live.openOutput());
/** With the audience display gone and only the operator's left, opening the window means showing it here. */
export const useReopenLabel = (): string => useLive((s) => (s.state?.output.disconnected && s.displays.length === 1 ? t('Show on this screen') : t('Open audience window')));

function accept(next: LiveState): void {
  useLive.setState((s) => {
    if (s.state && next.revision < s.state.revision) return s;
    const group = next.live ? liveGroup(next) : null;
    const same = s.state?.index === next.index && s.state.playlist?.source.id === next.playlist?.source.id;
    return { state: next, since: group ? (s.since?.group === group.id ? s.since : { group: group.id, at: Date.now() }) : null, progress: same ? s.progress : null };
  });
  watchOutput();
}

export const refreshDisplays = (): Promise<unknown> => act(api.live.displays().then((displays) => useLive.setState({ displays })));

export async function startLive(): Promise<void> {
  api.on('live.state', accept);
  api.on('live.displays', (displays) => useLive.setState({ displays }));
  api.on('live.mediaProgress', (progress) => useLive.setState({ progress }));
  await Promise.all([
    act(api.live.state().then(accept)),
    refreshDisplays(),
    act(api.live.previousSession().then((previous) => useLive.setState({ previous }))),
  ]);
}

/** Resolves to the new state, or undefined when the command failed (already reported). */
export async function send(command: LiveCommand): Promise<LiveState | undefined> {
  const next = await act(api.live.command(command));
  if (next) accept(next);
  return next;
}
export const output = async (action: Promise<LiveState>): Promise<void> => { const next = await act(action); if (next) accept(next); };
/** Sending the active cover again would uncover, which is what a toggle button wants. */
export const cover = (screen: LiveScreen): void => { if (isShowing(useLive.getState().state)) void send({ type: 'screen', screen }); };
/** A countdown over the whole screen hides the slides just as black does. */
export const countdownCovers = (s: LiveState | null | undefined): boolean => !!s?.live && s.screen === 'slides' && s.countdown?.mode === 'full';
export const canRestore = (s: LiveState | null | undefined): boolean => !!s && isShowing(s) && (s.screen !== 'slides' || countdownCovers(s));
/** Brings the slides back, whatever hides them. */
export function restore(): void {
  const s = useLive.getState().state;
  if (!canRestore(s)) return;
  if (countdownCovers(s)) void output(api.timers.stop('audience'));
  else void send({ type: 'screen', screen: 'slides' });
}
export async function endLive(): Promise<void> {
  const now = useLive.getState().state;
  if (!isShowing(now)) return;
  // Without slides there is no place to lose, so nothing needs asking.
  if (!now?.live) { await send({ type: 'stop' }); return; }
  if (await confirm({ title: t('End the live session?'), body: t('The audience screen goes black. You can go live again at any time.'), confirm: t('End live session') })) await send({ type: 'stop' });
}
export async function resumePrevious(resume: boolean): Promise<void> {
  if (resume) {
    const next = await act(api.live.resumeSession());
    if (!next) return;
    accept(next);
  } else await act(api.live.discardSession());
  useLive.setState({ previous: null });
}
