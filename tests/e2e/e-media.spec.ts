import { rmSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test, type Audience } from './support/app';
import { mp3, mp4, png, sha256, text } from './support/media';
import { confirmDialog, goTo, liveStatus, newPresentation, saved, toast } from './support/ui';

const card = (op: Page, name: string) => op.getByTestId('media-card').filter({ hasText: name });
const pick = (op: Page, name: string) => card(op, name).getByRole('button', { name: new RegExp(`^${name},`) }).click();
const clip = (out: Audience) => out.slide.locator('video[data-role="content"]');
const at = (out: Audience) => clip(out).evaluate((v) => (v as HTMLVideoElement).currentTime);
async function importFiles(op: Page, files: string[], count: number) {
  await goTo(op, 'media');
  await op.getByTestId('media-import').click();
  await expect(op.getByTestId('media-card')).toHaveCount(count, { timeout: 30_000 });
  await expect(toast(op, `${files.length} file`)).toBeVisible();
}

test.describe('E. Media', () => {
  test('E1 import a picture, a video and a sound; preview; the originals are untouched and no longer needed; the video plays on the audience window', async ({ Graceland }) => {
    const { op } = Graceland;
    const files = [png(Graceland.files, 'cross.png'), mp4(Graceland.files, 'clip.mp4'), mp3(Graceland.files, 'tone.mp3')];
    const before = files.map(sha256);
    await Graceland.chooseFiles(files);
    await importFiles(op, files, 3);
    expect(files.map(sha256)).toEqual(before);
    // The library keeps its own copy.
    for (const f of files) rmSync(f);

    await test.step('preview on the operator screen only', async () => {
      await card(op, 'clip').getByRole('button', { name: 'clip, Video' }).dblclick();
      const video = op.getByTestId('media-preview').locator('video');
      await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).currentTime)).toBeGreaterThan(0.3);
      expect(Graceland.audienceOpen()).toBe(false);
      await op.keyboard.press('Escape');
    });
    await pick(op, 'clip');
    await op.getByTestId('media-present').click();
    const out = await Graceland.audience();
    await expect(clip(out)).toBeVisible();
    await expect.poll(() => clip(out).evaluate((v) => (v as HTMLVideoElement).videoWidth)).toBe(160);
    const first = await at(out);
    await expect.poll(() => at(out)).toBeGreaterThan(first + 0.5);
    await expect(clip(out)).toHaveJSProperty('muted', false);

    await test.step('pause, seek, mute and resume from the live bar', async () => {
      await expect(op.getByTestId('transport')).toBeVisible();
      await op.getByTestId('transport-play').click();
      await expect(clip(out)).toHaveJSProperty('paused', true);
      await op.getByTestId('transport-seek').focus();
      await op.keyboard.press('Home');
      await expect.poll(() => at(out)).toBe(0);
      await op.getByTestId('transport-mute').click();
      await expect(clip(out)).toHaveJSProperty('muted', true);
      await op.getByTestId('transport-play').click();
      await expect.poll(() => at(out)).toBeGreaterThan(0.2);
    });
    await test.step('a black screen pauses the clip, restore carries on', async () => {
      await op.getByTestId('live-black').click();
      await expect(clip(out)).toHaveJSProperty('paused', true);
      await op.getByTestId('live-restore').click();
      await expect(clip(out)).toHaveJSProperty('paused', false);
    });
    await test.step('sound plays too, and the picture shows', async () => {
      await goTo(op, 'media');
      await pick(op, 'tone');
      await op.getByTestId('media-present').click();
      await out.shows('tone');
      await expect.poll(() => at(out)).toBeGreaterThan(0.3);
      await goTo(op, 'media');
      await pick(op, 'cross');
      await op.getByTestId('media-present').click();
      await expect.poll(() => out.slide.locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
    });
  });

  test('E2 bad files are refused with a reason and leave nothing behind; a good file in the same batch still arrives', async ({ Graceland }) => {
    const { op } = Graceland;
    const { files: dir } = Graceland;
    const whole = mp4(dir, 'whole.mp4', 1);
    const files = [
      text(dir, 'letter.png', 'Dear church, this is only text.'),
      text(dir, 'broken.mp4', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(4000, 7)])),
      text(dir, 'script.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>'),
      text(dir, 'handler.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="alert(1)"/>'),
      text(dir, 'empty.png', ''),
      text(dir, 'fine.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#f00"/></svg>'),
    ];
    const before = [...files, whole].map(sha256);
    await Graceland.chooseFiles(files);
    await goTo(op, 'media');
    await op.getByTestId('media-import').click();
    const report = confirmDialog(op);
    await expect(report).toContainText('5 files could not be imported', { timeout: 30_000 });
    await expect(report).toContainText('letter.png: This is not a picture, video or sound file');
    await expect(report).toContainText(/broken\.mp4: This file is damaged/);
    await expect(report).toContainText('script.svg: This SVG contains a script');
    await expect(report).toContainText('handler.svg: This SVG contains an event handler');
    await expect(report).toContainText('empty.png: The file is empty.');
    await op.getByTestId('confirm-ok').click();
    await expect(op.getByTestId('media-card')).toHaveCount(1);
    await expect(card(op, 'fine')).toHaveCount(1);
    expect([...files, whole].map(sha256)).toEqual(before);
  });

  test('E3 media in a presentation: insert, use as background, delete warns where it is used, and what is live cannot be deleted', async ({ Graceland }) => {
    const { op } = Graceland;
    const files = [mp4(Graceland.files, 'loop.mp4', 2), png(Graceland.files, 'cross.png')];
    await Graceland.chooseFiles(files);
    await importFiles(op, files, 2);
    await newPresentation(op, 'Welcome');
    await op.getByTestId('tool-insertVideo').click();
    await op.getByTestId('media-pick').click();
    await expect(op.getByTestId('canvas-element').and(op.getByRole('button', { name: 'Video' }))).toHaveCount(1);
    await op.getByTestId('canvas').press('Escape');
    await op.getByLabel('Background type').selectOption('image');
    await op.getByTestId('media-pick').click();
    await expect(op.getByLabel('Background type')).toHaveValue('image');
    await saved(op);
    await op.getByTestId('live-go').click();
    const out = await Graceland.audience();
    await expect.poll(() => out.page.locator('[data-layer="background"] img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
    await expect.poll(() => at(out)).toBeGreaterThan(0.2);

    await goTo(op, 'media');
    await pick(op, 'loop');
    await op.getByTestId('media-delete').click();
    await expect(confirmDialog(op)).toContainText('Welcome (presentation)');
    await op.getByTestId('confirm-ok').click();
    await expect(toast(op, 'part of what is live right now')).toBeVisible();
    await expect(op.getByTestId('media-card')).toHaveCount(2);
    await expect(liveStatus(op)).toContainText('On air');
  });
});
