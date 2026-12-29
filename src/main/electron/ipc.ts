import { ipcMain, type BrowserWindow } from 'electron';
import { CHANNELS } from '../../shared/channels';
import type { AppCore } from '../app-core';
import { dispatch, type Handlers } from '../handlers';
import { APP_ORIGIN, DEV_URL } from './security';
import { t } from '../../shared/i18n';

/** Only the operator window's own page may call, and only what the contract lists. */
export function registerIpc(core: AppCore, handlers: Handlers, operator: () => BrowserWindow | null): void {
  for (const channel of CHANNELS) {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const w = operator();
      const url = event.senderFrame?.url ?? '';
      const trusted = !!w && !w.isDestroyed() && event.senderFrame === w.webContents.mainFrame && (url.startsWith(`${APP_ORIGIN}/`) || (!!DEV_URL && url.startsWith(DEV_URL)));
      if (!trusted) {
        core.log.warn(`Refused ${channel} from an unexpected sender`);
        return { ok: false, message: t('This window may not do that.') };
      }
      return dispatch(handlers, core, channel, args);
    });
  }
}
