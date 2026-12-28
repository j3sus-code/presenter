import { parseReference } from '../../src/shared/bible-ref';
import { defaultShortcuts } from '../../src/shared/model';
import { accelerator, matchShortcut, shortcutConflicts, type KeyPress } from '../../src/shared/shortcuts';

const books = [{ number: 19, name: 'Psalms', chapterCount: 150 }, { number: 23, name: 'Isaiah', chapterCount: 66 }, { number: 43, name: 'John', chapterCount: 21 }, { number: 46, name: '1 Corinthians', chapterCount: 16 }, { number: 62, name: '1 John', chapterCount: 5 }, { number: 64, name: '3 John', chapterCount: 1 }];
const read = (s: string, list = books) => { const r = parseReference(s, list); return r && [r.book.name, r.chapter, r.verses]; };

test.each([
  ['John 3:16', ['John', 3, [16]]], ['john 3:16-18', ['John', 3, [16, 17, 18]]], ['Jn 3.16', ['John', 3, [16]]], ['1 Cor 13', ['1 Corinthians', 13, null]], ['ps 23:1,4–6', ['Psalms', 23, [1, 4, 5, 6]]],
  ['I John 4:8', ['1 John', 4, [8]]], ['First John 4', ['1 John', 4, null]], ['iii john 1:2', ['3 John', 1, [2]]], ['Is 40', ['Isaiah', 40, null]],
])('%s', (input, expected) => { expect(read(input)).toEqual(expected); });

test.each(['', 'John', '3:16', 'John 22', 'John 3:18-16', 'John 3:0', 'John 3:1-999', 'Nowhere 1:1', 'John 3:a'])('refuses “%s”', (input) => { expect(read(input)).toBeNull(); });

test('uses the translation’s own Cyrillic book names', () => {
  expect(read('иохан 3:16', [{ number: 43, name: 'Иохан', chapterCount: 21 }])).toEqual(['Иохан', 3, [16]]);
});

const key = (code: string, k = code, mods: Partial<KeyPress> = {}): KeyPress => ({ key: k, code, ctrl: false, alt: false, shift: false, meta: false, ...mods });
describe('shortcuts', () => {
  test('letters follow the physical key, so a Cyrillic layout works', () => { expect(matchShortcut(defaultShortcuts, key('KeyB', 'и'))).toBe('black'); });
  test('modifiers make a different shortcut', () => {
    expect(matchShortcut(defaultShortcuts, key('KeyC', 'c', { ctrl: true }))).toBeNull();
    expect(accelerator(key('KeyB', 'B', { ctrl: true, shift: true }))).toBe('Ctrl+Shift+B');
  });
  test('a modifier alone is nothing; the numpad Enter counts as Enter', () => {
    expect(accelerator(key('ShiftLeft', 'Shift', { shift: true }))).toBeNull();
    expect(matchShortcut(defaultShortcuts, key('NumpadEnter', 'Enter'))).toBe('goLive');
  });
  test('conflicts name every action; the defaults have none', () => {
    expect(shortcutConflicts(defaultShortcuts)).toEqual([]);
    expect(shortcutConflicts({ ...defaultShortcuts, logo: ['B'] })).toEqual([{ accelerator: 'B', actions: ['black', 'logo'] }]);
  });
});
