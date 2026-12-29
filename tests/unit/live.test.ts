import { LiveController } from '../../src/main/modules/live';
import { playlist, slide, textElement, videoElement } from '../fixtures';

function setup(guard = 150) {
  let logo: string | null = null;
  const music: unknown[] = [];
  const c = new LiveController({ now: () => Date.now(), clock: () => Date.now(), onMusic: (m) => { music.push(m); }, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as NodeJS.Timeout), guardMs: () => guard, logoMediaId: () => logo });
  return { c, music, setLogo: (id: string) => { logo = id; }, wait: (ms: number) => jest.advanceTimersByTime(ms) };
}
const three = () => playlist([slide('a'), slide('b'), slide('c')]);
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('navigation', () => {
  test('stops at both ends and never wraps', () => {
    const { c } = setup(0);
    c.command({ type: 'goLive', playlist: three(), index: 0 });
    const before = c.state.revision;
    c.command({ type: 'previous' });
    expect(c.state.index).toBe(0);
    expect(c.state.revision).toBe(before);
    for (let i = 0; i < 5; i++) c.command({ type: 'next' });
    expect(c.state.index).toBe(2);
  });
  test('a second step inside the guard is dropped, whichever direction; select and cover are not', () => {
    const { c, wait } = setup(150);
    c.command({ type: 'goLive', playlist: three(), index: 0 });
    c.command({ type: 'next' }); c.command({ type: 'next' }); c.command({ type: 'previous' });
    expect(c.state.index).toBe(1);
    wait(149); c.command({ type: 'next' });
    expect(c.state.index).toBe(1);
    wait(1); c.command({ type: 'next' });
    expect(c.state.index).toBe(2);
    c.command({ type: 'select', index: 0 }); c.command({ type: 'screen', screen: 'black' });
    expect(c.state).toMatchObject({ index: 0, screen: 'black' });
  });
  test('a step refused at the end does not start the guard', () => {
    const { c } = setup(150);
    c.command({ type: 'goLive', playlist: three(), index: 2 });
    c.command({ type: 'next' }); c.command({ type: 'previous' });
    expect(c.state.index).toBe(1);
  });
  test('selecting out of range is ignored; going live clamps', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 99 });
    expect(c.state.index).toBe(2);
    c.command({ type: 'select', index: 3 });
    expect(c.state.index).toBe(2);
  });
  test('nothing happens while off air', () => {
    const { c } = setup();
    for (const type of ['next', 'previous', 'stop'] as const) c.command({ type });
    c.command({ type: 'screen', screen: 'black' });
    c.command({ type: 'update', playlist: three() });
    expect(c.state).toMatchObject({ live: false, revision: 0, screen: 'slides' });
  });
});

describe('covering', () => {
  test('the same cover twice uncovers; another cover replaces it', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 0 });
    c.command({ type: 'screen', screen: 'black' }); c.command({ type: 'screen', screen: 'logo' });
    expect(c.state.screen).toBe('logo');
    c.command({ type: 'screen', screen: 'logo' });
    expect(c.state.screen).toBe('slides');
  });
  test('slides move underneath and stay covered', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 0 });
    c.command({ type: 'screen', screen: 'clear' }); c.command({ type: 'next' });
    expect(c.state).toMatchObject({ screen: 'clear', index: 1 });
  });
  test('going live again uncovers', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 0 });
    c.command({ type: 'screen', screen: 'black' });
    c.command({ type: 'goLive', playlist: three(), index: 1 });
    expect(c.state).toMatchObject({ screen: 'slides', index: 1 });
  });
});

describe('updating what is live', () => {
  test('stays on the same slide when others are inserted before it', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 1 });
    c.command({ type: 'update', playlist: playlist([slide('new'), slide('a'), slide('b', { label: 'edited' }), slide('c')]) });
    expect(c.state.index).toBe(2);
    expect(c.frame().slide?.label).toBe('edited');
  });
  const lines = (...t: string[]) => t.map((text, i) => slide(`v:0:${i}`, { label: 'Verse', elements: [textElement(text)] }));
  test('follows the words when text added earlier shifts the generated ids', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: playlist(lines('one', 'two', 'three')), index: 1 });
    c.command({ type: 'update', playlist: playlist(lines('new', 'one', 'two', 'three')) });
    expect(c.state.index).toBe(2);
  });
  test('stays put when the slide on air is the one corrected', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: playlist(lines('one', 'tow', 'three')), index: 1 });
    c.command({ type: 'update', playlist: playlist(lines('one', 'two', 'three')) });
    expect(c.state.index).toBe(1);
  });
  test('in a presentation, editing a duplicated slide does not jump to its twin', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: playlist(lines('same', 'same'), 'presentation'), index: 0 });
    c.command({ type: 'update', playlist: playlist(lines('edited', 'same'), 'presentation') });
    expect(c.state.index).toBe(0);
  });
  test('falls back to the nearest position when the slide is gone', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 2 });
    c.command({ type: 'update', playlist: playlist([slide('x')]) });
    expect(c.state.index).toBe(0);
  });
  test('another document cannot replace what is live', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 1 });
    c.command({ type: 'update', playlist: playlist([slide('x')], 'song', 'other') });
    expect(c.state.playlist?.slides).toHaveLength(3);
  });
});

describe('auto-advance', () => {
  const timed = (kind: 'song' | 'announcement') => playlist([slide('a', { autoAdvanceSec: 5 }), slide('b', { autoAdvanceSec: 3 })], kind);
  test('announcements loop', () => {
    const { c, wait } = setup();
    c.command({ type: 'goLive', playlist: timed('announcement'), index: 0 });
    wait(4999); expect(c.state.index).toBe(0);
    wait(1); expect(c.state.index).toBe(1);
    wait(3000); expect(c.state.index).toBe(0);
    wait(5000); expect(c.state.index).toBe(1);
  });
  test('anything else stops on its last slide', () => {
    const { c, wait } = setup();
    c.command({ type: 'goLive', playlist: timed('song'), index: 0 });
    wait(60_000);
    expect(c.state.index).toBe(1);
  });
  test('moving by hand restarts the clock', () => {
    const { c, wait } = setup();
    c.command({ type: 'goLive', playlist: timed('announcement'), index: 0 });
    wait(4000); c.command({ type: 'next' });
    wait(2999); expect(c.state.index).toBe(1);
    wait(1); expect(c.state.index).toBe(0);
  });
  test('the time left is kept while covered', () => {
    const { c, wait } = setup();
    c.command({ type: 'goLive', playlist: timed('announcement'), index: 0 });
    wait(4000); c.command({ type: 'screen', screen: 'black' });
    wait(60_000); expect(c.state.index).toBe(0);
    c.command({ type: 'screen', screen: 'logo' }); wait(60_000); expect(c.state.index).toBe(0);
    c.command({ type: 'screen', screen: 'slides' });
    c.command({ type: 'screen', screen: 'logo' });
    wait(999); expect(c.state.index).toBe(0);
    c.command({ type: 'screen', screen: 'logo' });
    wait(1000); expect(c.state.index).toBe(1);
  });
  test('a key pressed just after an automatic step does not skip a slide', () => {
    const { c, wait } = setup(150);
    c.command({ type: 'goLive', playlist: playlist([slide('a', { autoAdvanceSec: 5 }), slide('b'), slide('c')]), index: 0 });
    wait(5000); wait(50); c.command({ type: 'next' });
    expect(c.state.index).toBe(1);
  });
  test('stopping cancels it', () => {
    const { c, wait } = setup();
    c.command({ type: 'goLive', playlist: timed('announcement'), index: 0 });
    c.command({ type: 'stop' }); wait(60_000);
    expect(c.state).toMatchObject({ live: false, playlist: null, index: 0 });
    expect(jest.getTimerCount()).toBe(0);
  });
  test('editing the live text does not restart the clock', () => {
    const { c, wait } = setup();
    c.command({ type: 'goLive', playlist: timed('announcement'), index: 0 });
    wait(4000); c.command({ type: 'update', playlist: timed('announcement') });
    wait(1000); expect(c.state.index).toBe(1);
  });
});

describe('what the audience window receives', () => {
  test('never the notes, on the current or the next slide', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 0 });
    expect(JSON.stringify(c.frame())).not.toContain('secret');
    expect(c.frame()).toMatchObject({ slide: { id: 'a', notes: '' }, next: { id: 'b', notes: '' } });
    expect(c.state.playlist?.slides[0]?.notes).toBe('secret a');
  });
  test('nothing once stopped, and the current logo', () => {
    const { c, setLogo } = setup();
    c.command({ type: 'goLive', playlist: three(), index: 2 });
    expect(c.frame().next).toBeNull();
    setLogo('l'); c.refresh();
    expect(c.frame().logoMediaId).toBe('l');
    c.command({ type: 'stop' });
    expect(c.frame()).toMatchObject({ live: false, slide: null, next: null });
  });
});

describe('media transport', () => {
  const clips = () => playlist([slide('v', { elements: [videoElement('m1')] }), slide('w', { elements: [videoElement('m2')] })]);
  test('every seek gets a new nonce; volume survives a slide change, pause and seek do not', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: clips(), index: 0 });
    c.command({ type: 'transport', patch: { seekSec: 5 } });
    const first = c.state.transport.seek!.nonce;
    c.command({ type: 'transport', patch: { seekSec: 5 } });
    expect(c.state.transport.seek!.nonce).toBeGreaterThan(first);
    c.command({ type: 'transport', patch: { volume: 0.3, playing: false } });
    c.command({ type: 'next' });
    expect(c.state.transport).toEqual({ playing: true, muted: false, volume: 0.3, seek: null });
  });
  test('a finished clip shows as paused; progress of another clip is ignored', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: clips(), index: 0 });
    c.progress({ mediaId: 'm2', positionSec: 9, durationSec: 9, ended: true });
    expect(c.state.transport.playing).toBe(true);
    c.progress({ mediaId: 'm1', positionSec: 9, durationSec: 9, ended: true });
    expect(c.state.transport.playing).toBe(false);
  });
  test('after a renderer restart the clip continues where it was', () => {
    const { c } = setup();
    c.command({ type: 'goLive', playlist: clips(), index: 0 });
    c.progress({ mediaId: 'm1', positionSec: 42, durationSec: 90, ended: false });
    c.resumeMedia();
    expect(c.state.transport.seek?.toSec).toBe(42);
  });
});
