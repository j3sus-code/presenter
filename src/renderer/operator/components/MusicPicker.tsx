import { Check, FolderOpen, Music4 } from 'lucide-react';
import { useState } from 'react';
import { t, tn } from '@shared/i18n';
import type { MediaAsset } from '@shared/model';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { clock, compare } from '@/lib/format';
import { importMedia } from '@/lib/importing';
import { useQuery } from '@/lib/query';
import { useData } from '@/stores/data';
import type { MusicPickOptions } from '@/stores/dialogs';
import { Button } from './ui/button';
import { SearchInput } from './ui/input';
import { Empty } from './ui/misc';
import { Dialog } from './ui/overlay';

/** Audio files of the library, by name. */
export const audioOf = (media: MediaAsset[], collectionId?: string): MediaAsset[] =>
  media.filter((m) => m.type === 'audio' && m.available && (!collectionId || m.collectionIds.includes(collectionId))).sort((a, b) => compare(a.name, b.name));

/** Tick files one by one, or take a whole collection. They play in the order they were ticked. */
export function MusicPicker({ initial, confirm, onDone }: MusicPickOptions & { onDone: (ids: string[] | null) => void }) {
  const media = useData((s) => s.media);
  const collections = useQuery('all', ['media'], () => api.media.collections());
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>(initial);
  const all = audioOf(media);
  const shown = all.filter((m) => m.name.toLowerCase().includes(query.trim().toLowerCase()));
  const groups = (collections.data ?? []).map((c) => ({ ...c, ids: audioOf(media, c.id).map((m) => m.id) })).filter((c) => c.ids.length);
  const chosen = picked.filter((id) => all.some((m) => m.id === id));
  const take = (ids: string[]) => setPicked(ids.every((id) => chosen.includes(id)) ? chosen.filter((id) => !ids.includes(id)) : [...chosen, ...ids.filter((id) => !chosen.includes(id))]);
  return (
    <Dialog open onClose={() => onDone(null)} title={t('Choose background music')} description={t('It goes on playing while the slides change.')} width={600} testId="music-picker"
      footer={<><Button size="md" className="mr-auto" onClick={() => void importMedia()}>{t('Import files…')}</Button><Button size="md" onClick={() => onDone(null)}>{t('Cancel')}</Button>
        <Button size="md" variant="primary" disabled={!chosen.length} onClick={() => onDone(chosen)} data-testid="music-pick-ok">{confirm === 'play' ? tn(chosen.length, 'Play {n} track', 'Play {n} tracks') : tn(chosen.length, 'Use {n} track', 'Use {n} tracks')}</Button></>}>
      <SearchInput autoFocus label={t('Search music')} value={query} onChange={setQuery} />
      {groups.length > 0 && (
        <div role="group" aria-label={t('Collections')} className="mt-3 flex flex-wrap items-center gap-1.5">
          {groups.map((c) => <Button key={c.id} aria-pressed={c.ids.every((id) => chosen.includes(id))} className="max-w-64 aria-pressed:border-ink" onClick={() => take(c.ids)} data-testid="music-pick-collection"><FolderOpen size={14} aria-hidden /><span className="truncate">{c.name}</span><span className="tabular-nums text-muted">{c.ids.length}</span></Button>)}
        </div>
      )}
      <ul aria-label={t('Audio files')} className="mt-3 h-[38vh] overflow-y-auto rounded-sm border border-line">
        {shown.map((m) => {
          const at = chosen.indexOf(m.id);
          return (
            <li key={m.id} className="border-b border-line last:border-b-0">
              <button type="button" role="checkbox" aria-checked={at >= 0} onClick={() => take([m.id])} data-testid="music-pick" className={cn('flex h-9 w-full items-center gap-3 px-2.5 text-left hover:bg-hover', at >= 0 && 'bg-raised')}>
                <span className={cn('grid size-5 shrink-0 place-items-center rounded-sm border border-muted text-xs tabular-nums', at >= 0 && 'border-ink bg-ink text-booth')} aria-hidden>{at >= 0 && (chosen.length > 1 ? at + 1 : <Check size={12} strokeWidth={3} />)}</span>
                <Music4 size={15} className="shrink-0 text-muted" aria-hidden /><span className="min-w-0 flex-1 truncate">{m.name}</span>{m.durationSec !== null && <span className="tabular-nums text-muted">{clock(m.durationSec)}</span>}
              </button>
            </li>
          );
        })}
        {!shown.length && <li><Empty title={all.length ? t('Nothing matches') : t('No music yet')} body={all.length ? t('Try another word.') : t('Import audio files such as MP3, then choose them here.')} /></li>}
      </ul>
    </Dialog>
  );
}
