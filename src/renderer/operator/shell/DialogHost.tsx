import { t } from '@shared/i18n';
import { useState } from 'react';
import { presentationKinds } from '@shared/model';
import { ImportDocument, ImportResult } from '@/components/ImportDocument';
import { MusicPicker } from '@/components/MusicPicker';
import { MediaPicker, ThemePicker } from '@/components/pickers';
import { Button } from '@/components/ui/button';
import { Field, Input, SearchInput, Select } from '@/components/ui/input';
import { Empty } from '@/components/ui/misc';
import { AlertAction, AlertCancel, AlertFrame, Dialog } from '@/components/ui/overlay';
import { act, api } from '@/lib/api';
import { appShortcutList, describeKeys } from '@/lib/commands';
import { entries, shortDate, shownName, titles } from '@/lib/format';
import { once } from '@/lib/once';
import { useQuery, useSongsWith } from '@/lib/query';
import { themeOptions } from '@/lib/themes';
import { findTheme, useData } from '@/stores/data';
import { closeDialog, useDialogs, type ConfirmOptions, type DialogRequest, type PromptOptions } from '@/stores/dialogs';
import { go } from '@/stores/nav';
import { openPresentation } from '@/stores/workspace';

export function DialogHost() {
  const stack = useDialogs((s) => s.stack);
  return stack.map((d, i) => <One key={i} d={d} />);
}

function One({ d }: { d: DialogRequest }) {
  const close = () => closeDialog(d);
  switch (d.type) {
    case 'confirm': return <Confirm {...d.options} onDone={(v) => { close(); d.resolve(v); }} />;
    case 'prompt': return <Prompt {...d.options} onDone={(v) => { close(); d.resolve(v); }} />;
    case 'media': return <MediaPicker {...d.options} onDone={(v) => { close(); d.resolve(v); }} />;
    case 'music': return <MusicPicker {...d.options} onDone={(v) => { close(); d.resolve(v); }} />;
    case 'theme': return <ThemePicker {...d.options} onDone={(v) => { close(); d.resolve(v); }} />;
    case 'document': return <ImportDocument doc={d.doc} onClose={close} />;
    case 'imported': return <ImportResult result={d.result} pictures={d.pictures} onClose={close} />;
    case 'new-presentation': return <NewPresentation onClose={close} />;
    case 'open': return <QuickOpen onClose={close} />;
    case 'shortcuts': return <Shortcuts onClose={close} />;
  }
}

function Confirm({ title, body, confirm, alternative, cancel, danger, onDone }: ConfirmOptions & { onDone: (v: 'confirm' | 'alternative' | null) => void }) {
  return (
    <AlertFrame open title={title} body={body} onCancel={() => onDone(null)}>
      {cancel !== '' && <AlertCancel asChild><Button size="md" data-testid="confirm-cancel">{cancel ?? t('Cancel')}</Button></AlertCancel>}
      {alternative && <Button size="md" onClick={() => onDone('alternative')} data-testid="confirm-alternative">{alternative}</Button>}
      <AlertAction asChild><Button size="md" variant={danger ? 'danger' : 'primary'} onClick={() => onDone('confirm')} data-testid="confirm-ok">{confirm}</Button></AlertAction>
    </AlertFrame>
  );
}

function Prompt({ title, label, initial = '', confirm, onDone }: PromptOptions & { onDone: (v: string | null) => void }) {
  const [text, setText] = useState(initial);
  return (
    <Dialog open onClose={() => onDone(null)} title={title} width={420} footer={<><Button size="md" onClick={() => onDone(null)}>{t('Cancel')}</Button><Button size="md" variant="primary" type="submit" form="prompt" disabled={!text.trim()}>{confirm}</Button></>}>
      <form id="prompt" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onDone(text.trim()); }}>
        <Field label={label}>{(id) => <Input id={id} autoFocus value={text} maxLength={200} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} data-testid="prompt-input" />}</Field>
      </form>
    </Dialog>
  );
}

function NewPresentation({ onClose }: { onClose: () => void }) {
  const { themes, settings } = useData();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<(typeof presentationKinds)[number]>('general');
  const [themeId, setTheme] = useState(findTheme(themes, settings.defaultThemes.general)?.id ?? '');
  const create = () => once('presentation', async () => {
    const doc = await act(api.presentations.create({ name: name.trim(), kind, themeId: themeId || null }));
    if (doc) { onClose(); await openPresentation(doc.id, 'edit'); }
  });
  return (
    <Dialog open onClose={onClose} title={t('New presentation')} width={440} footer={<><Button size="md" onClick={onClose}>{t('Cancel')}</Button><Button size="md" variant="primary" type="submit" form="new-pres" disabled={!name.trim()} data-testid="new-presentation-create">{t('Create presentation')}</Button></>}>
      <form id="new-pres" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
        <Field label={t('Name')}>{(id) => <Input id={id} autoFocus value={name} maxLength={200} placeholder={t('Sunday sermon')} onChange={(e) => setName(e.target.value)} data-testid="new-presentation-name" />}</Field>
        <Field label={t('Type')}>{(id) => <Select id={id} value={kind} onChange={setKind} options={entries(titles.presentation)} />}</Field>
        <Field label={t('Theme')}>{(id) => <Select id={id} value={themeId} onChange={setTheme} options={themeOptions(themes)} />}</Field>
      </form>
    </Dialog>
  );
}

function QuickOpen({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const presentations = useQuery('all', ['presentations'], () => api.presentations.list({}));
  const services = useQuery('all', ['services'], () => api.services.list());
  const songs = useQuery('all', ['songs'], () => api.songs.names({}));
  const all = [
    ...(services.data ?? []).filter((s) => !s.isTemplate).map((s) => ({ id: s.id, name: s.name, type: t('Service'), note: s.date ? shortDate(s.date) : '', open: () => go('services', s.id) })),
    ...(presentations.data ?? []).map((p) => ({ id: p.id, name: p.name, type: t('Presentation'), note: '', open: () => openPresentation(p.id) })),
    ...(songs.data ?? []).map((s) => ({ id: s.id, name: s.title, type: t('Song'), note: s.author, open: () => go('songs', s.id) })),
  ];
  const q = query.trim().toLowerCase();
  const lyrics = useSongsWith(query);
  const named = (x: (typeof all)[number]) => `${shownName(x.name)} ${x.note}`.toLowerCase().includes(q);
  const shown = [...all.filter(named), ...all.filter((x) => lyrics.ids.has(x.id) && !named(x))].slice(0, 60);
  const pick = (x: (typeof all)[number] | undefined) => { if (x) { onClose(); void x.open(); } };
  return (
    <Dialog open onClose={onClose} title={t('Open')} width={560}>
      <form onSubmit={(e) => { e.preventDefault(); pick(shown[0]); }}><SearchInput autoFocus label={t('Search services, presentations and songs')} value={query} onChange={setQuery} /></form>
      <ul className="mt-2 h-80 overflow-y-auto">
        {shown.map((x) => <li key={x.type + x.id}><button type="button" data-testid="open-pick" onClick={() => pick(x)} className="flex h-8 w-full items-center gap-3 rounded-sm px-2 text-left hover:bg-hover"><span className="w-24 shrink-0 text-muted">{x.type}</span><span className="truncate">{shownName(x.name)}</span><span className="ml-auto truncate text-muted">{x.note}</span></button></li>)}
        {!shown.length && !lyrics.pending && <li><Empty title={q ? t('Nothing matches') : t('Nothing to open yet')} /></li>}
      </ul>
    </Dialog>
  );
}

function Shortcuts({ onClose }: { onClose: () => void }) {
  const shortcuts = useData((s) => s.settings.shortcuts);
  const row = (label: string, keys: string[]) => (
    <div key={label} className="flex min-h-8 items-center justify-between gap-4 border-b border-line py-1 last:border-b-0"><dt>{label}</dt><dd className="flex flex-wrap justify-end gap-1">{keys.length ? keys.map((k) => <kbd key={k} className="rounded-sm border border-line bg-raised px-1.5 py-0.5 font-sans text-xs">{k}</kbd>) : <span className="text-muted">{t('None')}</span>}</dd></div>
  );
  return (
    <Dialog open onClose={onClose} title={t('Keyboard shortcuts')} width={760} testId="shortcuts-dialog" footer={<Button onClick={() => { onClose(); void go('settings', 'shortcuts'); }}>{t('Change live shortcuts')}</Button>}>
      <div className="grid grid-cols-2 gap-8">
        <section><h3 className="mb-1 font-semibold">{t('During the service')}</h3><dl>{entries(titles.shortcut).map(([a, l]) => row(l, (shortcuts[a] ?? []).map(describeKeys)))}</dl></section>
        <section><h3 className="mb-1 font-semibold">{t('Everywhere')}</h3><dl>{appShortcutList().map(([l, k]) => row(l, [k]))}</dl></section>
      </div>
    </Dialog>
  );
}
