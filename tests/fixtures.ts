import { baseTextStyle, defaultTransition, uid, type Announcement, type Service, type Slide, type SlideElement, type Song, type SongSection } from '../src/shared/model';
import type { LiveGroup, Playlist } from '../src/shared/live';

const at = '2025-01-01T00:00:00.000Z';
export const slide = (id: string, patch: Partial<Slide> = {}): Slide => ({ id, label: id, background: { type: 'solid', color: '#101418' }, elements: [], transition: defaultTransition, autoAdvanceSec: null, notes: `secret ${id}`, ...patch });
export const textElement = (text: string): SlideElement => ({ type: 'text', id: uid(), x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, role: 'body', text, style: baseTextStyle });
export const imageElement = (mediaId: string): SlideElement => ({ type: 'image', id: uid(), x: 10, y: 20, width: 300, height: 200, rotation: 0, opacity: 1, role: 'content', mediaId, fit: 'cover', radius: 8 });
export const videoElement = (mediaId: string): SlideElement => ({ type: 'video', id: uid(), x: 0, y: 0, width: 1920, height: 1080, rotation: 0, opacity: 1, role: 'content', mediaId, fit: 'contain', loop: false, muted: false });

export function playlist(slides: Slide[], kind: LiveGroup['kind'] = 'song', sourceId = 'song-1'): Playlist {
  return { source: { type: 'song', id: sourceId }, title: 'Test', width: 1920, height: 1080, slides, warnings: [], groups: [{ id: 'g', title: 'Test', kind, segment: null, notes: '', start: 0, count: slides.length, music: null }] };
}
export const section = (id: string, text: string, kind: SongSection['kind'] = 'verse', label = id): SongSection => ({ id, kind, label, text, translation: '' });
export const song = (patch: Partial<Song> = {}): Song => ({ id: uid(), title: 'Test song', author: 'A. Writer', copyright: '© 2020 Church', ccli: '123', key: 'G', tempo: 90, category: 'Hymn', favorite: false, themeId: null, sections: [section('v1', 'one\ntwo'), section('c', 'three\nfour', 'chorus', 'Chorus')], arrangements: [], createdAt: at, updatedAt: at, ...patch });
export const announcement = (patch: Partial<Announcement> = {}): Announcement => ({ id: uid(), title: 'Picnic', body: 'Bring food', category: 'event', imageMediaId: null, themeId: null, displaySec: 8, startsAt: null, expiresAt: null, isTemplate: false, createdAt: at, updatedAt: at, ...patch });
export const service = (items: Service['items'], patch: Partial<Service> = {}): Service => ({ id: uid(), name: 'Sunday', date: '2025-01-05', isTemplate: false, notes: '', items, createdAt: at, updatedAt: at, ...patch });
export const itemBase = (title: string, segment: Service['items'][number]['segment'] = 'worship') => ({ id: uid(), title, segment, durationSec: 60, notes: '', music: null });
