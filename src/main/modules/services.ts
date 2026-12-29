import { serviceItemSchema, serviceSchema, uid, type Service, type ServiceItem } from '../../shared/model';
import type { Database } from '../core/database';
import { UserError } from '../core/errors';
import { nowIso } from '../core/text';
import { t } from '../../shared/i18n';

interface Row { id: string; name: string; date: string | null; is_template: number; notes: string; created_at: string; updated_at: string }

const refOf = (i: ServiceItem): string | null =>
  ({ segment: null, bible: null, song: 'songId' in i ? i.songId : null, presentation: 'presentationId' in i ? i.presentationId : null, media: 'mediaId' in i ? i.mediaId : null, announcement: 'announcementId' in i ? i.announcementId : null })[i.type];

export class Services {
  constructor(private readonly db: Database) {}

  list(): Service[] { return this.hydrate(this.db.all<Row>('SELECT * FROM services ORDER BY is_template, date IS NULL, date DESC, updated_at DESC, id')); }
  find(id: string): Service | null { return this.hydrate(this.db.all<Row>('SELECT * FROM services WHERE id = ?', id))[0] ?? null; }
  get(id: string): Service {
    const s = this.find(id);
    if (!s) throw new UserError(t('That service no longer exists.'));
    return s;
  }

  save(input: Service): Service {
    const s = serviceSchema.parse(input);
    if (new Set(s.items.map((i) => i.id)).size !== s.items.length) throw new UserError(t('Two items in this service share the same id. Remove one and add it again.'));
    this.db.tx(() => {
      this.db.run(
        `INSERT INTO services (id, name, date, is_template, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, date = excluded.date, is_template = excluded.is_template, notes = excluded.notes, updated_at = excluded.updated_at`,
        s.id, s.name, s.date, Number(s.isTemplate), s.notes, nowIso(), nowIso());
      this.db.run('DELETE FROM service_items WHERE service_id = ?', s.id);
      s.items.forEach((i, n) => this.db.run('INSERT INTO service_items (service_id, id, position, type, ref_id, data) VALUES (?, ?, ?, ?, ?, ?)', s.id, i.id, n, i.type, refOf(i), JSON.stringify(i)));
    });
    return this.get(s.id);
  }

  duplicate(id: string, opts: { asTemplate: boolean; name: string }): Service {
    const s = this.get(id);
    return this.save({ ...s, id: uid(), name: opts.name, isTemplate: opts.asTemplate, date: null, items: s.items.map((i) => ({ ...i, id: uid() })) });
  }

  remove(id: string): void { this.db.run('DELETE FROM services WHERE id = ?', id); }

  private hydrate(rows: Row[]): Service[] {
    return rows.map((r) => ({
      id: r.id, name: r.name, date: r.date, isTemplate: !!r.is_template, notes: r.notes, createdAt: r.created_at, updatedAt: r.updated_at,
      items: this.db.all<{ data: string }>('SELECT data FROM service_items WHERE service_id = ? ORDER BY position', r.id).map((i) => serviceItemSchema.parse(JSON.parse(i.data))),
    }));
  }
}
