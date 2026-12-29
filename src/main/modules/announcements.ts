import { announcementSchema, type Announcement } from '../../shared/model';
import type { Database } from '../core/database';
import { UserError } from '../core/errors';
import { nowIso } from '../core/text';
import { t } from '../../shared/i18n';

interface Row { id: string; title: string; body: string; category: Announcement['category']; image_media_id: string | null; theme_id: string | null; display_sec: number; starts_at: string | null; expires_at: string | null; is_template: number; created_at: string; updated_at: string }

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** A bare date means the operator's local day: its start for "from", its end for "until". */
function instant(iso: string | null, edge: 'start' | 'end'): number | null {
  if (!iso) return null;
  const t = DATE_ONLY.test(iso) ? new Date(`${iso}T${edge === 'start' ? '00:00:00' : '23:59:59.999'}`).getTime() : new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
}

/** Active at some moment of [from, to]. */
export function isActive(a: Announcement, from: Date, to: Date = from): boolean {
  if (a.isTemplate) return false;
  return (instant(a.startsAt, 'start') ?? -Infinity) <= to.getTime() && (instant(a.expiresAt, 'end') ?? Infinity) >= from.getTime();
}

export class Announcements {
  constructor(private readonly db: Database) {}

  list(): Announcement[] {
    return this.db.all<Row>('SELECT * FROM announcements ORDER BY is_template, coalesce(starts_at, created_at), created_at, id').map((r) => ({
      id: r.id, title: r.title, body: r.body, category: r.category, imageMediaId: r.image_media_id, themeId: r.theme_id, displaySec: r.display_sec,
      startsAt: r.starts_at, expiresAt: r.expires_at, isTemplate: !!r.is_template, createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  }

  find(id: string): Announcement | null { return this.list().find((a) => a.id === id) ?? null; }

  /** On the given calendar day, or right now. */
  active(now: Date, day: string | null = null): Announcement[] {
    const start = instant(day?.slice(0, 10) ?? null, 'start');
    const [from, to] = start === null ? [now, now] : [new Date(start), new Date(start + 86_399_999)];
    return this.list().filter((a) => isActive(a, from, to));
  }

  save(input: Announcement): Announcement {
    const a = announcementSchema.parse(input);
    const [from, to] = [instant(a.startsAt, 'start'), instant(a.expiresAt, 'end')];
    if (from !== null && to !== null && to < from) throw new UserError(t('The announcement ends before it starts. Check the dates.'));
    this.db.run(
      `INSERT INTO announcements (id, title, body, category, image_media_id, theme_id, display_sec, starts_at, expires_at, is_template, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET title = excluded.title, body = excluded.body, category = excluded.category, image_media_id = excluded.image_media_id, theme_id = excluded.theme_id,
       display_sec = excluded.display_sec, starts_at = excluded.starts_at, expires_at = excluded.expires_at, is_template = excluded.is_template, updated_at = excluded.updated_at`,
      a.id, a.title, a.body, a.category, a.imageMediaId, a.themeId, a.displaySec, a.startsAt, a.expiresAt, Number(a.isTemplate), nowIso(), nowIso());
    return this.find(a.id)!;
  }

  remove(id: string): void { this.db.run('DELETE FROM announcements WHERE id = ?', id); }
}
