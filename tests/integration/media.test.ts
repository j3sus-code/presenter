import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { checkSvg, jpegOrientation } from '../../src/main/modules/media-identify';
import { parseRange, serveMedia } from '../../src/main/modules/media-protocol';
import { defaultSettings, uid } from '../../src/shared/model';
import { announcement, imageElement, itemBase, service, slide } from '../fixtures';
import { makeAudio, makeImage, makeVideo, openCore, tempDir, writeText } from './helpers';

const svg = (inner: string, attrs = 'width="40" height="30"') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${inner}</svg>`;
const importOne = async (core: ReturnType<typeof openCore>, path: string) => {
  const r = await core.media.import([{ path }]);
  if (!r.imported[0]) throw new Error(r.failed[0]?.reason);
  return r.imported[0];
};

describe('import', () => {
  test('playable files are copied byte for byte with size, length and thumbnail', async () => {
    const dir = tempDir(); const core = openCore();
    const video = makeVideo(join(dir, 'Clip Нэг.mp4'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac');
    const webm = makeVideo(join(dir, 'a.webm'), '-c:v', 'libvpx', '-c:a', 'libvorbis');
    const [png, jpg, gif] = [makeImage(join(dir, 'a.png')), makeImage(join(dir, 'b.jpg'), '800x600'), makeImage(join(dir, 'c.gif'))];
    const { imported, failed } = await core.media.import([video, webm, png, jpg, gif].map((path) => ({ path })));
    expect(failed).toEqual([]);
    expect(imported.map((a) => [a.name, a.type, a.mime, a.width, a.height, a.converted, a.hasThumbnail])).toEqual([
      ['Clip Нэг', 'video', 'video/mp4', 160, 90, false, true], ['a', 'video', 'video/webm', 160, 90, false, true], ['a', 'image', 'image/png', 64, 48, false, true],
      ['b', 'image', 'image/jpeg', 800, 600, false, true], ['c', 'image', 'image/gif', 64, 48, false, true],
    ]);
    expect(imported[0]!.durationSec).toBeCloseTo(1, 0);
    expect(readFileSync(core.media.file(imported[0]!.id, 'asset')!.path).equals(readFileSync(video))).toBe(true);
    expect(core.media.file(imported[0]!.id, 'asset')!.path).not.toContain('Clip');
    expect(statSync(core.media.file(imported[3]!.id, 'thumb')!.path).size).toBeGreaterThan(100);
  }, 60_000);

  test('other formats become a converted copy and the original is not touched', async () => {
    const dir = tempDir(); const core = openCore();
    const files = [
      makeVideo(join(dir, 'a.avi'), '-c:v', 'mpeg4', '-c:a', 'mp3'), makeVideo(join(dir, 'b.mov'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac'),
      makeVideo(join(dir, 'c.mkv'), '-c:v', 'libx264', '-pix_fmt', 'yuv444p', '-c:a', 'flac'), makeImage(join(dir, 'd.bmp')), makeImage(join(dir, 'e.tiff')), makeAudio(join(dir, 'f.aiff')), makeAudio(join(dir, 'g.wma')),
    ];
    const before = files.map((f) => readFileSync(f));
    const { imported, failed } = await core.media.import(files.map((path) => ({ path })));
    expect(failed).toEqual([]);
    expect(imported.map((a) => [a.type, a.mime, a.converted])).toEqual([
      ['video', 'video/mp4', true], ['video', 'video/mp4', true], ['video', 'video/mp4', true], ['image', 'image/png', true], ['image', 'image/png', true], ['audio', 'audio/mp4', true], ['audio', 'audio/mp4', true],
    ]);
    const probe = await core.ffmpeg.probe(core.media.file(imported[2]!.id, 'asset')!.path);
    expect(probe).toMatchObject({ video: { codec: 'h264', pixelFormat: 'yuv420p', width: 160, height: 90 }, audio: { codec: 'aac' } });
    files.forEach((f, i) => expect(readFileSync(f).equals(before[i]!)).toBe(true));
  }, 90_000);

  test('sound files', async () => {
    const dir = tempDir(); const core = openCore();
    const { imported, failed } = await core.media.import([makeAudio(join(dir, 'a.mp3')), makeAudio(join(dir, 'b.wav')), makeAudio(join(dir, 'c.m4a')), makeAudio(join(dir, 'd.ogg'), '-c:a', 'libvorbis'), makeAudio(join(dir, 'e.flac'))].map((path) => ({ path })));
    expect(failed).toEqual([]);
    expect(imported.map((a) => [a.type, a.mime, a.converted, a.hasThumbnail])).toEqual([['audio', 'audio/mpeg', false, false], ['audio', 'audio/wav', false, false], ['audio', 'audio/mp4', false, false], ['audio', 'audio/ogg', false, false], ['audio', 'audio/flac', false, false]]);
  }, 60_000);

  test('the bytes decide, not the extension', async () => {
    const dir = tempDir(); const core = openCore();
    makeImage(join(dir, 'a.png'));
    const lying = writeText(join(dir, 'photo.mp4'), readFileSync(join(dir, 'a.png')));
    expect(await importOne(core, lying)).toMatchObject({ type: 'image', mime: 'image/png', originalName: 'photo.mp4' });
    const { failed, imported } = await core.media.import([
      writeText(join(dir, 'virus.png'), 'MZ this is a program'), writeText(join(dir, 'page.jpg'), '<html><script>alert(1)</script></html>'), writeText(join(dir, 'empty.png'), ''), dir, join(dir, 'missing.png'),
      writeText(join(dir, 'cut.png'), readFileSync(join(dir, 'a.png')).subarray(0, 60)), writeText(join(dir, 'playlist.mp4'), '#EXTM3U\nhttp://example.com/a.ts'),
    ].map((path) => ({ path })));
    expect(imported).toEqual([]);
    expect(failed.map((f) => f.reason)).toEqual([
      expect.stringMatching(/not a picture/), expect.stringMatching(/not a picture/), 'The file is empty.', expect.stringMatching(/folder/), expect.stringMatching(/could not be found/), expect.stringMatching(/damaged/), expect.stringMatching(/not a picture/),
    ]);
    expect(readdirSync(core.paths.media)).toHaveLength(1);
    expect(readdirSync(core.paths.thumbs)).toHaveLength(1);
  }, 60_000);

  test('the same file twice is the same asset; a lost file is restored under its old id', async () => {
    const dir = tempDir(); const core = openCore();
    const png = makeImage(join(dir, 'a.png')); const bmp = makeImage(join(dir, 'b.bmp'), '32x32', 'blue');
    const [a, b] = [await importOne(core, png), await importOne(core, bmp)];
    expect((await importOne(core, png)).id).toBe(a.id);
    expect((await importOne(core, bmp)).id).toBe(b.id);
    expect(core.media.list()).toHaveLength(2);
    rmSync(core.media.file(a.id, 'asset')!.path);
    expect(core.media.find(a.id)?.available).toBe(false);
    expect(await importOne(core, png)).toMatchObject({ id: a.id, available: true });
    expect(core.media.list()).toHaveLength(2);
  }, 60_000);

  test('phone photos stored sideways are measured and previewed upright', async () => {
    const dir = tempDir(); const core = openCore();
    const plain = readFileSync(makeImage(join(dir, 'a.jpg'), '80x40'));
    const exif = Buffer.from('ffe1002245786966000049492a00080000000100120103000100000006000000000000000000'.slice(0, 72), 'hex');
    const turned = Buffer.concat([plain.subarray(0, 2), exif, plain.subarray(2)]);
    expect(jpegOrientation(turned)).toBe(6);
    const a = await importOne(core, writeText(join(dir, 'phone.jpg'), turned));
    expect([a.width, a.height]).toEqual([40, 80]);
    expect((await core.ffmpeg.probe(core.media.file(a.id, 'thumb')!.path)).video).toMatchObject({ width: 40, height: 80 });
  }, 30_000);

  test('without FFmpeg, playable files still import and others say why not', async () => {
    const dir = tempDir(); const core = openCore(undefined, { ffmpeg: false });
    const { imported, failed } = await core.media.import([makeImage(join(dir, 'a.png')), makeImage(join(dir, 'b.bmp'))].map((path) => ({ path })));
    expect(imported.map((a) => a.mime)).toEqual(['image/png']);
    expect(failed[0]!.reason).toMatch(/converter/);
  }, 30_000);
});

describe('SVG', () => {
  test.each([
    ['a script', svg('<script>alert(1)</script>')], ['an event handler', svg('<rect onload="x()"/>')], ['an upper-case event handler', svg('<rect ONCLICK="x()"/>')], ['foreignObject', svg('<foreignObject><p/></foreignObject>')],
    ['an external image', svg('<image href="https://evil.example/a.png"/>')], ['a javascript link', svg('<a xlink:href="javascript:alert(1)"><rect/></a>')], ['an encoded link', svg('<a href="&#106;avascript:alert(1)"/>')],
    ['a nested SVG data link', svg('<image href="data:image/svg+xml;base64,AAAA"/>')], ['an imported style', svg('<style>@import url(https://evil.example/a.css);</style>')], ['an external url()', svg('<rect fill="url(https://evil.example/#a)"/>')],
    ['an escaped url', svg('<rect style="fill:\\75rl(https://evil.example)"/>')], ['entities', `<!DOCTYPE svg [<!ENTITY a "b">]>${svg('&a;')}`], ['a style sheet', `<?xml-stylesheet href="https://evil.example/a.css"?>${svg('')}`],
    ['an animated link', svg('<a><set attributeName="href" to="javascript:alert(1)"/></a>')], ['a prefixed script', svg('<x:script xmlns:x="http://www.w3.org/2000/svg">1</x:script>')],
  ])('refuses %s', (_name, source) => { expect(() => checkSvg(source)).toThrow(/could be unsafe/); });
  test('accepts ordinary drawings', () => {
    expect(checkSvg(svg('<defs><linearGradient id="g"/></defs><style>.a{fill:url(#g)}</style><rect class="a" fill="url(#g)"/><use xlink:href="#g"/><image href="data:image/png;base64,AAAA"/>'))).toEqual({ width: 40, height: 30 });
    expect(checkSvg(svg('', 'viewBox="0 0 200 100" width="100%"'))).toEqual({ width: 200, height: 100 });
  });
  test('an unsafe SVG named .png is still caught', async () => {
    const core = openCore(undefined, { ffmpeg: false });
    const { failed } = await core.media.import([{ path: writeText(join(tempDir(), 'a.png'), svg('<script/>')) }]);
    expect(failed[0]!.reason).toMatch(/a script/);
    expect(readdirSync(core.paths.media)).toEqual([]);
  });
});

describe('library', () => {
  test('search, filters and collections', async () => {
    const dir = tempDir(); const core = openCore(undefined, { ffmpeg: false });
    const a = await importOne(core, makeImage(join(dir, 'Загалмай.png'))); const b = await importOne(core, makeImage(join(dir, 'b.png'), '20x20', 'blue'));
    const c = core.media.saveCollection({ id: null, name: 'Easter' });
    expect(() => core.media.saveCollection({ id: null, name: 'EASTER' })).toThrow(/already/);
    core.media.update(a.id, { collectionIds: [c.id, 'gone'], favorite: true, category: 'background', name: 'Cross' });
    expect(core.media.list({ query: 'загал' }).map((x) => x.id)).toEqual([a.id]);
    expect(core.media.list({ query: 'cross', type: 'image', category: 'background', collectionId: c.id, favorites: true })).toMatchObject([{ id: a.id, collectionIds: [c.id] }]);
    expect(core.media.list({ type: 'video' })).toEqual([]);
    expect(core.media.collections()).toEqual([{ ...c, count: 1 }]);
    core.media.removeCollection(c.id);
    expect(core.media.list()).toHaveLength(2);
    expect(core.media.find(b.id)?.collectionIds).toEqual([]);
  });
  test('usage names every kind of document; deleting removes the files', async () => {
    const dir = tempDir(); const core = openCore();
    const { id } = await importOne(core, makeImage(join(dir, 'a.png')));
    expect(core.media.usage(id)).toEqual([]);
    const background = { type: 'image' as const, mediaId: id, fit: 'cover' as const, dim: 0 };
    const deck = { kind: 'general' as const, themeId: null, songId: null, width: 1920, height: 1080, createdAt: '', updatedAt: '' };
    core.presentations.save({ ...deck, id: uid(), name: 'By element', slides: [slide('1', { elements: [imageElement(id)] }), slide('2', { elements: [imageElement(id)] })] });
    core.presentations.save({ ...deck, id: uid(), name: 'By background', slides: [slide('1', { background })] });
    core.presentations.save({ ...deck, id: uid(), name: 'Unrelated', slides: [slide('1')] });
    core.themes.save({ ...core.themes.duplicate('builtin-worship'), name: 'Theme', background });
    core.announcements.save(announcement({ title: 'Notice', imageMediaId: id }));
    core.services.save(service([{ type: 'media', ...itemBase('x'), mediaId: id }]));
    core.settings.update({ logoMediaId: id, lyrics: { ...defaultSettings.lyrics, background } });
    expect(core.media.usage(id)).toEqual(['By background (presentation)', 'By element (presentation)', 'Theme (theme)', 'Notice (announcement)', 'Sunday (service)', 'Church logo (settings)', 'Lyrics background (settings)']);
    const paths = (['asset', 'thumb'] as const).map((k) => core.media.file(id, k)!.path);
    await core.media.remove(id);
    expect(paths.map((p) => existsSync(p))).toEqual([false, false]);
    expect(core.media.find(id)).toBeNull();
  }, 30_000);
});

describe('media:// protocol', () => {
  test.each([
    ['bytes=0-99', { start: 0, end: 99 }], ['bytes=100-', { start: 100, end: 999 }], ['bytes=-100', { start: 900, end: 999 }], ['bytes=990-5000', { start: 990, end: 999 }], ['bytes=-5000', { start: 0, end: 999 }],
    ['bytes=1000-', 'invalid'], ['bytes=-0', 'invalid'], ['bytes=5-2', null], ['bytes=0-1,5-6', null], ['bytes=-', null], ['items=0-1', null], [null, null],
  ])('range %s', (header, expected) => { expect(parseRange(header, 1000)).toEqual(expected); });

  test('serves by id only, with ranges and safe headers', async () => {
    const dir = tempDir(); const core = openCore(undefined, { ffmpeg: false });
    const source = makeImage(join(dir, 'a.png'), '200x200'); const bytes = readFileSync(source);
    const { id } = await importOne(core, source);
    const get = (url: string, range?: string, method = 'GET') => serveMedia(core.media, { url, method, headers: new Headers(range ? { range } : {}) });
    const all = await get(`media://asset/${id}`);
    expect(Buffer.from(await all.arrayBuffer()).equals(bytes)).toBe(true);
    expect([all.status, all.headers.get('content-type'), all.headers.get('x-content-type-options'), all.headers.get('content-length')]).toEqual([200, 'image/png', 'nosniff', String(bytes.length)]);
    const part = await get(`media://asset/${id}`, 'bytes=10-19');
    expect([part.status, part.headers.get('content-range')]).toEqual([206, `bytes 10-19/${bytes.length}`]);
    expect(Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(10, 20))).toBe(true);
    expect((await get(`media://asset/${id}`, `bytes=${bytes.length}-`)).status).toBe(416);
    expect((await get(`media://thumb/${id}`)).status).toBe(200);
    for (const bad of ['media://asset/..%2f..%2fgraceland.db', 'media://asset/graceland.db', 'media://files/x', `media://asset/${id}/x`, 'media://asset/%']) expect((await get(bad)).status).toBeGreaterThanOrEqual(400);
    expect((await get(`media://asset/${id}`, undefined, 'POST')).status).toBe(405);
    expect(await (await get(`media://asset/${id}`, undefined, 'HEAD')).text()).toBe('');
  });
});
