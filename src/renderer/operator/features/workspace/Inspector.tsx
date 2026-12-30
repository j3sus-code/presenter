import { t, tn } from '@shared/i18n';
import { ArrowDownToLine, ArrowUpToLine, Copy, MoveDown, MoveUp, Trash2 } from 'lucide-react';
import type { Slide, SlideElement } from '@shared/model';
import { elementName } from '@/components/Canvas';
import { BackgroundEditor, BoxEditor, fitOptions, Section, TextStyleEditor, TransitionEditor } from '@/components/style-editors';
import { Button, IconButton } from '@/components/ui/button';
import { ColorInput } from '@/components/ui/color';
import { CommitInput, Field, NumberInput, Range, Select, Textarea } from '@/components/ui/input';
import { Segmented, Switch } from '@/components/ui/toggle';
import { slideNumber } from '@/lib/format';
import { pickMedia } from '@/stores/dialogs';
import { useData } from '@/stores/data';
import * as W from '@/stores/workspace';
import { useWorkspace } from '@/stores/workspace';

export function SlideInspector() {
  useWorkspace((s) => s.cursor);
  const selection = useWorkspace((s) => s.selection);
  const slide = W.currentSlide();
  if (!slide) return null;
  const ids = selection.length > 1 && selection.includes(slide.id) ? selection : [slide.id];
  const many = ids.length > 1;
  const edit = (change: (s: Slide) => Slide, key: string) => W.editSlides(ids, change, key);
  return (
    <>
      {many && <p className="border-b border-line px-4 py-2 text-muted">{tn(ids.length, 'Changes apply to {n} slide.', 'Changes apply to {n} slides.')}</p>}
      <Section title={t('Slide')}>
        {!many && <Field label={t('Label')}>{(id) => <CommitInput id={id} value={slide.label} maxLength={200} placeholder={slideNumber(W.useWorkspace.getState().cursor)} onCommit={(label) => edit((s) => ({ ...s, label }), 'label')} />}</Field>}
        <TransitionEditor transition={slide.transition} onChange={(transition, k) => edit((s) => ({ ...s, transition }), k)} />
        <Switch label={t('Move on automatically')} checked={slide.autoAdvanceSec !== null} onChange={(on) => edit((s) => ({ ...s, autoAdvanceSec: on ? 10 : null }), 'auto')} testId="slide-auto" />
        {slide.autoAdvanceSec !== null && <Field label={t('Seconds on screen')} className="w-32">{(id) => <NumberInput id={id} value={slide.autoAdvanceSec} min={1} max={3600} onChange={(autoAdvanceSec) => edit((s) => ({ ...s, autoAdvanceSec }), 'autosec')} />}</Field>}
      </Section>
      <Section title={t('Background')}><BackgroundEditor background={slide.background} onChange={(background, k) => edit((s) => ({ ...s, background }), k)} /></Section>
      {!many && (
        <Section title={t('Operator notes')}>
          <Textarea aria-label={t('Operator notes')} rows={4} value={slide.notes} maxLength={20000} placeholder={t('Only you see these')} onChange={(e) => { const notes = e.target.value; edit((s) => ({ ...s, notes }), 'notes'); }} data-testid="slide-notes" />
        </Section>
      )}
    </>
  );
}

export function ElementInspector() {
  const ids = useWorkspace((s) => s.elements);
  const media = useData((s) => s.media);
  const slide = W.currentSlide();
  const picked = slide?.elements.filter((e) => ids.includes(e.id)) ?? [];
  const el = picked[0];
  if (!slide || !el) return null;
  const edit = (change: (e: SlideElement) => SlideElement, key: string) => W.editElements(slide.id, ids, change, key);
  const set = (patch: Partial<SlideElement>, key: string) => edit((e) => ({ ...e, ...patch }) as SlideElement, key);
  const texts = picked.every((e) => e.type === 'text');
  const replace = async () => {
    const asset = await pickMedia({ title: t('Replace with'), types: el.type === 'image' ? ['image'] : ['video', 'audio'] });
    if (asset) set({ mediaId: asset.id } as Partial<SlideElement>, 'replace');
  };
  return (
    <>
      <Section title={picked.length > 1 ? tn(picked.length, '{n} object', '{n} objects') : elementName(el)} action={<><IconButton icon={Copy} label={t('Duplicate')} onClick={W.duplicate} /><IconButton icon={Trash2} label={t('Delete')} onClick={W.removeElements} data-testid="element-delete" /></>}>
        {picked.length === 1 && <BoxEditor box={el} onChange={(p, k) => set(p, k)} />}
        <div className="grid grid-cols-[88px_1fr] items-end gap-3">
          <Field label={t('Rotation')}>{(id) => <NumberInput id={id} suffix="°" value={el.rotation} min={-360} max={360} onChange={(rotation) => set({ rotation }, 'rotation')} />}</Field>
          <Field label={t('Opacity: {n}%', { n: Math.round(el.opacity * 100) })}>{(id) => <Range id={id} className="h-7" value={el.opacity} step={0.05} onChange={(opacity) => set({ opacity }, 'opacity')} />}</Field>
        </div>
        {picked.length === 1 && <div role="group" aria-label={t('Order')} className="flex items-center gap-1"><span className="mr-auto text-muted">{t('Order')}</span><IconButton repeat icon={ArrowUpToLine} label={t('Bring to front')} onClick={() => W.arrangeElement('front')} /><IconButton repeat icon={MoveUp} label={t('Bring forward')} onClick={() => W.arrangeElement('forward')} /><IconButton repeat icon={MoveDown} label={t('Send backward')} onClick={() => W.arrangeElement('backward')} /><IconButton repeat icon={ArrowDownToLine} label={t('Send to back')} onClick={() => W.arrangeElement('back')} /></div>}
      </Section>
      {texts && el.type === 'text' && (
        <Section title={t('Text')} action={picked.length === 1 && <Button variant="ghost" onClick={() => useWorkspace.setState({ editingText: el.id })}>{t('Edit text')}</Button>}>
          <TextStyleEditor style={el.style} onChange={(p, k) => edit((e) => (e.type === 'text' ? { ...e, style: { ...e.style, ...p } } : e), k)} />
        </Section>
      )}
      {picked.length === 1 && (el.type === 'image' || el.type === 'video') && (
        <Section title={el.type === 'image' ? t('Picture') : t('Media')} action={<Button variant="ghost" onClick={() => void replace()}>{t('Replace…')}</Button>}>
          <p className="truncate text-muted">{media.find((m) => m.id === el.mediaId)?.name ?? t('This file is missing from the library.')}</p>
          <Field label={t('Fit')}>{(id) => <Select id={id} value={el.fit} options={fitOptions()} onChange={(fit) => set({ fit }, 'fit')} />}</Field>
          {el.type === 'image' && <Field label={t('Corner radius')}>{(id) => <NumberInput id={id} value={el.radius} min={0} max={1000} step={4} onChange={(radius) => set({ radius }, 'radius')} />}</Field>}
          {el.type === 'video' && <><Switch label={t('Repeat')} checked={el.loop} onChange={(loop) => set({ loop }, 'loop')} /><Switch label={t('Play without sound')} checked={el.muted} onChange={(muted) => set({ muted }, 'muted')} /></>}
        </Section>
      )}
      {picked.length === 1 && el.type === 'shape' && (
        <Section title={t('Shape')}>
          <Segmented stretch label={t('Shape')} value={el.shape} onChange={(shape) => set({ shape }, 'shape')} options={[{ value: 'rect', label: t('Rectangle') }, { value: 'ellipse', label: t('Ellipse') }, { value: 'line', label: t('Line') }]} />
          <div className="grid grid-cols-2 gap-2">
            {el.shape !== 'line' && <Field label={t('Fill')}>{() => <ColorInput label={t('Fill colour')} value={el.fill} onChange={(fill) => set({ fill }, 'fill')} />}</Field>}
            <Field label={t('Line colour')}>{() => <ColorInput label={t('Line colour')} value={el.stroke} onChange={(stroke) => set({ stroke }, 'stroke')} />}</Field>
            <Field label={t('Line width')}>{(id) => <NumberInput id={id} value={el.strokeWidth} min={0} max={100} onChange={(strokeWidth) => set({ strokeWidth }, 'sw')} />}</Field>
            {el.shape === 'rect' && <Field label={t('Corner radius')}>{(id) => <NumberInput id={id} value={el.radius} min={0} max={1000} step={4} onChange={(radius) => set({ radius }, 'radius')} />}</Field>}
          </div>
        </Section>
      )}
    </>
  );
}
