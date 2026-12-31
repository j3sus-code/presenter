import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Graceland } from './support/app';
import { pdf, png, text } from './support/media';
import { endLive, goTo, press, subMenu, thumbs, toast } from './support/ui';

/** Everything an import can leave behind, in the library and on disk. */
const traces = async ({ op, dataDir }: Graceland) => ({
  ...(await op.evaluate(async () => {
    const { chancel: c } = window;
    return { media: (await c.media.list({})).map((m) => m.name), collections: (await c.media.collections()).map((x) => x.name), presentations: (await c.presentations.list({})).map((p) => p.name) };
  })),
  files: readdirSync(join(dataDir, 'media')).length, thumbs: readdirSync(join(dataDir, 'thumbs')).length, temp: readdirSync(join(dataDir, 'temp')),
});
async function startImport({ op }: Graceland): Promise<void> {
  await subMenu(op, 'file', 'Import', 'importPresentation');
  await op.getByTestId('import-start').click({ timeout: 20_000 });
}
/** Far enough that pictures are already in the library, far from done. */
async function underway(c: Graceland): Promise<void> {
  await startImport(c);
  await expect.poll(async () => (await traces(c)).media.length, { timeout: 30_000 }).toBeGreaterThan(3);
  await expect(c.op.getByTestId('import-cancel')).toBeVisible();
}

test.describe('R. PDF files', () => {
  test('R1 chosen pages come in as sharp pictures with their words in the notes; broken files are refused in words', async ({ chancel }) => {
    const { op } = chancel;
    await test.step('pages 2 and 4 to 5', async () => {
      await chancel.chooseFiles([pdf(chancel.files, 'Sermon.pdf', 6)]);
      await subMenu(op, 'file', 'Import', 'importPresentation');
      await op.getByTestId('import-pages').fill('4-5, 2');
      await op.getByTestId('import-start').click();
      await expect(op.getByLabel('Presentation name')).toHaveValue('Sermon', { timeout: 30_000 });
      await expect(thumbs(op)).toHaveCount(3);
      const notes = await op.evaluate(async () => { const [p] = await window.chancel.presentations.list({}); return (await window.chancel.presentations.get(p!.id)).slides.map((s) => s.notes.trim()); });
      expect(notes).toEqual(['Sermon page 2', 'Sermon page 4', 'Sermon page 5']);
      expect(await traces(chancel)).toMatchObject({ collections: ['Sermon'], presentations: ['Sermon'], files: 3, temp: [] });
      await op.getByTestId('live-go').click();
      const out = await chancel.audience();
      for (const n of [1, 2, 3]) {
        await expect.poll(() => out.slide.locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth).catch(() => 0), `picture ${n}`).toBeGreaterThanOrEqual(1920);
        expect(await out.page.content(), 'the notes stay with the operator').not.toContain('Sermon page');
        if (n < 3) await press(op, 'PageDown');
      }
      await endLive(op);
    });
    await test.step('broken files', async () => {
      const after = await traces(chancel);
      const whole = readFileSync(pdf(chancel.files, 'whole.pdf', 3));
      for (const file of [text(chancel.files, 'letter.pdf', 'Dear church'), text(chancel.files, 'head-only.pdf', '%PDF-1.7\n'), text(chancel.files, 'noise.pdf', Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(5000, 0x9c)])), text(chancel.files, 'empty.pdf', ''), text(chancel.files, 'cut.pdf', whole.subarray(0, 300))]) {
        await chancel.chooseFiles([file]);
        await subMenu(op, 'file', 'Import', 'importPresentation');
        const refusal = op.locator('[data-sonner-toast][data-type="error"]').filter({ hasText: /damaged or is not really a PDF|file is empty/ });
        await expect(refusal.first(), file).toBeVisible({ timeout: 20_000 });
        await expect(op.getByTestId('import-dialog')).toHaveCount(0);
        await op.reload();
        await goTo(op, 'presentations');
      }
      expect(await traces(chancel)).toEqual(after);
    });
  });

  test('R2 closing Graceland during an import leaves nothing in the library; after a power cut there it starts and imports again', async ({ chancel }) => {
    await chancel.chooseFiles([pdf(chancel.files, 'Long.pdf', 60)]);
    await underway(chancel);
    await chancel.restart('quit');
    expect(await traces(chancel)).toMatchObject({ media: [], collections: [], presentations: [], temp: [] });

    await chancel.chooseFiles([join(chancel.files, 'Long.pdf')]);
    await underway(chancel);
    await chancel.restart('kill');
    expect(await traces(chancel)).toMatchObject({ presentations: [], temp: [] });
    // Nothing can tidy up when the power is gone, but no entry may be without its file.
    expect(await chancel.op.evaluate(() => window.chancel.media.list({}).then((all) => all.filter((m) => !m.available).length))).toBe(0);
    await chancel.chooseFiles([pdf(chancel.files, 'Short.pdf', 2)]);
    await startImport(chancel);
    await expect(chancel.op.getByLabel('Presentation name')).toHaveValue('Short', { timeout: 30_000 });
    await expect(thumbs(chancel.op)).toHaveCount(2);
  });

  // BUG-205: the page being stored at that moment is added after everything else was removed.
  test('R3 a cancelled import leaves nothing behind, whenever it is cancelled', async ({ chancel }) => {
    const { op } = chancel;
    await chancel.chooseFiles([png(chancel.files, 'mine.png')]);
    await op.evaluate(() => window.chancel.media.import().then(() => undefined));
    const before = await traces(chancel);
    expect(before).toMatchObject({ media: ['mine'], files: 1, temp: [] });
    await chancel.chooseFiles([pdf(chancel.files, 'Long.pdf', 60)]);
    // It depends on the moment, so several are tried.
    for (let i = 0; i < 4; i++) {
      await underway(chancel);
      await op.getByTestId('import-cancel').click();
      await expect(toast(op, 'The import was cancelled. Nothing was added.').first()).toBeVisible();
      await expect(op.getByTestId('import-dialog')).toHaveCount(0);
      await expect.poll(() => traces(chancel), { timeout: 4000 }).toEqual(before);
    }
  });

  // BUG-206: the entries go, but the app ends before their files are deleted, and nothing looks for them later.
  test('R4 closing Graceland during an import leaves no files on the disk', async ({ chancel }) => {
    await chancel.chooseFiles([pdf(chancel.files, 'Long.pdf', 60)]);
    await underway(chancel);
    await chancel.restart('quit');
    expect(await traces(chancel)).toEqual({ media: [], collections: [], presentations: [], files: 0, thumbs: 0, temp: [] });
  });
});
