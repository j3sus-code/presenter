/** The one PDF or PowerPoint import that may be running. It works beside everything else, so nothing here opens over the page. */
import { toast } from 'sonner';
import { create } from 'zustand';
import type { ImportSummary, OpenedDocument } from '@shared/contract';
import { t } from '@shared/i18n';
import { api, errorText } from '@/lib/api';
import { openDialog, useDialogs } from './dialogs';
import { isShowing, useLive } from './live';
import { activeGuard, useNav } from './nav';
import { openPresentation } from './workspace';

export interface ImportChoice { mode: 'pictures' | 'editable'; pages: string | null; steps: boolean }
export type ImportJob = { name: string } & (
  | { at: 'working'; ticket: string; done: number; total: number; stopping: boolean }
  | { at: 'done'; result: ImportSummary; /** Exact pictures would have been possible here. */ pictures: boolean }
  | { at: 'failed'; problem: string });
export const useImport = create<{ job: ImportJob | null }>(() => ({ job: null }));
const set = (job: ImportJob | null): void => useImport.setState({ job });
export const importing = (): boolean => useImport.getState().job?.at === 'working';

export function startDocumentProgress(): void {
  api.on('documents.progress', ({ ticket, done, total }) => {
    const { job } = useImport.getState();
    if (job?.at === 'working' && job.ticket === ticket) set({ ...job, done, total });
  });
}

export const openResult = (r: ImportSummary): void => { set(null); if (r.ids[0]) void openPresentation(r.ids[0]); };
export const showDetails = (job: Extract<ImportJob, { at: 'done' }>): void => { set(null); openDialog({ type: 'imported', result: job.result, pictures: job.pictures }); };

/** Opening it by itself is only welcome when nothing is on air and the operator has not begun something else. */
function mayOpen(page: string): boolean {
  return !isShowing(useLive.getState().state) && useNav.getState().page === page && !activeGuard() && !useDialogs.getState().stack.length;
}

export async function runImport(doc: OpenedDocument, choice: ImportChoice): Promise<void> {
  if (importing()) return;
  const { page } = useNav.getState();
  set({ at: 'working', name: doc.fileName, ticket: doc.ticket, done: 0, total: doc.pages ?? 0, stopping: false });
  try {
    const result = await api.documents.import({ ticket: doc.ticket, ...choice });
    const done = { at: 'done', name: result.names[0] ?? doc.fileName, result, pictures: choice.mode === 'editable' && !!doc.exactWith } as const;
    if (!mayOpen(page)) { set(done); return; }
    if (result.warnings.length || result.notes?.length) { showDetails(done); return; }
    toast.success(t('Imported "{name}".', { name: done.name }));
    openResult(result);
  } catch (e) {
    const { job } = useImport.getState();
    if (job?.at === 'working' && job.stopping) { set(null); toast.info(t('The import was cancelled. Nothing was added.')); } else set({ at: 'failed', name: doc.fileName, problem: errorText(e) });
  }
}

export function cancelImport(): void {
  const { job } = useImport.getState();
  if (job?.at !== 'working') return;
  set({ ...job, stopping: true });
  void api.documents.cancel(job.ticket).catch(() => undefined);
}
export const dismissImport = (): void => { if (!importing()) set(null); };
