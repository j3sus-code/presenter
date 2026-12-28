import type { RecentFile } from '../../shared/model';
import type { Database } from '../core/database';
import { nowIso } from '../core/text';

export class Recents {
  constructor(private readonly db: Database) {}

  touch(type: RecentFile['type'], id: string): void {
    this.db.run('INSERT INTO recent_files (type, id, opened_at) VALUES (?, ?, ?) ON CONFLICT (type, id) DO UPDATE SET opened_at = excluded.opened_at', type, id, nowIso());
  }

  /** Deleted documents drop out by themselves. */
  list(): RecentFile[] {
    return this.db.all<RecentFile>(
      `SELECT r.type, r.id, coalesce(p.name, s.title, v.name) AS name, r.opened_at AS openedAt FROM recent_files r
       LEFT JOIN presentations p ON r.type = 'presentation' AND p.id = r.id LEFT JOIN songs s ON r.type = 'song' AND s.id = r.id LEFT JOIN services v ON r.type = 'service' AND v.id = r.id
       WHERE coalesce(p.name, s.title, v.name) IS NOT NULL ORDER BY r.opened_at DESC LIMIT 20`).map((r) => ({ ...r }));
  }
}
