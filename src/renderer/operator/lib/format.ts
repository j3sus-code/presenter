import { language, locale, t, tn } from '@shared/i18n';
import { headingKind } from '@shared/generate';
import type { SongSection } from '@shared/model';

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
/** Electron comes without Mongolian dates and would write them in English, so these are put together here. */
const WEEKDAYS = ['ням', 'даваа', 'мягмар', 'лхагва', 'пүрэв', 'баасан', 'бямба'];
const two = (n: number): string => String(n).padStart(2, '0');
export const longDate = (iso: string): string => {
  const d = parseDate(iso);
  return language() === 'mn' ? `${d.getMonth() + 1}-р сарын ${d.getDate()}, ${WEEKDAYS[d.getDay()]}` : d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
};
export const shortDate = (iso: string): string => {
  const d = parseDate(iso);
  return language() === 'mn' ? `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}` : d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
};
/** "2026 оны 12-р сар", "December 2026" */
export const monthName = (d: Date): string => (language() === 'mn' ? `${d.getFullYear()} оны ${d.getMonth() + 1}-р сар` : d.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }));
/** Monday first. */
export const weekdayLetters = (): string[] => (language() === 'mn' ? ['Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя', 'Ня'] : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
export const timeOf = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`;
export const dateTime = (iso: string): string => `${shortDate(iso)}, ${timeOf(parseDate(iso))}`;
export function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return t('just now');
  if (min < 60) return tn(min, '{n} min ago', '{n} min ago');
  const h = Math.round(min / 60);
  if (min < 1440) return tn(h, '{n} h ago', '{n} h ago');
  const d = Math.round(min / 1440);
  return min < 1440 * 7 ? tn(d, '{n} d ago', '{n} d ago') : shortDate(iso);
}
/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = parseDate(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const fromLocalInput = (v: string): string | null => (v ? new Date(v).toISOString() : null);

/** Getters, so each reading is in the language of that moment. */
export const titles = {
  get segment() { return { opening: t('Opening'), welcome: t('Welcome'), 'opening-prayer': t('Opening prayer'), worship: t('Worship'), scripture: t('Scripture reading'), announcements: t('Announcements'), sermon: t('Sermon'), 'closing-prayer': t('Closing prayer'), benediction: t('Benediction'), custom: t('Custom') }; },
  get section() { return { verse: t('Verse'), 'pre-chorus': t('Pre-Chorus'), chorus: t('Chorus'), bridge: t('Bridge'), outro: t('Outro'), custom: t('Custom') }; },
  get theme() { return { worship: t('Worship'), bible: t('Bible'), sermon: t('Sermon'), announcement: t('Announcement'), event: t('Event'), christmas: t('Christmas'), easter: t('Easter'), youth: t('Youth'), prayer: t('Prayer'), custom: t('Custom') }; },
  get announcement() { return { event: t('Event'), activity: t('Church activity'), 'special-service': t('Special service'), 'prayer-meeting': t('Prayer meeting'), youth: t('Youth'), conference: t('Conference'), community: t('Community') }; },
  get media() { return { general: t('General'), background: t('Background'), loop: t('Motion loop'), logo: t('Logo'), presentation: t('Presentation') }; },
  get presentation() { return { general: t('General'), sermon: t('Sermon'), song: t('Song'), bible: t('Bible'), announcement: t('Announcement') }; },
  get document() { return { presentation: t('Presentation'), song: t('Song'), service: t('Service') }; },
  get item() { return { segment: t('Moment'), song: t('Song'), bible: t('Bible'), presentation: t('Presentation'), media: t('Media'), announcement: t('Announcement') }; },
  get shortcut() { return { next: t('Next slide'), previous: t('Previous slide'), goLive: t('Go live / send selected slide (on the slides page)'), black: t('Black screen'), clear: t('Clear text'), logo: t('Show logo'), restore: t('Restore slides'), exitFullscreen: t('Exit audience full screen') }; },
};
export const entries = <K extends string>(o: Readonly<Record<K, string>>): [K, string][] => Object.entries(o) as [K, string][];
export const slideNumber = (index: number): string => t('Slide {n}', { n: index + 1 });

/** Alphabetical order of the current language, with ө and ү in their places. */
const collators = new Map<string, Intl.Collator>();
export function compare(a: string, b: string): number {
  let c = collators.get(locale());
  if (!c) collators.set(locale(), (c = new Intl.Collator(locale(), { numeric: true })));
  return c.compare(a, b);
}
/** "a, b and c" */
export const listOf = (parts: string[]): string => (language() === 'en' ? new Intl.ListFormat(locale()).format(parts) : parts.join(', '));

/** Names Graceland gave by itself. They are stored in English and shown in the operator's language. */
const given: Record<string, () => string> = {
  'Opening': () => t('Opening'), 'Welcome': () => t('Welcome'), 'Opening prayer': () => t('Opening prayer'), 'Worship': () => t('Worship'), 'Scripture reading': () => t('Scripture reading'), 'Announcements': () => t('Announcements'),
  'Sermon': () => t('Sermon'), 'Closing prayer': () => t('Closing prayer'), 'Benediction': () => t('Benediction'), 'Sunday service': () => t('Sunday service'), 'New item': () => t('New item'), 'Sung order': () => t('Sung order'),
  'Hymn': () => t('Hymn'), 'Public domain': () => t('Public domain'),
};
export const shownName = (name: string): string => given[name]?.() ?? name;

/** "Verse 2", "Chorus", in the current language. */
export function sectionLabel(kind: SongSection['kind'], n: number | null = null): string {
  if (n === null) return titles.section[kind];
  switch (kind) {
    case 'verse': return t('Verse {n}', { n });
    case 'pre-chorus': return t('Pre-Chorus {n}', { n });
    case 'chorus': return t('Chorus {n}', { n });
    case 'bridge': return t('Bridge {n}', { n });
    case 'outro': return t('Outro {n}', { n });
    case 'custom': return t('Custom {n}', { n });
  }
}
const ENGLISH_LABEL = /^(verse|pre-chorus|chorus|bridge|outro|custom)(?: (\d{1,2}))?$/i;
/** Section names made by Graceland follow the language. Whatever somebody typed stays as it is. */
export function shownLabel(label: string): string {
  const m = ENGLISH_LABEL.exec(label);
  return m ? sectionLabel(m[1]!.toLowerCase() as SongSection['kind'], m[2] ? Number(m[2]) : null) : label;
}
/** The kind a section name stands for, in any language it may have been written in. */
export function labelKind(label: string): SongSection['kind'] | null {
  const plain = label.replace(/\d+/, '').replace(/^-р /, '').trim().toLowerCase();
  return (ENGLISH_LABEL.exec(label)?.[1]?.toLowerCase() as SongSection['kind'] | undefined) ?? headingKind(label) ?? entries(titles.section).find(([, name]) => name.toLowerCase() === plain)?.[0] ?? null;
}
