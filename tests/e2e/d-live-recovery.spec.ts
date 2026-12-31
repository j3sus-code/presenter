import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Graceland } from './support/app';
import { goTo, liveStatus, presentSong, press, tap } from './support/ui';

const THIRD = 'Twas grace that taught my heart to fear';
async function onThirdSlide(Graceland: Graceland) {
  await presentSong(Graceland.op);
  const out = await Graceland.audience();
  await tap(Graceland.op, 'next');
  await tap(Graceland.op, 'next');
  await out.shows(THIRD);
  return { out, id: await out.slideId() };
}

test.describe('D. Live recovery', () => {
  test('R1 the audience renderer is killed: the same slide comes back by itself; after three crashes the operator is told', async ({ Graceland }) => {
    const { op } = Graceland;
    const { id } = await onThirdSlide(Graceland);
    await Graceland.crash('output.html');
    await expect.poll(async () => (await Graceland.audienceNow())?.slideId, { timeout: 15_000 }).toBe(id);
    expect(await Graceland.audienceNow()).toMatchObject({ visible: true, live: 'true', screen: 'slides', text: expect.stringContaining(THIRD) });
    await expect(op.getByTestId('output-status')).not.toContainText(/restarting|stopped/);
    await press(op, 'ArrowRight');
    await expect.poll(async () => (await Graceland.audienceNow())?.text).toContain('How precious did');
    await test.step('covered stays covered', async () => {
      await op.getByTestId('live-black').click();
      await Graceland.crash('output.html');
      await expect.poll(async () => (await Graceland.audienceNow())?.screen, { timeout: 15_000 }).toBe('black');
    });
    await test.step('the third crash in half a minute stops the retries and says so; reopening works', async () => {
      await Graceland.crash('output.html');
      await expect(op.getByTestId('output-status')).toContainText('Stopped working');
      await expect(liveStatus(op)).toContainText('Not showing');
      await expect(liveStatus(op)).toContainText(/slide 4 of 8/i);
      await op.getByTestId('output-status').click();
      await expect(op.getByRole('alert')).toContainText('open it again');
      await op.getByTestId('output-toggle').click();
      await op.getByTestId('output-toggle').click();
      await op.keyboard.press('Escape');
      await expect.poll(async () => (await Graceland.audienceNow())?.text, { timeout: 15_000 }).toContain('How precious did');
    });
  });

  test('R2 the audience window is closed by hand while live: the operator is told and reopens it on the same slide', async ({ Graceland }) => {
    const { op } = Graceland;
    const { id } = await onThirdSlide(Graceland);
    await Graceland.closeWindow('output.html');
    await expect(op.getByTestId('output-status')).toContainText('Closed');
    await expect(liveStatus(op)).toContainText('Not showing');
    await expect(liveStatus(op)).toContainText('The audience window is closed');
    await expect(liveStatus(op)).toContainText(/slide 3 of 8/i);
    await op.getByTestId('live-open-window').click();
    const out = await Graceland.audience();
    await out.shows(THIRD);
    expect(await out.slideId()).toBe(id);
    await expect(liveStatus(op)).toContainText('On air');
  });

  test('R3 the operator window reloads, then crashes, while live: the audience notices nothing and control returns', async ({ Graceland }) => {
    const { op } = Graceland;
    const { out, id } = await onThirdSlide(Graceland);
    await out.page.evaluate(() => { (window as unknown as { sameWindow: boolean }).sameWindow = true; });
    await op.reload();
    await expect(liveStatus(op)).toContainText('Slide 3 of 8');
    await expect(op.locator('[data-testid="slide-thumb"][data-live="true"]')).toHaveAttribute('data-index', '2');
    expect(await out.slideId()).toBe(id);
    await tap(op, 'next');
    await out.shows('How precious did');

    await Graceland.crash('operator.html');
    await out.shows('How precious did');
    // The page is being replaced while this polls; an answer lost to that counts as "not back yet".
    const operator = () => Graceland.app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('operator.html'));
      return !w || w.webContents.isCrashed() || w.webContents.isLoading() ? '' : ((await w.webContents.executeJavaScript(`document.querySelector('[data-testid=live-status]')?.textContent ?? ''`).catch(() => '')) as string);
    });
    await expect.poll(operator, { timeout: 15_000 }).toContain('Slide 4 of 8');
    expect(await out.page.evaluate(() => (window as unknown as { sameWindow?: boolean }).sameWindow)).toBe(true);
  });

  test('R4 power loss while live: the next start offers to resume, never goes live by itself, and resumes the same slide', async ({ Graceland }) => {
    const { id } = await onThirdSlide(Graceland);
    const session = join(Graceland.dataDir, 'live-session.json');
    await expect.poll(async () => { const { readFile } = await import('node:fs/promises'); return (JSON.parse(await readFile(session, 'utf8').catch(() => '{}')) as { index?: number }).index; }).toBe(2);
    await Graceland.restart('kill');
    let { op } = Graceland;
    await expect(op.getByText('"Amazing Grace" was interrupted while on air')).toBeVisible();
    await expect(op.getByText(/^Slide 3 of 8,/)).toBeVisible();
    await expect(liveStatus(op)).toContainText('Off air');
    expect(Graceland.audienceOpen()).toBe(false);
    await op.getByTestId('session-resume').click();
    const out = await Graceland.audience();
    await out.shows(THIRD);
    expect(await out.slideId()).toBe(id);
    await expect(liveStatus(op)).toContainText('Slide 3 of 8');
    await press(op, 'ArrowRight');
    await out.shows('How precious did');

    await test.step('dismissed once, it is not offered again', async () => {
      await expect.poll(async () => existsSync(session)).toBe(true);
      await Graceland.restart('kill');
      op = Graceland.op;
      await op.getByTestId('session-discard').click();
      await expect(op.getByTestId('session-resume')).toHaveCount(0);
      expect(existsSync(session)).toBe(false);
    });
  });

  test('R5 closing Graceland while live asks first; "Keep presenting" changes nothing, "End and close" leaves nothing to resume', async ({ Graceland }) => {
    const { op } = Graceland;
    const { out } = await onThirdSlide(Graceland);
    const answer = (response: number) => Graceland.app.evaluate(({ dialog }, r) => {
      const g = globalThis as unknown as { asked: string[] };
      g.asked ??= [];
      dialog.showMessageBox = ((_w: unknown, o: { message: string }) => { g.asked.push(o.message); return Promise.resolve({ response: r, checkboxChecked: false }); }) as unknown as typeof dialog.showMessageBox;
    }, response);
    await answer(0);
    await Graceland.closeWindow('operator.html');
    await expect.poll(() => Graceland.app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)).toEqual(['A presentation is live.']);
    await out.shows(THIRD);
    await expect(liveStatus(op)).toContainText('Slide 3 of 8');
    await answer(1);
    const gone = new Promise<void>((done) => Graceland.app.process().once('exit', () => done()));
    await Graceland.closeWindow('operator.html');
    await gone;
    expect(existsSync(join(Graceland.dataDir, 'live-session.json'))).toBe(false);
  });

  test('R6 displays: the list, open and close, full screen and back with Escape, identify', async ({ Graceland }) => {
    const { op } = Graceland;
    await goTo(op, 'settings');
    await op.getByTestId('settings-output').click();
    const count = await Graceland.app.evaluate(({ screen }) => screen.getAllDisplays().length);
    await expect(op.getByTestId('display-option')).toHaveCount(count);
    await expect(op.getByRole('radio', { checked: true })).toHaveCount(1);
    await op.getByTestId('output-toggle').click();
    const out = await Graceland.audience();
    await expect(out.root).toHaveAttribute('data-live', 'false');
    const full = () => Graceland.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('output.html'))?.isFullScreen());
    test.skip(count > 1, 'With a second display the window starts in full screen; the rest describes one display.');
    expect(await full()).toBe(false);
    await op.getByTestId('output-fullscreen').click();
    await expect.poll(full).toBe(true);
    await op.keyboard.press('Escape');
    await expect.poll(full).toBe(false);
    await op.getByTestId('output-identify').click();
    await expect.poll(() => Graceland.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2 + count);
    await expect.poll(() => Graceland.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2);
    await op.getByTestId('output-toggle').click();
    await expect.poll(() => Graceland.audienceOpen()).toBe(false);
  });
});
