import type { PdfDone, PdfJob, PdfPage } from '../../preload/pdf-protocol';

/** The hidden window that draws PDF pages, as far as documents need to know it. */
export interface PdfHost {
  /** Calls onPage for each page and waits for it. Rejects when the window dies, stalls or the signal is raised. */
  run(job: Omit<PdfJob, 'job'>, onPage: (p: PdfPage) => Promise<void>, signal: AbortSignal): Promise<PdfDone>;
  close(): void;
}
/** The window gave no sign of life for too long, or its process ended. */
export class PdfStalled extends Error { override name = 'PdfStalled'; }
