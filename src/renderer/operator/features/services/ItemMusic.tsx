import { ListMusic, Music4 } from 'lucide-react';
import { t, tn } from '@shared/i18n';
import type { ServiceItem } from '@shared/model';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/input';
import { useData } from '@/stores/data';
import { pickMusic } from '@/stores/dialogs';

type Music = ServiceItem['music'];

/** A small sign in the plan: this item starts or stops the background music. */
export function MusicSign({ music }: { music: Music }) {
  if (!music) return null;
  const starts = music.action === 'play';
  return <span className="flex shrink-0 items-center gap-1 rounded-sm border border-line px-1.5 text-xs text-muted" data-testid="item-music-sign"><Music4 size={12} aria-hidden />{starts ? t('Music starts') : t('Music stops')}</span>;
}

export function ItemMusic({ music, onChange }: { music: Music; onChange: (m: Music) => void }) {
  const media = useData((s) => s.media);
  const choose = async () => {
    const ids = await pickMusic({ initial: music?.action === 'play' ? music.mediaIds : [], confirm: 'use' });
    if (ids?.length) onChange({ action: 'play', mediaIds: ids.slice(0, 200) });
  };
  const change = (v: 'leave' | 'play' | 'stop') => { if (v === 'play') void choose(); else onChange(v === 'stop' ? { action: 'stop' } : null); };
  const names = music?.action === 'play' ? music.mediaIds.map((id) => media.find((m) => m.id === id)?.name) : [];
  const missing = names.filter((n) => n === undefined).length;
  return (
    <div className="col-span-2">
      <Field label={t('Background music')}>
        {(id) => <Select id={id} wrapClass="max-w-72" value={music?.action ?? 'leave'} onChange={change} options={[['leave', t('Leave as it is')], ['play', t('Start music…')], ['stop', t('Stop the music')]]} data-testid="item-music" />}
      </Field>
      {music?.action === 'play' && (
        <div className="mt-1.5 flex items-center gap-2 text-muted"><ListMusic size={14} className="shrink-0" aria-hidden /><span className="min-w-0 flex-1 truncate">{names.filter(Boolean).join(', ')}{missing > 0 && <span className="text-warn">{names.length > missing && ', '}{tn(missing, '{n} file is missing', '{n} files are missing')}</span>}</span><Button onClick={() => void choose()}>{t('Change')}</Button></div>
      )}
    </div>
  );
}
