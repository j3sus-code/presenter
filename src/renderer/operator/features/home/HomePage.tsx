import { t, tn } from '@shared/i18n';
import { BookOpen, CalendarDays, ChevronRight, Circle, CircleCheck, FileText, Megaphone, Music2, Play, Presentation, type LucideIcon } from 'lucide-react';
import type { Service } from '@shared/model';
import { Button } from '@/components/ui/button';
import { Heading, LoadError, Loading, Warning } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ago, clock, longDate, parseDate, shownName, timeOf, titles } from '@/lib/format';
import { useQuery } from '@/lib/query';
import { useData } from '@/stores/data';
import { openDialog } from '@/stores/dialogs';
import { resumePrevious, useLive } from '@/stores/live';
import { go, goWith } from '@/stores/nav';
import { loadRun, loadService, showLive } from '@/stores/workspace';
import { openRecent } from '@/shell/TopBar';
import { CountdownToStart } from '@/shell/tools/CountdownToStart';

export function nextService(all: Service[]): Service | null {
  const today = new Date().setHours(0, 0, 0, 0);
  const dated = all.filter((s) => !s.isTemplate && s.date && parseDate(s.date).getTime() >= today).sort((a, b) => parseDate(a.date!).getTime() - parseDate(b.date!).getTime());
  return dated[0] ?? null;
}
const hasTime = (iso: string) => iso.length > 10;

function when(iso: string): string {
  const days = Math.round((new Date(parseDate(iso)).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  const day = days === 0 ? t('Today') : days === 1 ? t('Tomorrow') : longDate(iso);
  return hasTime(iso) ? t('{day} at {time}', { day, time: timeOf(parseDate(iso)) }) : day;
}

function NextService({ service: s }: { service: Service }) {
  const total = s.items.reduce((n, i) => n + i.durationSec, 0);
  return (
    <section aria-labelledby="next-service" className="flex min-h-0 flex-col">
      <p className="text-muted">{t('Next service: {when}', { when: when(s.date!) })}</p>
      <h2 id="next-service" className="mt-1 text-xl font-semibold">{shownName(s.name)}</h2>
      <p className="mt-0.5 text-muted">{total > 0 ? tn(s.items.length, '{n} item, {time} planned', '{n} items, {time} planned', { time: clock(total) }) : tn(s.items.length, '{n} item', '{n} items')}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" size="md" disabled={!s.items.length} onClick={() => void loadService(s.id)} data-testid="home-start-service"><Play size={15} aria-hidden />{t('Start service')}</Button>
        <Button size="md" onClick={() => void go('services', s.id)}>{t('Open plan')}</Button>
        <CountdownToStart size="md" start={hasTime(s.date!) ? parseDate(s.date!) : null} />
      </div>
      <ol className="mt-5 min-h-0 overflow-y-auto border-t border-line">
        {s.items.map((i, n) => (
          <li key={i.id} className="flex min-h-9 items-center gap-4 border-b border-line">
            <span className="w-5 text-right tabular-nums text-muted">{n + 1}</span><span className="min-w-0 flex-1 truncate">{shownName(i.title)}</span>
            <span className="text-muted">{i.type === 'segment' ? (titles.segment[i.segment] === shownName(i.title) ? '' : titles.segment[i.segment]) : titles.item[i.type]}</span>
            <span className="w-12 text-right tabular-nums text-muted">{i.durationSec ? clock(i.durationSec) : ''}</span>
          </li>
        ))}
        {!s.items.length && <li className="py-6 text-muted">{t('Nothing planned yet. Open the plan to add songs, readings and slides.')}</li>}
      </ol>
    </section>
  );
}

/** Shown until the first service exists. Each line ticks itself off. */
function GettingReady() {
  const settings = useData((s) => s.settings);
  const displays = useLive((s) => s.displays);
  const steps: [string, string, boolean, () => void][] = [
    [t('Name your church and add its logo'), t('The logo can cover the screen at any moment'), !!settings.churchName && !!settings.logoMediaId, () => void go('settings', 'general')],
    [t('Connect the projector or TV'), displays.length > 1 ? t('A second display is connected') : t('Extend the desktop to it, so you keep your own screen'), displays.length > 1, () => void go('settings', 'output')],
    [t('Bring in your songs and slides'), t('Text, OpenLyrics and PowerPoint files'), false, () => void go('songs')],
    [t('Try it out'), t('Present a song and step through it with the arrow keys'), false, () => void goWith('songs', 'search')],
  ];
  return (
    <section className="mt-9 max-w-2xl">
      <h3 className="mb-1 font-semibold">{t('Before the first service')}</h3>
      <ul className="border-t border-line">
        {steps.map(([title, note, done, run]) => (
          <li key={title} className="border-b border-line"><button type="button" onClick={run} className="flex min-h-12 w-full items-center gap-3 rounded-sm px-1 text-left hover:bg-hover">
            {done ? <CircleCheck size={17} className="shrink-0 text-muted" aria-label={t('Done')} /> : <Circle size={17} className="shrink-0 text-muted" aria-hidden />}
            <span className="min-w-0 flex-1"><span className={cn('block', done && 'text-muted')}>{title}</span><span className="block text-xs text-muted">{note}</span></span><ChevronRight size={15} className="text-muted" aria-hidden />
          </button></li>
        ))}
      </ul>
    </section>
  );
}

const recentIcon = { presentation: Presentation, song: Music2, service: CalendarDays };

export function HomePage() {
  const church = useData((s) => s.settings.churchName);
  const previous = useLive((s) => s.previous);
  const live = useLive((s) => s.state?.live);
  const services = useQuery('list', ['services'], () => api.services.list());
  const recents = useQuery('recents', ['services', 'songs', 'presentations'], () => api.app.recents());
  const next = services.data && nextService(services.data);
  const action = (label: string, Icon: LucideIcon, run: () => void, testId: string) => (
    <li key={label}><button type="button" onClick={run} data-testid={testId} className="flex h-10 w-full items-center gap-3 rounded-sm px-2 text-left hover:bg-hover"><Icon size={17} strokeWidth={1.8} className="text-muted" aria-hidden />{label}</button></li>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-8 py-6">
      <h1 className="mb-5 text-lg font-semibold">{church || t('Home')}</h1>
      {previous && !live && (
        <Warning className="mb-6 py-3" action={<><Button onClick={() => void resumePrevious(false)} data-testid="session-discard">{t('Dismiss')}</Button><Button variant="primary" onClick={() => void resumePrevious(true).then(showLive)} data-testid="session-resume">{t('Resume live')}</Button></>}>
          <p className="font-medium">{t('"{name}" was interrupted while on air', { name: shownName(previous.title) })}</p>
          <p className="text-muted">{t('Slide {n} of {total}, {ago}. Resuming shows it on the audience screen again.', { n: previous.index + 1, total: previous.slideCount, ago: ago(previous.savedAt) })}</p>
        </Warning>
      )}
      <div className="grid min-h-0 max-w-6xl grid-cols-[minmax(0,1fr)_300px] gap-10">
        {services.error ? <LoadError message={services.error} onRetry={services.reload} /> : !services.data ? <Loading /> : next ? <NextService service={next} /> : (
          <section>
            <p className="text-muted">{t('Next service')}</p>
            <h2 className="mt-1 text-xl font-semibold">{t('Nothing planned yet')}</h2>
            <p className="mt-1 max-w-md text-muted">{t('Plan the order of a service with its songs, readings and slides. On the day, start it and move through everything from one place.')}</p>
            <div className="mt-4 flex gap-2"><Button variant="primary" size="md" onClick={() => void goWith('services', 'new')}>{t('Plan a service')}</Button><Button size="md" onClick={() => void go('services')}>{t('All services')}</Button></div>
            <GettingReady />
          </section>
        )}
        <div className="flex flex-col gap-7">
          <section>
            <Heading className="mb-1">{t('Start something')}</Heading>
            <ul className="-mx-2">
              {action(t('Look up a Bible passage'), BookOpen, () => void goWith('bible', 'reference'), 'quick-bible')}
              {action(t('Find a song'), Music2, () => void goWith('songs', 'search'), 'quick-song')}
              {action(t('New presentation'), FileText, () => openDialog({ type: 'new-presentation' }), 'quick-presentation')}
              {action(t('New service'), CalendarDays, () => void goWith('services', 'new'), 'quick-service')}
              {action(t('Show announcements'), Megaphone, () => void loadRun(() => api.announcements.toPlaylist(null)), 'quick-announcements')}
            </ul>
          </section>
          <section>
            <Heading className="mb-1">{t('Recent')}</Heading>
            {recents.data?.length ? (
              <ul className="-mx-2">
                {recents.data.slice(0, 8).map((r) => {
                  const Icon = recentIcon[r.type];
                  return <li key={r.type + r.id}><button type="button" onClick={() => void openRecent(r)} className="flex h-9 w-full items-center gap-3 rounded-sm px-2 text-left hover:bg-hover"><Icon size={17} strokeWidth={1.8} className="shrink-0 text-muted" aria-hidden /><span className="min-w-0 flex-1 truncate">{shownName(r.name)}</span><span className="shrink-0 text-xs text-muted">{ago(r.openedAt)}</span></button></li>;
                })}
              </ul>
            ) : <p className="text-muted">{t('Songs, services and presentations you open are listed here.')}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
