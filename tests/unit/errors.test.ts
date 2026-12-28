import { toUserMessage } from '../../src/main/core/errors';
import { songSchema } from '../../src/shared/model';
import { section, song } from '../fixtures';

const messageFor = (value: unknown) => toUserMessage(songSchema.safeParse(value).error);

test('validation messages are written for people', () => {
  expect(messageFor(song({ sections: Array.from({ length: 101 }, (_, i) => section(`s${i}`, 'x')) }))).toBe('That could not be saved. sections: the most allowed is 100 items.');
  expect(messageFor(song({ title: '' }))).toContain('A name is required');
  expect(messageFor({ ...song(), title: 5 })).toBe('That could not be saved. title: this value is not valid.');
});
