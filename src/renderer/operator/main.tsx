import { t } from '@shared/i18n';
import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '../render/fonts.css';
import '../styles/operator.css';
import { App } from './App';
import { Button } from './components/ui/button';
import { errorText } from './lib/api';
import { startImportProgress } from './lib/importing';
import { handleKey, handleKeyFirst } from './lib/keyboard';
import { startData } from './stores/data';
import { confirm } from './stores/dialogs';
import { presentationDoc, serviceDoc, startDocuments } from './stores/documents';
import { startDocumentProgress } from './stores/importing';
import { startLive } from './stores/live';
import { startMusic } from './stores/music';
import { startNetwork } from './stores/network';
import { startSharing } from './stores/sharing';
import { activeGuard, passGuard } from './stores/nav';
import { startWorkspace } from './stores/workspace';

class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  override state = { error: null };
  static getDerivedStateFromError = (e: unknown) => ({ error: errorText(e) });
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <h1 className="text-lg font-semibold">{t('The control window ran into a problem')}</h1>
        <p className="max-w-md text-muted">{t('The audience screen is not affected and your work is saved. Reload to continue where you were.')}</p>
        <p className="text-xs text-muted">{this.state.error}</p>
        <Button variant="primary" size="md" onClick={() => location.reload()}>{t('Reload')}</Button>
      </div>
    );
  }
}

/** Closing waits for autosaves and asks about anything that needs an explicit Save. */
let closing = false;
window.addEventListener('beforeunload', (e) => {
  const docs = [presentationDoc, serviceDoc];
  const busy = docs.some((d) => d.use.getState().status !== 'saved');
  if (closing || (!busy && !activeGuard())) return;
  e.preventDefault();
  void (async () => {
    if (!(await passGuard())) return;
    const ok = (await Promise.all(docs.map((d) => d.flush()))).every(Boolean);
    if (!ok && !(await confirm({ title: t('Close without saving?'), body: t('The latest changes could not be saved: {error}', { error: docs.map((d) => d.use.getState().error).filter(Boolean).join(' ') }), confirm: t('Close anyway'), danger: true }))) return;
    closing = true;
    window.close();
  })();
});

window.addEventListener('keydown', handleKeyFirst, true);
window.addEventListener('keydown', handleKey);
startImportProgress();
startDocumentProgress();
await Promise.all([startData(), startLive(), startMusic(), startNetwork(), startSharing()]);
startWorkspace();
startDocuments();
createRoot(document.getElementById('root')!).render(<Boundary><App /></Boundary>);
