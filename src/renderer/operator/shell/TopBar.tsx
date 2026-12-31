import { t } from '@shared/i18n';
import { Check, ChevronRight } from 'lucide-react';
import { Menubar as M } from 'radix-ui';
import { useState } from 'react';
import { menuItem, menuSurface } from '@/components/ui/menu';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { commands, hintOf, type Command, type CommandId } from '@/lib/commands';
import { shownName, titles } from '@/lib/format';
import { NetworkSign } from '@/shell/NetworkSign';
import { useQuery } from '@/lib/query';
import { useData } from '@/stores/data';
import { go } from '@/stores/nav';
import { openPresentation } from '@/stores/workspace';
import { Mark } from './Mark';

type Entry = CommandId | null | 'recent' | { label: string; items: CommandId[] };
/** The first word names the menu in tests and never changes. */
const menus = (): [string, string, Entry[]][] => [
  ['file', t('File'), ['newPresentation', 'newService', 'newSong', null, 'open', 'recent', 'save', null,
    { label: t('Import'), items: ['importPresentation', 'importSongs', 'importService', 'importTheme', 'bibleImport', 'mediaImport'] },
    { label: t('Export'), items: ['exportPresentation', 'exportService', 'exportSong', 'exportTheme'] }, null, 'backupNow', null, 'quit']],
  ['edit', t('Edit'), ['undo', 'redo', null, 'cut', 'copy', 'paste', 'duplicate', 'remove', null, 'selectAll', null, { label: t('Arrange'), items: ['bringFront', 'bringForward', 'sendBackward', 'sendBack'] }]],
  ['view', t('View'), ['viewGrid', 'viewEdit', null, 'thumbsBigger', 'thumbsSmaller', null, 'inspector', 'sidebar', null, 'zoomIn', 'zoomOut', 'zoomReset', null, { label: t('Language'), items: ['english', 'mongolian'] }]],
  ['insert', t('Insert'), ['newSlide', null, 'insertText', 'insertImage', 'insertVideo', { label: t('Shape'), items: ['insertRect', 'insertEllipse', 'insertLine'] }, 'insertLogo']],
  ['presentation', t('Presentation'), ['goLive', 'next', 'previous', null, 'black', 'clear', 'logo', 'restore', null, 'updateLive', 'showLive', 'backToService', 'endLive', null, 'themeSelected', 'themeAll']],
  ['media', t('Media'), ['mediaLibrary', 'mediaImport', null, 'slideBackground', null, 'playPause', 'mute', null, 'musicChoose', 'musicToggle', 'musicNext', 'musicFade']],
  ['bible', t('Bible'), ['biblePassage', 'bibleSearch', 'bibleHistory', null, 'bibleImport']],
  ['tools', t('Tools'), ['message', 'messageClear', 'countdown', 'sermonTimer', null, 'outputToggle', 'identify', 'displays', null, 'networkSettings', 'sharingSettings', 'syncNow', null, 'backupNow', 'backups', null, 'shortcutSettings', 'settings']],
  ['window', t('Window'), ['minimize', 'fullscreen', null, 'outputToggle', 'outputFullscreen']],
  ['help', t('Help'), ['guide', 'shortcuts', null, 'about']],
];

function Item({ id }: { id: CommandId }) {
  const c: Command = commands[id];
  const checked = c.checked?.();
  return (
    <M.Item className={menuItem} disabled={c.enabled?.() === false} data-testid={`menu-${id}`} {...(checked === undefined ? {} : { role: 'menuitemcheckbox', 'aria-checked': checked })}
      // Wait for the menu to close, so a dialog opened by the command gets the focus.
      onSelect={() => setTimeout(c.run)}>
      {checked && <Check size={14} className="absolute left-2" aria-hidden />}
      <span className="max-w-72 truncate">{c.label()}</span><span className="ml-auto pl-4 text-xs text-muted">{hintOf(id)}</span>
    </M.Item>
  );
}
const Sub = ({ label, children, disabled }: { label: string; children: React.ReactNode; disabled?: boolean }) => (
  <M.Sub>
    <M.SubTrigger disabled={disabled} className={menuItem}>{label}<ChevronRight size={14} className="ml-auto text-muted" aria-hidden /></M.SubTrigger>
    <M.Portal><M.SubContent className={menuSurface} sideOffset={4}>{children}</M.SubContent></M.Portal>
  </M.Sub>
);

function Recents() {
  const { data = [] } = useQuery('recents', ['presentations', 'songs', 'services'], () => api.app.recents());
  return (
    <Sub label={t('Open recent')} disabled={!data.length}>
      {data.slice(0, 10).map((r) => <M.Item key={r.type + r.id} className={menuItem} onSelect={() => setTimeout(() => void openRecent(r))}><span className="max-w-72 truncate">{shownName(r.name)}</span><span className="ml-auto text-xs text-muted">{titles.document[r.type]}</span></M.Item>)}
    </Sub>
  );
}
export const openRecent = (r: { type: 'presentation' | 'song' | 'service'; id: string }): Promise<boolean> => (r.type === 'presentation' ? openPresentation(r.id) : go(r.type === 'song' ? 'songs' : 'services', r.id));

export function TopBar() {
  const [open, setOpen] = useState('');
  const mac = useData((s) => s.info?.platform === 'darwin');
  return (
    <header className="drag flex h-10 shrink-0 items-center border-b border-line bg-panel" style={{ paddingLeft: mac ? 80 : 12, paddingRight: 'calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 8px)' }}>
      <Mark /><span className="sr-only">Graceland</span>
      <M.Root value={open} onValueChange={setOpen} aria-label={t('Main menu')} className="no-drag ml-2 flex">
        {menus().map(([id, name, items]) => (
          <M.Menu key={id} value={id}>
            <M.Trigger data-testid={`menubar-${id}`} className="h-7 rounded-sm px-2 text-muted outline-none hover:text-ink data-[highlighted]:bg-hover data-[highlighted]:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink">{name}</M.Trigger>
            <M.Portal>
              <M.Content align="start" sideOffset={6} collisionPadding={8} className={cn(menuSurface, 'min-w-60')}>
                {items.map((e, i) => (e === null ? <M.Separator key={i} className="mx-1 my-1 h-px bg-line" /> : e === 'recent' ? <Recents key={i} />
                  : typeof e === 'string' ? <Item key={e} id={e} /> : <Sub key={e.label} label={e.label}>{e.items.map((id) => <Item key={id} id={id} />)}</Sub>))}
              </M.Content>
            </M.Portal>
          </M.Menu>
        ))}
      </M.Root>
      <NetworkSign onOpen={() => void go('settings', 'network')} />
    </header>
  );
}
