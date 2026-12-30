import { t } from '@shared/i18n';
import { lazy, Suspense, useEffect, useState } from 'react';
import { toast, Toaster } from 'sonner';
import { LoaderCircle, Upload } from 'lucide-react';
import { DeletionQuestion } from './components/sharing';
import { Loading } from './components/ui/misc';
import { TipProvider } from './components/ui/overlay';
import { focusMain } from './lib/focus';
import { importDropped } from './lib/importing';
import { useData } from './stores/data';
import { onAirSlide, refreshDisplays, slideMedia, useLive } from './stores/live';
import { useNav, type Page } from './stores/nav';
import { DialogHost } from './shell/DialogHost';
import { ImportCard } from './shell/ImportCard';
import { LiveBar } from './shell/LiveBar';
import { Sidebar } from './shell/Sidebar';
import { TopBar } from './shell/TopBar';
import { HomePage } from './features/home/HomePage';
import { WorkspacePage } from './features/workspace/WorkspacePage';

const pages: Record<Page, React.ComponentType> = {
  home: HomePage,
  workspace: WorkspacePage,
  services: lazy(() => import('./features/services/ServicesPage').then((m) => ({ default: m.ServicesPage }))),
  presentations: lazy(() => import('./features/presentations/PresentationsPage').then((m) => ({ default: m.PresentationsPage }))),
  songs: lazy(() => import('./features/songs/SongsPage').then((m) => ({ default: m.SongsPage }))),
  bible: lazy(() => import('./features/bible/BiblePage').then((m) => ({ default: m.BiblePage }))),
  media: lazy(() => import('./features/media/MediaPage').then((m) => ({ default: m.MediaPage }))),
  templates: lazy(() => import('./features/templates/TemplatesPage').then((m) => ({ default: m.TemplatesPage }))),
  announcements: lazy(() => import('./features/announcements/AnnouncementsPage').then((m) => ({ default: m.AnnouncementsPage }))),
  settings: lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))),
};

/** Files dropped anywhere are added to the media library. */
function DropTarget() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let leave: ReturnType<typeof setTimeout>;
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const dragover = (e: DragEvent) => { if (!files(e)) return; e.preventDefault(); setOver(true); clearTimeout(leave); leave = setTimeout(() => setOver(false), 200); };
    const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); const list = [...(e.dataTransfer?.files ?? [])]; if (list.length) void importDropped(list); };
    window.addEventListener('dragover', dragover);
    window.addEventListener('drop', drop);
    return () => { clearTimeout(leave); window.removeEventListener('dragover', dragover); window.removeEventListener('drop', drop); };
  }, []);
  if (!over) return null;
  return <div className="pointer-events-none fixed inset-0 z-60 grid place-items-center border-2 border-dashed border-ink bg-black/70"><p className="flex items-center gap-3 text-lg font-semibold"><Upload size={22} aria-hidden />{t('Drop to add to the media library')}</p></div>;
}

export function App() {
  const page = useNav((s) => s.page);
  // Everything below is drawn again in the new language, without losing what is open or half typed.
  const language = useData((s) => s.settings.language);
  // Displays without a name of their own are numbered in words by the main process.
  useEffect(() => { void refreshDisplays(); }, [language]);
  const Current = pages[page];
  useEffect(() => { if (document.activeElement === document.body) focusMain(); }, [page]);
  useEffect(() => {
    if (!sessionStorage.getItem('restored')) return;
    sessionStorage.removeItem('restored');
    toast.success(t('Backup restored.'));
  }, []);
  const transport = useLive((s) => !!slideMedia(onAirSlide(s.state)));
  return (
    <TipProvider delayDuration={500}>
      <div className="flex h-full flex-col">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <Sidebar />
          <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none" data-testid={`page-${page}`}><Suspense fallback={<Loading />}><Current /></Suspense></main>
        </div>
        <LiveBar />
      </div>
      <DialogHost />
      <DeletionQuestion />
      <ImportCard raised={transport} />
      <DropTarget />
      <Toaster position="bottom-right" containerAriaLabel={t('Notifications')} offset={{ bottom: transport ? 184 : 136, right: 16 }} theme="dark" visibleToasts={3} icons={{ loading: <LoaderCircle size={16} className="animate-spin text-muted" /> }} toastOptions={{ unstyled: true, classNames: { toast: 'flex w-[340px] items-start gap-2.5 rounded-md border border-line bg-raised px-3.5 py-3 text-sm text-ink', icon: 'mt-0.5 shrink-0', description: 'text-muted', error: '[&_[data-icon]]:text-warn', warning: '[&_[data-icon]]:text-warn' } }} />
    </TipProvider>
  );
}
