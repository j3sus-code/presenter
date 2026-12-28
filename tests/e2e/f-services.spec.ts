import type { Page } from '@playwright/test';
import { expect, test } from './support/app';
import { mp4 } from './support/media';
import { confirmDialog, dialog, drag, goTo, liveStatus, openBible, saved, tap, thumbs, toast } from './support/ui';

async function newService(op: Page, name: string, from: string): Promise<void> {
  await goTo(op, 'services');
  await op.getByTestId('service-new').click();
  await op.getByTestId('new-service-name').fill(name);
  await dialog(op).getByLabel('Start from').selectOption({ label: from });
  await op.getByTestId('new-service-create').click();
  await expect(op.getByLabel('Service name')).toHaveValue(name);
}
const items = (op: Page) => op.getByTestId('service-item');
const titles = (op: Page) => op.getByTestId('service-item').locator('span.font-medium').allTextContents();
async function addFromList(op: Page, kind: 'song' | 'presentation' | 'announcement', name: string | RegExp): Promise<void> {
  await op.getByTestId(`service-add-${kind}`).click();
  await op.getByTestId('list-pick').filter({ hasText: name }).click();
  await expect(op.getByTestId('list-picker')).toHaveCount(0);
}
async function addMoment(op: Page, name: string): Promise<void> {
  await op.getByTestId('service-add-segment').click();
  await op.getByRole('menuitem', { name, exact: true }).click();
}

test.describe('F. Services', () => {
  test('F1 plan a service with every kind of item, reorder, reopen after restart, run it from start to end', async ({ chancel }) => {
    let { op } = chancel;
    await openBible(op);
    const video = mp4(chancel.files, 'bumper.mp4', 4);
    await op.evaluate(async (path) => {
      const now = new Date().toISOString();
      await window.chancel.media.importPaths([path]);
      await window.chancel.presentations.create({ name: 'Sermon: Hope', kind: 'sermon', themeId: null });
      for (const title of ['Church picnic', 'Choir practice']) await window.chancel.announcements.save({ id: crypto.randomUUID(), title, body: 'All welcome', category: 'event', imageMediaId: null, themeId: null, displaySec: 60, startsAt: null, expiresAt: null, isTemplate: false, createdAt: now, updatedAt: now });
    }, video);
    await newService(op, 'Morning service', 'An empty service');
    await addMoment(op, 'Welcome');
    await addFromList(op, 'song', 'Amazing Grace');
    await op.getByTestId('service-add-bible').click();
    await op.getByTestId('bible-pick-reference').fill('John 3:16');
    await op.getByTestId('bible-pick-add').click();
    await addFromList(op, 'presentation', 'Sermon: Hope');
    await op.getByTestId('service-add-media').click();
    await op.getByTestId('media-pick').click();
    await addFromList(op, 'announcement', 'All announcements active');
    await addFromList(op, 'announcement', 'Choir practice');
    expect(await titles(op)).toEqual(['Welcome', 'Amazing Grace', 'John 3:16', 'Sermon: Hope', 'bumper', 'Announcements', 'Choir practice']);

    await test.step('drag the video to the top, then add a cue only the operator sees', async () => {
      await drag(op, op.getByRole('button', { name: 'Move bumper' }), op.getByRole('button', { name: 'Move Welcome' }));
      const order = ['bumper', 'Welcome', 'Amazing Grace', 'John 3:16', 'Sermon: Hope', 'Announcements', 'Choir practice'];
      await expect.poll(() => titles(op)).toEqual(order);
      await items(op).nth(1).getByRole('button', { name: 'Welcome Shows its title' }).click();
      await op.getByLabel('Operator notes').fill('CUE: lights up');
      await saved(op);
    });

    await chancel.restart();
    op = chancel.op;
    await test.step('Home leads with the coming service', async () => {
      await expect(op.getByRole('heading', { name: 'Morning service' })).toBeVisible();
      await op.getByTestId('home-start-service').click();
    });
    await expect(op.getByTestId('page-workspace')).toBeVisible();
    await expect(op.getByText('Some items could not be loaded')).toHaveCount(0);
    await expect(op.getByText('CUE: lights up')).toBeVisible();
    // Video 1, moment 1, song 8, verse 1 or more, sermon 1, announcements 2, one announcement.
    const count = await thumbs(op).count();
    expect(count).toBeGreaterThanOrEqual(15);
    await op.getByTestId('live-go').click();
    const out = await chancel.audience();
    const seen: string[] = [];
    const said: string[] = [];
    for (let i = 0; i < count; i++) {
      await expect(liveStatus(op)).toContainText(`Slide ${i + 1} of ${count}`);
      const id = await op.locator(`[data-testid="slide-thumb"][data-live="true"]`).getAttribute('data-slide-id');
      await expect(out.slide).toHaveAttribute('data-slide-id', id!);
      const group = (await op.evaluate(() => window.chancel.live.state().then((s) => s.playlist!.groups.find((g) => s.index >= g.start && s.index < g.start + g.count)!.title)));
      await expect(liveStatus(op)).toContainText(group);
      if (seen.at(-1) !== group) seen.push(group);
      said.push((await out.slide.textContent()) ?? '');
      if (i < count - 1) await tap(op, 'next');
    }
    expect(seen).toEqual(['bumper', 'Welcome', 'Amazing Grace', 'John 3:16', 'Sermon: Hope', 'Announcements', 'Choir practice']);
    expect(said[1]).toBe('Welcome');
    expect(said[2]).toContain('Amazing grace!');
    expect(said.join('\n')).toMatch(/For God so loved the world/);
    expect(said.slice(-4)).toEqual([expect.stringContaining('Sermon: Hope'), expect.stringContaining('picnic'), expect.stringContaining('Choir practice'), expect.stringContaining('Choir practice')]);
    expect(said.join('\n')).not.toContain('CUE');
    await expect(op.getByTestId('live-next')).toBeDisabled();
  });

  test('F2 save as a template, start a new service from it, undo a removal; the template itself does not change', async ({ chancel }) => {
    const { op } = chancel;
    await newService(op, 'Christmas Eve', 'Sunday service');
    await expect(items(op)).toHaveCount(9);
    await addFromList(op, 'song', 'Holy, Holy, Holy');
    await op.getByRole('button', { name: 'Actions for Christmas Eve' }).click();
    await op.getByRole('menuitem', { name: 'Save as template…' }).click();
    await op.getByTestId('prompt-input').fill('Festive service');
    await op.keyboard.press('Enter');
    await expect(toast(op, '"Festive service" is now in Templates.')).toBeVisible();
    await newService(op, 'Easter morning', 'Festive service');
    await expect(items(op)).toHaveCount(10);
    await items(op).nth(0).getByTestId('more-actions').click();
    await op.getByRole('menuitem', { name: 'Remove from service' }).click();
    await expect(items(op)).toHaveCount(9);
    await op.getByTestId('tool-undo').click();
    await expect(items(op)).toHaveCount(10);
    await op.getByTestId('tool-redo').click();
    await expect(items(op)).toHaveCount(9);
    await saved(op);
    await op.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Templates' }).click();
    await op.getByTestId('service-row').filter({ hasText: 'Festive service' }).click();
    await expect(op.getByLabel('Service name')).toHaveValue('Festive service');
    await expect(items(op)).toHaveCount(10);
    await expect(op.getByTestId('service-start')).toHaveCount(0);
  });

  test('F3 a deleted song is flagged in the plan and before going live, shown as a blank slide, and can be replaced', async ({ chancel }) => {
    const { op } = chancel;
    await newService(op, 'Evening', 'An empty service');
    await addMoment(op, 'Opening');
    await addFromList(op, 'song', 'It Is Well');
    await addMoment(op, 'Benediction');
    await saved(op);
    await goTo(op, 'songs');
    await op.getByTestId('song-row').filter({ hasText: 'It Is Well' }).click();
    await op.getByRole('button', { name: 'Actions for It Is Well with My Soul' }).click();
    await op.getByRole('menuitem', { name: 'Delete song…' }).click();
    await expect(confirmDialog(op)).toContainText('Services that use it will show a missing item.');
    await op.getByTestId('confirm-ok').click();
    await goTo(op, 'services');
    await expect(items(op).nth(1)).toContainText('The song was deleted');
    await expect(op.getByText('1 item in this service can no longer be found.')).toBeVisible();

    await op.getByTestId('service-start').click();
    await expect(op.getByText('It Is Well with My Soul: the song has been deleted.')).toBeVisible();
    await op.getByTestId('live-go').click();
    const out = await chancel.audience();
    await out.shows('Opening');
    await tap(op, 'next');
    await expect(liveStatus(op)).toContainText('Slide 2 of 3');
    await expect(out.slide).toHaveText('');
    await tap(op, 'next');
    await out.shows('Benediction');

    await test.step('replace it in the plan; what is on air waits for "Update live"', async () => {
      await goTo(op, 'services');
      await items(op).nth(1).getByRole('button', { name: 'Replace…' }).click();
      await op.getByTestId('list-pick').filter({ hasText: 'Amazing Grace' }).click();
      await expect(items(op).nth(1)).toContainText('Amazing Grace');
      await out.shows('Benediction');
      await op.getByTestId('live-update').click();
      await expect(liveStatus(op)).toContainText('Slide 10 of 10');
      await out.shows('Benediction');
    });
  });
});
