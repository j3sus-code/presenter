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
import { entries, titles } from '@/lib/format';
import { exported } from '@/lib/importing';
import { useData } from '@/stores/data';
import { confirm, prompt } from '@/stores/dialogs';
import { go, useNav } from '@/stores/nav';
import { IconButtonTrigger } from '../presentations/PresentationsPage';

type Part = 'title' | 'body' | 'caption';
const parts: { value: Part; label: string }[] = [{ value: 'title', label: 'Title' }, { value: 'body', label: 'Main text' }, { value: 'caption', label: 'Small text' }];

function newTheme(name: string): Theme {
  const text = (fontSize: number, bold = true) => ({ ...structuredClone(baseTextStyle), fontSize, bold });
  return { id: uid(), name, category: 'custom', builtIn: false, width: 1920, height: 1080, background: { type: 'gradient', angle: 160, stops: [{ color: '#24303C', at: 0 }, { color: '#0C1014', at: 100 }] }, title: { box: { x: 160, y: 120, width: 1600, height: 220 }, style: text(110) }, body: { box: { x: 160, y: 360, width: 1600, height: 520 }, style: text(76, false) }, caption: { box: { x: 160, y: 930, width: 1600, height: 80 }, style: text(36, false) }, transition: defaultTransition, updatedAt: new Date().toISOString() };
}
async function createTheme() {
  const name = await prompt({ title: 'New theme', label: 'Name', confirm: 'Create theme' });
  const saved = name && (await act(api.themes.save(newTheme(name))));
  if (saved) await go('templates', saved.id);
}
async function duplicate(t: Theme) {
  const copy = await act(api.themes.duplicate(t.id));
  if (copy) await go('templates', copy.id);
}
async function remove(t: Theme) {
  if (!(await confirm({ title: `Delete the theme "${t.name}"?`, body: 'Slides already made with it keep their look. Songs set to use it will use the default theme.', confirm: 'Delete theme', danger: true }))) return;
  await attempt(api.themes.remove(t.id), `Deleted "${t.name}".`);
}

function ThemeEditor({ source }: { source: Theme }) {
  const { draft: t, dirty, saving, save, patch, set, reset } = useDraft(source, (x) => x.name || 'this theme', async (x) => act(api.themes.save({ ...x, name: x.name.trim() }), `Saved "${x.name.trim()}".`));
  const [part, setPart] = useState<Part>('body');
  const [picked, setPicked] = useState<Part[]>([]);
  const live: Slide = useMemo(() => themeSlide(t, part === 'title' ? 'title' : 'body'), [t, part]);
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
        <Button variant="ghost" onClick={() => void go('templates', null)}><ArrowLeft size={15} aria-hidden />Templates</Button>
        <h1 className="sr-only">Edit theme {t.name}</h1>
        <Input aria-label="Theme name" value={t.name} maxLength={200} aria-invalid={!t.name.trim()} onChange={(e) => patch({ name: e.target.value })} className="h-8 max-w-sm flex-1 border-transparent bg-transparent text-lg font-semibold" />
        <span className="ml-auto" />
        {dirty && <Button variant="ghost" onClick={reset}>Discard</Button>}
        <Button variant="primary" disabled={!dirty || saving || !t.name.trim()} onClick={() => void save()} data-testid="theme-save">{saving ? 'Saving…' : dirty ? 'Save theme' : 'Saved'}</Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1"><Canvas slide={live} width={t.width} height={t.height} rotatable={false} selected={picked} onSelect={(ids) => { setPicked(ids as Part[]); if (ids[0]) setPart(ids[0] as Part); }} onEdit={edit} /></div>
        <aside aria-label="Theme settings" className="w-84 shrink-0 overflow-y-auto border-l border-line bg-panel">
          <Section title="Theme"><Field label="Category">{(id) => <Select id={id} value={t.category} onChange={(category) => patch({ category })} options={entries(titles.theme)} />}</Field><TransitionEditor transition={t.transition} onChange={(transition) => patch({ transition })} /></Section>
          <Section title="Background"><BackgroundEditor background={t.background} onChange={(background) => patch({ background })} /></Section>
          <Section title="Text">
            <Segmented stretch label="Text part" value={part} onChange={(p) => { setPart(p); setPicked([p]); }} options={parts} />
            <BoxEditor box={t[part].box} onChange={(b: Partial<Box>) => setPartValue({ box: { ...t[part].box, ...b } })} />
            <TextStyleEditor style={t[part].style} onChange={(s) => setPartValue({ style: { ...t[part].style, ...s } })} />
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
  const editing = themes.find((t) => t.id === id && !t.builtIn);
  if (editing) return <ThemeEditor key={editing.id} source={editing} />;
  const used = themeCategories.filter((c) => themes.some((t) => t.category === c));
  const shown = themes.filter((t) => category === 'all' || t.category === category);
  const roles = (t: Theme) => entries(defaults).filter(([, v]) => v === t.id).map(([k]) => ({ song: 'songs', bible: 'Bible', general: 'presentations', announcement: 'announcements' })[k]);
  return (
    <>
      <PageHeader title="Templates"><Button onClick={commands.importTheme.run}><FileInput size={15} aria-hidden />Import</Button><Button variant="primary" onClick={() => void createTheme()} data-testid="theme-new"><Plus size={15} aria-hidden />New theme</Button></PageHeader>
      <div className="shrink-0 border-b border-line px-5 py-2"><Segmented label="Category" className="h-auto flex-wrap [&_button]:h-6" value={category} onChange={setCategory} options={[{ value: 'all', label: 'All' }, ...used.map((c) => ({ value: c, label: titles.theme[c] }))]} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {!shown.length ? <Empty title="No themes here" body="Create one, or import a theme file." /> : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-5 gap-y-6">
            {shown.map((t) => (
              <li key={t.id} data-testid="theme-card" className="min-w-0">
                <button type="button" onClick={() => void (t.builtIn ? duplicate(t) : go('templates', t.id))} aria-label={t.builtIn ? `Duplicate ${t.name} to edit` : `Edit ${t.name}`} className={cn('group relative block w-full overflow-hidden rounded-sm border border-line hover:border-muted')}>
                  <LazySlide slide={themeSlide(t)} width={t.width} height={t.height} />
                  <span className="absolute inset-x-0 bottom-0 bg-black/80 py-1 text-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{t.builtIn ? 'Duplicate to edit' : 'Edit theme'}</span>
                </button>
                <div className="mt-1.5 flex items-start gap-1">
                  <div className="min-w-0 flex-1"><p className="flex items-center gap-1.5 truncate font-medium">{t.name}{t.builtIn && <Lock size={12} className="shrink-0 text-muted" aria-label="Built in" />}</p><p className="truncate text-xs text-muted">{titles.theme[t.category]}{roles(t).length > 0 && `, default for ${roles(t).join(' and ')}`}</p></div>
                  <Dropdown align="end" trigger={<IconButtonTrigger name={t.name} />} entries={[...(t.builtIn ? [] : [{ label: 'Edit', onSelect: () => void go('templates', t.id) }]), { label: t.builtIn ? 'Duplicate to edit' : 'Duplicate', onSelect: () => void duplicate(t) }, { label: 'Export…', onSelect: () => void exported(api.themes.export(t.id)) }, ...(t.builtIn ? [] : [null, { label: 'Delete…', danger: true, onSelect: () => void remove(t) }])]} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
