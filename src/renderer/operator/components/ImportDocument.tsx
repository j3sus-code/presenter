import { FileImage, FilePenLine } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { ImportSummary, OpenedDocument } from '@shared/contract';
import { t, tn } from '@shared/i18n';
import { api, errorText } from '@/lib/api';
import { cn } from '@/lib/cn';
import { importDocument, openImported, pagesProblem, whyNoPictures } from '@/lib/documents';
import { Button } from './ui/button';
import { Field, Input } from './ui/input';
import { Dialog } from './ui/overlay';
import { Switch } from './ui/toggle';

type Mode = 'pictures' | 'editable';
type Step = { at: 'form'; problem: string | null } | { at: 'working'; done: number; total: number; stopping: boolean } | { at: 'done'; result: ImportSummary };

function Choice({ icon: Icon, title, body, chosen, why, onChoose, testId }: { icon: typeof FileImage; title: string; body: string; chosen: boolean; why: string | null; onChoose: () => void; testId: string }) {
  return (
    <button type="button" role="radio" aria-checked={chosen} disabled={!!why} onClick={onChoose} data-testid={testId}
      className={cn('flex w-full items-start gap-3 rounded-sm border border-line px-3 py-2.5 text-left enabled:hover:bg-hover', chosen && 'border-ink bg-raised')}>
      <Icon size={18} className={cn('mt-0.5 shrink-0 text-muted', chosen && 'text-ink')} aria-hidden />
      <span className="min-w-0"><span className={cn('block font-semibold', why && 'text-muted')}>{title}</span><span className="block text-muted">{body}</span>{why && <span className="mt-1 block text-ink">{why}</span>}</span>
    </button>
  );
}

/** How a PDF or PowerPoint file becomes a presentation. Stays open, with its progress, until the work is done. */
export function ImportDocument({ doc, onClose }: { doc: OpenedDocument; onClose: () => void }) {
  const noPictures = whyNoPictures(doc);
  const [mode, setMode] = useState<Mode>(noPictures ? 'editable' : 'pictures');
  const [pages, setPages] = useState('');
  const [steps, setSteps] = useState(true);
  const [step, setStep] = useState<Step>({ at: 'form', problem: null });
  const running = useRef(false);
  const cancelled = useRef(false);
  const bad = pagesProblem(pages, doc.pages);
  useEffect(() => api.on('documents.progress', (p) => { if (p.ticket === doc.ticket) setStep((s) => (s.at === 'working' ? { ...s, done: p.done, total: p.total } : s)); }), [doc.ticket]);

  const start = async () => {
    // A ref, not state: a second press can come before the next drawing.
    if (running.current || bad) return;
    running.current = true;
    setStep({ at: 'working', done: 0, total: doc.pages ?? 0, stopping: false });
    try {
      const result = await api.documents.import({ ticket: doc.ticket, mode, pages: pages.trim() || null, steps: mode === 'editable' && steps });
      if (result.warnings.length) { setStep({ at: 'done', result }); return; }
      onClose();
      toast.success(t('Imported "{name}".', { name: result.names[0] ?? doc.fileName }));
      await openImported(result);
    } catch (e) {
      running.current = false;
      if (cancelled.current) { onClose(); toast.info(t('The import was cancelled. Nothing was added.')); } else setStep({ at: 'form', problem: errorText(e) });
    }
  };
  const cancel = () => { cancelled.current = true; setStep((s) => (s.at === 'working' ? { ...s, stopping: true } : s)); void api.documents.cancel(doc.ticket).catch(() => undefined); };
  const close = () => {
    if (step.at === 'working') return;
    onClose();
    if (step.at === 'done') void openImported(step.result);
    else void api.documents.cancel(doc.ticket).catch(() => undefined);
  };

  let body: ReactNode;
  let footer: ReactNode;
  if (step.at === 'working') {
    const known = step.total > 0;
    const text = step.stopping ? t('Stopping…') : known && step.done > 0 ? t('Page {n} of {total}', { n: step.done, total: step.total }) : t('Preparing the file. This can take a minute.');
    body = <div className="py-6"><p role="status" className="mb-2" data-testid="import-status">{text}</p><progress aria-label={t('Import progress')} className="progress w-full" {...(known && step.done > 0 ? { value: step.done, max: step.total } : {})} /></div>;
    footer = <Button size="md" disabled={step.stopping} onClick={cancel} data-testid="import-cancel">{t('Cancel import')}</Button>;
  } else if (step.at === 'done') {
    body = (
      <>
        <p className="mb-2">{tn(step.result.warnings.length, 'The presentation is ready. {n} thing did not come across:', 'The presentation is ready. {n} things did not come across:')}</p>
        <ul className="max-h-[40vh] list-disc overflow-y-auto rounded-sm border border-line py-2 pl-7 pr-3 text-muted" data-testid="import-warnings">{step.result.warnings.map((w, i) => <li key={i} className="py-0.5">{w}</li>)}</ul>
        {mode === 'editable' && !noPictures && <p className="mt-3 text-muted">{t('To have it look exactly like the original, import it again as exact pictures.')}</p>}
      </>
    );
    footer = <Button size="md" variant="primary" autoFocus onClick={close} data-testid="import-open">{t('Open the presentation')}</Button>;
  } else {
    body = (
      <form id="import-document" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        {step.problem && <p role="alert" className="rounded-sm border border-warn/50 px-3 py-2 text-warn" data-testid="import-problem">{step.problem}</p>}
        <div role="radiogroup" aria-label={t('How to import')} className="flex flex-col gap-2">
          <Choice icon={FileImage} title={t('Exact pictures')} body={t('Looks exactly like the original. The words cannot be changed here.')} why={noPictures} chosen={mode === 'pictures'} onChoose={() => setMode('pictures')} testId="import-pictures" />
          <Choice icon={FilePenLine} title={t('Editable')} body={t('Text, pictures and tables you can change. The look is only roughly the same.')} why={doc.type === 'pdf' ? t('A PDF can only come in as pictures.') : null} chosen={mode === 'editable'} onChoose={() => setMode('editable')} testId="import-editable" />
        </div>
        <Field label={doc.type === 'pdf' ? t('Pages') : t('Slides to import')} error={bad} hint={doc.pages ? t('Empty means all {n}.', { n: doc.pages }) : t('Empty means all.')} className="w-64">{(id) => <Input id={id} value={pages} maxLength={200} placeholder="1-5, 8" aria-invalid={!!bad} onChange={(e) => { setPages(e.target.value); setStep({ at: 'form', problem: null }); }} data-testid="import-pages" />}</Field>
        {mode === 'editable' && <Switch label={t('One slide per click')} hint={t('Things that appear one after another in PowerPoint become slides of their own.')} checked={steps} onChange={setSteps} testId="import-steps" />}
      </form>
    );
    footer = <><Button size="md" onClick={close}>{t('Cancel')}</Button>{step.problem ? <Button size="md" variant="primary" onClick={() => { onClose(); void importDocument(); }} data-testid="import-again">{t('Open the file again…')}</Button>
      : <Button size="md" variant="primary" type="submit" form="import-document" disabled={!!bad} data-testid="import-start">{t('Import')}</Button>}</>;
  }
  return <Dialog open onClose={close} title={step.at === 'done' ? t('Imported, with notes') : t('Import "{name}"', { name: doc.fileName })} width={540} testId="import-dialog" footer={footer}>{body}</Dialog>;
}
