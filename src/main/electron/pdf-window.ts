import { join } from 'node:path';
import { BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import type { PdfDone, PdfJob, PdfPage } from '../../preload/pdf-protocol';
import { PDF_CHANNELS } from '../../shared/channels';
import { uid } from '../../shared/model';
import { PdfStalled, type PdfHost } from '../modules/pdf';
import { APP_ORIGIN, lockDown, SECURE_PREFERENCES } from './security';

const pageNumber = z.number().int().min(1).max(100_000);
const bytes = z.custom<Uint8Array>((v) => v instanceof Uint8Array && v.length > 0 && v.length < 200 * 1024 * 1024);
const pageSchema: z.ZodType<PdfPage> = z.object({ job: z.string(), page: pageNumber, image: bytes, type: z.enum(['png', 'jpeg']), text: z.string().max(20_000) });
const doneSchema: z.ZodType<PdfDone> = z.object({ job: z.string(), count: z.number().int().min(0).max(100_000), problem: z.enum(['password', 'damaged']).nullable(), failed: z.array(pageNumber).max(100_000) });
const STALL_MS = 45_000;

interface Running { job: PdfJob; window: BrowserWindow; onPage(p: PdfPage): Promise<void>; finish(d: PdfDone): void; fail(e: Error): void; alive(): void }

/**
 * One window per document, thrown away afterwards, so nothing of a hostile file outlives it.
 * It always uses the built page: pdf.js needs its data files beside it, which the development server does not serve.
 */
export class PdfWindow implements PdfHost {
  private running: Running | null = null;

  constructor() {
    const mine = (e: IpcMainEvent | IpcMainInvokeEvent) => (this.running && !this.running.window.isDestroyed() && e.senderFrame === this.running.window.webContents.mainFrame ? this.running : null);
    ipcMain.on(PDF_CHANNELS.ready, (e) => { const r = mine(e); if (r) { r.alive(); r.window.webContents.send(PDF_CHANNELS.job, r.job); r.job.data = new Uint8Array(); } });
    ipcMain.handle(PDF_CHANNELS.page, async (e, p: unknown) => {
      const r = mine(e);
      const page = pageSchema.safeParse(p);
      if (!r || !page.success || page.data.job !== r.job.job) return;
      r.alive();
      try { await r.onPage(page.data); } catch (error) { r.fail(error instanceof Error ? error : new Error('page')); }
      r.alive();
    });
    ipcMain.on(PDF_CHANNELS.done, (e, d: unknown) => {
      const r = mine(e);
      const done = doneSchema.safeParse(d);
      if (r && done.success && done.data.job === r.job.job) r.finish(done.data);
    });
  }

  async run(job: Omit<PdfJob, 'job'>, onPage: (p: PdfPage) => Promise<void>, signal: AbortSignal): Promise<PdfDone> {
    signal.throwIfAborted();
    this.close();
    const window = new BrowserWindow({ show: false, width: 400, height: 300, skipTaskbar: true, focusable: false, title: 'Graceland', webPreferences: { ...SECURE_PREFERENCES, preload: join(import.meta.dirname, '../preload/pdf.js'), backgroundThrottling: false } });
    lockDown(window.webContents);
    let timer: NodeJS.Timeout | undefined;
    let stop = (): void => undefined;
    try {
      return await new Promise<PdfDone>((finish, fail) => {
        const alive = () => { clearTimeout(timer); timer = setTimeout(() => fail(new PdfStalled('stalled')), STALL_MS); };
        stop = () => fail(signal.reason as Error);
        signal.addEventListener('abort', stop, { once: true });
        window.webContents.on('render-process-gone', () => fail(new PdfStalled('gone')));
        this.running = { job: { ...job, job: uid() }, window, onPage, finish, fail, alive };
        alive();
        window.loadURL(`${APP_ORIGIN}/pdf.html`).catch(fail);
      });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      this.running = null;
      if (!window.isDestroyed()) window.destroy();
    }
  }

  close(): void { this.running?.fail(new PdfStalled('closed')); }
}
