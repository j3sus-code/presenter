export function clock(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
/** "5", "5:30" or "1:05:00" → seconds. A bare number means minutes. */
export function parseClock(text: string): number | null {
  const parts = text.trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d{1,3}$/.test(p))) return null;
  const n = parts.map(Number);
  const sec = n.length === 1 ? n[0]! * 60 : n.reduce((a, b) => a * 60 + b, 0);
  return sec <= 86400 ? sec : null;
}
export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1000 && i < units.length - 1);
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}
/** Date-only strings are read as local dates, not UTC midnight. */
export const parseDate = (iso: string): Date => new Date(/^\d{4}-\d\d-\d\d$/.test(iso) ? `${iso}T00:00` : iso);
export const longDate = (iso: string): string => parseDate(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = (iso: string): string => parseDate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const timeOf = (d: Date): string => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
export const dateTime = (iso: string): string => `${shortDate(iso)}, ${timeOf(parseDate(iso))}`;
export function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.round(min / 60)} h ago`;
  return min < 1440 * 7 ? `${Math.round(min / 1440)} d ago` : shortDate(iso);
}
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = parseDate(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const fromLocalInput = (v: string): string | null => (v ? new Date(v).toISOString() : null);

export const titles = {
  segment: { opening: 'Opening', welcome: 'Welcome', 'opening-prayer': 'Opening prayer', worship: 'Worship', scripture: 'Scripture reading', announcements: 'Announcements', sermon: 'Sermon', 'closing-prayer': 'Closing prayer', benediction: 'Benediction', custom: 'Custom' },
  section: { verse: 'Verse', 'pre-chorus': 'Pre-Chorus', chorus: 'Chorus', bridge: 'Bridge', outro: 'Outro', custom: 'Custom' },
  theme: { worship: 'Worship', bible: 'Bible', sermon: 'Sermon', announcement: 'Announcement', event: 'Event', christmas: 'Christmas', easter: 'Easter', youth: 'Youth', prayer: 'Prayer', custom: 'Custom' },
  announcement: { event: 'Event', activity: 'Church activity', 'special-service': 'Special service', 'prayer-meeting': 'Prayer meeting', youth: 'Youth', conference: 'Conference', community: 'Community' },
  media: { general: 'General', background: 'Background', loop: 'Motion loop', logo: 'Logo', presentation: 'Presentation' },
  presentation: { general: 'General', sermon: 'Sermon', song: 'Song', bible: 'Bible', announcement: 'Announcement' },
  shortcut: { next: 'Next slide', previous: 'Previous slide', goLive: 'Go live / send selected slide (on the slides page)', black: 'Black screen', clear: 'Clear text', logo: 'Show logo', restore: 'Restore slides', exitFullscreen: 'Exit audience full screen' },
} as const;
export const entries = <K extends string>(o: Readonly<Record<K, string>>): [K, string][] => Object.entries(o) as [K, string][];
