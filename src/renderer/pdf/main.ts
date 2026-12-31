/** Draws the pages of one PDF as pictures. Runs in a hidden window that can reach neither the network nor any file. */
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfDone, PdfJob } from '../../preload/pdf-protocol';

GlobalWorkerOptions.workerSrc = workerUrl;
const data = (name: string) => new URL(`./pdfjs/${name}/`, location.href).href;
/** Up to this size a page is kept as PNG, which loses nothing. */
const SMALL = 700_000;

async function draw(page: PDFPageProxy, maxSide: number): Promise<{ image: Uint8Array; type: 'png' | 'jpeg' }> {
  const natural = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: maxSide / Math.max(natural.width, natural.height, 1) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  await page.render({ canvas, viewport, background: '#ffffff' }).promise;
  const encode = async (type: 'png' | 'jpeg') => new Uint8Array(await (await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('encode'))), `image/${type}`, 0.93))).arrayBuffer());
  const png = await encode('png');
  const jpeg = png.length > SMALL ? await encode('jpeg') : null;
  // Frees the pixels now instead of at the next garbage collection.
  canvas.width = canvas.height = 0;
  return jpeg && jpeg.length < png.length * 0.8 ? { image: jpeg, type: 'jpeg' } : { image: png, type: 'png' };
}

/** Words in reading order as the file has them, with its line breaks. */
async function words(page: PDFPageProxy): Promise<string> {
  try {
    const { items } = await page.getTextContent();
    return items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, 20_000);
  } catch { return ''; }
}

async function run(job: PdfJob): Promise<Omit<PdfDone, 'job'>> {
  const task = getDocument({
    data: job.data, cMapUrl: data('cmaps'), standardFontDataUrl: data('standard_fonts'), wasmUrl: data('wasm'), iccUrl: data('iccs'), useWorkerFetch: true,
    enableXfa: false, disableRange: true, disableStream: true, disableAutoFetch: true, verbosity: 0,
  });
  // Without this pdf.js waits for a password forever.
  let locked = false;
  task.onPassword = () => { locked = true; void task.destroy(); };
  let pdf: PDFDocumentProxy;
  try { pdf = await task.promise; } catch (e) {
    return { count: 0, problem: locked || (e instanceof Error && e.name === 'PasswordException') ? 'password' : 'damaged', failed: [] };
  }
  const failed: number[] = [];
  for (const n of (job.pages ?? []).filter((x) => x <= pdf.numPages)) {
    try {
      const page = await pdf.getPage(n);
      const picture = await draw(page, job.maxSide);
      const text = await words(page);
      page.cleanup();
      await window.GracelandPdf.page({ job: job.job, page: n, ...picture, text });
    } catch { failed.push(n); }
  }
  const count = pdf.numPages;
  await task.destroy();
  return { count, problem: null, failed };
}

window.GracelandPdf.onJob((job) => { void run(job).catch((): Omit<PdfDone, 'job'> => ({ count: 0, problem: 'damaged', failed: [] })).then((r) => window.GracelandPdf.done({ job: job.job, ...r })); });
window.GracelandPdf.ready();
