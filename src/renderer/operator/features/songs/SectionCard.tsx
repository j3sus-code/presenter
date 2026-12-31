import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CopyPlus, GripVertical, Trash2 } from 'lucide-react';
import { t } from '@shared/i18n';
import { lyricLines } from '@shared/generate';
import type { SongSection } from '@shared/model';
import { IconButton } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { sortableRole } from '@/lib/dnd';
import { entries, labelKind, sectionLabel, shownLabel, titles } from '@/lib/format';
import { sectionTone } from '../workspace/SlideGrid';

/** "Verse 3" when verses 1 and 2 exist; "Chorus" for the first of its kind. */
export function nextLabel(kind: SongSection['kind'], sections: SongSection[]): string {
  const n = sections.filter((s) => s.kind === kind).length + 1;
  return sectionLabel(kind, kind === 'verse' || n > 1 ? n : null);
}
/** A name Graceland gave follows the kind; a name somebody typed stays. */
function renamed(s: SongSection, kind: SongSection['kind']): string {
  const n = /\d+/.exec(s.label)?.[0];
  const own = sectionLabel(s.kind, n ? Number(n) : null);
  return labelKind(s.label) === s.kind && shownLabel(s.label) === own ? sectionLabel(kind, n ? Number(n) : null) : s.label;
}

export function SectionCard({ section: s, two, onChange, onDuplicate, onDelete }: { section: SongSection; two: boolean; onChange: (p: Partial<SongSection>) => void; onDuplicate: () => void; onDelete: () => void }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: s.id, attributes: sortableRole() });
  const label = shownLabel(s.label);
  // The extra row leaves room for the sideways scroll bar.
  const rows = Math.max(2, s.text.split('\n').length, two ? s.translation.split('\n').length + 1 : 0, two ? s.text.split('\n').length + 1 : 0);
  const uneven = two && s.translation.trim() && lyricLines(s.text).length !== lyricLines(s.translation).length;
  // Beside each other the lines must not wrap, or the two languages would no longer stand level.
  const area = cn('resize-none text-md leading-6', two && 'overflow-x-auto whitespace-pre text-sm leading-6');
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} data-testid="song-section" className={cn('@container border-b border-line bg-booth py-2', isDragging && 'relative z-10')}>
      <div className="mb-1 flex items-center gap-1.5">
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={t('Move {label}', { label })} className="-ml-1 grid h-7 w-5 shrink-0 cursor-grab place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink"><GripVertical size={14} aria-hidden /></button>
        <Input aria-label={t('Section name')} value={label} maxLength={80} aria-invalid={!s.label.trim()} onChange={(e) => onChange({ label: e.target.value })} className={cn('w-36 border-transparent bg-transparent px-1 font-semibold', sectionTone(s.label))} />
        <Select aria-label={t('Kind of {label}', { label })} wrapClass="w-34" value={s.kind} onChange={(kind) => onChange({ kind, label: renamed(s, kind) })} options={entries(titles.section)} />
        {uneven && <span className="min-w-0 truncate text-xs tabular-nums text-muted" title={t('The second language has a different number of lines. It is shared out over the slides.')} data-testid="line-counts">{t('Lines: {first} / {second}', { first: lyricLines(s.text).length, second: lyricLines(s.translation).length })}</span>}
        <span className="ml-auto flex"><IconButton icon={CopyPlus} label={t('Duplicate section')} onClick={onDuplicate} /><IconButton icon={Trash2} label={t('Delete section')} onClick={onDelete} /></span>
      </div>
      <div className={cn('grid gap-2', two && '@min-[560px]:grid-cols-2')}>
        <div>
          {two && <p aria-hidden className="mb-0.5 text-xs text-muted">{t('First language')}</p>}
          <Textarea aria-label={t('Lyrics of {label}', { label })} value={s.text} maxLength={20000} placeholder={t('Type the lyrics. A blank line starts a new slide.')} rows={rows} wrap={two ? 'off' : 'soft'} onChange={(e) => onChange({ text: e.target.value })} className={area} data-testid="section-text" />
        </div>
        {two && (
          <div>
            <p aria-hidden className="mb-0.5 text-xs text-muted">{t('Second language')}</p>
            <Textarea aria-label={t('Second language of {label}', { label })} value={s.translation} maxLength={20000} placeholder={t('Second language, line for line')} rows={rows} wrap="off" onChange={(e) => onChange({ translation: e.target.value })} className={area} data-testid="section-translation" />
          </div>
        )}
      </div>
    </li>
  );
}
