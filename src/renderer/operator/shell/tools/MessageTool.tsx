import { MessageSquareText, X } from 'lucide-react';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { t } from '@shared/i18n';
import type { LiveMessage } from '@shared/live';
import { Button, IconButton, keepFocus } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/input';
import { Segmented } from '@/components/ui/toggle';
import { act, api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { once } from '@/lib/once';
import { updateSettings, useData } from '@/stores/data';
import { output, useLive } from '@/stores/live';
import { closeTool, patchMessage, useTools } from '@/stores/tools';
import { focusTool, ToolPanel } from './parts';

const BAR_LIMIT = 120;
export const clearMessage = (): Promise<void> => output(api.overlay.clearMessage());

const durations = () => [{ value: '10', label: t('{n} s', { n: 10 }) }, { value: '30', label: t('{n} s', { n: 30 }) }, { value: '60', label: t('{n} min', { n: 1 }) }, { value: '', label: t('Until taken down') }];

/** Whole seconds until the message goes by itself. */
function useSecondsLeft(until: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (until === null) return; const timer = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(timer); }, [until]);
  return until === null ? null : Math.max(0, Math.ceil((until - now) / 1000));
}

function Form({ current }: { current: LiveMessage | null }) {
  const form = useTools((s) => s.message);
  const presets = useData((s) => s.settings.messagePresets);
  const black = useLive((s) => s.state?.screen === 'black');
  const text = form.text.trim();
  // A still bar has room for two lines; anything longer has to move.
  const long = form.style === 'bar' && text.length > BAR_LIMIT;
  const limit = form.style === 'bar' ? BAR_LIMIT : 300;
  const show = () => once('message', async () => {
    if (!text || long) return;
    const next = await act(api.overlay.showMessage({ ...form, text }));
    if (!next) return;
    await output(Promise.resolve(next));
    closeTool();
  });
  const keys = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!e.repeat) void show(); } };
  return (
    <>
      <Field label={t('Text for the congregation')} hint={t('Shown over the slide. Enter shows it.')}>
        {(id) => <Textarea id={id} rows={2} className="resize-none text-md" maxLength={300} value={form.text} placeholder={t('The owner of car 1234, please move it')} onFocus={(e) => e.target.select()} onChange={(e) => patchMessage({ text: e.target.value.replace(/\n/g, ' ') })} onKeyDown={keys} data-testid="message-text" />}
      </Field>
      {long
        ? <div role="alert" className="-mt-1.5 flex items-center gap-2 text-xs text-warn" data-testid="message-too-long"><p className="min-w-0 flex-1">{t('Too long to stand still: {n} of {limit} characters.', { n: text.length, limit })}</p><Button onClick={() => patchMessage({ style: 'ticker' })}>{t('Let it move')}</Button></div>
        : text.length > limit - 30 && <p className="-mt-1.5 text-right text-xs tabular-nums text-muted">{text.length} / {limit}</p>}
      {presets.length > 0 && (
        <div role="group" aria-label={t('Ready-made texts')}>
          <h3 className="mb-1 text-xs text-muted">{t('Ready-made texts')}</h3>
          <ul className="max-h-28 overflow-y-auto rounded-sm border border-line">
            {presets.map((p) => <li key={p} className="flex items-center border-b border-line last:border-b-0"><button type="button" onClick={() => patchMessage({ text: p })} title={p} className="h-7 min-w-0 flex-1 truncate px-2 text-left hover:bg-hover" data-testid="message-preset">{p}</button><IconButton icon={X} iconSize={13} label={t('Remove "{text}" from the ready-made texts', { text: p })} onClick={() => void updateSettings({ messagePresets: presets.filter((x) => x !== p) })} /></li>)}
          </ul>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Segmented stretch label={t('Place')} value={form.position} onChange={(position) => patchMessage({ position })} options={[{ value: 'top', label: t('At the top') }, { value: 'bottom', label: t('At the bottom') }]} />
        <Segmented stretch label={t('Movement')} value={form.style} onChange={(style) => patchMessage({ style })} options={[{ value: 'bar', label: t('Still') }, { value: 'ticker', label: t('Moving') }]} />
      </div>
      <Segmented stretch label={t('How long')} value={form.durationSec === null ? '' : String(form.durationSec)} onChange={(v) => patchMessage({ durationSec: v ? Number(v) : null })} options={durations()} />
      {form.style === 'ticker' && <p className="-mt-1 text-xs text-muted">{t('A moving message is always shown once in full, even if that takes longer.')}</p>}
      {black && <p className="text-xs text-warn">{t('The screen is black now. The message appears when you restore it.')}</p>}
      <div className="flex justify-between gap-2">
        <Button size="md" variant="ghost" className="px-1.5" disabled={!text || presets.includes(text) || presets.length >= 50} onClick={() => void updateSettings({ messagePresets: [...presets, text] })} data-testid="message-save">{t('Keep this text')}</Button>
        <Button size="md" variant="primary" disabled={!text || long} onClick={() => void show()} data-testid="message-show">{current ? t('Replace message') : t('Show message')}</Button>
      </div>
    </>
  );
}

export function MessageTool() {
  const message = useLive((s) => s.state?.message ?? null);
  const black = useLive((s) => s.state?.screen === 'black');
  const dark = useLive((s) => s.dark);
  const left = useSecondsLeft(message?.until ?? null);
  const hidden = black || dark;
  const state = hidden ? t('Message, hidden now') : left === null ? t('On screen until taken down') : t('On screen, {n} s left', { n: left });
  return (
    <div className="flex min-w-0 flex-1 basis-0 items-center gap-1.5" data-testid="message-zone">
      <ToolPanel tool="message" title={t('Message to the congregation')}
        trigger={<><MessageSquareText size={17} className={cn('shrink-0 text-muted', message && (hidden ? 'text-warn' : 'text-live'))} aria-hidden />
          {message ? <span className="min-w-0"><span className="block truncate font-medium" data-testid="message-current">{message.text}</span><span className={cn('block truncate text-xs tabular-nums text-muted', hidden && 'text-warn')}>{state}</span></span> : <span className="truncate">{t('Message')}</span>}</>}>
        <Form current={message} />
      </ToolPanel>
      {message && <button type="button" {...keepFocus} onClick={(e) => { const keys = e.currentTarget === document.activeElement; void clearMessage().then(() => { if (keys) focusTool('message'); }); }} aria-label={t('Take down the message')} data-testid="message-clear" className={cn('flex h-11 shrink-0 items-center gap-1.5 rounded-sm border border-live px-2.5 font-medium hover:bg-hover', hidden && 'border-warn')}><X size={15} aria-hidden />{t('Take down')}</button>}
    </div>
  );
}
