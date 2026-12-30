import { t } from '@shared/i18n';
import type { BibleOptions, BibleTranslation } from '@shared/model';
import { Field, NumberInput, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/toggle';
import { secondOf } from './passages';

export function BibleOptionsEditor({ options: o, onChange, translations, firstId }: { options: BibleOptions; onChange: (p: Partial<BibleOptions>) => void; translations: BibleTranslation[]; firstId: string | undefined }) {
  const others = translations.filter((x) => x.id !== firstId);
  return (
    <div className="flex flex-col gap-2">
      <Field label={t('Second translation')} hint={translations.length > 0 && !others.length ? t('Only one translation is installed. Import another to show two languages together.') : undefined}>
        {(id) => <Select id={id} disabled={!others.length} value={secondOf(translations, firstId, o.secondTranslationId)?.id ?? ''} onChange={(v) => onChange({ secondTranslationId: v || null })} options={[['', t('None')], ...others.map((x) => [x.id, x.name] as const)]} data-testid="bible-second" />}
      </Field>
      <div className="grid grid-cols-2 items-end gap-2">
        <Field label={t('Verses per slide')}>{(id) => <NumberInput id={id} value={o.versesPerSlide} min={1} max={10} onChange={(versesPerSlide) => onChange({ versesPerSlide })} />}</Field>
        <Field label={t('Max characters')}>{(id) => <NumberInput id={id} value={o.maxChars} min={60} max={1200} step={20} onChange={(maxChars) => onChange({ maxChars })} />}</Field>
      </div>
      <Switch label={t('Verse numbers')} checked={o.showVerseNumbers} onChange={(showVerseNumbers) => onChange({ showVerseNumbers })} />
      <Switch label={t('Show the reference')} checked={o.showReference} onChange={(showReference) => onChange({ showReference })} />
    </div>
  );
}
