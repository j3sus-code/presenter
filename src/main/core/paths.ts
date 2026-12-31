import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface DataPaths { root: string; db: string; media: string; thumbs: string; backups: string; temp: string; session: string; devices: string; sharing: string; log: string }

export function dataPaths(root: string): DataPaths {
  const p: DataPaths = {
    root, db: join(root, 'chancel.db'), media: join(root, 'media'), thumbs: join(root, 'thumbs'), backups: join(root, 'backups'),
    temp: join(root, 'temp'), session: join(root, 'live-session.json'), devices: join(root, 'phones.json'), sharing: join(root, 'sharing.json'), log: join(root, 'logs', 'chancel.log'),
  };
  for (const dir of [p.root, p.media, p.thumbs, p.backups, p.temp]) mkdirSync(dir, { recursive: true });
  return p;
}
