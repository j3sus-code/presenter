/** Exploratory findings kept as tests: an impatient volunteer, five minutes before the service. */
import { expect, test } from './support/app';
import { goTo, liveStatus, openTool, pastGuard, presentSong, press, tap, thumb } from './support/ui';

test('X1 hammering the buttons: operator and audience always agree in the end', async ({ Graceland }) => {
  const { op } = Graceland;
  await presentSong(op);
  const out = await Graceland.audience();
  for (let round = 0; round < 3; round++) {
    for (const b of ['next', 'next', 'black', 'prev', 'next', 'clear', 'logo', 'next', 'restore', 'next', 'prev', 'black', 'black']) await op.getByTestId(`live-${b}`).click({ force: true, timeout: 2000 }).catch(() => undefined);
    for (const k of ['ArrowRight', 'b', 'Space', 'c', 'ArrowLeft', 'r', 'Enter', 'PageDown']) await op.keyboard.press(k);
  }
  await pastGuard(op);
  const state = await op.evaluate(() => window.Graceland.live.state());
  expect(state.live).toBe(true);
  await expect(out.root).toHaveAttribute('data-screen', state.screen);
  await expect(out.slide).toHaveAttribute('data-slide-id', state.playlist!.slides[state.index]!.id);
  await expect(liveStatus(op)).toContainText(`Slide ${state.index + 1} of 8`);
  await expect(out.page.locator('[data-layer="content"]')).toHaveCount(1);
  expect(Graceland.problems).toEqual([]);
});

test('X10 the space bar goes on to the next slide after the buttons used during a song', async ({ Graceland }) => {
  const { op } = Graceland;
  await presentSong(op);
  await Graceland.audience();
  let at = 1;
  const next = async (after: string) => { await press(op, 'Space'); at++; await expect(liveStatus(op), `after ${after}`).toContainText(`Slide ${at} of 8`); };
  await next('Present now');
  await op.getByTestId('live-black').click();
  await op.getByTestId('live-restore').click();
  await next('Black and Restore');
  await thumb(op, 6).click();
  await next('a slide');
  await liveStatus(op).click();
  await next('the status');
});

test('X11 the space bar goes on to the next slide after a look at the display panel', async ({ Graceland }) => {
  const { op } = Graceland;
  await presentSong(op);
  await op.getByTestId('output-status').click();
  await expect(op.getByRole('heading', { name: 'Audience display' })).toBeVisible();
  await op.keyboard.press('Escape');
  await expect(op.getByRole('heading', { name: 'Audience display' })).toHaveCount(0);
  await press(op, 'Space');
  await expect(liveStatus(op)).toContainText('Slide 2 of 8');
});

test('X12 the clicker still works after jumping to another item of the service', async ({ Graceland }) => {
  const { op } = Graceland;
  await goTo(op, 'services');
  await op.getByTestId('service-new').click();
  await op.getByTestId('new-service-create').click();
  await op.getByTestId('service-start').click();
  await op.getByTestId('live-go').click();
  await expect(liveStatus(op)).toContainText('Slide 1 of 9');
  await thumb(op, 0).click();
  // Opened with the mouse, chosen with the keys, as any list on Windows.
  await op.getByTestId('quick-jump').click();
  await op.keyboard.press('ArrowDown');
  await op.keyboard.press('Enter');
  await expect(op.getByTestId('quick-jump')).toHaveValue(await op.getByTestId('quick-jump').locator('option').nth(1).getAttribute('value') ?? '');
  await op.getByTestId('live-go').click();
  await expect(liveStatus(op)).toContainText('Slide 2 of 9');
  await press(op, 'PageDown');
  await expect(liveStatus(op), 'Page Down after the jump').toContainText('Slide 3 of 9');
});

test('X18 starting Graceland a second time leaves the running one, and what is on air, alone', async ({ Graceland }) => {
  const { op } = Graceland;
  await presentSong(op);
  const out = await Graceland.audience();
  expect(await Graceland.startAgain()).toBe(0);
  await out.shows('Amazing grace!');
  await tap(op, 'next');
  await out.shows('I once was lost');
});

test('X19 a double click on Black leaves the screen black', async ({ Graceland }) => {
  const { op } = Graceland;
  await presentSong(op);
  await op.getByTestId('live-black').dblclick();
  await expect(liveStatus(op)).toHaveAttribute('data-state', 'covered');
  await op.waitForTimeout(400); // long enough for a second toggle to have shown
  await expect(liveStatus(op)).toHaveAttribute('data-state', 'covered');
  await op.getByTestId('live-black').click();
  await expect(liveStatus(op)).toHaveAttribute('data-state', 'live');
});

test('X23 a deliberate press on a slide counts at once, also right after a panel: a double click closes the panel and sends; so do Enter after a click, and F5', async ({ Graceland }) => {
  const { op } = Graceland;
  await presentSong(op);
  const index = () => op.evaluate(() => window.Graceland.live.state().then((s) => s.index));
  await openTool(op, 'message');
  await thumb(op, 5).dblclick();
  await expect.poll(index, { message: 'double click with a panel open' }).toBe(5);
  await expect(op.getByTestId('panel-message')).toHaveCount(0);
  await openTool(op, 'sermon');
  await thumb(op, 3).click();
  await op.waitForTimeout(200);
  await op.keyboard.press('Enter');
  await expect.poll(index, { message: 'a click, then Enter' }).toBe(3);
  await thumb(op, 1).click();
  await openTool(op, 'countdown');
  await op.keyboard.press('Escape');
  await expect(op.getByTestId('panel-countdown')).toHaveCount(0);
  await op.keyboard.press('F5');
  await expect.poll(index, { message: 'F5 right after a panel' }).toBe(1);
});
