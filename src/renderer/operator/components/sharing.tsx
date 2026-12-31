/** Status of the shared library where the operator works: the foot of the sidebar, and the one question it may ask. */
import { CircleAlert, FolderSync, RefreshCw } from 'lucide-react';
import { t, tn } from '@shared/i18n';
import type { SharedArea, SharingStatus } from '@shared/sharing';
import { AlertFrame, Tip } from '@/components/ui/overlay';
import { cn } from '@/lib/cn';
import { ago, listOf } from '@/lib/format';
import { useDialogs } from '@/stores/dialogs';
import { isShowing, useLive } from '@/stores/live';
import { go } from '@/stores/nav';
import { sharing, useSharing } from '@/stores/sharing';
import { Button } from './ui/button';

export function countOfArea(area: SharedArea, n: number): string {
  switch (area) {
    case 'songs': return tn(n, '{n} song', '{n} songs');
    case 'presentations': return tn(n, '{n} presentation', '{n} presentations');
    case 'services': return tn(n, '{n} service', '{n} services');
    case 'announcements': return tn(n, '{n} announcement', '{n} announcements');
    case 'themes': return tn(n, '{n} theme', '{n} themes');
    case 'media': return tn(n, '{n} media file', '{n} media files');
  }
}
export const countsOf = (counts: Partial<Record<SharedArea, number>>): string => listOf((Object.entries(counts) as [SharedArea, number][]).filter(([, n]) => n > 0).map(([a, n]) => countOfArea(a, n)));

/** One short sentence, and whether somebody should look. */
export function sharingWords(s: SharingStatus): { text: string; warn: boolean } {
  if (s.state === 'asking') return { text: t('Waiting for your answer'), warn: true };
  if (s.state === 'unreachable') return { text: t('Folder not reachable'), warn: true };
  if (s.conflicts.length) return { text: tn(s.conflicts.length, '{n} item was kept twice', '{n} items were kept twice'), warn: true };
  if (s.state === 'paused') return { text: t('Paused while on air'), warn: false };
  if (s.state === 'syncing') return { text: s.progress ? t('Syncing, {done} of {total}', { done: s.progress.done, total: s.progress.total }) : t('Syncing'), warn: false };
  if (s.waiting) return { text: tn(s.waiting, '{n} change waiting', '{n} changes waiting'), warn: false };
  return { text: s.lastSync ? t('Up to date, {ago}', { ago: ago(s.lastSync) }) : t('Not synced yet'), warn: false };
}

export function SharingFoot({ collapsed }: { collapsed: boolean }) {
  const s = useSharing((x) => x.status);
  if (!s || s.state === 'off') return null;
  const { text, warn } = sharingWords(s);
  const Icon = warn ? CircleAlert : s.state === 'syncing' ? RefreshCw : FolderSync;
  const label = `${t('Shared library')}: ${text}`;
  const button = (
    <button type="button" onClick={() => void go('settings', 'sharing')} aria-label={label} data-testid="sharing-foot" data-state={s.state} className={cn('flex min-h-9 w-full items-center gap-3 rounded-sm px-2.5 py-1 text-left text-xs text-muted hover:bg-hover hover:text-ink', collapsed && 'justify-center px-0')}>
      <Icon size={15} strokeWidth={1.8} className={cn('shrink-0', warn && 'text-warn')} aria-hidden />{!collapsed && <span className="min-w-0"><span className="block truncate">{t('Shared library')}</span><span className={cn('line-clamp-2', warn && 'text-warn')}>{text}</span></span>}
    </button>
  );
  return <div className="mt-auto border-t border-line pt-2">{collapsed ? <Tip label={label} side="right">{button}</Tip> : button}</div>;
}

export function DeletionList({ deletions }: { deletions: SharingStatus['deletions'] }) {
  return (
    <ul className="my-2 flex flex-col gap-1.5" data-testid="sharing-deletions">
      {deletions.map((d) => <li key={d.area}><span className="font-medium text-ink">{countOfArea(d.area, d.count)}</span>{d.names.length > 0 && <span className="block text-muted">{d.names.slice(0, 6).join(', ')}{d.count > Math.min(6, d.names.length) && `, ${t('and {n} more', { n: d.count - Math.min(6, d.names.length) })}`}</span>}</li>)}
    </ul>
  );
}

/** Asked once by itself, but never while anything is being shown and never over another question. */
export function DeletionQuestion() {
  const s = useSharing((x) => x.status);
  const later = useSharing((x) => x.later);
  const showing = useLive((x) => isShowing(x.state));
  const busy = useDialogs((x) => x.stack.length > 0);
  if (s?.state !== 'asking' || later || showing || busy || !s.deletions.length) return null;
  const putAside = () => useSharing.setState({ later: true });
  return (
    <AlertFrame open onCancel={putAside} title={t('Delete these here as well?')} body={<><p>{t('They were deleted from the shared library on another computer. That is unusually many, so Graceland asks first.')}</p><DeletionList deletions={s.deletions} /><p>{t('"Keep them" puts them back for everyone. If you delete, a backup is made first.')}</p></>}>
      <Button size="md" variant="ghost" onClick={putAside} data-testid="sharing-later">{t('Decide later')}</Button>
      <Button size="md" variant="danger" onClick={() => void sharing.answer('delete')} data-testid="sharing-delete">{t('Delete here too')}</Button>
      <Button size="md" variant="primary" autoFocus onClick={() => void sharing.answer('keep')} data-testid="sharing-keep">{t('Keep them')}</Button>
    </AlertFrame>
  );
}
