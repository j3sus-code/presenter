import { FolderOpen, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { t } from '@shared/i18n';
import type { SharedArea, SharingConflict, SharingOffer, SharingStatus } from '@shared/sharing';
import { countsOf, DeletionList, sharingWords } from '@/components/sharing';
import { Button } from '@/components/ui/button';
import { CommitInput } from '@/components/ui/input';
import { Loading, Warning } from '@/components/ui/misc';
import { act, api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ago, dateTime } from '@/lib/format';
import { once } from '@/lib/once';
import { confirm } from '@/stores/dialogs';
import { isShowing, useLive } from '@/stores/live';
import { go } from '@/stores/nav';
import { sharing, useSharing } from '@/stores/sharing';
import { openPresentation } from '@/stores/workspace';
import { Block } from './Block';

/** Opens one of the two versions. Media has no page of its own per file. */
async function openItem(area: SharedArea, name: string): Promise<void> {
  const same = <T extends { id: string }>(all: T[] | undefined, nameOf: (x: T) => string) => all?.find((x) => nameOf(x) === name)?.id;
  if (area === 'songs') { const id = same(await act(api.songs.names({ query: name })), (x) => x.title); if (id) await go('songs', id); }
  else if (area === 'presentations') { const id = same(await act(api.presentations.list({})), (x) => x.name); if (id) await openPresentation(id); }
  else if (area === 'services') { const id = same(await act(api.services.list()), (x) => x.name); if (id) await go('services', id); }
  else if (area === 'announcements') { const id = same(await act(api.announcements.list()), (x) => x.title); if (id) await go('announcements', id); }
  else if (area === 'themes') { const id = same(await act(api.themes.list()), (x) => x.name); if (id) await go('templates', id); }
  else await go('media');
}

function Conflicts({ conflicts }: { conflicts: SharingConflict[] }) {
  return (
    <Block title={t('Both versions were kept')} hint={t('These were changed on two computers at the same time. Open both, keep the better one and delete the other.')}>
      <ul className="border-t border-line">{conflicts.map((c) => (
        <li key={c.id} className="flex items-center gap-3 border-b border-line py-2" data-testid="sharing-conflict">
          <span className="min-w-0 flex-1">
            <button type="button" className="block max-w-full truncate font-medium underline underline-offset-2" onClick={() => void openItem(c.area, c.name)} data-testid="conflict-theirs">{c.name}</button>
            <button type="button" className="block max-w-full truncate underline underline-offset-2" onClick={() => void openItem(c.area, c.copyName)} data-testid="conflict-mine">{c.copyName}</button>
            <span className="text-xs text-muted">{ago(c.at)}</span>
          </span>
          <Button onClick={() => void sharing.dismiss(c.id)} aria-label={t('Dismiss: {name}', { name: c.name })} data-testid="conflict-dismiss">{t('Dismiss')}</Button>
        </li>
      ))}</ul>
    </Block>
  );
}

function Start({ notices }: { notices: string[] }) {
  const [offer, setOffer] = useState<SharingOffer | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useLive((s) => isShowing(s.state));
  const choose = () => once('sharing-choose', async () => { const o = await sharing.choose(); if (o) setOffer(o); });
  const join = () => once('sharing-join', async () => { setBusy(true); await sharing.join(); setBusy(false); });
  const row = (label: string, text: string) => <div className="flex gap-4 border-b border-line py-2 last:border-b-0"><dt className="w-40 shrink-0 text-muted">{label}</dt><dd className="min-w-0 flex-1 break-words">{text}</dd></div>;
  return (
    <div className="max-w-2xl">
      {notices.length > 0 && <Warning className="mb-4">{notices.map((p) => <p key={p}>{p}</p>)}</Warning>}
      <p className="text-muted">{t('Several computers can use the same songs, presentations, services, announcements, themes and media.')} {t('You need a folder they can all reach: a network folder, Google Drive, OneDrive, Dropbox or a USB stick.')} {t('Each computer keeps its own complete library, so everything also works without the folder.')}</p>
      <div className="mt-4 flex gap-2"><Button size="md" variant={offer ? 'default' : 'primary'} disabled={busy} onClick={() => void choose()} data-testid="sharing-choose"><FolderOpen size={15} aria-hidden />{offer ? t('Choose another folder…') : t('Choose the folder…')}</Button></div>
      {offer && (
        <section className="mt-6" aria-label={t('What was found')} data-testid="sharing-offer">
          <h3 className="text-md font-semibold">{offer.existing ? t('A shared library was found') : t('Start a new shared library here')}</h3>
          <dl className="mt-2">{row(t('Folder'), offer.folder)}{offer.existing && row(t('In the folder'), countsOf(offer.there) || t('Nothing yet'))}{row(t('On this computer'), countsOf(offer.here) || t('Nothing yet'))}{offer.computers.length > 0 && row(t('Computers'), offer.computers.join(', '))}</dl>
          <p className="mt-2 text-muted">{offer.existing ? t('Both are put together. Nothing is deleted, and a backup of this computer is made first.') : t('What is on this computer is copied there. A backup is made first.')}</p>
          {live && <p className="mt-2 text-warn">{t('Finish what is on air first.')}</p>}
          <Button size="md" variant="primary" className="mt-3" disabled={busy || live} onClick={() => void join()} data-testid="sharing-join">{busy ? t('Connecting…') : offer.existing ? t('Join') : t('Start sharing')}</Button>
        </section>
      )}
    </div>
  );
}

function Running({ s }: { s: SharingStatus }) {
  const { text, warn } = sharingWords(s);
  const leave = async () => { if (await confirm({ title: t('Stop sharing on this computer?'), body: t('Everything stays on this computer, and nothing is removed from the folder. The other computers go on sharing.'), confirm: t('Stop sharing'), danger: true })) await sharing.leave(); };
  const explain = { idle: null, syncing: null, off: null, paused: t('Changes from other computers wait until nothing is on air, so a running service never changes.'), unreachable: t('Check the network, the drive or the USB stick. You can go on working; everything is caught up later.'), asking: null }[s.state];
  return (
    <>
      {s.state === 'asking' && (
        <Warning className="mb-4 max-w-4xl items-start py-3">
          <p className="font-medium">{t('Delete these here as well?')}</p><DeletionList deletions={s.deletions} />
          <div className="mt-2 flex gap-2"><Button variant="primary" onClick={() => void sharing.answer('keep')}>{t('Keep them')}</Button><Button variant="danger" onClick={() => void sharing.answer('delete')}>{t('Delete here too')}</Button></div>
        </Warning>
      )}
      <Block title={t('Status')}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1"><p role="status" className={cn('leading-7', warn && 'text-warn')} data-testid="sharing-status">{text}</p>{explain && <p className="text-xs text-muted">{explain}</p>}{s.lastSync && <p className="text-xs text-muted">{t('Last synced: {date}', { date: dateTime(s.lastSync) })}</p>}</div>
          <Button disabled={s.state === 'syncing' || s.state === 'paused' || s.state === 'asking'} onClick={() => void sharing.syncNow()} data-testid="sharing-sync"><RefreshCw size={14} aria-hidden />{t('Sync now')}</Button>
        </div>
        {s.progress && s.progress.total > 0 && <progress aria-label={t('Syncing')} className="progress mt-2 w-full" value={s.progress.done} max={s.progress.total} />}
      </Block>
      {s.conflicts.length > 0 && <Conflicts conflicts={s.conflicts} />}
      {s.problems.length > 0 && <Block title={t('Problems')} hint={t('These files in the folder were left alone.')}><ul className="flex flex-col gap-1" data-testid="sharing-problems">{s.problems.map((p) => <li key={p} className="break-words">{p}</li>)}</ul></Block>}
      <Block title={t('Name of this computer')} hint={t('The other computers see it, for example "Church hall".')}><CommitInput required aria-label={t('Name of this computer')} value={s.computerName} maxLength={60} onCommit={(name) => void sharing.rename(name)} data-testid="sharing-name" /></Block>
      <Block title={t('Computers')}><ul>{s.computers.map((c) => <li key={c.name + c.lastSeen} className="flex items-baseline gap-3 border-b border-line py-1.5 last:border-b-0" data-testid="sharing-computer"><span className="min-w-0 flex-1 truncate">{c.name}</span><span className="text-xs text-muted">{c.thisOne ? t('This computer') : ago(c.lastSeen)}</span></li>)}</ul></Block>
      <Block title={t('Folder')}><p className="select-text break-words">{s.folder}</p><p className="mt-1 text-xs text-muted">{t('Not shared: settings, displays, Bible translations, favourites and backups.')}</p><Button className="mt-3" variant="danger" onClick={() => void leave()} data-testid="sharing-leave">{t('Stop sharing…')}</Button></Block>
    </>
  );
}

export function SharingSettings() {
  const s = useSharing((x) => x.status);
  if (!s) return <Loading />;
  return s.state === 'off' ? <Start notices={s.problems} /> : <Running s={s} />;
}
