import { mediaUrl } from '../../shared/contract';
import { t } from '../../shared/i18n';
import type { MusicState } from '../../shared/live';
import type { Settings } from '../../shared/model';
import type { PlayerCommand, PlayerReport } from '../../preload/player-protocol';

/** The hidden window that makes the sound. Opened on the first play only. */
export interface PlayerHost { open(): void; reload(): void; send(c: PlayerCommand): void; close(): void }
export interface PlayerEvents { onReady(): void; onReport(r: PlayerReport): void; onGone(): void }
export const SILENT_HOST: PlayerHost = { open: () => undefined, reload: () => undefined, send: () => undefined, close: () => undefined };

export interface MusicDeps {
  host: PlayerHost;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  settings(): Settings['music'];
  save(patch: Pick<Settings['music'], 'volume' | 'repeat'>): void;
}
type Track = MusicState['tracks'][number];

const DUCKED = 0.15;
const DUCK_MS = 400;
const RESTART_AFTER_SEC = 3;
const REPORT_EVERY_MS = 250;
const IDLE_MS = 60_000;
const SAVE_MS = 500;
const CRASHES = { limit: 3, withinMs: 30_000 };

/** Queue, repeat, fades and ducking of the background music. Knows nothing about windows or slides. */
export class MusicController {
  private s: MusicState;
  private load = 0;
  private ready = false;
  /** Tracks in a row that could not be played. */
  private failures = 0;
  private crashes: number[] = [];
  private lastReport = -Infinity;
  private fade: { timer: unknown; then: 'pause' | 'stop' } | null = null;
  private idle: unknown = null;
  private saving: unknown = null;
  private readonly listeners = new Set<(s: MusicState) => void>();

  constructor(private readonly d: MusicDeps) {
    const { volume, repeat } = d.settings();
    this.s = { tracks: [], index: 0, playing: false, volume, repeat, positionSec: 0, durationSec: 0, ducked: false, fading: false, problem: null };
  }

  get state(): MusicState { return this.s; }
  uses(mediaId: string): boolean { return this.s.tracks.some((x) => x.mediaId === mediaId); }
  onChange(listener: (s: MusicState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /* ---------- What the operator does ---------- */

  play(tracks: Track[], index: number): void {
    this.failures = 0;
    this.set({ tracks, problem: null });
    this.start(Math.min(Math.max(0, index), tracks.length - 1), true);
  }

  toggle(): void {
    if (!this.s.tracks.length) return;
    if (this.s.playing) { this.pause(); return; }
    // After an error the player holds a file it cannot play, so it is loaded again.
    const again = this.s.problem !== null;
    this.failures = 0;
    this.set({ playing: true, problem: null });
    if (this.ready && again) this.loadTrack();
    else if (this.ready) this.d.host.send({ type: 'play', volume: this.loudness() });
    else this.d.host.open();
  }

  stop(): void {
    this.endFade();
    if (this.ready) this.d.host.send({ type: 'unload' });
    if (this.s.tracks.length || this.s.problem) this.set({ tracks: [], index: 0, playing: false, positionSec: 0, durationSec: 0, problem: null });
  }

  next(): void { this.step(1); }
  /** Back to the start of the track, or to the one before when it has only just begun. */
  previous(): void {
    if (this.s.positionSec > RESTART_AFTER_SEC) this.seek(0);
    else this.step(-1);
  }

  seek(sec: number): void {
    if (!this.s.tracks.length) return;
    const toSec = this.s.durationSec > 0 ? Math.min(sec, this.s.durationSec) : sec;
    this.send({ type: 'seek', toSec });
    this.set({ positionSec: toSec });
  }

  setVolume(volume: number): void {
    this.set({ volume });
    this.level(80);
    this.saveSoon();
  }
  setRepeat(repeat: MusicState['repeat']): void { this.set({ repeat }); this.saveSoon(); }

  /** Fades to silence, then pauses, or clears the queue when a service item ends the music. */
  fadeOut(then: 'pause' | 'stop' = 'pause'): void {
    if (this.fade) { if (then === 'stop') this.fade.then = then; return; }
    if (!this.s.playing) { if (then === 'stop') this.stop(); return; }
    const ms = this.d.settings().fadeSec * 1000;
    this.fade = { then, timer: this.d.setTimer(() => this.finishFade(), ms) };
    this.send({ type: 'volume', to: 0, ms });
    this.set({ fading: true });
  }

  /* ---------- What happens around it ---------- */

  setDucked(ducked: boolean): void {
    if (ducked === this.s.ducked) return;
    this.set({ ducked });
    this.level(DUCK_MS);
  }

  /** The settings were changed elsewhere, or belong to another library. */
  settingsChanged(): void {
    const { volume, repeat } = this.d.settings();
    if (volume === this.s.volume && repeat === this.s.repeat) return;
    this.set({ volume, repeat });
    this.level(80);
  }

  /** Shown to the operator when a service asks for music that cannot be played. */
  report(problem: string): void { this.set({ problem }); }

  /** The player window has loaded, for the first time or again after a crash: tell it everything. */
  onReady(): void {
    this.ready = true;
    if (this.s.tracks.length) this.loadTrack();
  }

  onReport(r: PlayerReport): void {
    if (r.load !== this.load || !this.s.tracks.length) return;
    if (r.type === 'ended') this.ended();
    else if (r.type === 'error') this.failed();
    else {
      // A file that breaks off right after its start counts as unplayable.
      if (r.positionSec > 1) this.failures = 0;
      const known = { positionSec: r.positionSec, durationSec: r.durationSec || this.s.durationSec };
      const now = this.d.now();
      if (now - this.lastReport < REPORT_EVERY_MS - 10) { this.s = { ...this.s, ...known }; return; }
      this.lastReport = now;
      this.set(known);
    }
  }

  onGone(): void {
    this.ready = false;
    if (this.fade) this.finishFade();
    if (!this.s.playing) { this.d.host.close(); return; }
    const now = this.d.now();
    this.crashes = [...this.crashes.filter((x) => now - x < CRASHES.withinMs), now];
    if (this.crashes.length < CRASHES.limit) { this.d.host.reload(); return; }
    this.crashes = [];
    this.d.host.close();
    this.set({ playing: false, problem: t('The background music keeps failing and was stopped. Press play to try again.') });
  }

  dispose(): void {
    this.stop();
    if (this.saving !== null) { this.d.clearTimer(this.saving); this.saveNow(); }
    if (this.idle !== null) this.d.clearTimer(this.idle);
    this.idle = null;
    this.ready = false;
    this.d.host.close();
  }

  /* ---------- Inside ---------- */

  private set(patch: Partial<MusicState>): void {
    this.s = { ...this.s, ...patch };
    this.watchIdle();
    for (const l of this.listeners) l(this.s);
  }

  private loudness(): number { return this.s.volume * (this.s.ducked ? DUCKED : 1); }
  private level(ms: number): void { if (!this.fade) this.send({ type: 'volume', to: this.loudness(), ms }); }
  /** Before the window is ready nothing needs sending: onReady passes the whole state on. */
  private send(c: PlayerCommand): void { if (this.ready && this.s.tracks.length) this.d.host.send(c); }

  private start(index: number, playing: boolean): void {
    this.endFade();
    this.set({ index, playing, positionSec: 0, durationSec: this.s.tracks[index]?.durationSec ?? 0 });
    if (this.ready) this.loadTrack();
    else if (playing) this.d.host.open();
  }
  private loadTrack(): void {
    const { tracks, index, positionSec, playing } = this.s;
    this.d.host.send({ type: 'load', load: ++this.load, src: mediaUrl(tracks[index]!.mediaId), fromSec: positionSec, playing, volume: this.loudness() });
  }

  private pause(): void {
    this.endFade();
    this.send({ type: 'pause' });
    this.set({ playing: false });
  }

  private step(by: 1 | -1): void {
    const { tracks, index, playing, repeat } = this.s;
    if (!tracks.length) return;
    let to = index + by;
    if (to < 0) to = repeat === 'all' ? tracks.length - 1 : 0;
    if (to >= tracks.length) { if (repeat !== 'all') return; to = 0; }
    this.failures = 0;
    this.set({ problem: null });
    this.start(to, playing);
  }

  private ended(): void {
    if (this.fade) { this.finishFade(); return; }
    const { tracks, index, repeat } = this.s;
    if (repeat === 'one') this.start(index, true);
    else if (index + 1 < tracks.length) this.start(index + 1, true);
    // The end of the list: ready to play it again from the top.
    else this.start(0, repeat === 'all');
  }

  private failed(): void {
    const { tracks, index, repeat, playing } = this.s;
    if (++this.failures >= tracks.length) {
      this.endFade();
      this.set({ playing: false, problem: tracks.length === 1 ? t('“{name}” could not be played.', { name: tracks[0]!.name }) : t('None of the background music could be played.') });
      return;
    }
    const last = index + 1 === tracks.length;
    this.set({ problem: t('“{name}” could not be played and was skipped.', { name: tracks[index]!.name }) });
    this.start(last ? 0 : index + 1, playing && !(last && repeat === 'off'));
  }

  private finishFade(): void {
    const then = this.fade?.then;
    if (then === 'stop') this.stop();
    else this.pause();
  }
  private endFade(): void {
    if (!this.fade) return;
    this.d.clearTimer(this.fade.timer);
    this.fade = null;
    this.set({ fading: false });
  }

  /** The window goes away when it has had nothing to play for a while. */
  private watchIdle(): void {
    if (this.s.playing) {
      if (this.idle !== null) this.d.clearTimer(this.idle);
      this.idle = null;
    } else if (this.idle === null && this.ready) {
      this.idle = this.d.setTimer(() => { this.idle = null; this.ready = false; this.d.host.close(); }, IDLE_MS);
    }
  }

  private saveSoon(): void {
    if (this.saving !== null) this.d.clearTimer(this.saving);
    this.saving = this.d.setTimer(() => this.saveNow(), SAVE_MS);
  }
  private saveNow(): void {
    this.saving = null;
    this.d.save({ volume: this.s.volume, repeat: this.s.repeat });
  }
}
