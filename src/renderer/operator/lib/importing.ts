import { toast } from 'sonner';
import type { ImportSummary } from '@shared/contract';
import type { MediaAsset, MediaImportResult } from '@shared/model';
import { confirm } from '@/stores/dialogs';
import { act, api } from './api';
import { plural } from './format';
import { once } from './once';

const stages = { checking: 'Checking', copying: 'Copying', converting: 'Converting' };
const TOAST = 'media-import';

let running = 0;

export function startImportProgress(): void {
  api.on('media.importProgress', (p) => {
    if (!running) return;
    toast.loading(`${stages[p.stage]} ${p.file}`, { id: TOAST, description: p.total > 1 ? `File ${Math.min(p.done + 1, p.total)} of ${p.total}` : undefined });
  });
}

async function report(work: Promise<MediaImportResult | null>): Promise<MediaAsset[]> {
  running++;
  const result = await act(work);
  running--;
  toast.dismiss(TOAST);
  if (!result) return [];
  const { imported, failed } = result;
  if (imported.length) toast.success(`${plural(imported.length, 'file')} added to the media library.`);
  if (failed.length) {
    await confirm({ title: `${plural(failed.length, 'file')} could not be imported`, body: failed.map((f) => `${f.file}: ${f.reason}`).join('\n\n'), confirm: 'Close', cancel: '' });
  }
  return imported;
}
export const importMedia = async (): Promise<MediaAsset[]> => (await once('import', () => report(api.media.import()))) ?? [];
export const importDropped = (files: File[]): Promise<MediaAsset[]> => report(api.importDroppedFiles(files));

/** Reports the outcome of a document import. Returns null when cancelled or failed. */
export async function importDocs(work: () => Promise<ImportSummary | null>, one: string, many?: string): Promise<ImportSummary | null> {
  const result = await once('import', () => act(work()));
  if (!result) return null;
  if (result.warnings.length) await confirm({ title: `Imported ${plural(result.imported, one, many)}, with notes`, body: result.warnings.join('\n'), confirm: 'Close', cancel: '' });
  else toast.success(result.imported === 1 ? `Imported "${result.names[0]}".` : `Imported ${plural(result.imported, one, many)}.`);
  return result;
}
export const exported = (work: Promise<{ path: string } | null>): Promise<unknown> => act(work, (r) => (r ? `Saved to ${r.path}` : null));
