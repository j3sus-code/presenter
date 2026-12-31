import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '../../src/main/core/logger';
import { CHANNELS } from '../../src/shared/channels';
import { contract } from '../../src/shared/contract';
import { defaultSettings } from '../../src/shared/model';
import { announcement, playlist, slide, song } from '../fixtures';
import { makeImage, openApp, smallBible, tempDir } from './helpers';

const goLive = (index = 0) => ({ type: 'goLive' as const, playlist: playlist([slide('a'), slide('b'), slide('c')]), index });

describe('the IPC surface', () => {
  test('every listed channel has a schema and a handler, and nothing else exists', () => {
    const { handlers } = openApp();
    expect(Object.keys(handlers).sort()).toEqual([...CHANNELS].sort());
    expect(Object.keys(contract).sort()).toEqual([...CHANNELS].sort());
  });
  test('invalid arguments are refused in plain words before anything runs', async () => {
    const a = openApp(); const before = a.core.songs.list();
    expect(await a.raw('songs.save', { ...song(), title: ' ' })).toEqual({ ok: false, message: 'That could not be saved. title: A name is required' });
    expect(await a.raw('songs.save', { ...song(), tempo: 9999 })).toMatchObject({ ok: false, message: expect.stringMatching(/^That could not be saved. tempo: /) });
    for (const args of [[], ['x', 'extra'], [null], [{ $ne: 1 }], ['x'.repeat(65)]]) expect(await a.raw('songs.get', ...args)).toMatchObject({ ok: false });
    expect(await a.raw('songs.get', 'nope')).toEqual({ ok: false, message: 'That song no longer exists.' });
    expect(a.core.songs.list()).toEqual(before);
  });
  test('windows are told what changed, only when it worked', async () => {
    const a = openApp();
    await a.raw('songs.save', {}); await a.call('songs.list', {});
    expect(a.events).toEqual([]);
    await a.call('announcements.save', announcement());
    expect(a.events).toEqual([['data.changed', { areas: ['announcements'] }]]);
  });
  test('the log never contains document text', async () => {
    const a = openApp();
    await a.raw('songs.save', { ...song({ title: 'SECRET TITLE' }), sections: [{ text: 'SECRET LYRICS' }] });
    jest.spyOn(a.core.songs, 'list').mockImplementation(() => { throw new SyntaxError('Unexpected token S, "SECRET LYR"... is not valid JSON'); });
    expect(await a.raw('songs.list', {})).toEqual({ ok: false, message: 'Something went wrong inside Graceland. The details are in the log file.' });
    const log = readFileSync(a.core.paths.log, 'utf8');
    expect(log).toContain('songs.list: SyntaxError');
    expect(log).not.toContain('SECRET');
  });
});

test('the log rotates and keeps three files', () => {
  const file = join(tempDir(), 'logs', 'x.log'); const log = new Logger(file);
  for (let i = 0; i < 5; i++) { writeFileSync(file, 'x'.repeat(1_000_001)); log.info(`round ${i}`); }
  expect([file, `${file}.1`, `${file}.2`, `${file}.3`].map((f) => existsSync(f))).toEqual([true, true, true, false]);
  expect(readFileSync(file, 'utf8')).toMatch(/INFO round 4\n$/);
});

describe('live', () => {
  test('going live opens the output; closing it keeps the live state; stopping goes dark', async () => {
    const a = openApp();
    expect(await a.call('live.command', goLive())).toMatchObject({ live: true, output: { open: true, fullscreen: false } });
    expect(await a.call('live.closeOutput')).toMatchObject({ live: true, output: { open: false } });
    expect(await a.call('live.openOutput')).toMatchObject({ output: { open: true } });
    expect(await a.call('live.command', { type: 'stop' })).toMatchObject({ live: false, playlist: null, output: { open: true } });
  });
  test('a crash leaves a session to resume at the same slide and cover; the app never goes live by itself', async () => {
    const dir = tempDir(); const a = openApp(dir);
    await a.call('live.command', goLive(1)); await a.call('live.command', { type: 'screen', screen: 'logo' });
    a.core.flushSession();
    // The process dies here: nothing is shut down, and the next start finds the file.
    const saved = readFileSync(a.core.paths.session);
    a.core.shutdown();
    expect(existsSync(a.core.paths.session)).toBe(false);
    writeFileSync(a.core.paths.session, saved);

    const b = openApp(dir);
    expect(b.core.live.state.live).toBe(false);
    b.displays.open();
    expect(await b.call('live.previousSession')).toMatchObject({ title: 'Test', index: 1, slideCount: 3 });
    expect(await b.call('live.resumeSession')).toMatchObject({ live: true, index: 1, screen: 'logo', output: { open: true } });
    expect(await b.call('live.previousSession')).toBeNull();
    await b.call('live.command', { type: 'stop' });
    expect(existsSync(b.core.paths.session)).toBe(false);
    await expect(b.call('live.resumeSession')).rejects.toThrow(/no earlier session/);
  });
  test('discarding removes the file; a damaged one is ignored', async () => {
    const dir = tempDir(); writeFileSync(join(dir, 'live-session.json'), '{"playlist":{"slides":[]},"index":0');
    const a = openApp(dir);
    expect(await a.call('live.previousSession')).toBeNull();
    await a.call('live.discardSession');
    expect(existsSync(join(dir, 'live-session.json'))).toBe(false);
  });
  test('the logo reaches the audience as soon as it is chosen, and leaves with its file', async () => {
    const a = openApp(); const { id } = (await a.core.media.import([{ path: makeImage(join(tempDir(), 'a.png')) }])).imported[0]!;
    await a.call('live.command', goLive());
    await a.call('settings.update', { logoMediaId: id });
    expect(a.core.live.frame().logoMediaId).toBe(id);
    await a.call('media.remove', id);
    expect(a.core.live.frame().logoMediaId).toBeNull();
    expect(a.core.settings.get().logoMediaId).toBeNull();
  }, 20_000);
  test('media that is on screen cannot be deleted', async () => {
    const a = openApp(); const { id } = (await a.core.media.import([{ path: makeImage(join(tempDir(), 'a.png')) }])).imported[0]!;
    await a.call('live.command', { type: 'goLive', playlist: await a.call('media.toPlaylist', id), index: 0 });
    await expect(a.call('media.remove', id)).rejects.toThrow(/live right now/);
    expect(a.core.media.find(id)?.available).toBe(true);
  }, 20_000);
  test('a new guard interval applies at once', async () => {
    const a = openApp(); await a.call('settings.update', { doubleTriggerGuardMs: 0 });
    await a.call('live.command', goLive());
    await a.call('live.command', { type: 'next' });
    expect((await a.call('live.command', { type: 'next' })).index).toBe(2);
  });
});

test('removing the default translation clears the setting', async () => {
  const a = openApp();
  const t = await a.core.bible.importTranslation(smallBible());
  await a.call('settings.update', { bible: { ...defaultSettings.bible, translationId: t.id } });
  await a.call('bible.removeTranslation', t.id);
  expect((await a.call('settings.get')).bible.translationId).toBeNull();
});
