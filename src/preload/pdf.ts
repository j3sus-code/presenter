import { contextBridge, ipcRenderer } from 'electron';
import type { PDF_CHANNELS } from '../shared/channels';

// Repeated here for the reason given in output.ts.
const channels = { ready: 'pdf.ready', job: 'pdf.job', page: 'pdf.page', done: 'pdf.done' } satisfies typeof PDF_CHANNELS;

contextBridge.exposeInMainWorld('GracelandPdf', {
  ready: () => ipcRenderer.send(channels.ready),
  onJob: (listener: (job: unknown) => void) => { ipcRenderer.on(channels.job, (_e, job: unknown) => listener(job)); },
  page: (p: unknown) => ipcRenderer.invoke(channels.page, p),
  done: (d: unknown) => ipcRenderer.send(channels.done, d),
});
