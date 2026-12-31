import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export interface DataPaths { root: string; db: string; media: string; thumbs: string; backups: string; temp: string; session: string; devices: string; sharing: string; log: string }

export function dataPaths(root: string): DataPaths {
  // Rename the database file from the old name if it exists.
  const oldDb = join(root, 'chancel.db');
  const newDb = join(root, 'graceland.db');
  if (existsSync(oldDb) && !existsSync(newDb)) {
    renameSync(oldDb, newDb);
    for (const suffix of ['-wal', '-shm']) { try { renameSync(oldDb + suffix, newDb + suffix); } catch { /* may not exist */ } }
  }
  const p: DataPaths = {
    root, db: newDb, media: join(root, 'media'), thumbs: join(root, 'thumbs'), backups: join(root, 'backups'),
    temp: join(root, 'temp'), session: join(root, 'live-session.json'), devices: join(root, 'phones.json'), sharing: join(root, 'sharing.json'), log: join(root, 'logs', 'graceland.log'),
  };
  for (const dir of [p.root, p.media, p.thumbs, p.backups, p.temp]) mkdirSync(dir, { recursive: true });
  return p;
}
