import { join } from 'node:path';
import { BrowserWindow, ipcMain, screen, type Input, type IpcMainEvent } from 'electron';
import { z } from 'zod';
import { OUTPUT_CHANNELS } from '../../shared/channels';
import type { DisplayInfo, MediaProgress, OutputFrame } from '../../shared/live';
import type { OutputHost, Rect } from '../modules/display';
import { APP_ORIGIN, DEV_URL, lockDown, SECURE_PREFERENCES } from './security';
import { t } from '../../shared/i18n';

const progressSchema = z.object({ mediaId: z.string().min(1).max(64), positionSec: z.number().min(0), durationSec: z.number().min(0), ended: z.boolean() });
const OUTPUT_URL = `${DEV_URL ?? APP_ORIGIN}/output.html`;
const preload = () => join(import.meta.dirname, '../preload/output.js');

export interface OutputEvents { frame(): OutputFrame; onReady(): void; onProgress(p: MediaProgress): void; onCrash(): void; onClosedByUser(): void; onKey(input: Input): boolean }

/** The Electron side of the audience window. Decisions are made in DisplayManager. */
export class OutputWindow implements OutputHost {
  private window: BrowserWindow | null = null;
  private closing = false;

  constructor(private readonly events: OutputEvents) {
    const from = (e: IpcMainEvent) => !!this.window && !this.window.isDestroyed() && e.senderFrame === this.window.webContents.mainFrame;
    ipcMain.on(OUTPUT_CHANNELS.ready, (e) => { if (from(e)) { this.send(events.frame()); events.onReady(); } });
    ipcMain.on(OUTPUT_CHANNELS.progress, (e, p: unknown) => {
      const parsed = progressSchema.safeParse(p);
      if (from(e) && parsed.success) events.onProgress(parsed.data);
    });
  }

  get isOpen(): boolean { return !!this.window && !this.window.isDestroyed(); }

  open(bounds: Rect, fullscreen: boolean): void {
    this.closing = false;
    const w = new BrowserWindow({
      ...bounds, show: false, title: t('Audience window'), backgroundColor: '#000000', autoHideMenuBar: true, minWidth: 320, minHeight: 180, fullscreenable: true,
      webPreferences: { ...SECURE_PREFERENCES, preload: preload(), backgroundThrottling: false },
    });
    this.window = w;
    w.removeMenu();
    lockDown(w.webContents);
    w.on('page-title-updated', (e) => e.preventDefault());
    w.on('closed', () => {
      if (this.window === w) this.window = null;
      if (!this.closing) this.events.onClosedByUser();
    });
    w.webContents.on('render-process-gone', (_e, details) => { if (!this.closing && details.reason !== 'clean-exit') this.events.onCrash(); });
    // Ending the hung process raises render-process-gone, which starts recovery.
    w.on('unresponsive', () => w.webContents.forcefullyCrashRenderer());
    w.webContents.on('before-input-event', (e, input) => { if (this.events.onKey(input)) e.preventDefault(); });
    void w.loadURL(OUTPUT_URL).catch(() => undefined);
    this.place(bounds, fullscreen);
  }

  place(bounds: Rect, fullscreen: boolean): void {
    const w = this.window;
    if (!w || w.isDestroyed()) return;
    const now = w.getBounds();
    const inPlace = now.x === bounds.x && now.y === bounds.y && now.width === bounds.width && now.height === bounds.height;
    if (!(fullscreen && w.isFullScreen() && inPlace)) {
      if (w.isFullScreen()) w.setFullScreen(false);
      w.setBounds(bounds);
      // Scale factors differ between displays; the first call moves the window, the second sizes it there.
      w.setBounds(bounds);
      if (fullscreen) w.setFullScreen(true);
    }
    w.setAlwaysOnTop(fullscreen && screen.getAllDisplays().length > 1, 'screen-saver');
    // Never takes the keyboard away from the operator.
    if (!w.isVisible()) w.showInactive();
  }

  hide(): void {
    const w = this.window;
    if (!w || w.isDestroyed()) return;
    w.setAlwaysOnTop(false);
    if (w.isFullScreen()) w.setFullScreen(false);
    w.hide();
  }

  close(): void {
    this.closing = true;
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
  }

  reload(): void { if (this.isOpen) void this.window!.loadURL(OUTPUT_URL).catch(() => undefined); }
  send(frame: OutputFrame): void { if (this.isOpen && !this.window!.webContents.isCrashed()) this.window!.webContents.send(OUTPUT_CHANNELS.frame, frame); }
}

/** A large number on every screen for three seconds. */
export function identifyDisplays(list: DisplayInfo[]): void {
  screen.getAllDisplays().forEach((d) => {
    const n = list.findIndex((x) => x.id === d.id);
    if (n < 0) return;
    const [width, height] = [420, 260];
    const w = new BrowserWindow({
      x: d.bounds.x + 40, y: d.bounds.y + 40, width, height, frame: false, show: false, focusable: false, skipTaskbar: true, resizable: false, backgroundColor: '#111315',
      webPreferences: { ...SECURE_PREFERENCES, preload: preload() },
    });
    w.setAlwaysOnTop(true, 'screen-saver');
    lockDown(w.webContents);
    const ready = (e: IpcMainEvent) => {
      if (w.isDestroyed() || e.sender !== w.webContents) return;
      w.webContents.send(OUTPUT_CHANNELS.identify, `${n + 1}`);
      w.showInactive();
    };
    ipcMain.on(OUTPUT_CHANNELS.ready, ready);
    w.on('closed', () => ipcMain.off(OUTPUT_CHANNELS.ready, ready));
    void w.loadURL(OUTPUT_URL).catch(() => undefined);
    setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 3500);
  });
}
