import type { Countdown, LiveCommand, LiveGroup, LiveMessage, LiveScreen, LiveState, MediaProgress, OutputFrame, OutputStatus, Playlist, StageTimer, TimerKind } from '../../shared/live';
import { tickerPassSec } from '../../shared/live';
import { uid, type Slide } from '../../shared/model';
import { extended, newTimer, paused, remainingOf, resumed } from './timers';

export interface LiveDeps {
  /** Steady clock, for intervals. */
  now(): number;
  /** Time of day (epoch ms), for messages and timers. */
  clock(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  guardMs(): number;
  logoMediaId(): string | null;
  /** The show moved into a service item that starts or stops the background music. */
  onMusic(music: NonNullable<LiveGroup['music']>): void;
}
type TimerInput = { label: string; durationSec: number | null; endsAt: string | null };
export type Resumable = Pick<LiveState, 'index' | 'screen' | 'message' | 'countdown' | 'stageTimer'> & { playlist: Playlist };

export const CLOSED_OUTPUT: OutputStatus = { open: false, health: 'ok', fullscreen: false, displayId: null, displayLabel: null, width: 0, height: 0, message: null, disconnected: false };

const withoutNotes = (s: Slide | undefined): Slide | null => (s ? { ...s, notes: '' } : null);
const mediaOf = (s: Slide | null | undefined): string[] => (s ? s.elements.flatMap((e) => (e.type === 'video' ? [e.mediaId] : [])) : []);

const groupAt = (p: Playlist | null, index: number): LiveGroup | undefined => p?.groups.find((g) => index >= g.start && index < g.start + g.count);

/** Something is on the audience screen, or would be if its window were open. */
export const isShowing = (s: LiveState): boolean => s.live || !!s.message || !!s.countdown;

/** The slide on air has a clip that can be heard right now. Clips made only for sound (one pixel) play on behind a cover. */
export function clipIsHeard({ live, output, screen, playlist, index, transport }: LiveState): boolean {
  if (!live || !output.open || !transport.playing || transport.muted || transport.volume === 0) return false;
  return !!playlist?.slides[index]?.elements.some((e) => e.type === 'video' && !e.muted && (screen === 'slides' || e.width <= 2));
}

const wordsOf = (s: Slide): string => s.elements.flatMap((e) => (e.type === 'text' && e.role !== 'reference' && e.role !== 'label' ? [e.text] : [])).join('\n');

/**
 * Where the slide on air went after an edit. Its id is enough when its words are unchanged. Otherwise words added
 * earlier may have shifted every id by one, so the same words elsewhere in the same section win; failing that, it was the one edited.
 */
export function findAgain(current: Slide, index: number, { slides, groups }: Playlist): number {
  const byId = slides.findIndex((s) => s.id === current.id);
  // Slides made by hand keep their ids for good; only generated ones shift.
  if (byId >= 0 && groups.some((g) => (g.kind === 'presentation' || g.kind === 'media') && byId >= g.start && byId < g.start + g.count)) return byId;
  const words = wordsOf(current);
  if (!words || (byId >= 0 && wordsOf(slides[byId]!) === words)) return byId;
  const from = byId >= 0 ? byId : index;
  const same = slides.flatMap((s, i) => (s.label === current.label && wordsOf(s) === words ? [i] : []));
  return same.sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0] ?? byId;
}

/** The live state machine. Owned by the main process; knows nothing about windows. */
export class LiveController {
  private s: LiveState = { revision: 0, live: false, screen: 'slides', playlist: null, index: 0, transport: { playing: true, muted: false, volume: 1, seek: null }, output: CLOSED_OUTPUT, message: null, countdown: null, stageTimer: null };
  private lastStep = -Infinity;
  private timer: unknown = null;
  private timerStarted = 0;
  private remainingMs: number | null = null;
  private lastProgress: MediaProgress | null = null;
  /** Ends the message or the countdown when its time is up. */
  private expiry: unknown = null;
  private readonly listeners = new Set<(s: LiveState) => void>();

  constructor(private readonly d: LiveDeps) {}

  get state(): LiveState { return this.s; }
  private get slide(): Slide | null { return this.s.playlist?.slides[this.s.index] ?? null; }

  onChange(listener: (s: LiveState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  command(c: LiveCommand): LiveState {
    switch (c.type) {
      case 'goLive': this.start(c.playlist, c.index); break;
      case 'next': this.step(1); break;
      case 'previous': this.step(-1); break;
      case 'select': if (this.s.live) this.moveTo(c.index); break;
      case 'screen': if (isShowing(this.s)) this.cover(c.screen); break;
      case 'update': this.update(c.playlist); break;
      case 'transport': this.transport(c.patch); break;
      case 'stop': this.stop(); break;
    }
    return this.s;
  }

  private start(playlist: Playlist, index: number): void {
    const { countdown } = this.s;
    this.enter({ playlist, index, screen: 'slides', countdown: countdown?.mode === 'full' ? null : countdown });
    this.enterGroup(undefined);
  }

  /** Carries on after a crash. Music stays off, and what has run out in the meantime is dropped. */
  resume({ playlist, index, screen, message, countdown, stageTimer }: Resumable): void {
    const now = this.d.clock();
    const left = <T extends Countdown | StageTimer>(timer: T | null): T | null => (timer && remainingOf(timer, now) > 0 ? timer : null);
    this.enter({ playlist, index, screen, message: message && (message.until === null || message.until > now) ? message : null, countdown: left(countdown), stageTimer: left(stageTimer) });
  }

  private enter(patch: Partial<LiveState> & { playlist: Playlist; index: number }): void {
    this.lastStep = -Infinity;
    this.enterSlide();
    this.set({ ...patch, live: true, index: Math.min(Math.max(0, patch.index), patch.playlist.slides.length - 1), transport: { ...this.s.transport, playing: true, seek: null } });
    this.restartTimer();
  }

  /** Ends everything the congregation sees. The speaker's timer goes on. */
  stop(): void {
    this.cancelTimer();
    this.remainingMs = null;
    this.lastProgress = null;
    if (isShowing(this.s)) this.set({ live: false, screen: 'slides', playlist: null, index: 0, message: null, countdown: null, transport: { ...this.s.transport, playing: true, seek: null } });
  }

  /* ---------- Messages and timers ---------- */

  showMessage(m: Omit<LiveMessage, 'id' | 'until'> & { durationSec: number | null }): void {
    const { durationSec, ...rest } = m;
    this.set({ message: { ...rest, id: uid(), until: durationSec === null ? null : this.d.clock() + 1000 * (m.style === 'ticker' ? Math.max(durationSec, tickerPassSec(m.text)) : durationSec) } });
  }
  clearMessage(): void { if (this.s.message) this.set({ message: null }); }

  startCountdown(o: TimerInput & Pick<Countdown, 'mode' | 'doneText' | 'look'>): void {
    const { mode, doneText, look } = o;
    this.set({ countdown: { ...newTimer(o, this.d.clock()), mode, doneText: doneText.trim(), look } });
  }
  startStageTimer(o: TimerInput & { warnSec: number }): void { this.set({ stageTimer: { ...newTimer(o, this.d.clock()), warnMs: o.warnSec * 1000 } }); }

  pauseTimerOf(kind: TimerKind): void {
    // A finished countdown is showing its closing text; there is nothing left to pause.
    this.changeTimer(kind, (timer, now) => (kind === 'audience' && remainingOf(timer, now) <= 0 ? timer : paused(timer, now)));
  }
  resumeTimerOf(kind: TimerKind): void { this.changeTimer(kind, resumed); }
  addTime(kind: TimerKind, sec: number): void { this.changeTimer(kind, (timer, now) => extended(timer, sec * 1000, now, kind === 'stage')); }
  stopTimerOf(kind: TimerKind): void {
    if (kind === 'stage' ? this.s.stageTimer : this.s.countdown) this.set(kind === 'stage' ? { stageTimer: null } : { countdown: null });
  }

  private changeTimer(kind: TimerKind, change: <T extends Countdown | StageTimer>(timer: T, now: number) => T): void {
    const { countdown, stageTimer } = this.s;
    const now = this.d.clock();
    if (kind === 'stage' && stageTimer) {
      const next = change(stageTimer, now);
      if (next !== stageTimer) this.set({ stageTimer: next });
    } else if (kind === 'audience' && countdown) {
      const next = change(countdown, now);
      if (next !== countdown) this.set({ countdown: this.isOver(next, now) ? null : next });
    }
  }

  private isOver(c: Countdown, now: number): boolean { return !c.doneText && remainingOf(c, now) <= 0; }

  private scheduleExpiry(): void {
    if (this.expiry !== null) this.d.clearTimer(this.expiry);
    this.expiry = null;
    const { message, countdown } = this.s;
    const ends = [message?.until, countdown?.doneText ? null : countdown?.endsAt].filter((x) => typeof x === 'number');
    if (ends.length) this.expiry = this.d.setTimer(() => { this.expiry = null; this.expire(); }, Math.max(0, Math.min(...ends) - this.d.clock()));
  }
  private expire(): void {
    const now = this.d.clock();
    const { message, countdown } = this.s;
    const patch = { ...(message?.until && message.until <= now && { message: null }), ...(countdown && this.isOver(countdown, now) && { countdown: null }) };
    // The two clocks can differ by a millisecond.
    if (Object.keys(patch).length) this.set(patch);
    else this.scheduleExpiry();
  }

  setOutput(output: OutputStatus): void {
    if (JSON.stringify(output) !== JSON.stringify(this.s.output)) this.set({ output });
  }

  /** Something the frame depends on outside this class (the logo) has changed. */
  refresh(): void { this.set({}); }

  /** Everything the audience window is told; operator notes stop here. */
  frame(): OutputFrame {
    const { revision, live, screen, playlist, index, transport, message, countdown } = this.s;
    return {
      revision, live, screen, transport, message, countdown, width: playlist?.width ?? countdown?.look.width ?? 1920, height: playlist?.height ?? countdown?.look.height ?? 1080, logoMediaId: this.d.logoMediaId(),
      slide: live ? withoutNotes(playlist?.slides[index]) : null, next: live ? withoutNotes(playlist?.slides[index + 1]) : null,
    };
  }

  progress(p: MediaProgress): void {
    if (!mediaOf(this.slide).includes(p.mediaId)) return;
    this.lastProgress = p;
    // The button must offer "play" again once a clip has finished.
    if (p.ended && this.s.transport.playing) this.set({ transport: { ...this.s.transport, playing: false } });
  }

  /** After the audience renderer was restarted: carry on from where the clip was. */
  resumeMedia(): void {
    const p = this.lastProgress;
    if (p && !p.ended && mediaOf(this.slide).includes(p.mediaId)) this.seek(p.positionSec, {});
  }

  private set(patch: Partial<LiveState>): void {
    const next = { ...this.s, ...patch, revision: this.s.revision + 1 };
    // A cover ends with what it covered, so the next message is not hidden by it.
    this.s = isShowing(next) ? next : { ...next, screen: 'slides' };
    if ('message' in patch || 'countdown' in patch) this.scheduleExpiry();
    for (const l of this.listeners) l(this.s);
  }

  private step(delta: 1 | -1): void {
    if (!this.s.live) return;
    const now = this.d.now();
    if (now - this.lastStep < this.d.guardMs()) return;
    if (this.moveTo(this.s.index + delta)) this.lastStep = now;
  }

  private moveTo(index: number): boolean {
    const { playlist } = this.s;
    if (!playlist || index < 0 || index >= playlist.slides.length || index === this.s.index) return false;
    this.enterSlide();
    const from = groupAt(playlist, this.s.index);
    this.set({ index, transport: { ...this.s.transport, playing: true, seek: null } });
    this.restartTimer();
    this.enterGroup(from);
    return true;
  }

  private cover(screen: LiveScreen): void {
    const next = screen === this.s.screen ? 'slides' : screen;
    if (next === this.s.screen) return;
    const wasCovered = this.s.screen !== 'slides';
    this.set({ screen: next });
    if (next === 'slides') this.startTimer();
    else if (!wasCovered) this.pauseTimer();
  }

  private update(playlist: Playlist): void {
    const old = this.s.playlist;
    if (!this.s.live || !old || old.source.type !== playlist.source.type || old.source.id !== playlist.source.id) return;
    const before = this.slide;
    const found = before ? findAgain(before, this.s.index, playlist) : -1;
    const index = found >= 0 ? found : Math.min(this.s.index, playlist.slides.length - 1);
    const after = playlist.slides[index]!;
    const sameMedia = found >= 0 && mediaOf(before).join() === mediaOf(after).join();
    if (!sameMedia) this.enterSlide();
    this.set({ playlist, index, transport: sameMedia ? this.s.transport : { ...this.s.transport, playing: true, seek: null } });
    if (found < 0 || before?.autoAdvanceSec !== after.autoAdvanceSec) this.restartTimer();
  }

  private transport(patch: Extract<LiveCommand, { type: 'transport' }>['patch']): void {
    const { seekSec, ...rest } = patch;
    if (seekSec !== undefined) this.seek(seekSec, rest);
    else this.set({ transport: { ...this.s.transport, ...rest } });
  }

  private seek(toSec: number, rest: Partial<LiveState['transport']>): void {
    this.set({ transport: { ...this.s.transport, ...rest, seek: { toSec, nonce: this.s.revision + 1 } } });
  }

  private enterSlide(): void { this.lastProgress = null; }
  private enterGroup(from: LiveGroup | undefined): void {
    const to = groupAt(this.s.playlist, this.s.index);
    if (to?.music && to.id !== from?.id) this.d.onMusic(to.music);
  }

  /* ---------- Auto-advance: the time left is kept while the slide is covered ---------- */

  private restartTimer(): void {
    this.cancelTimer();
    const sec = this.slide?.autoAdvanceSec ?? null;
    this.remainingMs = sec === null ? null : sec * 1000;
    if (this.s.screen === 'slides') this.startTimer();
  }

  private startTimer(): void {
    if (this.remainingMs === null || this.timer !== null) return;
    this.timerStarted = this.d.now();
    this.timer = this.d.setTimer(() => { this.timer = null; this.advance(); }, this.remainingMs);
  }

  private pauseTimer(): void {
    if (this.timer === null || this.remainingMs === null) return;
    this.remainingMs = Math.max(0, this.remainingMs - (this.d.now() - this.timerStarted));
    this.cancelTimer();
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.d.clearTimer(this.timer);
    this.timer = null;
  }

  private advance(): void {
    const { playlist, index } = this.s;
    if (!playlist) return;
    const last = index === playlist.slides.length - 1;
    if (last && !playlist.groups.every((g) => g.kind === 'announcement')) { this.remainingMs = null; return; }
    // Counts as a step, so a key pressed at the same instant does not skip a slide.
    if (this.moveTo(last ? 0 : index + 1)) this.lastStep = this.d.now();
    else this.restartTimer();
  }
}
