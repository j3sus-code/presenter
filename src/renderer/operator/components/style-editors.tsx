/** Property editors shared by the slide inspector, the theme editor and the song options. */
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Bold, CaseUpper, Italic, Plus, Trash2, Underline } from 'lucide-react';
import type { ReactNode } from 'react';
import { FONT_FAMILIES, type Background, type Box, type TextStyle, type Transition } from '@shared/model';
import { pickMedia } from '@/stores/dialogs';
import { useData } from '@/stores/data';
import { Button, IconButton } from './ui/button';
import { ColorInput } from './ui/color';
import { Field, NumberInput, Range, Select } from './ui/input';
import { Segmented, Switch } from './ui/toggle';
import { MediaThumb } from './slides';

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="flex flex-col gap-2.5 border-b border-line px-4 py-3 last:border-b-0"><div className="flex min-h-5 items-center"><h3 className="mr-auto min-w-0 truncate font-semibold">{title}</h3>{action}</div>{children}</section>;
}

export const alignOptions = [
  { value: 'left' as const, label: 'Align left', icon: <AlignLeft size={15} /> }, { value: 'center' as const, label: 'Centre', icon: <AlignCenter size={15} /> }, { value: 'right' as const, label: 'Align right', icon: <AlignRight size={15} /> },
];
export const vAlignOptions = [
  { value: 'top' as const, label: 'Top', icon: <AlignVerticalJustifyStart size={15} /> }, { value: 'middle' as const, label: 'Middle', icon: <AlignVerticalJustifyCenter size={15} /> }, { value: 'bottom' as const, label: 'Bottom', icon: <AlignVerticalJustifyEnd size={15} /> },
];
type Patch<T> = (patch: Partial<T>, key: string) => void;

export function TextStyleEditor({ style: s, onChange }: { style: TextStyle; onChange: Patch<TextStyle> }) {
  const fonts: string[] = FONT_FAMILIES.some((f) => f === s.fontFamily) ? [...FONT_FAMILIES] : [s.fontFamily, ...FONT_FAMILIES];
  const flag = (k: 'bold' | 'italic' | 'underline' | 'uppercase', label: string, icon: typeof Bold) => <IconButton icon={icon} label={label} aria-pressed={s[k]} onClick={() => onChange({ [k]: !s[k] }, k)} />;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-[1fr_72px] gap-2">
        <Select aria-label="Font" value={s.fontFamily} onChange={(fontFamily) => onChange({ fontFamily }, 'font')} options={fonts.map((f) => [f, f] as const)} />
        <NumberInput aria-label="Font size" value={s.fontSize} min={8} max={400} step={2} onChange={(fontSize) => onChange({ fontSize }, 'size')} />
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {flag('bold', 'Bold', Bold)}{flag('italic', 'Italic', Italic)}{flag('underline', 'Underline', Underline)}{flag('uppercase', 'Capitals', CaseUpper)}
        <ColorInput className="ml-auto w-32" label="Text colour" value={s.color} onChange={(color) => onChange({ color }, 'color')} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Segmented label="Text alignment" value={s.align} onChange={(align) => onChange({ align }, 'align')} options={[...alignOptions, { value: 'justify' as const, label: 'Justify', icon: <AlignJustify size={15} /> }]} />
        <Segmented label="Vertical alignment" value={s.vAlign} onChange={(vAlign) => onChange({ vAlign }, 'valign')} options={vAlignOptions} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Line spacing">{(id) => <NumberInput id={id} value={s.lineHeight} min={0.7} max={3} step={0.05} onChange={(lineHeight) => onChange({ lineHeight }, 'lh')} />}</Field>
        <Field label="Letter spacing">{(id) => <NumberInput id={id} value={s.letterSpacing} min={-20} max={100} onChange={(letterSpacing) => onChange({ letterSpacing }, 'ls')} />}</Field>
      </div>
      <Switch label="Shadow" checked={s.shadow.enabled} onChange={(enabled) => onChange({ shadow: { ...s.shadow, enabled } }, 'shadow')} />
      {s.shadow.enabled && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Across">{(id) => <NumberInput id={id} value={s.shadow.x} min={-100} max={100} onChange={(x) => onChange({ shadow: { ...s.shadow, x } }, 'sx')} />}</Field>
          <Field label="Down">{(id) => <NumberInput id={id} value={s.shadow.y} min={-100} max={100} onChange={(y) => onChange({ shadow: { ...s.shadow, y } }, 'sy')} />}</Field>
          <Field label="Blur">{(id) => <NumberInput id={id} value={s.shadow.blur} min={0} max={100} onChange={(blur) => onChange({ shadow: { ...s.shadow, blur } }, 'sb')} />}</Field>
          <Field label="Colour">{() => <ColorInput label="Shadow colour" value={s.shadow.color} onChange={(color) => onChange({ shadow: { ...s.shadow, color } }, 'sc')} />}</Field>
        </div>
      )}
      <Switch label="Outline" checked={s.outline.enabled} onChange={(enabled) => onChange({ outline: { ...s.outline, enabled } }, 'outline')} />
      {s.outline.enabled && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Width">{(id) => <NumberInput id={id} value={s.outline.width} min={0} max={40} onChange={(width) => onChange({ outline: { ...s.outline, width } }, 'ow')} />}</Field>
          <Field label="Colour">{() => <ColorInput label="Outline colour" value={s.outline.color} onChange={(color) => onChange({ outline: { ...s.outline, color } }, 'oc')} />}</Field>
        </div>
      )}
    </div>
  );
}

export function BoxEditor({ box, onChange }: { box: Box; onChange: Patch<Box> }) {
  const item = (k: keyof Box, label: string, min: number, max: number) => <Field label={label}>{(id) => <NumberInput id={id} value={Math.round(box[k])} min={min} max={max} step={1} onChange={(v) => onChange({ [k]: v }, k)} />}</Field>;
  return <div className="grid grid-cols-4 gap-2">{item('x', 'X', -8000, 8000)}{item('y', 'Y', -8000, 8000)}{item('width', 'Width', 1, 16000)}{item('height', 'Height', 1, 16000)}</div>;
}

export const bgTypes = [['none', 'None'], ['solid', 'Colour'], ['gradient', 'Gradient'], ['image', 'Picture'], ['video', 'Video loop']] as const;
type BgType = Background['type'];

async function make(type: BgType, from: Background): Promise<Background | null> {
  if (type === 'none') return { type };
  if (type === 'solid') return { type, color: from.type === 'gradient' ? from.stops[0]!.color.slice(0, 7) : '#101418' };
  if (type === 'gradient') return { type, angle: 160, stops: [{ color: from.type === 'solid' ? from.color : '#24303C', at: 0 }, { color: '#0C1014', at: 100 }] };
  const asset = await pickMedia({ title: type === 'image' ? 'Choose a background picture' : 'Choose a background video', types: [type] });
  if (!asset) return null;
  const dim = 'dim' in from ? from.dim : 0.35;
  return type === 'image' ? { type, mediaId: asset.id, fit: 'cover', dim } : { type, mediaId: asset.id, fit: 'cover', dim, loop: true };
}

export function BackgroundEditor({ background: b, onChange }: { background: Background; onChange: (b: Background, key: string) => void }) {
  const media = useData((s) => s.media);
  const to = async (type: BgType) => { const next = await make(type, b); if (next) onChange(next, 'bg-type'); };
  return (
    <div className="flex flex-col gap-2.5">
      <Select aria-label="Background type" value={b.type} onChange={(t) => void to(t)} options={bgTypes} />
      {b.type === 'solid' && <ColorInput label="Background colour" value={b.color} onChange={(color) => onChange({ ...b, color }, 'bg-color')} />}
      {b.type === 'gradient' && (
        <>
          {b.stops.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_72px_28px] gap-2">
              <ColorInput label={`Gradient colour ${i + 1}`} value={s.color} onChange={(color) => onChange({ ...b, stops: b.stops.map((x, j) => (j === i ? { ...x, color } : x)) }, `bg-stop${i}`)} />
              <NumberInput aria-label={`Position of colour ${i + 1}`} suffix="%" value={s.at} min={0} max={100} onChange={(at) => onChange({ ...b, stops: b.stops.map((x, j) => (j === i ? { ...x, at } : x)) }, `bg-at${i}`)} />
              <IconButton icon={Trash2} label="Remove colour" disabled={b.stops.length <= 2} onClick={() => onChange({ ...b, stops: b.stops.filter((_, j) => j !== i) }, 'bg-del')} />
            </div>
          ))}
          <div className="flex items-end gap-2">
            <Field label="Angle" className="w-24">{(id) => <NumberInput id={id} suffix="°" value={b.angle} min={0} max={360} step={5} onChange={(angle) => onChange({ ...b, angle }, 'bg-angle')} />}</Field>
            <Button variant="ghost" disabled={b.stops.length >= 6} onClick={() => onChange({ ...b, stops: [...b.stops, { color: '#445566', at: 100 }] }, 'bg-add')}><Plus size={14} />Add colour</Button>
          </div>
        </>
      )}
      {(b.type === 'image' || b.type === 'video') && (
        <>
          <button type="button" onClick={() => void to(b.type)} className="flex items-center gap-2 rounded-sm border border-line bg-raised p-1 text-left hover:bg-hover">
            <MediaThumb asset={media.find((m) => m.id === b.mediaId)} className="h-10 w-16 rounded-[3px] object-cover" />
            <span className="min-w-0 flex-1"><span className="block truncate">{media.find((m) => m.id === b.mediaId)?.name ?? 'File is missing'}</span><span className="text-xs text-muted">Choose another</span></span>
          </button>
          <Field label={`Darken: ${Math.round(b.dim * 100)}%`}>{(id) => <Range id={id} value={b.dim} step={0.05} onChange={(dim) => onChange({ ...b, dim }, 'bg-dim')} />}</Field>
          <Field label="Fit">{(id) => <Select id={id} value={b.fit} onChange={(fit) => onChange({ ...b, fit }, 'bg-fit')} options={fitOptions} />}</Field>
        </>
      )}
    </div>
  );
}
export const fitOptions = [['cover', 'Fill and crop'], ['contain', 'Show all'], ['fill', 'Stretch']] as const;

export function TransitionEditor({ transition: t, onChange }: { transition: Transition; onChange: (t: Transition, key: string) => void }) {
  return (
    <div className="grid grid-cols-[1fr_96px] gap-2">
      <Field label="Transition">{(id) => <Select id={id} value={t.type} onChange={(type) => onChange({ ...t, type }, 'tr')} options={[['cut', 'Cut'], ['fade', 'Fade through black'], ['crossfade', 'Crossfade'], ['slide', 'Slide']]} />}</Field>
      <Field label="Milliseconds">{(id) => <NumberInput id={id} value={t.durationMs} min={0} max={5000} step={50} disabled={t.type === 'cut'} onChange={(durationMs) => onChange({ ...t, durationMs }, 'trd')} />}</Field>
    </div>
  );
}
