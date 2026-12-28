import { EMPTY_STAGE, isMoving, present, settled } from '../../src/renderer/output/layers';
import type { Background, Transition } from '../../src/shared/model';
import { slide } from '../fixtures';

const video: Background = { type: 'video', mediaId: 'm', fit: 'cover', dim: 0.2, loop: true };
const fade: Transition = { type: 'fade', durationMs: 400 };
const make = (id: string, background: Background = video, transition = fade) => slide(id, { background, transition });

test('the first slide appears without a transition', () => {
  const s = present(EMPTY_STAGE, make('a'));
  expect(isMoving(s)).toBe(false);
  expect(s.contents.map((l) => l.slide.id)).toEqual(['a']);
});
test('a shared motion background stays mounted while the words change, even if dimmed differently', () => {
  const a = present(EMPTY_STAGE, make('a'));
  const b = present(a, make('b', { ...video, dim: 0.6 }));
  expect(b.backgrounds).toHaveLength(1);
  expect(b.backgrounds[0]!.key).toBe(a.backgrounds[0]!.key);
  expect(b.contents.map((l) => [l.slide.id, l.phase])).toEqual([['a', 'out'], ['b', 'in']]);
});
test('a new slide during a transition ends the old one at once', () => {
  const s = present(present(present(EMPTY_STAGE, make('a')), make('b')), make('c', { type: 'solid', color: '#000000' }));
  expect(s.contents.map((l) => l.slide.id)).toEqual(['b', 'c']);
  expect(s.backgrounds.map((l) => l.phase)).toEqual(['out', 'in']);
  expect(settled(s).contents.map((l) => [l.slide.id, l.phase])).toEqual([['c', 'idle']]);
});
test('a cut leaves nothing behind', () => {
  const s = present(present(EMPTY_STAGE, make('a')), make('b', { type: 'none' }, { type: 'cut', durationMs: 0 }));
  expect([s.contents.length, s.backgrounds.length, isMoving(s)]).toEqual([1, 1, false]);
});
test('editing the live slide replaces it in place', () => {
  const a = present(EMPTY_STAGE, make('a'));
  const edited = present(a, { ...make('a'), label: 'edited' });
  expect(edited.contents.map((l) => [l.key, l.slide.label])).toEqual([[a.contents[0]!.key, 'edited']]);
  expect(edited.backgrounds[0]!.key).toBe(a.backgrounds[0]!.key);
  expect(present(a, make('a', { type: 'solid', color: '#FF0000' })).backgrounds).toHaveLength(1);
});
test('no slide clears the stage', () => { expect(present(present(EMPTY_STAGE, make('a')), null)).toMatchObject({ contents: [], backgrounds: [] }); });
