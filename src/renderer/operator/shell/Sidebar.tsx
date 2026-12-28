import { BookOpen, CornerUpLeft, CalendarDays, GalleryThumbnails, Home, Image, LayoutTemplate, Megaphone, Music2, Presentation, Settings, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Tip } from '@/components/ui/overlay';
import { cn } from '@/lib/cn';
import { useLive } from '@/stores/live';
import { go, useNav, type Page } from '@/stores/nav';
import { backToService, placeIndex, sameSource, useInterrupted, usePlaylist } from '@/stores/workspace';

const items: [Page, string, LucideIcon][] = [
  ['home', 'Home', Home], ['services', 'Service Planner', CalendarDays], ['presentations', 'Presentations', Presentation], ['songs', 'Songs', Music2], ['bible', 'Bible', BookOpen],
  ['media', 'Media Library', Image], ['templates', 'Templates', LayoutTemplate], ['announcements', 'Announcements', Megaphone], ['settings', 'Settings', Settings],
];

export function useCollapsed(): boolean {
  const choice = useNav((s) => s.collapsed);
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1280);
  useEffect(() => { const f = () => setNarrow(window.innerWidth < 1280); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return choice ?? narrow;
}

export function Sidebar() {
  const page = useNav((s) => s.page);
  const collapsed = useCollapsed();
  const playlist = usePlaylist();
  const onAir = useLive((s) => !!s.state?.live && sameSource(playlist, s.state.playlist));
  const dark = useLive((s) => s.dark);
  const place = useInterrupted();
  const item = (id: Page | 'back', label: string, Icon: LucideIcon, sub?: string) => {
    const current = page === id;
    const button = (
      <button type="button" onClick={() => void (id === 'back' ? backToService() : go(id))} aria-current={current ? 'page' : undefined} aria-label={sub ? `${label}: ${sub}` : label} data-testid={id === 'back' ? 'service-back' : `nav-${id}`}
        className={cn('relative flex min-h-9 w-full items-center gap-3 rounded-sm px-2.5 text-left text-muted transition-colors hover:bg-hover hover:text-ink', current && 'bg-raised text-ink before:absolute before:-left-2 before:inset-y-1.5 before:w-0.5 before:bg-ink', collapsed && 'justify-center px-0')}>
        <Icon size={17} strokeWidth={1.8} className="shrink-0" aria-hidden />
        {!collapsed && <span className="min-w-0"><span className="block truncate">{label}</span>{sub && <span className="block truncate pb-1 text-xs text-muted">{sub}</span>}</span>}
      </button>
    );
    return <li key={id}>{collapsed ? <Tip label={sub ? `${label}: ${sub}` : label} side="right">{button}</Tip> : button}</li>;
  };
  return (
    <nav aria-label="Main" className={cn('flex shrink-0 flex-col border-r border-line bg-panel p-2', collapsed ? 'w-13' : 'w-48')}>
      <ul className="flex flex-col gap-0.5">{items.map(([id, label, icon]) => item(id, label, icon))}</ul>
      {(playlist || place) && <ul className="mt-2 flex flex-col gap-0.5 border-t border-line pt-2">{playlist && item('workspace', !onAir ? 'Loaded slides' : dark ? 'Slides, not showing' : 'Slides, on air', GalleryThumbnails, playlist.title)}{place && item('back', `Back to ${place.name}`, CornerUpLeft, `Slide ${placeIndex(place) + 1} of ${place.count}`)}</ul>}
    </nav>
  );
}
