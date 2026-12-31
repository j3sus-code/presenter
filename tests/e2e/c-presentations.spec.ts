import { expect, test } from './support/app';
import { png } from './support/media';
import { drag, newPresentation, openPresentation, retype, saved, thumb, thumbs, toast } from './support/ui';

test.describe('C. Presentations', () => {
  test('C1 create, text, picture, background, reorder, undo and redo, save, reopen after restart, present', async ({ Graceland }) => {
    const { op } = Graceland;
    const picture = png(Graceland.files, 'cross.png', 'red');
    await newPresentation(op, 'Sermon on Hope');
    await retype(op, 'Sermon on Hope', 'Hope that holds');

    await test.step('insert a picture that is imported on the way', async () => {
      await op.getByTestId('insert-image').click();
      await Graceland.chooseFiles([picture]);
      await op.getByRole('button', { name: 'Import files…' }).click();
      await op.getByTestId('media-pick').click();
      await expect(op.getByTestId('canvas-element').and(op.getByRole('button', { name: 'Picture' }))).toHaveCount(1);
    });
    await test.step('two more slides', async () => {
      await op.getByTestId('slide-add').click();
      await retype(op, 'empty', 'Second point');
      await op.getByTestId('slide-add').click();
      await retype(op, 'empty', 'Third point');
      await expect(thumbs(op)).toHaveCount(3);
    });
    await test.step('a plain colour background on the third slide', async () => {
      await op.getByTestId('canvas').press('Escape');
      await op.getByLabel('Background type').selectOption('solid');
      await expect(op.getByLabel('Background type')).toHaveValue('solid');
    });
    await test.step('drag the third slide to the front', async () => {
      await op.getByTestId('mode-grid').click();
      await drag(op, thumb(op, 2), thumb(op, 0));
      await expect(thumb(op, 0)).toContainText('Third point');
    });
    await test.step('undo and redo the move', async () => {
      await op.getByTestId('tool-undo').click();
      await expect(thumb(op, 0)).toContainText('Hope that holds');
      await op.keyboard.press('Control+Y');
      await expect(thumb(op, 0)).toContainText('Third point');
    });
    await saved(op);

    await Graceland.restart();
    await openPresentation(Graceland.op, 'Sermon on Hope');
    await expect(thumbs(Graceland.op)).toHaveCount(3);
    await Graceland.op.getByTestId('live-go').click();
    const out = await Graceland.audience();
    await out.shows('Third point');
    await expect(out.page.locator('[data-layer="background"] > div').first()).toHaveCSS('background-color', /rgb\(\d+, \d+, \d+\)/);
    await Graceland.op.getByTestId('live-next').click();
    await out.shows('Hope that holds');
    // The picture is really decoded, not just referenced.
    await expect.poll(() => out.slide.locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320);
  });

  test('C2 copy, paste, duplicate, delete with the keyboard; undo goes back step by step', async ({ Graceland }) => {
    const { op } = Graceland;
    await newPresentation(op, 'Keys');
    await op.getByTestId('mode-grid').click();
    await thumb(op, 0).click();
    await op.keyboard.press('Control+D');
    await expect(thumbs(op)).toHaveCount(2);
    await op.keyboard.press('Control+C');
    await op.keyboard.press('Control+V');
    await expect(thumbs(op)).toHaveCount(3);
    await op.keyboard.press('Control+A');
    await op.keyboard.press('Delete');
    await expect(thumbs(op)).toHaveCount(0);
    await expect(op.getByText('This presentation is empty')).toBeVisible();
    for (const count of [3, 2, 1]) {
      await op.keyboard.press('Control+Z');
      await expect(thumbs(op)).toHaveCount(count);
    }
    const ids = await thumbs(op).evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.slideId));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('C3 move and resize an object by mouse and keyboard, apply a theme to every slide, rename, duplicate, delete', async ({ Graceland }) => {
    const { op } = Graceland;
    await newPresentation(op, 'Layout');
    await op.getByTestId('insert-shape').click();
    await op.getByRole('menuitem', { name: 'Rectangle' }).click();
    const shape = op.getByTestId('canvas-element').and(op.getByRole('button', { name: 'Rectangle' }));
    const x = op.getByTestId('inspector').getByLabel('X', { exact: true });
    const before = Number(await x.inputValue());
    await test.step('drag', async () => {
      const box = (await shape.boundingBox())!;
      await op.mouse.move(box.x + 30, box.y + 30);
      await op.mouse.down();
      await op.mouse.move(box.x + 130, box.y + 60, { steps: 6 });
      await op.mouse.up();
      await expect.poll(async () => Number(await x.inputValue())).toBeGreaterThan(before + 50);
    });
    await test.step('resize from the corner', async () => {
      const width = op.getByTestId('inspector').getByLabel('Width', { exact: true });
      const wide = Number(await width.inputValue());
      const handle = (await op.getByTestId('handle-1-1').boundingBox())!;
      await op.mouse.move(handle.x + 10, handle.y + 10);
      await op.mouse.down();
      await op.mouse.move(handle.x - 50, handle.y - 20, { steps: 5 });
      await op.mouse.up();
      await expect.poll(async () => Number(await width.inputValue())).toBeLessThan(wide - 30);
    });
    await test.step('nudge, then undo everything in three steps', async () => {
      const at = Number(await x.inputValue());
      await op.getByTestId('canvas').press('ArrowRight');
      await expect(x).toHaveValue(String(at + 2));
      for (let i = 0; i < 3; i++) await op.getByTestId('tool-undo').click();
      await expect.poll(async () => Number(await x.inputValue())).toBe(before);
    });
    await test.step('theme for all slides', async () => {
      await op.getByTestId('slide-theme').click();
      await op.getByRole('menuitem', { name: 'Apply to all slides…' }).click();
      await op.getByTestId('theme-picker').getByRole('button', { name: /Notice Board/ }).click();
      await op.getByTestId('live-go').click();
      const out = await Graceland.audience();
      await expect(out.page.locator('[data-layer="background"] > div').first()).toHaveCSS('background-color', 'rgb(243, 190, 69)');
    });
    await saved(op);
    await test.step('rename, duplicate and delete from the list', async () => {
      await op.getByTestId('nav-presentations').click();
      await op.getByTestId('more-actions').click();
      await op.getByRole('menuitem', { name: 'Rename…' }).click();
      await op.getByTestId('prompt-input').fill('Layout two');
      await op.keyboard.press('Enter');
      const card = op.getByTestId('presentation-card');
      await expect(card).toContainText('Layout two');
      await op.getByTestId('more-actions').click();
      await op.getByRole('menuitem', { name: 'Duplicate' }).click();
      await expect(card).toHaveCount(2);
      await expect(toast(op, 'Created "Layout two copy".')).toBeVisible();
      await card.filter({ hasText: 'Layout two copy' }).getByTestId('more-actions').click();
      await op.getByRole('menuitem', { name: 'Delete…' }).click();
      await op.getByTestId('confirm-ok').click();
      await expect(card).toHaveCount(1);
    });
  });
});
