import { useState } from 'react';
import { t, tn } from '@shared/i18n';
import { parseLyrics } from '@shared/generate';
import type { SongSection } from '@shared/model';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Dialog } from '@/components/ui/overlay';
import { Segmented } from '@/components/ui/toggle';
import { cn } from '@/lib/cn';
import { shownLabel } from '@/lib/format';
import { sectionTone } from '../workspace/SlideGrid';

const Part = ({ label, text, faint }: { label: string; text: string; faint?: boolean }) => (
  <div className="border-b border-line py-2 last:border-0"><p className={cn('font-semibold', sectionTone(label))}>{shownLabel(label)}</p><p className={cn('whitespace-pre-line text-muted', faint && 'italic')}>{text}</p></div>
);

/** Turns pasted text into sections, or lays a second language beside the sections that are there, in order. */
export function PasteLyrics({ sections, onClose, onUse, onTranslation }: { sections: SongSection[]; onClose: () => void; onUse: (s: SongSection[], replace: boolean) => void; onTranslation: (texts: string[]) => void }) {
  const [text, setText] = useState('');
  const [as, setAs] = useState<'lyrics' | 'translation'>('lyrics');
  const hasLyrics = sections.some((s) => s.text.trim());
  const second = as === 'translation';
  // New names are written in the current language; anything typed in the text is kept.
  const parsed = parseLyrics(text).map((s) => ({ ...s, label: shownLabel(s.label).slice(0, 80) }));
  const extra = parsed.length - sections.length;
  const found = second
    ? sections.map((s, i) => <Part key={s.id} label={s.label} text={parsed[i]?.text ?? t('Stays as it is')} faint={!parsed[i]} />)
    : parsed.map((s) => <Part key={s.id} label={s.label} text={s.text} />);
  return (
    <Dialog open onClose={onClose} title={t('Paste lyrics')} description={second ? t('The parts of the text go to the sections of the song in order: the first to the first, the second to the second.') : t('Headings such as "Verse 1", "[Chorus]", "Припев" or "1-р бадаг" start a section. Without headings, blank lines separate verses.')} width={760} testId="paste-dialog"
      footer={<><Button size="md" onClick={onClose}>{t('Cancel')}</Button>
        {second ? <Button size="md" variant="primary" disabled={!parsed.length} onClick={() => onTranslation(parsed.map((p) => p.text))} data-testid="paste-use">{t('Use as second language')}</Button>
          : <>{hasLyrics && <Button size="md" disabled={!parsed.length} onClick={() => onUse(parsed, false)}>{t('Add to the song')}</Button>}<Button size="md" variant="primary" disabled={!parsed.length} onClick={() => onUse(parsed, true)} data-testid="paste-use">{hasLyrics ? t('Replace lyrics') : t('Use lyrics')}</Button></>}</>}>
      {hasLyrics && <Segmented className="mb-3" label={t('Paste as')} value={as} onChange={setAs} options={[{ value: 'lyrics', label: t('Lyrics') }, { value: 'translation', label: t('Second language'), testId: 'paste-as-translation' }]} />}
      <div className="grid grid-cols-2 gap-4">
        <Textarea autoFocus aria-label={second ? t('Second language') : t('Lyrics')} className="h-72 resize-none" value={text} onChange={(e) => setText(e.target.value)} data-testid="paste-text" />
        <div className="h-72 overflow-y-auto rounded-sm border border-line px-3" aria-label={t('Sections found')}>{second || parsed.length ? found : <p className="py-3 text-muted">{t('The sections found in the text are listed here.')}</p>}</div>
      </div>
      {second && parsed.length > 0 && extra > 0 && <p role="alert" className="mt-2 text-warn">{tn(extra, '{n} part has no section and is left out.', '{n} parts have no section and are left out.')}</p>}
    </Dialog>
  );
}
