import { t, tn } from '@shared/i18n';
import { useState } from 'react';
import type { BackupRecord } from '@shared/model';
import { Button } from '@/components/ui/button';
import { Dropdown } from '@/components/ui/menu';
import { LoadError, Loading } from '@/components/ui/misc';
import { Checkbox } from '@/components/ui/toggle';
import { act, api, attempt } from '@/lib/api';
import { bytes, dateTime } from '@/lib/format';
import { exported } from '@/lib/importing';
import { useQuery } from '@/lib/query';
import { confirm } from '@/stores/dialogs';
import { presentationDoc, serviceDoc } from '@/stores/documents';
import { useLive } from '@/stores/live';
import { useSharing } from '@/stores/sharing';
import { passGuard } from '@/stores/nav';
import { IconButtonTrigger } from '../presentations/PresentationsPage';

const warning = () => t('Everything in Chancel now is replaced by the backup. A backup of the current state is made first, so you can go back.');

const sharingOn = (): boolean => (useSharing.getState().status?.state ?? 'off') !== 'off';

/** Counts arrive under the names of the tables in the backup. */
function countOf(what: string, n: number): string {
  switch (what) {
    case 'songs': return tn(n, '{n} song', '{n} songs');
    case 'presentations': return tn(n, '{n} presentation', '{n} presentations');
    case 'services': return tn(n, '{n} service', '{n} services');
    case 'themes': return tn(n, '{n} theme', '{n} themes');
    case 'announcements': return tn(n, '{n} announcement', '{n} announcements');
    case 'media': return tn(n, '{n} media file', '{n} media files');
    default: return `${n} ${what}`;
  }
}

/** Saves everything first: with nothing pending, the window reload after a restore cannot write old data back. */
async function restore(title: string, run: () => Promise<unknown>): Promise<void> {
  if (useLive.getState().state?.live) { await confirm({ title: t('End the live session first'), body: t('A backup cannot be restored while something is on air.'), confirm: t('Close'), cancel: '' }); return; }
  if (!(await passGuard()) || !(await confirm({ title, body: [warning(), sharingOn() && t('Sharing is turned off by this, because syncing would undo the restore. You can join again afterwards.')].filter(Boolean).join('\n\n'), confirm: t('Restore backup'), danger: true }))) return;
  if (!(await presentationDoc.flush()) || !(await serviceDoc.flush())) return;
  // The window reloads after a restore; App shows the confirmation then.
  sessionStorage.setItem('restored', '1');
  if (!(await run())) sessionStorage.removeItem('restored');
}

export function BackupSettings() {
  const list = useQuery('all', ['backup'], () => api.backup.list());
  const [includeMedia, setIncludeMedia] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const work = async (label: string, run: () => Promise<unknown>) => { setBusy(label); await run(); setBusy(null); list.reload(); };
  const validate = async (b: BackupRecord) => {
    const check = await act(api.backup.validate(b.id));
    if (!check) return;
    const counts = Object.entries(check.counts).map(([k, n]) => countOf(k, n)).join(', ');
    await confirm({ title: check.valid ? t('This backup is good') : t('This backup has problems'), body: check.valid ? [counts ? t('It contains {counts}.', { counts }) : t('It contains no documents.'), check.includesMedia ? t('Media files are included.') : t('Media files are not included.')].join(' ') : check.problems.join('\n'), confirm: t('Close'), cancel: '' });
  };
  const remove = async (b: BackupRecord) => { if (await confirm({ title: t('Delete the backup from {date}?', { date: dateTime(b.createdAt) }), body: t('This cannot be undone. Copies you saved elsewhere are kept.'), confirm: t('Delete backup'), danger: true })) await work(t('Deleting'), () => attempt(api.backup.remove(b.id))); };
  return (
    <div className="max-w-3xl">
      <p className="mb-4 max-w-xl text-muted">{t('A backup holds every song, service, presentation, theme, announcement and setting. Save a copy to a USB stick or another computer now and then.')}</p>
      <div className="flex items-center gap-4 border-b border-line pb-5">
        <Button variant="primary" size="md" disabled={!!busy} onClick={() => void work(t('Creating the backup'), () => act(api.backup.create({ includeMedia }), t('Backup created.')))} data-testid="backup-create">{t('Back up now')}</Button>
        <Checkbox label={t('Include media files')} checked={includeMedia} onChange={setIncludeMedia} />
        <Button size="md" className="ml-auto" disabled={!!busy} onClick={() => void restore(t('Restore from a file?'), () => act(api.backup.restoreFromFile()))}>{t('Restore from a file…')}</Button>
      </div>
      {busy && <p role="status" className="pt-3 text-muted">{busy}…</p>}
      {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : !list.data.length ? <p className="py-6 text-muted">{t('No backups yet.')}</p> : (
        <table className="mt-4 w-full text-left">
          <thead className="text-xs text-muted"><tr><th className="py-1.5 font-normal">{t('Made')}</th><th className="font-normal">{t('Contents')}</th><th className="font-normal">{t('Size')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
          <tbody>{list.data.map((b) => (
            <tr key={b.id} className="border-t border-line" data-testid="backup-row"><td className="py-2 tabular-nums">{dateTime(b.createdAt)}{b.reason === 'before-restore' && <span className="block text-xs text-muted">{t('Made automatically before a restore')}</span>}</td><td>{b.includesMedia ? t('Documents and media') : t('Documents only')}{b.valid === false && <span className="block text-xs text-warn">{t('Damaged')}</span>}</td><td className="tabular-nums">{bytes(b.size)}</td>
              <td><div className="flex justify-end gap-1"><Button disabled={!!busy || b.valid === false} onClick={() => void restore(t('Restore the backup from {date}?', { date: dateTime(b.createdAt) }), () => attempt(api.backup.restore(b.id)))}>{t('Restore…')}</Button><Dropdown align="end" trigger={<IconButtonTrigger name={t('the backup from {date}', { date: dateTime(b.createdAt) })} />} entries={[{ label: t('Check it'), onSelect: () => void validate(b) }, { label: t('Save a copy…'), onSelect: () => void exported(api.backup.saveCopy(b.id)) }, null, { label: t('Delete…'), danger: true, onSelect: () => void remove(b) }]} /></div></td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
