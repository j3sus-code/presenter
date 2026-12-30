import { t } from '@shared/i18n';
import { ArrowLeft, FileInput, Lock, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { baseTextStyle, defaultTransition, themeCategories, uid, type Box, type Slide, type SlideElement, type Theme } from '@shared/model';
import { Canvas } from '@/components/Canvas';
import { LazySlide, themeSlide } from '@/components/slides';
import { BackgroundEditor, BoxEditor, Section, TextStyleEditor, TransitionEditor } from '@/components/style-editors';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Dropdown } from '@/components/ui/menu';
import { Empty, PageHeader } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/toggle';
import { act, api, attempt } from '@/lib/api';
import { cn } from '@/lib/cn';
import { commands } from '@/lib/commands';
import { useDraft } from '@/lib/draft';
import { entries, listOf, titles } from '@/lib/format';
import { themeName } from '@/lib/themes';
import { exported } from '@/lib/importing';
import { once } from '@/lib/once';
import { useData } from '@/stores/data';
import { confirm, prompt } from '@/stores/dialogs';
import { go, useNav } from '@/stores/nav';
import { IconButtonTrigger } from '../presentations/PresentationsPage';

type Part = 'title' | 'body' | 'caption';
const parts = (): { value: Part; label: string }[] => [{ value: 'title', label: t('Title') }, { value: 'body', label: t('Main text') }, { value: 'caption', label: t('Small text') }];

function newTheme(name: string): Theme {
  const text = (fontSize: number, bold = true) => ({ ...structuredClone(baseTextStyle), fontSize, bold });
  return { id: uid(), name, category: 'custom', builtIn: false, width: 1920, height: 1080, background: { type: 'gradient', angle: 160, stops: [{ color: '#24303C', at: 0 }, { color: '#0C1014', at: 100 }] }, title: { box: { x: 160, y: 120, width: 1600, height: 220 }, style: text(110) }, body: { box: { x: 160, y: 360, width: 1600, height: 520 }, style: text(76, false) }, caption: { box: { x: 160, y: 930, width: 1600, height: 80 }, style: text(36, false) }, transition: defaultTransition, updatedAt: new Date().toISOString() };
}
async function createTheme() {
  const name = await prompt({ title: t('New theme'), label: t('Name'), confirm: t('Create theme') });
  const saved = name && (await act(api.themes.save(newTheme(name))));
  if (saved) await go('templates', saved.id);
}
async function duplicate(th: Theme) {
  const copy = await once('theme-copy', () => act(api.themes.duplicate(th.id)));
  if (copy) await go('templates', copy.id);
}
async function remove(th: Theme) {
  if (!(await confirm({ title: t('Delete the theme "{name}"?', { name: th.name }), body: t('Slides already made with it keep their look. Songs set to use it will use the default theme.'), confirm: t('Delete theme'), danger: true }))) return;
  await attempt(api.themes.remove(th.id), t('Deleted "{name}".', { name: th.name }));
}

function ThemeEditor({ source }: { source: Theme }) {
  const { draft: th, dirty, saving, save, patch, set, reset } = useDraft(source, (x) => x.name.trim() || source.name, async (x) => act(api.themes.save({ ...x, name: x.name.trim() })));
  const [part, setPart] = useState<Part>('body');
  const [picked, setPicked] = useState<Part[]>([]);
  const live: Slide = useMemo(() => themeSlide(th, part === 'title' ? 'title' : 'body'), [th, part]);
  const edit = (ids: string[], change: (e: SlideElement) => SlideElement) => set((d) => {
    const next = { ...d };
    for (const e of live.elements) {
      if (!ids.includes(e.id) || e.type !== 'text') continue;
      const key = e.id as Part;
      const now = change({ ...e, ...d[key].box, style: d[key].style });
      next[key] = { ...d[key], box: { x: now.x, y: now.y, width: now.width, height: now.height } };
    }
    return next;
  });
  const setPartValue = (p: Partial<Theme[Part]>) => set((d) => ({ ...d, [part]: { ...d[part], ...p } }));
  return (
    <>
      <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-4">
        <Button variant="ghost" onClick={() => void go('templates', null)}><ArrowLeft size={15} aria-hidden />{t('Templates')}</Button>
        <h1 className="sr-only">{t('Edit theme {name}', { name: th.name })}</h1>
        <Input aria-label={t('Theme name')} value={th.name} maxLength={200} aria-invalid={!th.name.trim()} onChange={(e) => patch({ name: e.target.value })} className="h-8 min-w-0 flex-1 truncate border-transparent bg-transparent text-lg font-semibold" />
        
        {dirty && <Button variant="ghost" onClick={reset}>{t('Discard')}</Button>}
        <Button variant="primary" disabled={!dirty || saving || !th.name.trim()} onClick={() => void save()} data-testid="theme-save">{saving ? t('Saving…') : dirty ? t('Save theme') : t('Saved')}</Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1"><Canvas slide={live} width={th.width} height={th.height} rotatable={false} selected={picked} onSelect={(ids) => { setPicked(ids as Part[]); if (ids[0]) setPart(ids[0] as Part); }} onEdit={edit} /></div>
        <aside aria-label={t('Theme settings')} className="w-84 shrink-0 overflow-y-auto border-l border-line bg-panel">
          <Section title={t('Theme')}><Field label={t('Category')}>{(id) => <Select id={id} value={th.category} onChange={(category) => patch({ category })} options={entries(titles.theme)} />}</Field><TransitionEditor transition={th.transition} onChange={(transition) => patch({ transition })} /></Section>
          <Section title={t('Background')}><BackgroundEditor background={th.background} onChange={(background) => patch({ background })} /></Section>
          <Section title={t('Text')}>
            <Segmented stretch label={t('Text part')} value={part} onChange={(p) => { setPart(p); setPicked([p]); }} options={parts()} />
            <BoxEditor box={th[part].box} onChange={(b: Partial<Box>) => setPartValue({ box: { ...th[part].box, ...b } })} />
            <TextStyleEditor style={th[part].style} onChange={(s) => setPartValue({ style: { ...th[part].style, ...s } })} />
          </Section>
        </aside>
      </div>
    </>
  );
}

export function TemplatesPage() {
  const themes = useData((s) => s.themes);
  const defaults = useData((s) => s.settings.defaultThemes);
  const id = useNav((s) => s.ids.templates);
  const [category, setCategory] = useState<Theme['category'] | 'all'>('all');
  const editing = themes.find((th) => th.id === id && !th.builtIn);
  if (editing) return <ThemeEditor key={editing.id} source={editing} />;
  const used = themeCategories.filter((c) => themes.some((th) => th.category === c));
  const shown = themes.filter((th) => category === 'all' || th.category === category);
  const roles = (th: Theme) => entries(defaults).filter(([, v]) => v === th.id).map(([k]) => ({ song: t('Songs'), bible: t('Bible'), general: t('Presentations'), announcement: t('Announcements') })[k]);
  return (
    <>
      <PageHeader title={t('Templates')} subtitle={t('Themes for slides')}><Button onClick={commands.importTheme.run}><FileInput size={15} aria-hidden />{t('Import')}</Button><Button variant="primary" onClick={() => void createTheme()} data-testid="theme-new"><Plus size={15} aria-hidden />{t('New theme')}</Button></PageHeader>
      <div className="shrink-0 border-b border-line px-5 py-2"><Segmented label={t('Category')} className="h-auto flex-wrap [&_button]:h-6" value={category} onChange={setCategory} options={[{ value: 'all', label: t('All') }, ...used.map((c) => ({ value: c, label: titles.theme[c] }))]} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {!shown.length ? <Empty title={t('No themes here')} body={t('Create one, or import a theme file.')} /> : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-5 gap-y-6">
            {shown.map((th) => (
              <li key={th.id} data-testid="theme-card" className="min-w-0">
                <button type="button" onClick={() => void (th.builtIn ? duplicate(th) : go('templates', th.id))} aria-label={th.builtIn ? t('Duplicate {name} to edit', { name: themeName(th) }) : t('Edit {name}', { name: th.name })} className={cn('group relative block w-full overflow-hidden rounded-sm border border-line hover:border-muted')}>
                  <LazySlide slide={themeSlide(th)} width={th.width} height={th.height} />
                  <span className="absolute inset-x-0 bottom-0 bg-black/80 py-1 text-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{th.builtIn ? t('Duplicate to edit') : t('Edit theme')}</span>
                </button>
                <div className="mt-1.5 flex items-start gap-1">
                  <div className="min-w-0 flex-1"><p className="flex items-center gap-1.5 truncate font-medium">{themeName(th)}{th.builtIn && <Lock size={12} className="shrink-0 text-muted" aria-label={t('Built in')} />}</p><p className="truncate text-xs text-muted">{titles.theme[th.category]}{roles(th).length > 0 && `, ${t('default for: {what}', { what: listOf(roles(th)) })}`}</p></div>
                  <Dropdown align="end" trigger={<IconButtonTrigger name={themeName(th)} />} entries={[...(th.builtIn ? [] : [{ label: t('Edit'), onSelect: () => void go('templates', th.id) }]), { label: th.builtIn ? t('Duplicate to edit') : t('Duplicate'), onSelect: () => void duplicate(th) }, { label: t('Export…'), onSelect: () => void exported(api.themes.export(th.id)) }, ...(th.builtIn ? [] : [null, { label: t('Delete…'), danger: true, onSelect: () => void remove(th) }])]} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
