import type { ServiceItem } from '@shared/model';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/query';
import { useData } from '@/stores/data';

/** What the items of a service point at, to name them and to notice when something was deleted. */
export function useServiceRefs() {
  const songs = useQuery('all', ['songs'], () => api.songs.names({}));
  const pres = useQuery('all', ['presentations'], () => api.presentations.list({}));
  const ann = useQuery('all', ['announcements'], () => api.announcements.list());
  const bibles = useQuery('all', ['bible'], () => api.bible.translations());
  const media = useData((s) => s.media);
  const loaded = songs.data && pres.data && ann.data && bibles.data;
  /** The name of the thing behind an item. null when it was deleted, undefined while unknown or when there is nothing behind it. */
  const nameOf = (i: ServiceItem): string | null | undefined => {
    if (!loaded) return undefined;
    switch (i.type) {
      case 'segment': return undefined;
      case 'song': return songs.data!.find((s) => s.id === i.songId)?.title ?? null;
      case 'presentation': return pres.data!.find((p) => p.id === i.presentationId)?.name ?? null;
      case 'media': return media.find((m) => m.id === i.mediaId)?.name ?? null;
      case 'announcement': return i.announcementId ? (ann.data!.find((a) => a.id === i.announcementId)?.title ?? null) : undefined;
      case 'bible': return bibles.data!.find((x1) => x1.id === i.passage.translationId)?.name ?? null;
    }
  };
  /** "KJV / WEB" for a reading in two languages, null for one. */
  const bothCodes = (i: ServiceItem): string | null => {
    if (i.type !== 'bible' || !i.secondTranslationId || i.secondTranslationId === i.passage.translationId) return null;
    const code = (id: string) => bibles.data?.find((x) => x.id === id)?.code;
    const [first, second] = [code(i.passage.translationId), code(i.secondTranslationId)];
    return first && second ? `${first} / ${second}` : null;
  };
  const arrangementsOf = (songId: string) => songs.data?.find((s) => s.id === songId)?.arrangements ?? [];
  return { nameOf, bothCodes, arrangementsOf, translations: bibles.data ?? [] };
}
export type ServiceRefs = ReturnType<typeof useServiceRefs>;
