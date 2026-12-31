import { contextBridge, ipcRenderer } from 'electron';
import type { PLAYER_CHANNELS } from '../shared/channels';

// Repeated here for the reason given in output.ts.
const channels = { ready: 'player.ready', command: 'player.command', report: 'player.report' } satisfies typeof PLAYER_CHANNELS;

contextBridge.exposeInMainWorld('GracelandPlayer', {
  ready: () => ipcRenderer.send(channels.ready),
  onCommand: (listener: (command: unknown) => void) => { ipcRenderer.on(channels.command, (_e, command: unknown) => listener(command)); },
  report: (r: unknown) => ipcRenderer.send(channels.report, r),
});
