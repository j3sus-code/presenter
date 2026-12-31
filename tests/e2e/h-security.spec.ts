import { CHANNELS, PDF_CHANNELS } from '../../src/shared/channels';
import { expect, test } from './support/app';
import { goTo, newPresentation } from './support/ui';

test.describe('H. Security', () => {
  test('H4 a page has no Node, cannot open windows or navigate away, and reaches only the listed channels with valid arguments', async ({ Graceland }) => {
    const { op } = Graceland;
    await op.getByTestId('output-status').click();
    await op.getByTestId('output-toggle').click();
    const out = await Graceland.audience();
    for (const page of [op, out.page]) {
      expect(await page.evaluate(() => ['require', 'process', 'module', 'global', 'Buffer', 'electron', 'ipcRenderer'].filter((k) => k in window))).toEqual([]);
      const windows = Graceland.app.windows().length;
      const url = page.url();
      expect(await page.evaluate(() => [window.open('https://example.com/'), window.open('app://Graceland/operator.html'), window.open('about:blank')])).toEqual([null, null, null]);
      for (const to of ['https://example.com/', 'file:///C:/Windows/win.ini', page === op ? 'app://Graceland/output.html' : 'app://Graceland/operator.html']) {
        await page.evaluate((u) => { const a = document.createElement('a'); a.href = u; document.body.append(a); a.click(); a.remove(); }, to);
      }
      await page.evaluate(() => { location.href = 'https://example.com/'; });
      expect(await page.evaluate(() => location.href)).toBe(url);
      expect(Graceland.app.windows()).toHaveLength(windows);
    }
    await test.step('the bridge offers exactly the listed channels, and main answers no other', async () => {
      const offered = await op.evaluate(() => Object.entries(window.Graceland).flatMap(([g, v]) => (typeof v === 'object' ? Object.keys(v).map((m) => `${g}.${m}`) : [])));
      expect(offered.sort()).toEqual([...CHANNELS].sort());
      expect(await op.evaluate(() => { try { window.Graceland.on('evil.event' as never, () => undefined); return 'accepted'; } catch (e) { return (e as Error).message; } })).toBe('Unknown event.');
      // Page code cannot name a channel at all, so main's own table of answered channels is compared instead.
      const answered = await Graceland.app.evaluate(({ ipcMain }) => [...(ipcMain as unknown as { _invokeHandlers: Map<string, unknown> })._invokeHandlers.keys()]);
      const electronInternal = 'IMPORT_SHARED_TEXTURE_RELEASE_RENDERER_TO_MAIN';
      // Reviewed: answers only the main frame of the hidden window that is reading a PDF at that moment. See src/main/electron/pdf-window.ts.
      expect(answered.filter((c) => c !== electronInternal).sort()).toEqual([...CHANNELS, PDF_CHANNELS.page].sort());
      expect(await out.page.evaluate(() => Object.keys((window as unknown as { GracelandOutput: object }).GracelandOutput).sort())).toEqual(['onFrame', 'onIdentify', 'progress', 'ready']);
    });
    await test.step('wrong arguments are refused with a sentence, not a stack trace', async () => {
      const replies = await op.evaluate(async () => {
        const c = window.Graceland as unknown as Record<string, Record<string, (...a: unknown[]) => Promise<unknown>>>;
        const calls: [string, string, unknown[]][] = [
          ['songs', 'save', [{ title: 'x' }]], ['songs', 'get', [{ $ne: null }]], ['songs', 'get', []], ['songs', 'remove', ['x'.repeat(5000)]], ['live', 'command', [{ type: 'format-disk' }]],
          ['live', 'command', [{ type: 'select', index: -1 }]], ['media', 'importPaths', ['C:/Windows/win.ini']], ['settings', 'update', [{ doubleTriggerGuardMs: 'soon' }]], ['app', 'zoom', ['sideways']], ['backup', 'restore', ['../../x']],
        ];
        return Promise.all(calls.map(([g, m, a]) => c[g]![m]!(...a).then(() => `${g}.${m} accepted`, (e: Error) => e.message)));
      });
      for (const r of replies) { expect(r).not.toMatch(/accepted$/); expect(r).not.toMatch(/\bat \w+|node:|\.js:\d+/); }
    });
    await test.step('media addresses cannot leave the library', async () => {
      const load = (url: string) => op.evaluate((u) => new Promise<string>((done) => { const i = new Image(); i.onload = () => done('loaded'); i.onerror = () => done('refused'); i.src = u; }), url);
      for (const u of ['media://asset/..%2F..%2Fgraceland.db', 'media://asset/C:%5CWindows%5Cwin.ini', 'app://Graceland/..%2F..%2Fresources%2Ficon.png', 'file:///C:/Windows/Web/Screen/img100.jpg']) expect(await load(u), u).toBe('refused');
    });
  });

  test('H5 every page, settings section and dialog opens without an error in the console or the log', async ({ Graceland }) => {
    const { op } = Graceland;
    for (const page of ['home', 'services', 'presentations', 'songs', 'bible', 'media', 'templates', 'announcements', 'settings'] as const) await goTo(op, page);
    for (const s of ['general', 'output', 'live', 'defaults', 'shortcuts', 'network', 'sharing', 'backup', 'about']) { await op.getByTestId(`settings-${s}`).click(); await expect(op.getByRole('heading', { level: 2 }).first()).toBeVisible(); }
    await op.keyboard.press('Control+Slash');
    await expect(op.getByTestId('shortcuts-dialog')).toBeVisible();
    await op.keyboard.press('Escape');
    await op.keyboard.press('Control+O');
    await expect(op.getByRole('dialog', { name: 'Open' })).toBeVisible();
    await op.keyboard.press('Escape');
    for (const m of ['file', 'edit', 'view', 'insert', 'presentation', 'media', 'bible', 'tools', 'window', 'help']) { await op.getByTestId(`menubar-${m}`).click(); await expect(op.getByRole('menu')).toBeVisible(); await op.keyboard.press('Escape'); }
    await newPresentation(op, 'Clean');
    await op.getByTestId('live-go').click();
    await (await Graceland.audience()).shows('Clean');
    expect(Graceland.problems).toEqual([]);
    expect(Graceland.log()).not.toMatch(/ERROR/);
  });

  test('H6 Help > User guide opens the guide', async ({ Graceland }) => {
    const { op } = Graceland;
    await op.getByTestId('menubar-help').click();
    await op.getByTestId('menu-guide').click();
    await expect.poll(() => Graceland.app.windows().some((w) => w.url() === 'app://guide/user-guide.html')).toBe(true);
  });
});
