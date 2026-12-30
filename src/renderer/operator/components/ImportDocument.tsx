import { FileImage, FilePenLine } from 'lucide-react';
import { useState } from 'react';
import type { ImportSummary, OpenedDocument } from '@shared/contract';
import { t, tn } from '@shared/i18n';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { pagesProblem, whyNoPictures } from '@/lib/documents';
import { openResult, runImport } from '@/stores/importing';
import { Button } from './ui/button';
import { Field, Input } from './ui/input';
import { Dialog } from './ui/overlay';
import { Switch } from './ui/toggle';

type Mode = 'pictures' | 'editable';

function Choice({ icon: Icon, title, body, chosen, why, onChoose, testId }: { icon: typeof FileImage; title: string; body: string; chosen: boolean; why: string | null; onChoose: () => void; testId: string }) {
  return (
    <button type="button" role="radio" aria-checked={chosen} disabled={!!why} onClick={onChoose} data-testid={testId}
      className={cn('flex w-full items-start gap-3 rounded-sm border border-line px-3 py-2.5 text-left enabled:hover:bg-hover', chosen && 'border-ink bg-raised')}>
      <Icon size={18} className={cn('mt-0.5 shrink-0 text-muted', chosen && 'text-ink')} aria-hidden />
      <span className="min-w-0"><span className={cn('block font-semibold', why && 'text-muted')}>{title}</span><span className="block text-muted">{body}</span>{why && <span className="mt-1 block text-ink">{why}</span>}</span>
    </button>
  );
}

/** How a PDF or PowerPoint file becomes a presentation. The work itself goes on beside the page: see ImportCard. */
export function ImportDocument({ doc, onClose }: { doc: OpenedDocument; onClose: () => void }) {
  const noPictures = whyNoPictures(doc);
  const [mode, setMode] = useState<Mode>(noPictures ? 'editable' : 'pictures');
  const [pages, setPages] = useState('');
  const [steps, setSteps] = useState(true);
  const bad = pagesProblem(pages, doc.pages);
  // runImport does nothing while an import runs, so a double click starts one.
  const start = () => { if (bad) return; onClose(); void runImport(doc, { mode, pages: pages.trim() || null, steps: mode === 'editable' && steps }); };
  const close = () => { onClose(); void api.documents.cancel(doc.ticket).catch(() => undefined); };
  return (
    <Dialog beside open onClose={close} title={t('Import "{name}"', { name: doc.fileName })} width={540} testId="import-dialog"
      footer={<><Button size="md" onClick={close}>{t('Cancel')}</Button><Button size="md" variant="primary" type="submit" form="import-document" disabled={!!bad} data-testid="import-start">{t('Import')}</Button></>}>
      <form id="import-document" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); start(); }}>
        <div role="radiogroup" aria-label={t('How to import')} className="flex flex-col gap-2">
          <Choice icon={FileImage} title={t('Exact pictures')} body={t('Looks exactly like the original. The words cannot be changed here.')} why={noPictures} chosen={mode === 'pictures'} onChoose={() => setMode('pictures')} testId="import-pictures" />
          <Choice icon={FilePenLine} title={t('Editable')} body={t('Text, pictures and tables you can change. The look is only roughly the same.')} why={doc.type === 'pdf' ? t('A PDF can only come in as pictures.') : null} chosen={mode === 'editable'} onChoose={() => setMode('editable')} testId="import-editable" />
        </div>
        <Field label={doc.type === 'pdf' ? t('Pages') : t('Slides to import')} error={bad} hint={doc.pages ? t('Empty means all {n}.', { n: doc.pages }) : t('Empty means all.')} className="w-64">{(id) => <Input id={id} value={pages} maxLength={200} placeholder="1-5, 8" aria-invalid={!!bad} onChange={(e) => setPages(e.target.value)} data-testid="import-pages" />}</Field>
        {mode === 'editable' && <Switch label={t('One slide per click')} hint={t('Things that appear one after another in PowerPoint become slides of their own.')} checked={steps} onChange={setSteps} testId="import-steps" />}
      </form>
    </Dialog>
  );
}

const List = ({ items, testId }: { items: string[]; testId: string }) => <ul className="max-h-[32vh] list-disc overflow-y-auto rounded-sm border border-line py-2 pl-7 pr-3 text-muted" data-testid={testId}>{items.map((w, i) => <li key={i} className="py-0.5">{w}</li>)}</ul>;

/** What was lost, apart from what is only good to know. */
export function ImportResult({ result, pictures, onClose }: { result: ImportSummary; pictures: boolean; onClose: () => void }) {
  const { warnings, notes = [] } = result;
  const open = () => { onClose(); openResult(result); };
  return (
    <Dialog beside open onClose={open} title={t('Imported, with notes')} width={540} testId="import-dialog" footer={<Button size="md" variant="primary" autoFocus onClick={open} data-testid="import-open">{t('Open the presentation')}</Button>}>
      {notes.length > 0 && <div className="mb-4"><p className="mb-2">{t('Good to know:')}</p><List items={notes} testId="import-notes" /></div>}
      {warnings.length > 0 && <><p className="mb-2">{tn(warnings.length, 'The presentation is ready. {n} thing did not come across:', 'The presentation is ready. {n} things did not come across:')}</p><List items={warnings} testId="import-warnings" /></>}
      {pictures && warnings.length > 0 && <p className="mt-3 text-muted">{t('To have it look exactly like the original, import it again and choose "{choice}".', { choice: t('Exact pictures') })}</p>}
    </Dialog>
  );
}
