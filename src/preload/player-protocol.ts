/** Messages between the main process and the hidden window that plays background music. Types only. */
export type PlayerCommand =
  /** `load` numbers each loading, so a late report about an earlier track is recognised. */
  | { type: 'load'; load: number; src: string; fromSec: number; playing: boolean; volume: number }
  | { type: 'play'; volume: number }
  | { type: 'pause' }
  | { type: 'seek'; toSec: number }
  | { type: 'volume'; to: number; ms: number }
  | { type: 'unload' };
export type PlayerReport = { load: number } & ({ type: 'progress'; positionSec: number; durationSec: number } | { type: 'ended' } | { type: 'error' });
