import { X } from 'lucide-react';
import { t, tn } from '@shared/i18n';
import { Button, IconButton, keepFocus } from '@/components/ui/button';
import { importDocument } from '@/lib/documents';
import { cancelImport, dismissImport, openResult, showDetails, useImport } from '@/stores/importing';

/** Where a running import tells how far it is. Beside the page, never over it: the clicker and the live bar go on. */
export function ImportCard({ raised }: { raised: boolean }) {
  const job = useImport((s) => s.job);
  if (!job) return null;
  const known = job.at === 'working' && job.total > 0 && job.done > 0;
  const lost = job.at === 'done' ? job.result.warnings.length : 0;
  return (
    <section aria-label={t('Import')} data-testid="import-card" data-state={job.at} className="fixed left-16 z-40 w-[340px] rounded-md border border-line bg-raised px-3.5 py-3" style={{ bottom: raised ? 184 : 136 }}>
      <div className="flex items-start gap-2"><p className="min-w-0 flex-1 truncate font-medium" title={job.name}>{job.name}</p>{job.at !== 'working' && <IconButton icon={X} iconSize={14} label={t('Close')} className="-mr-1.5 -mt-1" onClick={dismissImport} />}</div>
      {job.at === 'working' && (
        <>
          <p role="status" className="mb-2 mt-0.5 text-muted" data-testid="import-status">{job.stopping ? t('Stopping…') : known ? t('Page {n} of {total}', { n: job.done, total: job.total }) : t('Preparing the file. This can take a minute.')}</p>
          <div className="flex items-center gap-3"><progress aria-label={t('Import progress')} className="progress min-w-0 flex-1" {...(known ? { value: job.done, max: job.total } : {})} /><Button disabled={job.stopping} onClick={cancelImport} {...keepFocus} data-testid="import-cancel">{t('Cancel import')}</Button></div>
        </>
      )}
      {job.at === 'done' && (
        <>
          <p role="status" className="mt-0.5 text-muted">{lost ? tn(lost, 'Imported. {n} thing did not come across.', 'Imported. {n} things did not come across.') : t('Imported.')}</p>
          <div className="mt-2 flex gap-2"><Button onClick={() => openResult(job.result)} {...keepFocus} data-testid="import-open">{t('Open the presentation')}</Button>{(lost > 0 || !!job.result.notes?.length) && <Button variant="ghost" onClick={() => showDetails(job)} {...keepFocus} data-testid="import-details">{t('Details')}</Button>}</div>
        </>
      )}
      {job.at === 'failed' && <><p role="alert" className="mt-0.5 text-warn" data-testid="import-problem">{job.problem}</p><Button className="mt-2" onClick={() => { dismissImport(); void importDocument(); }} data-testid="import-again">{t('Open the file again…')}</Button></>}
    </section>
  );
}
