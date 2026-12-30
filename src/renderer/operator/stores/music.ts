/** Background music, played by the main process. This is a copy to draw from. */
import { create } from 'zustand';
import type { MusicState } from '@shared/live';
import type { Settings } from '@shared/model';
import { act, api } from '@/lib/api';
import { pickMusic } from './dialogs';

export const useMusic = create<{ state: MusicState | null }>(() => ({ state: null }));
const accept = (state: MusicState): void => useMusic.setState({ state });
const run = async (work: Promise<MusicState>): Promise<void> => { const next = await act(work); if (next) accept(next); };

export async function startMusic(): Promise<void> {
  api.on('music.state', accept);
  await act(api.music.state().then(accept));
}

export const hasMusic = (): boolean => !!useMusic.getState().state?.tracks.length;
export const playMusic = (mediaIds: string[], index = 0): Promise<void> => run(api.music.play({ mediaIds: mediaIds.slice(0, 500), index }));
export const music = {
  toggle: () => run(api.music.toggle()),
  next: () => run(api.music.next()),
  previous: () => run(api.music.previous()),
  fadeOut: () => run(api.music.fadeOut()),
  stop: () => run(api.music.stop()),
  seek: (sec: number) => run(api.music.seek(sec)),
  volume: (v: number) => run(api.music.setVolume(v)),
  repeat: (mode: Settings['music']['repeat']) => run(api.music.setRepeat(mode)),
};
/** Asks which music to play, then plays it. */
export async function chooseMusic(): Promise<void> {
  const ids = await pickMusic({ initial: [], confirm: 'play' });
  if (ids?.length) await playMusic(ids);
}
