import { MusicController, type PlayerHost } from '../../src/main/modules/music';
import type { PlayerCommand } from '../../src/preload/player-protocol';
import { defaultSettings, type Settings } from '../../src/shared/model';

/** Stands in for the hidden window: remembers what it was told and answers like it. */
class FakePlayer implements PlayerHost {
  isOpen = false; opened = 0; reloads = 0;
  sent: PlayerCommand[] = [];
  open() { if (!this.isOpen) this.opened++; this.isOpen = true; }
  reload() { this.reloads++; }
  close() { this.isOpen = false; }
  send(c: PlayerCommand) { this.sent.push(c); }
  get last() { return this.sent.at(-1); }
  get load() { return this.sent.findLast((c) => c.type === 'load')!; }
}
function setup(patch: Partial<Settings['music']> = {}) {
  let settings: Settings['music'] = { ...defaultSettings.music, volume: 0.5, ...patch };
  const player = new FakePlayer();
  const saved: unknown[] = [];
  const m = new MusicController({ host: player, now: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as NodeJS.Timeout), settings: () => settings, save: (p) => { saved.push(p); settings = { ...settings, ...p }; } });
  const report = (r: { type: 'ended' } | { type: 'error' } | { type: 'progress'; positionSec: number; durationSec: number }) => m.onReport({ ...r, load: player.load.load });
  const at = (positionSec: number) => { jest.advanceTimersByTime(250); report({ type: 'progress', positionSec, durationSec: 100 }); };
  return { m, player, saved, report, at, wait: (ms: number) => jest.advanceTimersByTime(ms) };
}
const tracks = ['a', 'b', 'c'].map((mediaId) => ({ mediaId, name: mediaId.toUpperCase(), durationSec: 100 }));
function playing(patch: Partial<Settings['music']> = {}, list = tracks, index = 0) {
  const s = setup(patch);
  s.m.play(list, index); s.m.onReady();
  return s;
}
beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
afterEach(() => jest.useRealTimers());

test('the window opens on the first play only, and goes away after a quiet minute', () => {
  const { m, player, wait } = setup();
  expect(player.opened).toBe(0);
  m.play(tracks, 1); expect([player.opened, player.sent.length]).toEqual([1, 0]);
  m.onReady(); expect(player.last).toMatchObject({ type: 'load', src: 'media://asset/b', playing: true, volume: 0.5, fromSec: 0 });
  m.toggle(); wait(59_000); expect(player.isOpen).toBe(true);
  wait(1000); expect(player.isOpen).toBe(false);
  m.toggle(); m.onReady(); expect([player.opened, player.load]).toMatchObject([2, { src: 'media://asset/b', playing: true }]);
});

test('the queue follows the repeat mode', () => {
  const run = (repeat: 'off' | 'all' | 'one') => { const s = playing({ repeat }); const seen = []; for (let i = 0; i < 4; i++) { s.report({ type: 'ended' }); seen.push(`${s.m.state.index}${s.m.state.playing ? '' : ' paused'}`); if (!s.m.state.playing) break; } return seen; };
  expect(run('all')).toEqual(['1', '2', '0', '1']);
  expect(run('one')).toEqual(['0', '0', '0', '0']);
  expect(run('off')).toEqual(['1', '2', '0 paused']);
});

test('next and previous: back to the start after three seconds, otherwise the track before', () => {
  const { m, at, player } = playing({ repeat: 'off' });
  m.next(); at(3.5); m.previous();
  expect(m.state).toMatchObject({ index: 1, positionSec: 0 }); expect(player.last).toEqual({ type: 'seek', toSec: 0 });
  at(1); m.previous(); expect(m.state.index).toBe(0);
  m.previous(); expect(m.state.index).toBe(0);
  m.next(); m.next(); m.next(); expect(m.state.index).toBe(2);
  m.toggle(); m.previous(); expect(m.state).toMatchObject({ index: 1, playing: false });
});

test('a fade ends in silence and a pause; playing again is at full volume', () => {
  const { m, player, wait } = playing({ fadeSec: 3 });
  m.fadeOut(); expect(m.state).toMatchObject({ fading: true, playing: true }); expect(player.last).toEqual({ type: 'volume', to: 0, ms: 3000 });
  m.setDucked(true); m.setDucked(false); expect(player.last).toMatchObject({ to: 0 });
  wait(3000); expect(m.state).toMatchObject({ fading: false, playing: false, tracks }); expect(player.last).toEqual({ type: 'pause' });
  m.toggle(); expect(player.last).toEqual({ type: 'play', volume: 0.5 });
  m.fadeOut('stop'); wait(3000); expect(m.state).toMatchObject({ tracks: [], playing: false });
  m.play(tracks, 0); m.fadeOut(); m.play(tracks, 2); wait(5000); expect(m.state).toMatchObject({ index: 2, playing: true, fading: false });
});

test('ducking lowers and restores within 0.4 s, also for a track that starts meanwhile', () => {
  const { m, player, report } = playing();
  m.setDucked(true); expect(player.last).toEqual({ type: 'volume', to: 0.075, ms: 400 });
  report({ type: 'ended' }); expect(player.last).toMatchObject({ type: 'load', volume: 0.075 });
  m.setDucked(false); expect(player.last).toEqual({ type: 'volume', to: 0.5, ms: 400 });
});

test('one bad track is skipped with its name; when all are bad it stops and can be tried again', () => {
  const { m, report, at, player } = playing();
  report({ type: 'error' }); expect(m.state).toMatchObject({ index: 1, playing: true, problem: '“A” could not be played and was skipped.' });
  at(5); report({ type: 'ended' }); report({ type: 'error' }); report({ type: 'error' }); expect(m.state.playing).toBe(true);
  report({ type: 'error' }); expect(m.state).toMatchObject({ playing: false, problem: 'None of the background music could be played.' });
  const loads = player.load.load;
  m.toggle(); expect(m.state).toMatchObject({ playing: true, problem: null }); expect(player.load.load).toBe(loads + 1);
});

test('reports about an earlier track are ignored, and progress is passed on at most four times a second', () => {
  const { m, player, at, wait } = playing();
  const old = player.load.load; m.next();
  m.onReport({ type: 'ended', load: old }); expect(m.state.index).toBe(1);
  let changes = 0; at(1); m.onChange(() => { changes++; });
  for (let i = 0; i < 100; i++) { wait(10); m.onReport({ type: 'progress', load: player.load.load, positionSec: 1 + i / 100, durationSec: 100 }); }
  expect(changes).toBeLessThanOrEqual(4); expect(m.state.positionSec).toBeCloseTo(1.99);
});

test('after a crash it goes on where it was; a window that keeps crashing is given up', () => {
  const { m, player, at } = playing();
  at(42); m.onGone(); expect(player.reloads).toBe(1);
  m.onReady(); expect(player.last).toMatchObject({ type: 'load', fromSec: 42, playing: true });
  m.onGone(); m.onReady(); m.onGone();
  expect([player.reloads, player.isOpen, m.state.playing, m.state.problem]).toEqual([2, false, false, expect.stringContaining('keeps failing')]);
});

test('volume and repeat are saved once things settle, and at the latest when the app ends', () => {
  const { m, saved, wait } = playing();
  for (const v of [0.1, 0.2, 0.3]) m.setVolume(v);
  expect(saved).toEqual([]); wait(500); expect(saved).toEqual([{ volume: 0.3, repeat: 'all' }]);
  m.setRepeat('one'); m.dispose(); expect(saved).toHaveLength(2);
  expect(jest.getTimerCount()).toBe(0);
});
