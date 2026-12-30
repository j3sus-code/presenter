import type { ImportSummary, OpenedDocument } from '@shared/contract';
import { t } from '@shared/i18n';
import { toast } from 'sonner';
import { openDialog } from '@/stores/dialogs';
import { openPresentation } from '@/stores/workspace';
import { act, api } from './api';
import { importDocs } from './importing';
import { once } from './once';

/** Picks a file. Chancel's own files come in at once; for PDF and PowerPoint the operator chooses how. */
export async function importDocument(): Promise<void> {
  // Counting the pages of a large file takes a moment. The window gets the focus back when the file dialog closes.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reading = () => { timer = setTimeout(() => toast.loading(t('Reading the file…'), { id: 'document' }), 400); };
  window.addEventListener('focus', reading, { once: true });
  const doc = await once('import', () => act(api.documents.open()));
  window.removeEventListener('focus', reading);
  clearTimeout(timer);
  toast.dismiss('document');
  if (!doc) return;
  if (doc.type !== 'chancel') { openDialog({ type: 'document', doc }); return; }
  const r = await importDocs(() => api.documents.import({ ticket: doc.ticket, mode: 'editable', pages: null, steps: false }));
  if (r?.ids[0]) await openPresentation(r.ids[0]);
}

export const openImported = async (r: ImportSummary): Promise<void> => { if (r.ids[0]) await openPresentation(r.ids[0]); };

/** Why exact pictures are not offered, or null when they are. */
export const whyNoPictures = (doc: OpenedDocument): string | null =>
  (doc.type === 'pptx' && !doc.exactWith ? t('This needs PowerPoint or LibreOffice on this computer. LibreOffice is free: libreoffice.org. Install it, then open the file here again.') : null);

/** "1-5, 8", or empty for all. */
export function pagesProblem(text: string, count: number | null): string | null {
  const clean = text.trim();
  if (!clean) return null;
  for (const part of clean.split(',')) {
    const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(part);
    const [from, to] = [Number(m?.[1]), Number(m?.[2] ?? m?.[1])];
    if (!m || from < 1 || to < from) return t('Write pages like 1-5, 8.');
    if (count && to > count) return t('The file has {n} pages.', { n: count });
  }
  return null;
}
