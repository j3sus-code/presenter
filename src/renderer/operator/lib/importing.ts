import { t, tn } from '@shared/i18n';
import { toast } from 'sonner';
import type { ImportSummary } from '@shared/contract';
import type { MediaAsset, MediaImportResult } from '@shared/model';
import { confirm } from '@/stores/dialogs';
import { act, api } from './api';
import { once } from './once';

const TOAST = 'media-import';

let running = 0;

export function startImportProgress(): void {
  api.on('media.importProgress', (p) => {
    if (!running) return;
    const text = { checking: t('Checking {file}', { file: p.file }), copying: t('Copying {file}', { file: p.file }), converting: t('Converting {file}', { file: p.file }) }[p.stage];
    toast.loading(text, { id: TOAST, description: p.total > 1 ? t('File {n} of {total}', { n: Math.min(p.done + 1, p.total), total: p.total }) : undefined });
  });
}

async function report(work: Promise<MediaImportResult | null>): Promise<MediaAsset[]> {
  running++;
  const result = await act(work);
  running--;
  toast.dismiss(TOAST);
  if (!result) return [];
  const { imported, failed } = result;
  if (imported.length) toast.success(tn(imported.length, '{n} file added to the media library.', '{n} files added to the media library.'));
  if (failed.length) {
    await confirm({ title: tn(failed.length, '{n} file could not be imported', '{n} files could not be imported'), body: failed.map((f) => `${f.file}: ${f.reason}`).join('\n\n'), confirm: t('Close'), cancel: '' });
  }
  return imported;
}
export const importMedia = async (): Promise<MediaAsset[]> => (await once('import', () => report(api.media.import()))) ?? [];
export const importDropped = (files: File[]): Promise<MediaAsset[]> => report(api.importDroppedFiles(files));

/** Reports the outcome of a document import. Returns null when cancelled or failed. */
export async function importDocs(work: () => Promise<ImportSummary | null>): Promise<ImportSummary | null> {
  const result = await once('import', () => act(work()));
  if (!result) return null;
  if (result.warnings.length) await confirm({ title: tn(result.imported, '{n} item imported, with notes', '{n} items imported, with notes'), body: result.warnings.join('\n'), confirm: t('Close'), cancel: '' });
  else toast.success(result.imported === 1 && result.names[0] ? t('Imported "{name}".', { name: result.names[0] }) : tn(result.imported, '{n} item imported.', '{n} items imported.'));
  return result;
}
export const exported = (work: Promise<{ path: string } | null>): Promise<unknown> => act(work, (r) => (r ? t('Saved to {path}', { path: r.path }) : null));
