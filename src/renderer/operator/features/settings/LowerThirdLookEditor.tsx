import { useState } from 'react';
import { t } from '@shared/i18n';
import { mediaUrl } from '@shared/contract';
import { FONT_FAMILIES } from '@shared/model';
import type { LowerThirdLook, SlideWords } from '@shared/network';
import { alignOptions } from '@/components/style-editors';
import { Field, NumberInput, Select } from '@/components/ui/input';
import { Segmented, Switch } from '@/components/ui/toggle';
import { updateSettings, useData } from '@/stores/data';
import { LowerThirdView } from '../../../network/LowerThirdView';
import { StageBox } from '../../../render/SlideView';

/** Shown exactly as OBS will draw it, over nothing and over a picture. */
export function LowerThirdLookEditor() {
  const look = useData((s) => s.settings.lowerThird);
  const picture = useData((s) => s.media.find((m) => m.type === 'image' && m.available && m.category !== 'logo' && m.category !== 'presentation'));
  const [over, setOver] = useState<'nothing' | 'picture'>('nothing');
  const set = (p: Partial<LowerThirdLook>) => void updateSettings({ lowerThird: { ...look, ...p } });
  const [left, centre] = alignOptions();
  const words: SlideWords = { label: '', text: t('Words of the song on air,\nin two lines at most'), translation: t('The second language below'), reference: 'John 3:16' };
  return (
    <div className="flex flex-col gap-3">
      <div className={over === 'nothing' ? 'checker overflow-hidden rounded-sm border border-line' : 'overflow-hidden rounded-sm border border-line bg-black'} style={{ aspectRatio: '16/9', ...(over === 'picture' && { background: picture ? `center / cover url("${mediaUrl(picture.id)}")` : 'radial-gradient(circle at 30% 20%, #d9c9a3 0, #7d6b52 28%, #33404f 62%, #141a22 100%)' }) }} data-testid="lower-preview">
        <StageBox width={1920} height={1080}><LowerThirdView words={words} look={look} /></StageBox>
      </div>
      <Segmented className="self-start" label={t('Preview over')} value={over} onChange={setOver} options={[{ value: 'nothing', label: t('Transparent') }, { value: 'picture', label: t('Over a picture') }]} />
      <div className="grid grid-cols-[1fr_96px] gap-2">
        <Field label={t('Font')}>{(id) => <Select id={id} value={look.fontFamily} onChange={(fontFamily) => set({ fontFamily })} options={FONT_FAMILIES.map((f) => [f, f] as const)} />}</Field>
        <Field label={t('Font size')}>{(id) => <NumberInput id={id} value={look.fontSize} min={24} max={120} step={2} onChange={(fontSize) => set({ fontSize })} data-testid="lower-size" />}</Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Segmented label={t('Text alignment')} value={look.align} onChange={(align) => set({ align })} options={[{ ...left!, value: 'left' }, { ...centre!, value: 'center' }]} />
        <Segmented label={t('Behind the words')} value={look.background} onChange={(background) => set({ background })} options={[{ value: 'bar', label: t('Dark bar') }, { value: 'shadow', label: t('Shadow only'), testId: 'lower-shadow' }]} />
      </div>
      <Switch label={t('Show second language')} checked={look.showTranslation} onChange={(showTranslation) => set({ showTranslation })} />
      <Switch label={t('Show the reference')} checked={look.showReference} onChange={(showReference) => set({ showReference })} />
    </div>
  );
}
