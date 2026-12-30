import { contentHash, decide, history, MAX_SEEN, tooManyDeletions, type There } from '../../src/main/modules/sharing/planner';
import { safeId } from '../../src/main/modules/sharing/folder';

const there = (hash: string, seen: string[] = []): There => ({ hash, seen, deleted: false });
const gone = (...seen: string[]): There => ({ hash: '', seen, deleted: true });
const base = (hash: string, ...seen: string[]) => ({ hash, seen });

test.each([
  ['changed here only', 'B', base('A'), there('A'), 'send'],
  ['changed there only', 'A', base('A'), there('B', ['A']), 'take'],
  ['the same change on both', 'B', base('A'), there('B', ['A']), 'record'],
  ['different changes', 'B', base('A'), there('C', ['A']), 'conflict'],
  ['deleted here', null, base('A'), there('A'), 'deleteThere'],
  ['deleted here, changed there', null, base('A'), there('B', ['A']), 'take'],
  ['deleted there', 'A', base('A'), gone('A'), 'deleteHere'],
  ['deleted there, changed here', 'B', base('A'), gone('A'), 'send'],
  ['deleted on both', null, base('A'), gone('A'), 'forget'],
  ['nothing', 'A', base('A'), there('A'), 'none'],
  ['new here', 'A', null, null, 'send'],
  ['new there', null, null, there('A'), 'take'],
  ['joining with the same document', 'A', null, there('A'), 'record'],
  ['joining with an older version', 'A', null, there('B', ['A']), 'take'],
  ['joining with a different one', 'A', null, there('B'), 'conflict'],
  ['joining with one deleted there long ago', 'A', null, gone('A'), 'send'],
  ['our file was overwritten by someone who never saw it', 'B', base('B', 'A'), there('C', ['A']), 'conflict'],
  ['a deletion by someone who never saw our version', 'B', base('B', 'A'), gone('A'), 'send'],
  ['the folder fell back to an older version', 'B', base('B', 'A'), there('A'), 'send'],
  ['a file that is only missing', 'A', base('A'), null, 'send'],
  ['a file that is missing after we deleted ours', null, base('A'), null, 'forget'],
  ['gone back to an older version by hand while another one arrived', 'A', base('B', 'A'), there('C', ['A', 'B']), 'conflict'],
  ['gone back to an older version by hand', 'A', base('B', 'A'), there('B', ['A']), 'send'],
])('%s', (_name, here, b, t, action) => { expect(decide(here, b, t)).toBe(action); });

/** Whatever the three versions are: a version only this computer has is never replaced or deleted without being kept or sent. */
test('no combination loses a version that only exists here', () => {
  const names = ['A', 'B', 'C'];
  const seens = [[], ['A'], ['B'], ['C'], ['A', 'B'], ['A', 'C'], ['B', 'C']];
  for (const here of names) for (const b of [null, ...names.flatMap((h) => seens.map((s) => base(h, ...s)))]) for (const t of [...names.flatMap((h) => seens.map((s) => there(h, s))), ...seens.map((s) => gone(...s))]) {
    const action = decide(here, b, t);
    if (action === 'take') { expect(t.seen).toContain(here); expect(b === null || b.hash === here).toBe(true); }
    if (action === 'deleteHere') { expect(t.seen).toContain(here); expect(b?.hash).toBe(here); }
    if (action === 'record' || action === 'none') expect(t.hash).toBe(here);
  }
});

test('a hash is the content alone', () => {
  expect(contentHash({ b: 1, a: [{ y: 1, x: 2 }], updatedAt: '1', favorite: true })).toBe(contentHash({ a: [{ x: 2, y: 1 }], b: 1, updatedAt: '2', createdAt: 'x', favorite: false }));
  expect(contentHash({ a: [1, 2] })).not.toBe(contentHash({ a: [2, 1] }));
});
test('the history keeps the newest versions', () => {
  const many = Array.from({ length: 300 }, (_, i) => String(i));
  expect(history(many, 'last')).toHaveLength(MAX_SEEN);
  expect(history(many, 'last').at(-1)).toBe('last');
  expect(history(['a'], undefined, ['a', 'b'])).toEqual(['a', 'b']);
});
test('asking about deletions needs both many and a large part', () => {
  expect([tooManyDeletions(20, 20), tooManyDeletions(21, 84), tooManyDeletions(21, 83), tooManyDeletions(500, 10_000)]).toEqual([false, false, true, false]);
});
test('ids that could be a path or a device are refused', () => {
  for (const bad of ['', '..', '../x', 'a/b', 'a\\b', 'a.json', 'C:', 'nul', 'COM1', 'a\u0000', 'x'.repeat(65), 'а']) expect(safeId(bad)).toBe(false);
  expect(safeId('4f3c-9A_b')).toBe(true);
});
