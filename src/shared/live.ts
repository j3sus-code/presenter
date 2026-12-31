import type { ServiceItem, Slide, Theme, repeatModes, segmentKinds } from './model';

/** One service item (or the whole presentation) inside a playlist. Always holds at least one slide. */
export interface LiveGroup { id: string; title: string; kind: 'segment' | 'song' | 'bible' | 'presentation' | 'media' | 'announcement'; segment: (typeof segmentKinds)[number] | null; notes: string; start: number; count: number; music: ServiceItem['music'] }

/** An immutable snapshot of what is being presented. Editing a document never changes it: call live.update. */
export interface Playlist {
  source: { type: 'presentation' | 'song' | 'service' | 'bible' | 'announcement' | 'media'; id: string };
  title: string; width: number; height: number; groups: LiveGroup[]; slides: Slide[];
  /** Items that could not be loaded (e.g. a deleted song). Shown to the operator before going live. */
  warnings: string[];
}

export type LiveScreen = 'slides' | 'black' | 'logo' | 'clear';

export interface OutputStatus {
  open: boolean;
  /** 'recovering' while the audience renderer is being restarted; 'failed' after repeated crashes. */
  health: 'ok' | 'recovering' | 'failed';
  fullscreen: boolean; displayId: number | null; displayLabel: string | null; width: number; height: number;
  /** Plain-language explanation of an exceptional state, e.g. "HDMI display disconnected". */
  message: string | null;
  /** The audience display went away while it was in use; the window returns by itself when it is back. */
  disconnected: boolean;
}
export interface MediaTransport { playing: boolean; muted: boolean; volume: number; /** Each new nonce requests one seek. */ seek: { toSec: number; nonce: number } | null }

/** Text shown over whatever is on air, without leaving the slide. */
export interface LiveMessage { id: string; text: string; position: 'top' | 'bottom'; style: 'bar' | 'ticker'; /** Epoch ms; null = until cleared. */ until: number | null }

/** Stage pixels per second of a moving message: about four words a second. */
export const TICKER_SPEED = 180;
/** Width of a letter of bold Noto Sans in parts of its size, rounded up. */
const letterWidth = (c: string): number =>
  /\s/.test(c) ? 0.27 : /[.,:;!|'’ilIjіІ]/.test(c) ? 0.4 : /[МШЩЖЮФЫmwMW@%—жшщюыфм]/.test(c) ? 1.05 : /\p{Lu}/u.test(c) ? 0.82 : /[a-zа-яёөү\d]/i.test(c) ? 0.66 : 1.05;
/** Seconds one whole pass takes, a little generously. A moving message is never cut off before its first pass is over; the window itself takes it down when its last whole pass ends. */
export const tickerPassSec = (text: string, stageWidth = 1920): number => (stageWidth + [...text].reduce((w, c) => w + letterWidth(c), 0) * 62 * 1.03) / TICKER_SPEED;

/** Running: `endsAt` is set (epoch ms). Paused: `endsAt` is null and `remainingMs` holds. Windows count by themselves from these. */
export interface TimerCore { id: string; label: string; endsAt: number | null; remainingMs: number; durationMs: number }
/** Shown to the congregation, live or not. 'full' fills the screen; 'corner' sits over the slide. */
export interface Countdown extends TimerCore { mode: 'full' | 'corner'; /** Replaces the digits at zero; empty = the countdown disappears. */ doneText: string; look: Pick<Theme, 'background' | 'title' | 'caption' | 'width' | 'height'> }
/** For the speaker and the operator only. Goes on counting below zero, as overtime. */
export interface StageTimer extends TimerCore { /** Turns to a warning at this many ms left. */ warnMs: number }
export type TimerKind = 'audience' | 'stage';

/** Background music. Independent of slides: it keeps playing while they change, and when nothing is on air. */
export interface MusicState {
  tracks: { mediaId: string; name: string; durationSec: number | null }[];
  index: number; playing: boolean; volume: number; repeat: (typeof repeatModes)[number];
  positionSec: number; durationSec: number;
  /** Lowered because a clip with sound is on air. */
  ducked: boolean; fading: boolean;
  /** Plain-language reason when a track could not be played. */
  problem: string | null;
}

/** Owned by the main process; renderers receive copies and never mutate it. */
export interface LiveState {
  revision: number;
  live: boolean;
  /** What covers the slide. 'clear' hides elements but keeps the background; 'black' hides everything. */
  screen: LiveScreen;
  playlist: Playlist | null;
  index: number;
  transport: MediaTransport;
  output: OutputStatus;
  message: LiveMessage | null;
  countdown: Countdown | null;
  stageTimer: StageTimer | null;
}

/** Everything the audience window is ever told. Notes and operator data are stripped in main. */
export interface OutputFrame { revision: number; live: boolean; screen: LiveScreen; width: number; height: number; slide: Slide | null; next: Slide | null; logoMediaId: string | null; transport: MediaTransport; message: LiveMessage | null; countdown: Countdown | null }

export type LiveCommand =
  | { type: 'goLive'; playlist: Playlist; index: number }
  | { type: 'next' } | { type: 'previous' }
  | { type: 'select'; index: number }
  | { type: 'screen'; screen: LiveScreen }
  | { type: 'update'; playlist: Playlist }
  | { type: 'transport'; patch: Partial<Pick<MediaTransport, 'playing' | 'muted' | 'volume'>> & { seekSec?: number } }
  | { type: 'stop' };

export interface DisplayInfo { id: number; key: string; label: string; width: number; height: number; scaleFactor: number; primary: boolean; selected: boolean }

export interface MediaProgress { mediaId: string; positionSec: number; durationSec: number; ended: boolean }
