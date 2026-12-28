import { ChevronDown, Send } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import type { Playlist } from '@shared/live';
import { songSlides, stableSongSlides } from '@shared/generate';
import type { Background, LyricOptions, Song } from '@shared/model';
import { ShrinkWatch } from '@/components/shrink';
import { LazySlide } from '@/components/slides';
import { alignOptions, BackgroundEditor, vAlignOptions } from '@/components/style-editors';
import { Button } from '@/components/ui/button';
import { Field, NumberInput, Select } from '@/components/ui/input';
import { Segmented, Switch } from '@/components/ui/toggle';
import { act, api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { once } from '@/lib/once';
import { plural } from '@/lib/format';
import { findTheme, themeFor, updateSettings, useData } from '@/stores/data';
import { loadRun, openPresentation } from '@/stores/workspace';
import { sectionTone } from '../workspace/SlideGrid';

export function LyricOptionsEditor({ options: o, onChange, themeSize }: { options: LyricOptions; onChange: (p: Partial<LyricOptions>) => void; themeSize?: number }) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Lines per slide">{(id) => <NumberInput id={id} value={o.linesPerSlide} min={1} max={12} onChange={(linesPerSlide) => onChange({ linesPerSlide })} data-testid="lines-per-slide" />}</Field>
        <Field label="Font size">{(id) => <div className="flex gap-1"><NumberInput id={id} className="flex-1" value={o.fontSize} placeholder={themeSize ? `${themeSize}` : 'Theme'} min={8} max={400} step={4} onChange={(fontSize) => onChange({ fontSize })} />{o.fontSize !== null && <Button variant="ghost" className="px-1.5" onClick={() => onChange({ fontSize: null })}>Reset</Button>}</div>}</Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Segmented label="Alignment" value={o.align} onChange={(align) => onChange({ align: o.align === align ? null : align })} options={alignOptions} />
        <Segmented label="Vertical position" value={o.vAlign} onChange={(vAlign) => onChange({ vAlign: o.vAlign === vAlign ? null : vAlign })} options={vAlignOptions} />
        {(o.align ?? o.vAlign) && <Button variant="ghost" className="px-1.5" onClick={() => onChange({ align: null, vAlign: null })}>Reset</Button>}
      </div>
      <Switch label="Show section names" checked={o.showLabels} onChange={(showLabels) => onChange({ showLabels })} />
      <Switch label="Show copyright on the first slide" checked={o.showCopyright} onChange={(showCopyright) => onChange({ showCopyright })} />
      <Switch label="Use my own background" checked={o.background !== null} onChange={(on) => onChange({ background: on ? { type: 'solid', color: '#101418' } : null })} />
      {o.background && <BackgroundEditor background={o.background} onChange={(background: Background) => onChange({ background })} />}
    </div>
  );
}

export function songPlaylist(song: Song, options: LyricOptions, pick: { arrangementId: string | null; sectionIds: string[] | null }): Playlist | null {
  const theme = themeFor('song', song.themeId);
  if (!theme) return null;
  const slides = stableSongSlides(song, theme, options, pick);
  return { source: { type: 'song', id: song.id }, title: song.title, width: theme.width, height: theme.height, slides, warnings: [], groups: [{ id: song.id, title: song.title, kind: 'song', segment: null, notes: '', start: 0, count: Math.max(1, slides.length) }] };
}

export function SongPreview({ song, width, arrangementId, onArrangement, onTheme, save }: { song: Song; width: number; arrangementId: string | null; onArrangement: (id: string | null) => void; onTheme: (id: string | null) => void; save: () => Promise<Song | undefined> }) {
  const themes = useData((s) => s.themes);
  const defaults = useData((s) => s.settings);
  const [custom, setCustom] = useState<Partial<LyricOptions>>({});
  const [only, setOnly] = useState<string[] | null>(null);
  const [show, setShow] = useState(false);
  const options = useMemo(() => ({ ...defaults.lyrics, ...custom }), [defaults.lyrics, custom]);
  const theme = findTheme(themes, song.themeId, defaults.defaultThemes.song);
  const sectionIds = only ? song.sections.filter((s) => only.includes(s.id)).map((s) => s.id) : null;
  const latest = useDeferredValue(song);
  const key = sectionIds?.join() ?? null;
  const slides = useMemo(() => (theme ? songSlides(latest, theme, options, { arrangementId, sectionIds: key === null ? null : key.split(',').filter(Boolean) }) : []), [latest, theme, options, arrangementId, key]);
  const changed = Object.keys(custom).length > 0;
  const pick = { arrangementId, sectionIds };
  const present = (live: boolean) => once('present', async () => {
    const saved = await save();
    if (!saved) return;
    await loadRun(async () => { const p = songPlaylist(await api.songs.get(saved.id), options, pick); if (!p?.slides.length) throw new Error('This song has no lyrics to show.'); return p; }, live);
  });
  const create = () => once('song-presentation', async () => {
    const saved = await save();
    const doc = saved && (await act(api.songs.createPresentation(saved.id, { ...pick, themeId: saved.themeId, options }), (d) => `Created the presentation "${d.name}".`));
    if (doc) await openPresentation(doc.id);
  });
  return (
    <aside aria-label="Song slides" className="flex shrink-0 flex-col bg-panel" style={{ width }}>
      <div className="flex shrink-0 flex-col gap-2 border-b border-line p-3">
        <Button variant="primary" size="md" disabled={!slides.length} onClick={() => void present(true)} data-testid="song-present"><Send size={15} aria-hidden />Present now</Button>
        <div className="grid grid-cols-2 gap-2"><Button disabled={!slides.length} onClick={() => void present(false)} data-testid="song-load">Load slides</Button><Button disabled={!slides.length} onClick={() => void create()} data-testid="song-create-presentation">Make presentation</Button></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-2.5 border-b border-line p-3">
          <Field label="Theme">{(id) => <Select id={id} value={song.themeId ?? ''} onChange={(v) => onTheme(v || null)} options={[['', `Default (${findTheme(themes, defaults.defaultThemes.song)?.name ?? 'none'})`], ...themes.map((t) => [t.id, t.name] as const)]} />}</Field>
          {song.arrangements.length > 0 && !only && <Field label="Arrangement">{(id) => <Select id={id} value={arrangementId ?? ''} onChange={(v) => onArrangement(v || null)} options={[['', 'Whole song in order'], ...song.arrangements.map((a) => [a.id, a.name] as const)]} />}</Field>}
          <Switch label="Choose sections" checked={only !== null} onChange={(on) => setOnly(on ? song.sections.map((s) => s.id) : null)} />
          {only && <div role="group" aria-label="Sections to show" className="flex flex-wrap gap-1">{song.sections.map((s) => { const on = only.includes(s.id); return <button key={s.id} type="button" aria-pressed={on} onClick={() => setOnly(on ? only.filter((x) => x !== s.id) : [...only, s.id])} className={cn('h-7 rounded-sm border border-line px-2 text-muted hover:bg-hover', on && cn('border-ink bg-raised', sectionTone(s.label)))}>{s.label}</button>; })}</div>}
          <button type="button" aria-expanded={show} onClick={() => setShow(!show)} className="flex h-7 items-center rounded-sm text-left font-semibold hover:text-ink">Slide options<ChevronDown size={15} className={cn('ml-auto text-muted transition-transform', show && 'rotate-180')} aria-hidden /></button>
          {show && <LyricOptionsEditor options={options} themeSize={theme?.body.style.fontSize} onChange={(p) => setCustom((c) => ({ ...c, ...p }))} />}
          {show && changed && <div className="flex gap-2"><Button onClick={() => void updateSettings({ lyrics: options }).then(() => setCustom({}))}>Use for all songs</Button><Button variant="ghost" onClick={() => setCustom({})}>Reset</Button></div>}
        </div>
        <div className="p-3">
          <p className="mb-2 text-muted">{plural(slides.length, 'slide')}</p>
          {theme && <ShrinkWatch slides={slides} note="above"><ol className="grid grid-cols-2 gap-x-2.5 gap-y-3" data-testid="song-slides">{slides.map((s, i) => <li key={i}><LazySlide slide={s} width={theme.width} height={theme.height} className="rounded-sm" /><p className="mt-1 flex gap-1.5 text-xs"><span className="tabular-nums text-muted">{i + 1}</span><span className={cn('truncate', sectionTone(s.label))}>{s.label}</span></p></li>)}</ol></ShrinkWatch>}
        </div>
      </div>
    </aside>
  );
}
