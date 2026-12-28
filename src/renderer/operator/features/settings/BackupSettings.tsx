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
import { passGuard } from '@/stores/nav';
import { IconButtonTrigger } from '../presentations/PresentationsPage';

const warning = 'Everything in Chancel now is replaced by the backup. A backup of the current state is made first, so you can go back.';

/** Saves everything first: with nothing pending, the window reload after a restore cannot write old data back. */
async function restore(title: string, run: () => Promise<unknown>): Promise<void> {
  if (useLive.getState().state?.live) { await confirm({ title: 'End the live session first', body: 'A backup cannot be restored while something is on air.', confirm: 'Close', cancel: '' }); return; }
  if (!(await passGuard()) || !(await confirm({ title, body: warning, confirm: 'Restore', danger: true }))) return;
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
    const counts = Object.entries(check.counts).map(([k, n]) => `${n} ${k}`).join(', ');
    await confirm({ title: check.valid ? 'This backup is good' : 'This backup has problems', body: check.valid ? `It contains ${counts || 'no documents'}.${check.includesMedia ? ' Media files are included.' : ' Media files are not included.'}` : check.problems.join('\n'), confirm: 'Close', cancel: '' });
  };
  const remove = async (b: BackupRecord) => { if (await confirm({ title: `Delete the backup from ${dateTime(b.createdAt)}?`, body: 'This cannot be undone. Copies you saved elsewhere are kept.', confirm: 'Delete backup', danger: true })) await work('Deleting', () => attempt(api.backup.remove(b.id))); };
  return (
    <div className="max-w-3xl">
      <p className="mb-4 max-w-xl text-muted">A backup holds every song, service, presentation, theme, announcement and setting. Save a copy to a USB stick or another computer now and then.</p>
      <div className="flex items-center gap-4 border-b border-line pb-5">
        <Button variant="primary" size="md" disabled={!!busy} onClick={() => void work('Creating the backup', () => act(api.backup.create({ includeMedia }), 'Backup created.'))} data-testid="backup-create">Back up now</Button>
        <Checkbox label="Include media files" checked={includeMedia} onChange={setIncludeMedia} />
        <Button size="md" className="ml-auto" disabled={!!busy} onClick={() => void restore('Restore from a file?', () => act(api.backup.restoreFromFile()))}>Restore from a file…</Button>
      </div>
      {busy && <p role="status" className="pt-3 text-muted">{busy}…</p>}
      {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : !list.data.length ? <p className="py-6 text-muted">No backups yet.</p> : (
        <table className="mt-4 w-full text-left">
          <thead className="text-xs text-muted"><tr><th className="py-1.5 font-normal">Made</th><th className="font-normal">Contents</th><th className="font-normal">Size</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{list.data.map((b) => (
            <tr key={b.id} className="border-t border-line" data-testid="backup-row"><td className="py-2 tabular-nums">{dateTime(b.createdAt)}{b.reason === 'before-restore' && <span className="block text-xs text-muted">Made automatically before a restore</span>}</td><td>{b.includesMedia ? 'Documents and media' : 'Documents only'}{b.valid === false && <span className="block text-xs text-warn">Damaged</span>}</td><td className="tabular-nums">{bytes(b.size)}</td>
              <td><div className="flex justify-end gap-1"><Button disabled={!!busy || b.valid === false} onClick={() => void restore(`Restore the backup from ${dateTime(b.createdAt)}?`, () => attempt(api.backup.restore(b.id)))}>Restore…</Button><Dropdown align="end" trigger={<IconButtonTrigger name={`the backup from ${dateTime(b.createdAt)}`} />} entries={[{ label: 'Check it', onSelect: () => void validate(b) }, { label: 'Save a copy…', onSelect: () => void exported(api.backup.saveCopy(b.id)) }, null, { label: 'Delete…', danger: true, onSelect: () => void remove(b) }]} /></div></td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
