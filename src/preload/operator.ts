import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { CHANNELS, EVENTS } from '../shared/channels';
import { setLanguage, t } from '../shared/i18n';
import type { Settings } from '../shared/model';

type Reply = { ok: true; data: unknown } | { ok: false; message: string };

async function invoke(channel: string, args: unknown[]): Promise<unknown> {
  let reply: Reply;
  try { reply = (await ipcRenderer.invoke(channel, ...args)) as Reply; } catch { throw new Error(t('Graceland could not complete that. Try again, or restart the app if it keeps happening.')); }
  if (!reply.ok) throw new Error(reply.message);
  // This script has its own copy of the dictionaries, so it follows the language on its own.
  if (channel === 'settings.get' || channel === 'settings.update') setLanguage((reply.data as Settings).language);
  return reply.data;
}

const api: Record<string, unknown> = {
  on(event: string, listener: (payload: unknown) => void) {
    if (!(EVENTS as readonly string[]).includes(event)) throw new Error('Unknown event.');
    const handler = (_e: unknown, payload: unknown) => listener(payload);
    ipcRenderer.on(event, handler);
    return () => { ipcRenderer.removeListener(event, handler); };
  },
  importDroppedFiles(files: File[]) {
    const paths = files.map((f) => webUtils.getPathForFile(f)).filter(Boolean);
    return paths.length ? invoke('media.importPaths', [paths]) : Promise.reject(new Error(t('Only files from this computer can be dropped here.')));
  },
};
for (const channel of CHANNELS) {
  const [group, method] = channel.split('.') as [string, string];
  const target = (api[group] ??= {}) as Record<string, unknown>;
  target[method] = (...args: unknown[]) => invoke(channel, args);
}
contextBridge.exposeInMainWorld('Graceland', api);
