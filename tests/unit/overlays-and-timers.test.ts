import { clipIsHeard, LiveController, type Resumable } from '../../src/main/modules/live';
import { BUILT_IN_THEMES } from '../../src/main/modules/builtin-themes';
import { formatClock } from '../../src/renderer/render/Overlays';
import type { LiveGroup, Playlist } from '../../src/shared/live';
import { playlist, slide, videoElement } from '../fixtures';

function setup() {
  const music: unknown[] = [];
  const c = new LiveController({ now: () => Date.now(), clock: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as NodeJS.Timeout), guardMs: () => 0, logoMediaId: () => null, onMusic: (m) => { music.push(m); } });
  return { c, music, wait: (ms: number) => jest.advanceTimersByTime(ms) };
}
const { background, title, caption, width, height } = BUILT_IN_THEMES[0]!;
const look = { background, title, caption, width, height };
const countdown = (patch: object = {}) => ({ label: 'Starts in', durationSec: 60, endsAt: null, mode: 'full' as const, doneText: '', look, ...patch });
const stage = (patch: object = {}) => ({ label: 'Sermon', durationSec: 60, endsAt: null, warnSec: 10, ...patch });
const message = (patch: object = {}) => ({ text: 'Car 1234', position: 'bottom' as const, style: 'bar' as const, durationSec: null, ...patch });
const go = { type: 'goLive' as const, playlist: playlist([slide('a'), slide('b')]), index: 0 };
beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
afterEach(() => jest.useRealTimers());

describe('messages', () => {
  test('one shows without anything live, is replaced by the next, and leaves on time', () => {
    const { c, wait } = setup();
    c.showMessage(message({ durationSec: 10 }));
    wait(5000); c.showMessage(message({ text: 'Second', durationSec: 10 }));
    wait(9999); expect(c.frame()).toMatchObject({ live: false, message: { text: 'Second' } });
    wait(1); expect(c.state.message).toBeNull();
    expect(jest.getTimerCount()).toBe(0);
  });
  test('without a time it stays through slide changes until cleared', () => {
    const { c, wait } = setup();
    c.command(go); c.showMessage(message()); c.command({ type: 'next' }); wait(3_600_000);
    expect(c.state).toMatchObject({ index: 1, message: { until: null } });
    c.clearMessage(); expect(c.state).toMatchObject({ live: true, message: null });
  });
  test('Black also covers a message while nothing is live, and does not outlast it', () => {
    const { c } = setup();
    c.showMessage(message()); c.command({ type: 'screen', screen: 'black' });
    expect(c.frame()).toMatchObject({ screen: 'black', live: false });
    c.clearMessage(); expect(c.state.screen).toBe('slides');
  });
});

describe('countdown for the congregation', () => {
  test('ends by itself when it has no closing text', () => {
    const { c, wait } = setup();
    c.startCountdown(countdown());
    expect(c.state.countdown).toMatchObject({ endsAt: 1_060_000, durationMs: 60_000 });
    wait(59_999); expect(c.state.countdown).not.toBeNull();
    wait(1); expect(c.state.countdown).toBeNull();
  });
  test('keeps its closing text; adding time then starts from zero', () => {
    const { c, wait } = setup();
    c.startCountdown(countdown({ doneText: 'Welcome' })); wait(90_000);
    c.pauseTimerOf('audience'); expect(c.state.countdown?.endsAt).toBe(1_060_000);
    c.addTime('audience', 30); expect(c.state.countdown?.endsAt).toBe(Date.now() + 30_000);
  });
  test('pause holds the time left, resume goes on from there', () => {
    const { c, wait } = setup();
    c.startCountdown(countdown()); wait(20_000); c.pauseTimerOf('audience');
    wait(500_000); expect(c.state.countdown).toMatchObject({ endsAt: null, remainingMs: 40_000 });
    c.addTime('audience', 5); c.resumeTimerOf('audience');
    wait(44_999); expect(c.state.countdown).not.toBeNull();
    wait(1); expect(c.state.countdown).toBeNull();
  });
  test('taking away more than is left ends it', () => {
    const { c } = setup();
    c.startCountdown(countdown()); c.addTime('audience', -61);
    expect(c.state.countdown).toBeNull();
  });
  test('going live ends a full one and keeps a corner one', () => {
    const { c } = setup();
    c.startCountdown(countdown()); c.command(go); expect(c.state.countdown).toBeNull();
    c.startCountdown(countdown({ mode: 'corner' })); c.command(go); expect(c.state.countdown?.mode).toBe('corner');
  });
  test('a length or an end time, not both, not past, not beyond a day', () => {
    const { c } = setup();
    c.startCountdown(countdown({ durationSec: null, endsAt: new Date(1_090_000).toISOString() }));
    expect(c.state.countdown?.durationMs).toBe(90_000);
    for (const bad of [{ endsAt: new Date(1_090_000).toISOString() }, { durationSec: null }]) expect(() => c.startCountdown(countdown(bad))).toThrow(/either a length or an end time/);
    expect(() => c.startCountdown(countdown({ durationSec: null, endsAt: new Date(999_000).toISOString() }))).toThrow(/already passed/);
    expect(() => c.startCountdown(countdown({ durationSec: null, endsAt: 'noon' }))).toThrow(/not valid/);
    expect(() => c.startCountdown(countdown({ durationSec: null, endsAt: new Date(1_000_000 + 25 * 3_600_000).toISOString() }))).toThrow(/24 hours/);
    expect(c.state.countdown?.durationMs).toBe(90_000);
  });
});

describe('sermon timer', () => {
  test('goes on below zero, can be paused there, and never reaches the audience', () => {
    const { c, wait } = setup();
    c.startStageTimer(stage()); wait(75_000);
    c.pauseTimerOf('stage'); expect(c.state.stageTimer).toMatchObject({ remainingMs: -15_000, warnMs: 10_000 });
    c.addTime('stage', 5); expect(c.state.stageTimer?.remainingMs).toBe(-10_000);
    c.resumeTimerOf('stage'); wait(1000);
    expect(c.state.stageTimer!.endsAt! - Date.now()).toBe(-11_000);
    expect(JSON.stringify(c.frame())).not.toContain('Sermon');
  });
  test('End stops everything the congregation sees, but not this one', () => {
    const { c } = setup();
    c.command(go); c.showMessage(message()); c.startCountdown(countdown({ mode: 'corner' })); c.startStageTimer(stage());
    c.command({ type: 'stop' });
    expect(c.state).toMatchObject({ live: false, message: null, countdown: null, stageTimer: { label: 'Sermon' } });
    c.showMessage(message()); c.command({ type: 'stop' }); expect(c.state.message).toBeNull();
    c.stopTimerOf('stage'); expect(c.state.stageTimer).toBeNull();
  });
});

test('resuming after a crash drops what has run out and does not touch the music', () => {
  const { c, music, wait } = setup();
  const p = grouped([{ action: 'stop' }]);
  c.command({ type: 'goLive', playlist: p, index: 0 });
  c.showMessage(message({ durationSec: 30 })); c.startCountdown(countdown({ mode: 'corner' })); c.startStageTimer(stage({ durationSec: 600 })); c.command({ type: 'screen', screen: 'logo' });
  const saved = { ...c.state, playlist: p } satisfies Resumable;
  c.command({ type: 'stop' }); wait(45_000);
  const next = setup(); next.c.resume(saved);
  expect(next.c.state).toMatchObject({ live: true, screen: 'logo', message: null, countdown: { endsAt: 1_060_000 }, stageTimer: { endsAt: 1_600_000 } });
  wait(15_000); expect(next.c.state.countdown).toBeNull();
  expect([music.length, next.music.length]).toEqual([1, 0]);
});

function grouped(actions: LiveGroup['music'][]): Playlist {
  const p = playlist(actions.flatMap((_, i) => [slide(`${i}a`), slide(`${i}b`)]), 'song', 'svc');
  return { ...p, groups: actions.map((music, i) => ({ ...p.groups[0]!, id: `g${i}`, start: i * 2, count: 2, music })) };
}
test('a service item acts on the music once, when the show moves into it from either side', () => {
  const { c, music } = setup();
  const [play, stop] = [{ action: 'play' as const, mediaIds: ['m'] }, { action: 'stop' as const }];
  const p = grouped([play, null, stop]);
  c.command({ type: 'goLive', playlist: p, index: 0 }); expect(music).toEqual([play]);
  c.command({ type: 'next' }); c.command({ type: 'update', playlist: p }); c.command({ type: 'screen', screen: 'black' }); c.command({ type: 'screen', screen: 'black' });
  expect(music).toHaveLength(1);
  c.command({ type: 'next' }); c.command({ type: 'next' }); expect(music).toHaveLength(1);
  c.command({ type: 'next' }); c.command({ type: 'next' }); expect(music).toEqual([play, stop]);
  c.command({ type: 'select', index: 1 }); expect(music).toEqual([play, stop, play]);
});

test('a clip is heard only while it really sounds', () => {
  const { c } = setup();
  const open = () => c.setOutput({ ...c.state.output, open: true });
  c.command({ type: 'goLive', playlist: playlist([slide('v', { elements: [videoElement('m')] }), slide('w')]), index: 0 });
  expect(clipIsHeard(c.state)).toBe(false);
  open(); expect(clipIsHeard(c.state)).toBe(true);
  c.command({ type: 'transport', patch: { muted: true } }); expect(clipIsHeard(c.state)).toBe(false);
  c.command({ type: 'transport', patch: { muted: false } }); c.command({ type: 'screen', screen: 'black' }); expect(clipIsHeard(c.state)).toBe(false);
  c.command({ type: 'screen', screen: 'black' }); c.progress({ mediaId: 'm', positionSec: 9, durationSec: 9, ended: true }); expect(clipIsHeard(c.state)).toBe(false);
  c.command({ type: 'next' }); expect(clipIsHeard(c.state)).toBe(false);
});

test('the clock shows whole seconds, hours only when needed, and overtime', () => {
  expect([300_000, 299_001, 299_000, 0, -1000, 3_600_000, 3_599_000, 36_061_000].map(formatClock)).toEqual(['05:00', '05:00', '04:59', '00:00', '−00:01', '1:00:00', '59:59', '10:01:01']);
});
