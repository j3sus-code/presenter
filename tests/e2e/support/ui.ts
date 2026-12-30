/** What a volunteer does in the operator window, step by step, through the GUI only. */
import type { Locator, Page } from '@playwright/test';
import { expect } from './app';

export type PageName = 'home' | 'services' | 'presentations' | 'songs' | 'bible' | 'media' | 'templates' | 'announcements' | 'settings' | 'workspace';

export async function goTo(op: Page, page: PageName): Promise<void> {
  await op.getByTestId(`nav-${page}`).click();
  await expect(op.getByTestId(`page-${page}`)).toBeVisible();
}

export const dialog = (op: Page): Locator => op.getByRole('dialog');
export const confirmDialog = (op: Page): Locator => op.getByTestId('confirm-dialog');
export const toast = (op: Page, text: string | RegExp): Locator => op.locator('[data-sonner-toast]').filter({ hasText: text });
export const thumbs = (op: Page): Locator => op.getByTestId('slide-thumb');
export const thumb = (op: Page, index: number): Locator => op.locator(`[data-testid="slide-thumb"][data-index="${index}"]`);
export const liveStatus = (op: Page): Locator => op.getByTestId('live-status');

/** File menu > entry, by the command's id. */
export async function menu(op: Page, name: string, command: string): Promise<void> {
  await op.getByTestId(`menubar-${name}`).click();
  await op.getByTestId(`menu-${command}`).click();
}
export async function subMenu(op: Page, name: string, group: string, command: string): Promise<void> {
  await op.getByTestId(`menubar-${name}`).click();
  await op.getByRole('menuitem', { name: group, exact: true }).click();
  await op.getByTestId(`menu-${command}`).click();
}
/** The "…" button of a document, then an entry. */
export async function moreActions(op: Page, documentName: string, entry: string | RegExp): Promise<void> {
  await op.getByRole('button', { name: `Actions for ${documentName}`, exact: true }).click();
  await op.getByRole('menuitem', { name: entry }).click();
}

/* ---------- Songs ---------- */

export async function newSong(op: Page, title: string, lyrics: string): Promise<void> {
  await goTo(op, 'songs');
  await op.getByTestId('song-new').click();
  await op.getByTestId('song-title').fill(title);
  await op.getByTestId('song-paste').click();
  await op.getByTestId('paste-text').fill(lyrics);
  await op.getByTestId('paste-use').click();
  await saveSong(op);
}
export async function saveSong(op: Page): Promise<void> {
  await op.getByTestId('song-save').click();
  await expect(op.getByTestId('song-save')).toHaveText(/^(Saved|Хадгалсан)$/);
}
export async function openSong(op: Page, title: string): Promise<void> {
  await goTo(op, 'songs');
  await op.getByTestId('song-row').filter({ hasText: title }).click();
  await expect(op.getByTestId('song-title')).toHaveValue(title);
}

/** Opens a bundled song and puts it on air. */
export async function presentSong(op: Page, title = 'Amazing Grace'): Promise<void> {
  await openSong(op, title);
  await op.getByTestId('song-present').click();
  await expect(liveStatus(op)).toContainText(/On air|Дэлгэцэнд/);
}

/* ---------- Presentations ---------- */

export async function newPresentation(op: Page, name: string): Promise<void> {
  await goTo(op, 'presentations');
  await op.getByTestId('presentation-new').click();
  await op.getByTestId('new-presentation-name').fill(name);
  await op.getByTestId('new-presentation-create').click();
  await expect(op.getByTestId('page-workspace')).toBeVisible();
  await expect(op.getByTestId('canvas')).toBeVisible();
}
export async function openPresentation(op: Page, name: string): Promise<void> {
  await goTo(op, 'presentations');
  await op.getByRole('button', { name: `Open ${name}`, exact: true }).click();
  await expect(op.getByLabel('Presentation name')).toHaveValue(name);
}
/** Double-click a text box on the canvas and type over what is there. A new slide has two empty boxes: the title, then the text. */
export async function retype(op: Page, current: string, next: string, which: 'first' | 'last' = 'first'): Promise<void> {
  await op.getByTestId('canvas-element').and(op.getByRole('button', { name: `Text: ${current}`, exact: true }))[which]().dblclick();
  const box = op.getByTestId('canvas-text');
  await expect(box).toBeFocused();
  await op.keyboard.press('Control+A');
  await op.keyboard.insertText(next);
  await expect(box).toHaveText(next);
  await op.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
}
export const saved = (op: Page): Promise<void> => expect(op.getByTestId('save-state')).toHaveText(/^(Saved|Хадгалсан)$/);

/* ---------- Services ---------- */

/** Works in either language: the fields are found by their place, the template by its name as shown. */
export async function planService(op: Page, name: string, template: string): Promise<void> {
  await goTo(op, 'services');
  await op.getByTestId('service-new').click();
  await op.getByTestId('new-service-name').fill(name);
  await dialog(op).locator('select').selectOption({ label: template });
  await op.getByTestId('new-service-create').click();
  await expect(op.getByTestId('service-start')).toBeVisible();
  await expect(op.getByTestId('service-row').filter({ hasText: name })).toBeVisible();
}
export async function addSong(op: Page, title: string): Promise<void> {
  await op.getByTestId('service-add-song').click();
  await op.getByTestId('list-pick').filter({ hasText: title }).click();
  await expect(op.getByTestId('list-picker')).toHaveCount(0);
}
/** second: the name of the translation shown underneath. */
export async function addReading(op: Page, reference: string, second?: string): Promise<void> {
  await op.getByTestId('service-add-bible').click();
  await op.getByTestId('bible-pick-reference').fill(reference);
  if (second) await op.getByTestId('bible-pick-second').selectOption({ label: second });
  await op.getByTestId('bible-pick-add').click();
  await expect(op.getByTestId('bible-picker')).toHaveCount(0);
}

/* ---------- Bible ---------- */

export async function openBible(op: Page): Promise<void> {
  await goTo(op, 'bible');
  // Both bundled translations are installed during the first seconds of the first start.
  await expect(op.getByTestId('bible-translation').locator('option')).toHaveCount(2, { timeout: 40_000 });
  await expect(op.getByTestId('bible-verse').first()).toBeVisible();
}
export async function lookUp(op: Page, reference: string): Promise<void> {
  await op.getByTestId('bible-reference').fill(reference);
  await op.getByTestId('bible-reference').press('Enter');
}

/* ---------- Live ---------- */

/** Longer than the double-press guard (150 ms in 0.3.0 as frozen, 250 ms after it), which is measured in real time in the main process. */
export const pastGuard = (op: Page): Promise<void> => op.waitForTimeout(300);
export async function press(op: Page, key: string): Promise<void> {
  await op.keyboard.press(key);
  await pastGuard(op);
}
export async function endLive(op: Page): Promise<void> {
  await op.getByTestId('live-end').click();
  await op.getByTestId('confirm-ok').click();
  await expect(liveStatus(op)).toContainText(/Off air|Гараагүй/);
}
/** The bar's own buttons, one deliberate press at a time. */
export async function tap(op: Page, button: 'next' | 'prev'): Promise<void> {
  await op.getByTestId(`live-${button}`).click();
  await pastGuard(op);
}

/* ---------- 0.2: the strip above the live bar ---------- */

export type ToolName = 'message' | 'countdown' | 'sermon' | 'music';
export const tool = (op: Page, name: ToolName): Locator => op.getByTestId(`tool-${name}`);
export async function openTool(op: Page, name: ToolName): Promise<Locator> {
  const panel = op.getByTestId(`panel-${name}`);
  if (!(await panel.isVisible())) await tool(op, name).click();
  await expect(panel).toBeVisible();
  return panel;
}
export async function closePanel(op: Page, name: ToolName): Promise<void> {
  await op.keyboard.press('Escape');
  await expect(op.getByTestId(`panel-${name}`)).toHaveCount(0);
}
/** choices are the buttons to press first, by their names: 'Moving', 'At the top', 'Until taken down'. */
export async function showMessage(op: Page, text: string, ...choices: string[]): Promise<void> {
  const panel = await openTool(op, 'message');
  await op.getByTestId('message-text').fill(text);
  for (const name of choices) await panel.getByRole('button', { name, exact: true }).click();
  await op.getByTestId('message-show').click();
  await expect(panel).toHaveCount(0);
}
export async function startCountdown(op: Page, o: { length?: string; time?: string; label?: string; done?: string; corner?: boolean }): Promise<void> {
  const panel = await openTool(op, 'countdown');
  if (o.time) { await op.getByTestId('countdown-until-time').click(); await op.getByTestId('countdown-time').fill(o.time); }
  if (o.length) await op.getByTestId('countdown-length').fill(o.length);
  if (o.label !== undefined) await op.getByTestId('countdown-label').fill(o.label);
  if (o.done !== undefined) await op.getByTestId('countdown-done').fill(o.done);
  if (o.corner) await op.getByTestId('countdown-corner').click();
  await op.getByTestId('countdown-start').click();
  await expect(panel).toHaveCount(0);
}
export async function startSermonTimer(op: Page, length: string, warnMin: number): Promise<void> {
  const panel = await openTool(op, 'sermon');
  await op.getByTestId('sermon-length').fill(length);
  await op.getByTestId('sermon-warn').fill(String(warnMin));
  await op.getByTestId('sermon-start').click();
  await expect(panel).toHaveCount(0);
}
/** "4:59" or "04:59" anywhere in the text, in seconds. */
export async function clockIn(where: Locator): Promise<number> {
  const m = /(\d{1,2}):(\d{2})/.exec((await where.textContent()) ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}
export async function useLanguage(op: Page, language: 'en' | 'mn'): Promise<void> {
  await op.getByTestId('menubar-view').click();
  await op.getByRole('menuitem', { name: /^(Language|Хэл)$/ }).click();
  await op.getByTestId(language === 'mn' ? 'menu-mongolian' : 'menu-english').click();
  await expect(op.locator('html')).toHaveAttribute('lang', language);
}

/** Drags with the mouse and waits for the list to make room before letting go. */
export async function drag(op: Page, handle: Locator, onto: Locator): Promise<void> {
  const from = (await handle.boundingBox())!;
  const to = (await onto.boundingBox())!;
  await op.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await op.mouse.down();
  await op.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 3 });
  await op.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await settle(op);
  await op.mouse.move(to.x + to.width / 2 + 1, to.y + to.height / 2 + 1);
  await settle(op);
  await op.mouse.up();
  // The drag library swallows clicks for 50 ms after a drop, so the drop itself does not count as one.
  await op.waitForTimeout(80);
}
const settle = (op: Page) => op.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
