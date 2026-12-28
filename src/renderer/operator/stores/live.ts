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
}
export const useLive = create<LiveStore>(() => ({ state: null, displays: [], progress: null, previous: null, since: null }));

export const liveGroup = (s: LiveState | null) => s?.playlist?.groups.find((g) => s.index >= g.start && s.index < g.start + g.count) ?? null;
export const onAirSlide = (s: LiveState | null): Slide | null => (s?.live ? (s.playlist?.slides[s.index] ?? null) : null);
/** The media the transport controls act on: foreground video or audio, not a background loop. */
export const slideMedia = (slide: Slide | null) => slide?.elements.find((e) => e.type === 'video') ?? null;

function accept(next: LiveState): void {
  useLive.setState((s) => {
    if (s.state && next.revision < s.state.revision) return s;
    const group = next.live ? liveGroup(next) : null;
    const same = s.state?.index === next.index && s.state.playlist?.source.id === next.playlist?.source.id;
    return { state: next, since: group ? (s.since?.group === group.id ? s.since : { group: group.id, at: Date.now() }) : null, progress: same ? s.progress : null };
  });
}

export async function startLive(): Promise<void> {
  api.on('live.state', accept);
  api.on('live.displays', (displays) => useLive.setState({ displays }));
  api.on('live.mediaProgress', (progress) => useLive.setState({ progress }));
  await Promise.all([
    act(api.live.state().then(accept)),
    act(api.live.displays().then((displays) => useLive.setState({ displays }))),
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
export const cover = (screen: LiveScreen): void => { if (useLive.getState().state?.live) void send({ type: 'screen', screen }); };
export const restore = (): void => { const s = useLive.getState().state; if (s?.live && s.screen !== 'slides') void send({ type: 'screen', screen: 'slides' }); };
export async function endLive(): Promise<void> {
  if (!useLive.getState().state?.live) return;
  if (await confirm({ title: 'End the live session?', body: 'The audience screen goes black. You can go live again at any time.', confirm: 'End live session' })) await send({ type: 'stop' });
}
export async function resumePrevious(resume: boolean): Promise<void> {
  if (resume) {
    const next = await act(api.live.resumeSession());
    if (!next) return;
    accept(next);
  } else await act(api.live.discardSession());
  useLive.setState({ previous: null });
}
