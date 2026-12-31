import { join } from 'node:path';
import { BrowserWindow, ipcMain, type IpcMainEvent } from 'electron';
import { z } from 'zod';
import type { PlayerCommand } from '../../preload/player-protocol';
import { PLAYER_CHANNELS } from '../../shared/channels';
import type { PlayerEvents, PlayerHost } from '../modules/music';
import { APP_ORIGIN, DEV_URL, lockDown, SECURE_PREFERENCES } from './security';

const load = z.number().int().min(0);
const seconds = z.number().min(0).max(1e7);
const reportSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('progress'), load, positionSec: seconds, durationSec: seconds }),
  z.object({ type: z.literal('ended'), load }), z.object({ type: z.literal('error'), load }),
]);
const PLAYER_URL = `${DEV_URL ?? APP_ORIGIN}/player.html`;

/** Never shown. Separate from the other windows, so closing or crashing one of those cannot interrupt the music. */
export class PlayerWindow implements PlayerHost {
  private window: BrowserWindow | null = null;

  constructor(private readonly events: PlayerEvents) {
    const from = (e: IpcMainEvent) => !!this.window && !this.window.isDestroyed() && e.senderFrame === this.window.webContents.mainFrame;
    ipcMain.on(PLAYER_CHANNELS.ready, (e) => { if (from(e)) events.onReady(); });
    ipcMain.on(PLAYER_CHANNELS.report, (e, r: unknown) => {
      const parsed = reportSchema.safeParse(r);
      if (from(e) && parsed.success) events.onReport(parsed.data);
    });
  }

  open(): void {
    if (this.window && !this.window.isDestroyed()) return;
    const w = new BrowserWindow({
      show: false, width: 200, height: 100, skipTaskbar: true, focusable: false, title: 'Graceland',
      webPreferences: { ...SECURE_PREFERENCES, preload: join(import.meta.dirname, '../preload/player.js'), backgroundThrottling: false },
    });
    this.window = w;
    lockDown(w.webContents);
    w.webContents.on('render-process-gone', (_e, details) => { if (this.window === w && details.reason !== 'clean-exit') this.events.onGone(); });
    void w.loadURL(PLAYER_URL).catch(() => undefined);
  }

  reload(): void { if (this.window && !this.window.isDestroyed()) void this.window.loadURL(PLAYER_URL).catch(() => undefined); }
  send(c: PlayerCommand): void { if (this.window && !this.window.isDestroyed() && !this.window.webContents.isCrashed()) this.window.webContents.send(PLAYER_CHANNELS.command, c); }
  close(): void {
    const w = this.window;
    this.window = null;
    if (w && !w.isDestroyed()) w.destroy();
  }
}
