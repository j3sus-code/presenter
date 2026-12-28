import { useState } from 'react';
import type { MediaAsset, Theme } from '@shared/model';
import { cn } from '@/lib/cn';
import { titles } from '@/lib/format';
import { importMedia } from '@/lib/importing';
import { useData } from '@/stores/data';
import { LazySlide, MediaThumb, themeSlide } from './slides';
import { Button } from './ui/button';
import { SearchInput } from './ui/input';
import { Empty } from './ui/misc';
import { Dialog } from './ui/overlay';

export function MediaPicker({ title, types, onDone }: { title: string; types: MediaAsset['type'][]; onDone: (a: MediaAsset | null) => void }) {
  const media = useData((s) => s.media);
  const [query, setQuery] = useState('');
  const allowed = media.filter((m) => types.includes(m.type));
  const shown = allowed.filter((m) => m.available && m.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Dialog open onClose={() => onDone(null)} title={title} width={760} testId="media-picker" footer={<Button onClick={() => void importMedia()}>Import files…</Button>}>
      <SearchInput autoFocus label="Search media" value={query} onChange={setQuery} className="mb-3" />
      <div className="h-[46vh] overflow-y-auto">
        {!shown.length ? <Empty title={allowed.length ? 'Nothing matches' : 'No suitable files yet'} body={allowed.length ? 'Try another word.' : 'Import files from this computer, then choose one.'} /> : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 p-0.5">
            {shown.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => onDone(m)} data-testid="media-pick" className="w-full rounded-sm p-1 text-left hover:bg-hover">
                  <MediaThumb asset={m} className="aspect-video w-full rounded-sm bg-black" />
                  <span className="mt-1 block truncate">{m.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

export function ThemePicker({ title, current, onDone }: { title: string; current: string | null; onDone: (t: Theme | null) => void }) {
  const themes = useData((s) => s.themes);
  return (
    <Dialog open onClose={() => onDone(null)} title={title} width={780} testId="theme-picker">
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
        {themes.map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => onDone(t)} aria-pressed={t.id === current} className={cn('w-full rounded-sm border border-transparent p-1.5 text-left hover:bg-hover', t.id === current && 'border-ink')}>
              <LazySlide slide={themeSlide(t)} width={t.width} height={t.height} className="rounded-sm" />
              <span className="mt-1.5 flex justify-between gap-2"><span className="truncate">{t.name}</span><span className="text-muted">{titles.theme[t.category]}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
