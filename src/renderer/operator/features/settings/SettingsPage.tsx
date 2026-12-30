import { t } from '@shared/i18n';
import type { ComponentType, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { themeOptions } from '@/lib/themes';
import { useQuery } from '@/lib/query';
import { api, act } from '@/lib/api';
import { commands } from '@/lib/commands';
import { DisplayControls } from '@/shell/OutputPopover';
import { Mark } from '@/shell/Mark';
import { MediaThumb } from '@/components/slides';
import { Button } from '@/components/ui/button';
import { CommitInput, Field, NumberInput, Select } from '@/components/ui/input';
import { LoadError, Loading } from '@/components/ui/misc';
import { Segmented, Switch } from '@/components/ui/toggle';
import { updateSettings, useData } from '@/stores/data';
import { pickMedia } from '@/stores/dialogs';
import { go, useNav } from '@/stores/nav';
import { BibleOptionsEditor } from '../bible/BibleOptionsEditor';
import { LyricOptionsEditor } from '../songs/SongPreview';
import { BackupSettings } from './BackupSettings';
import { ShortcutSettings } from './ShortcutSettings';

export const Block = ({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) => (
  <section className="grid max-w-4xl grid-cols-[minmax(0,260px)_minmax(0,1fr)] gap-x-10 border-b border-line py-4 first:pt-0 last:border-b-0"><div><h3 className="font-semibold leading-7">{title}</h3>{hint && <p className="text-xs text-muted">{hint}</p>}{action}</div><div className="max-w-lg">{children}</div></section>
);

function MediaSetting({ id, onChange, title, types, none }: { id: string | null; onChange: (id: string | null) => void; title: string; types: ('image' | 'video')[]; none: string }) {
  const asset = useData((s) => s.media.find((m) => m.id === id));
  return (
    <div className="flex items-center gap-3">
      {id ? <MediaThumb asset={asset} className="h-14 w-24 shrink-0 rounded-sm border border-line" /> : <span className="h-14 w-24 shrink-0 rounded-sm border border-dashed border-line" />}
      <span className="min-w-0 flex-1 truncate text-muted">{id ? (asset?.name ?? t('File is missing')) : none}</span>
      <Button onClick={() => void pickMedia({ title, types }).then((m) => m && onChange(m.id))}>{t('Choose…')}</Button>
      {id && <Button variant="ghost" onClick={() => onChange(null)}>{t('Remove')}</Button>}
    </div>
  );
}

function General() {
  const s = useData((d) => d.settings);
  const themes = useData((d) => d.themes);
  const theme = (kind: keyof typeof s.defaultThemes, label: string) => <Field label={label}>{(id) => <Select id={id} value={s.defaultThemes[kind]} onChange={(v) => void updateSettings({ defaultThemes: { ...s.defaultThemes, [kind]: v } })} options={themeOptions(themes)} />}</Field>;
  return (
    <>
      <Block title={t('Language')} hint={t('Menus and messages. Your songs, Bibles and slides stay as they are.')}><Segmented label={t('Language')} value={s.language} onChange={(language) => void updateSettings({ language })} options={[{ value: 'en', label: 'English', testId: 'language-en' }, { value: 'mn', label: 'Монгол', testId: 'language-mn' }]} /></Block>
      <Block title={t('Church name')}><CommitInput aria-label={t('Church name')} value={s.churchName} maxLength={200} onCommit={(churchName) => void updateSettings({ churchName })} data-testid="setting-church" /></Block>
      <Block title={t('Logo')} hint={t('Shown by the Logo button in the live bar, and by Insert > Church logo.')}><MediaSetting id={s.logoMediaId} onChange={(logoMediaId) => void updateSettings({ logoMediaId })} title={t('Choose the church logo')} types={['image']} none={t('No logo')} /></Block>
      <Block title={t('Default background')} hint={t('Used for new slides you add, instead of the theme\'s own background.')}><MediaSetting id={s.defaultBackgroundMediaId} onChange={(defaultBackgroundMediaId) => void updateSettings({ defaultBackgroundMediaId })} title={t('Choose a default background')} types={['image', 'video']} none={t('Theme background')} /></Block>
      <Block title={t('Default themes')}><div className="grid grid-cols-2 gap-3">{theme('song', t('Songs'))}{theme('bible', t('Bible passages'))}{theme('general', t('Presentations'))}{theme('announcement', t('Announcements'))}</div></Block>
    </>
  );
}
const Output = () => <Block title={t('Screen to use')} hint={t('Chancel remembers this screen by name and size, and returns to it when it is reconnected.')}><DisplayControls /></Block>;
function LiveSettings() {
  const s = useData((d) => d.settings);
  const music = (p: Partial<typeof s.music>) => void updateSettings({ music: { ...s.music, ...p } });
  return (
    <>
      <Block title={t('Clicking slides')}><Switch label={t('One click sends a slide while live')} hint={t('When off, a click only selects. Double-click, Enter or Send slide shows it.')} checked={s.clickToLive} onChange={(clickToLive) => void updateSettings({ clickToLive })} testId="setting-click-live" /></Block>
      <Block title={t('Double-press guard')} hint={t('Ignores a second Next or Previous that comes too soon, for example from a bouncing clicker.')}><Field label={t('Ignore presses closer than (milliseconds)')} className="w-64">{(id) => <NumberInput id={id} value={s.doubleTriggerGuardMs} min={0} max={1000} step={50} onChange={(doubleTriggerGuardMs) => void updateSettings({ doubleTriggerGuardMs })} />}</Field></Block>
      <Block title={t('Background music')} hint={t('Music that goes on playing while the slides change.')}>
        <div className="flex flex-col gap-3">
          <Switch label={t('Lower the music while a clip with sound plays')} checked={s.music.duck} onChange={(duck) => music({ duck })} testId="setting-duck" />
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Fade out over (seconds)')}>{(id) => <NumberInput id={id} value={s.music.fadeSec} min={0} max={20} onChange={(fadeSec) => music({ fadeSec })} data-testid="setting-fade" />}</Field>
            <Field label={t('Repeat')}>{(id) => <Select id={id} value={s.music.repeat} onChange={(repeat) => music({ repeat })} options={[['off', t('Play once')], ['all', t('Repeat all')], ['one', t('Repeat one')]]} data-testid="setting-repeat" />}</Field>
          </div>
        </div>
      </Block>
    </>
  );
}
function Defaults() {
  const s = useData((d) => d.settings);
  const { data = [] } = useQuery('all', ['bible'], () => api.bible.translations());
  return (
    <>
      <Block title={t('Song slides')} hint={t('Used in services and as the starting point when you present a song.')}><LyricOptionsEditor options={s.lyrics} onChange={(p) => void updateSettings({ lyrics: { ...s.lyrics, ...p } })} /></Block>
      <Block title={t('Bible slides')}><Field label={t('Translation')} className="mb-3">{(id) => <Select id={id} value={s.bible.translationId ?? data[0]?.id ?? ''} onChange={(translationId) => void updateSettings({ bible: { ...s.bible, translationId } })} options={data.map((th) => [th.id, th.name] as const)} />}</Field><BibleOptionsEditor translations={data} firstId={s.bible.translationId ?? data[0]?.id} options={s.bible} onChange={(p) => void updateSettings({ bible: { ...s.bible, ...p } })} /></Block>
    </>
  );
}
function About() {
  const { data, error, reload } = useQuery('info', [], () => api.app.info());
  const bibles = useQuery('all', ['bible'], () => api.bible.translations());
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const row = (k: string, v: ReactNode) => <div className="flex gap-4 border-b border-line py-2 last:border-b-0"><dt className="w-36 shrink-0 text-muted">{k}</dt><dd className="min-w-0 flex-1 select-text break-words">{v}</dd></div>;
  return (
    <>
      <div className="mb-5 flex items-center gap-4"><Mark size={44} /><div><p className="text-xl font-semibold">Chancel</p><p className="text-muted">{t('Version {version}', { version: data.version })}</p></div></div>
      <dl className="max-w-2xl">{row(t('Data folder'), data.dataDir)}{row(t('Media conversion'), data.ffmpegAvailable ? t('Available. Files that cannot play directly are converted on import.') : t('Not available. MP4, WebM, common pictures and audio still import; other formats cannot be converted.'))}{row(t('Internet'), t('Not needed. Everything is stored on this computer.'))}</dl>
      <h3 className="mb-1 mt-6 text-md font-semibold">{t('Bible translations')}</h3>
      <dl className="max-w-2xl">{(bibles.data ?? []).map((th) => <div key={th.id} className="border-b border-line py-2 last:border-b-0"><dt>{th.name} ({th.code})</dt><dd className="text-muted">{th.copyright || t('No copyright statement was included with this translation.')}</dd></div>)}</dl>
      <div className="mt-5 flex gap-2"><Button onClick={() => void act(api.app.openUserGuide())}>{t('User guide')}</Button><Button onClick={commands.shortcuts.run}>{t('Keyboard shortcuts')}</Button></div>
    </>
  );
}

const sections = (): Record<string, [string, ComponentType]> => ({
  general: [t('General'), General], output: [t('Audience display'), Output], live: [t('Live behaviour'), LiveSettings], defaults: [t('Song and Bible slides'), Defaults], shortcuts: [t('Keyboard shortcuts'), ShortcutSettings], backup: [t('Backup and restore'), BackupSettings], about: [t('About Chancel'), About],
});
export function SettingsPage() {
  const id = useNav((s) => s.ids.settings) ?? 'general';
  const all = sections();
  const [title, Current] = all[id] ?? all.general!;
  return (
    <div className="flex min-h-0 flex-1">
      <nav aria-label={t('Settings')} className="w-52 shrink-0 border-r border-line"><h1 className="flex h-13 items-center border-b border-line px-5 text-lg font-semibold">{t('Settings')}</h1>
        <ul className="flex flex-col gap-0.5 p-3">{Object.entries(all).map(([k, [label]]) => <li key={k}><button type="button" aria-current={k === id ? 'page' : undefined} data-testid={`settings-${k}`} onClick={() => void go('settings', k)} className={cn('h-8 w-full truncate rounded-sm px-2 text-left text-muted hover:bg-hover hover:text-ink', k === id && 'bg-raised text-ink')}>{label}</button></li>)}</ul>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col"><header className="flex h-13 shrink-0 items-center border-b border-line px-6"><h2 className="truncate text-lg font-semibold">{title}</h2></header><div className="min-h-0 flex-1 overflow-y-auto px-6 py-5"><Current /></div></div>
    </div>
  );
}
