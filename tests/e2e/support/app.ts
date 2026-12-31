/** Launches the built app with a throwaway data folder and gives tests both windows. */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test as base, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import type { GracelandApi } from '../../../src/shared/contract';

declare global { interface Window { Graceland: GracelandApi } }

const electronPath = createRequire(__filename)('electron') as unknown as string;

export interface LaunchOptions { offline?: boolean; env?: Record<string, string>; /** Code that runs in the main process before the app does, to stand in for another computer. */ runFirst?: string; /** Puts files into the data folder before the first start. */ prepare?: (dataDir: string) => void }

export class Graceland {
  app!: ElectronApplication;
  /** The operator's window. */
  op!: Page;
  /** Console errors and uncaught exceptions from every window, for the "nothing broke quietly" checks. */
  readonly problems: string[] = [];
  readonly files: string;
  private readonly root = mkdtempSync(join(tmpdir(), 'Graceland-e2e-'));
  readonly dataDir = join(this.root, 'data');

  constructor(private readonly options: LaunchOptions = {}) {
    this.files = join(this.root, 'files');
    mkdirSync(this.files, { recursive: true });
    if (options.prepare) { mkdirSync(this.dataDir, { recursive: true }); options.prepare(this.dataDir); }
  }

  async start(): Promise<this> {
    const first = join(this.root, 'first.cjs');
    if (this.options.runFirst) writeFileSync(first, this.options.runFirst);
    this.app = await _electron.launch({
      // GRACELAND_EXE runs the same tests against a packaged app.
      ...(process.env.GRACELAND_EXE ? { executablePath: process.env.GRACELAND_EXE, args: [], cwd: tmpdir() } : { executablePath: electronPath, args: this.options.runFirst ? ['-r', first, '.'] : ['.'] }),
      env: { ...(process.env as Record<string, string>), GRACELAND_DATA_DIR: this.dataDir, ...this.options.env },
      ...(this.options.offline && { offline: true }),
    });
    const watch = (page: Page) => {
      page.on('console', (m) => { if (m.type() === 'error') this.problems.push(`${page.url()}: ${m.text()}`); });
      page.on('pageerror', (e) => this.problems.push(`${page.url()}: ${e.message}`));
    };
    this.app.windows().forEach(watch);
    this.app.on('window', watch);
    this.op = await this.window('operator.html');
    await expect(this.op.getByTestId('live-bar')).toBeVisible({ timeout: 20_000 });
    return this;
  }

  /** The window showing this page, waiting for it to open. */
  async window(page: 'operator.html' | 'output.html' | 'player.html'): Promise<Page> {
    const find = () => this.app.windows().find((w) => !w.isClosed() && w.url().endsWith(page));
    await expect.poll(() => !!find(), { message: `window ${page}`, timeout: 20_000 }).toBe(true);
    return find()!;
  }

  /** The real audience window. */
  async audience(): Promise<Audience> {
    const page = await this.window('output.html');
    await expect(page.getByTestId('output')).toBeAttached({ timeout: 15_000 });
    return new Audience(page);
  }

  /**
   * The audience window read through the main process. Playwright loses its own connection to a page
   * whose renderer was killed, so recovery has to be observed from here.
   */
  audienceNow(): Promise<{ visible: boolean; live: string | null; screen: string | null; text: string; slideId: string | null } | null> {
    return this.app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('output.html'));
      if (!w || w.webContents.isCrashed() || w.webContents.isLoading()) return null;
      const dom = (await w.webContents.executeJavaScript(`(() => {
        const root = document.querySelector('[data-testid=output]'); const s = document.querySelector('[data-layer=content]:not([data-phase=out])');
        return { live: root?.dataset.live ?? null, screen: root?.dataset.screen ?? null, text: s?.textContent ?? '', slideId: s?.dataset.slideId ?? null };
      })()`).catch(() => null)) as { live: string | null; screen: string | null; text: string; slideId: string | null } | null;
      // Not answering means the page is just being replaced.
      return dom && { visible: w.isVisible(), ...dom, text: dom.text.replace(/\s+/g, ' ') };
    });
  }
  /** Ends a window's renderer process the way a driver fault or lack of memory would. */
  async crash(page: 'operator.html' | 'output.html'): Promise<void> {
    await this.app.evaluate(({ BrowserWindow }, name) => { BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith(name))!.webContents.forcefullyCrashRenderer(); }, page);
  }
  /** The window's own close button. */
  async closeWindow(page: 'operator.html' | 'output.html'): Promise<void> {
    await this.app.evaluate(({ BrowserWindow }, name) => { BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith(name))!.close(); }, page);
  }

  audienceOpen(): boolean { return this.app.windows().some((w) => !w.isClosed() && w.url().endsWith('output.html')); }

  /** Like pulling the plug: nothing gets the chance to tidy up. */
  async kill(): Promise<void> {
    const child = this.app.process();
    const gone = new Promise<void>((done) => { if (child.exitCode !== null || child.signalCode !== null) done(); else child.once('exit', () => done()); });
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
    else child.kill('SIGKILL');
    await gone;
  }

  /** An orderly end. Should something be live, the question about it is answered with "End and close". */
  async quit(): Promise<void> {
    const child = this.app.process();
    if (child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise<void>((done) => child.once('exit', () => done()));
    await this.app.evaluate(({ app, dialog }) => {
      dialog.showMessageBox = () => Promise.resolve({ response: 1, checkboxChecked: false });
      setImmediate(() => app.quit());
    }).catch(() => undefined);
    await gone;
  }

  /** A second launch on the same data folder; resolves to its exit code. */
  startAgain(): Promise<number | null> {
    const child = spawn(process.env.GRACELAND_EXE ?? electronPath, process.env.GRACELAND_EXE ? [] : ['.'], { env: { ...process.env, GRACELAND_DATA_DIR: this.dataDir }, stdio: 'ignore', windowsHide: true, timeout: 30_000 });
    return new Promise((done, fail) => { child.once('error', fail); child.once('exit', (code) => done(code)); });
  }

  async restart(how: 'quit' | 'kill' = 'quit'): Promise<void> {
    await (how === 'kill' ? this.kill() : this.quit());
    await this.start();
  }

  async dispose(): Promise<void> {
    if (this.app) await this.kill().catch(() => undefined);
    rmSync(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }

  /** What the next "open file" dialog returns. null = cancelled. */
  async chooseFiles(paths: string[] | null): Promise<void> {
    await this.app.evaluate(({ dialog }, files) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: !files, filePaths: files ?? [] }); }, paths);
  }
  async chooseSaveTarget(path: string): Promise<void> {
    await this.app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: file }); }, path);
  }

  log(): string { try { return readFileSync(join(this.dataDir, 'logs', 'graceland.log'), 'utf8'); } catch { return ''; } }
}

export class Audience {
  readonly root: Locator;
  /** The slide the congregation sees; layers still fading out are excluded. */
  readonly slide: Locator;
  constructor(readonly page: Page) {
    this.root = page.getByTestId('output');
    this.slide = page.locator('[data-layer="content"]:not([data-phase="out"])');
  }
  /** Nothing covers the slide and it reads exactly this somewhere. */
  async shows(text: string | RegExp): Promise<void> {
    await expect(this.root).toHaveAttribute('data-live', 'true');
    await expect(this.root).toHaveAttribute('data-screen', 'slides');
    await expect(this.slide).toHaveCount(1);
    await expect(this.slide).toContainText(text);
    await expect(this.page.locator('.cover[data-on="true"]')).toHaveCount(0);
  }
  /** Text over the slide. Visible means painted: Black hides it without removing it. */
  get message(): Locator { return this.page.getByTestId('message'); }
  get countdown(): Locator { return this.page.getByTestId('countdown'); }
  /** The second language of the slide on air is the text box after the lyrics or scripture. */
  get texts(): Locator { return this.slide.locator('[data-element-id]'); }
  /** What is painted uppermost at the middle of this element. Overlays ignore the mouse, so that is lifted for the question. */
  async isOnTop(what: Locator): Promise<boolean> {
    return what.evaluate((el) => {
      const lift = document.head.appendChild(document.createElement('style'));
      lift.textContent = '* { pointer-events: auto !important; }';
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      lift.remove();
      return !!hit && el.contains(hit);
    });
  }
  /** Keeps every frame main sends to the audience window from now on, as text. */
  async record(): Promise<() => Promise<string>> {
    await this.page.evaluate(() => { const w = window as unknown as { GracelandOutput: { onFrame(f: (x: unknown) => void): void }; seen: string }; w.seen = ''; w.GracelandOutput.onFrame((x) => { w.seen += JSON.stringify(x); }); });
    return () => this.page.evaluate(() => (window as unknown as { seen: string }).seen);
  }
  /**
   * Writes down every change of what the congregation sees, and the longest time this window did not run at all.
   * Call the result to read it. The window is never throttled, so a long gap is a real stall.
   */
  async watch(): Promise<() => Promise<{ seen: string[]; stallMs: number }>> {
    await this.page.evaluate(() => {
      const w = window as unknown as { watched: { seen: string[]; stallMs: number } };
      const watched = (w.watched = { seen: [] as string[], stallMs: 0 });
      const look = () => {
        const root = document.querySelector<HTMLElement>('[data-testid=output]');
        const slide = document.querySelector('[data-layer=content]:not([data-phase=out])');
        const now = root ? `${root.dataset.live}/${root.dataset.screen}: ${slide?.textContent ?? ''}` : 'nothing';
        if (watched.seen.at(-1) !== now) watched.seen.push(now);
      };
      look();
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      let last = performance.now();
      setInterval(() => { const now = performance.now(); watched.stallMs = Math.max(watched.stallMs, now - last - 50); last = now; }, 50);
    });
    return () => this.page.evaluate(() => (window as unknown as { watched: { seen: string[]; stallMs: number } }).watched);
  }
  slideId(): Promise<string | null> { return this.slide.getAttribute('data-slide-id'); }
}

export const test = base.extend<{ launch: LaunchOptions; Graceland: Graceland }>({
  launch: [{}, { option: true }],
  Graceland: async ({ launch }, use) => {
    const c = new Graceland(launch);
    try { await c.start(); await use(c); } finally { await c.dispose(); }
  },
});
export { expect };
