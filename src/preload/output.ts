import { contextBridge, ipcRenderer } from 'electron';
import type { OUTPUT_CHANNELS } from '../shared/channels';

// Repeated here, type-checked against the original: a value import shared by both preloads would become
// a separate chunk, which a sandboxed preload cannot load.
const channels = { ready: 'output.ready', frame: 'output.frame', progress: 'output.progress', identify: 'output.identify' } satisfies typeof OUTPUT_CHANNELS;

const subscribe = (channel: string) => (listener: (payload: unknown) => void) => {
  const handler = (_e: unknown, payload: unknown) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => { ipcRenderer.removeListener(channel, handler); };
};
contextBridge.exposeInMainWorld('chancelOutput', {
  ready: () => ipcRenderer.send(channels.ready),
  onFrame: subscribe(channels.frame),
  onIdentify: subscribe(channels.identify),
  progress: (p: unknown) => ipcRenderer.send(channels.progress, p),
});
