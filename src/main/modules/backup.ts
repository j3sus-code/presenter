import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { BackupCheck } from '../../shared/contract';
import { uid, type BackupRecord } from '../../shared/model';
import { Database, removeDatabaseFiles, SCHEMA_VERSION } from '../core/database';
import { toUserMessage, UserError } from '../core/errors';
import type { DataPaths } from '../core/paths';
import { nowIso, parseJson } from '../core/text';
import { writeZip, ZipReader, type ZipInput } from '../core/zip';
import { t, tn } from '../../shared/i18n';

const EXT = '.graceland-backup';
/** The app was called Chancel until 0.3.1. The names inside the files stay, so both versions read them. */
const OLD_EXT = '.chancel-backup';
/** Generated names only; doubles as the check that a listed file is safe to write. */
const MEDIA_NAME = /^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/;
const manifestSchema = z.object({
  format: z.literal('chancel-backup'), version: z.literal(1), id: z.string().min(1).max(64), createdAt: z.string().max(40), reason: z.enum(['manual', 'before-restore']), includesMedia: z.boolean(),
  files: z.array(z.object({ dir: z.enum(['media', 'thumbs']), name: z.string().regex(MEDIA_NAME), size: z.number().int().min(0) })).max(100_000),
});
type Manifest = z.infer<typeof manifestSchema>;
const COUNTED = { songs: 'songs', presentations: 'presentations', services: 'services', announcements: 'announcements', themes: 'themes', media: 'media_assets', bibles: 'bible_translations' } as const;

interface Row { id: string; file_name: string; created_at: string; size: number; includes_media: number; valid: number | null; reason: BackupRecord['reason'] }

export class Backups {
  private busy = false;

  constructor(private readonly db: Database, private readonly paths: DataPaths, private readonly afterRestore: () => void = () => undefined) {}

  /** The folder is the truth: files copied in appear, deleted ones disappear, and a restore forgets nothing. */
  async list(): Promise<BackupRecord[]> {
    const files = new Set((await readdir(this.paths.backups)).filter((f) => f.endsWith(EXT) || f.endsWith(OLD_EXT)));
    const known = new Set<string>();
    for (const r of this.db.all<Row>('SELECT * FROM backup_records')) {
      if (files.has(r.file_name)) known.add(r.file_name);
      else this.db.run('DELETE FROM backup_records WHERE id = ?', r.id);
    }
    for (const name of files) {
      if (known.has(name)) continue;
      const path = join(this.paths.backups, name);
      const size = (await stat(path)).size;
      try {
        const m = await this.manifestOf(path);
        this.insert({ id: this.row(m.id) ? uid() : m.id, fileName: name, createdAt: m.createdAt, size, includesMedia: m.includesMedia, valid: null, reason: m.reason });
      } catch { this.insert({ id: uid(), fileName: name, createdAt: (await stat(path)).mtime.toISOString(), size, includesMedia: false, valid: false, reason: 'manual' }); }
    }
    return this.db.all<Row>('SELECT * FROM backup_records ORDER BY created_at DESC, rowid DESC').map((r) => ({
      id: r.id, fileName: r.file_name, createdAt: r.created_at, size: r.size, includesMedia: !!r.includes_media, valid: r.valid === null ? null : !!r.valid, reason: r.reason,
    }));
  }

  create(opts: { includeMedia: boolean }, reason: BackupRecord['reason'] = 'manual'): Promise<BackupRecord> { return this.exclusive(() => this.make(opts.includeMedia, reason)); }

  pathOf(id: string): string {
    const r = this.row(id);
    if (!r || !existsSync(join(this.paths.backups, r.file_name))) throw new UserError(t('That backup file no longer exists.'));
    return join(this.paths.backups, r.file_name);
  }

  async saveCopy(id: string, target: string): Promise<void> { await copyFile(this.pathOf(id), target); }

  async remove(id: string): Promise<void> {
    const r = this.row(id);
    if (!r) return;
    await rm(join(this.paths.backups, r.file_name), { force: true });
    this.db.run('DELETE FROM backup_records WHERE id = ?', id);
  }

  async validate(id: string): Promise<BackupCheck> {
    const check = await this.check(this.pathOf(id));
    this.db.run('UPDATE backup_records SET valid = ? WHERE id = ?', Number(check.valid), id);
    return check;
  }

  /** Opens the backup completely: archive, manifest, database integrity, version, and every media file. */
  async check(file: string): Promise<BackupCheck> {
    const work = await this.workDir();
    try { return (await this.unpackDatabase(file, work)).check; } finally { await rm(work, { recursive: true, force: true }); }
  }

  /**
   * Nothing current is changed until the backup has been checked, unpacked and migrated next to it.
   * Media files have unique, never reused names, so they are only ever added; the database is then
   * swapped by rename and swapped back if the restored one cannot be opened.
   */
  restore(file: string): Promise<void> {
    return this.exclusive(async () => {
      const work = await this.workDir();
      const added: string[] = [];
      try {
        const { check, manifest } = await this.unpackDatabase(file, work);
        if (!check.valid || !manifest) throw new UserError(t('This backup cannot be restored. {reason}', { reason: check.problems.join(' ') }));
        const staged = new Database(join(work, 'chancel.db'));
        staged.open();
        staged.close();
        await this.make(false, 'before-restore');
        const zip = await ZipReader.open(file);
        try {
          for (const f of manifest.files) {
            const target = join(this.paths[f.dir], f.name);
            if (existsSync(target) && (await stat(target)).size === f.size) continue;
            const temp = join(work, `${f.dir}-${f.name}`);
            await zip.extract(`${f.dir}/${f.name}`, temp);
            if (!existsSync(target)) added.push(target);
            await rename(temp, target);
          }
        } finally { zip.close(); }
        await this.swap(staged.file);
      } catch (e) {
        for (const f of added) await rm(f, { force: true }).catch(() => undefined);
        throw e;
      } finally { await rm(work, { recursive: true, force: true }).catch(() => undefined); }
      this.afterRestore();
      await this.list();
    });
  }

  private async swap(staged: string): Promise<void> {
    const old = `${this.db.file}.old`;
    this.db.close();
    try {
      await rm(old, { force: true });
      await rename(this.db.file, old);
      for (const s of ['-wal', '-shm']) await rm(this.db.file + s, { force: true });
      await rename(staged, this.db.file);
      this.db.open();
    } catch (e) {
      this.db.close();
      if (existsSync(old)) {
        removeDatabaseFiles(this.db.file);
        await rename(old, this.db.file);
      }
      this.db.open();
      throw new UserError(t('The backup could not be restored, so nothing was changed. {reason}', { reason: toUserMessage(e) }));
    }
    await rm(old, { force: true }).catch(() => undefined);
  }

  private async make(includeMedia: boolean, reason: BackupRecord['reason']): Promise<BackupRecord> {
    const work = await this.workDir();
    try {
      const copy = join(work, 'chancel.db');
      await this.db.copyTo(copy);
      const id = uid();
      const createdAt = nowIso();
      const files: Manifest['files'] = [];
      const entries: ZipInput[] = [];
      if (includeMedia) {
        for (const r of this.db.all<{ file_name: string; thumb_name: string | null }>('SELECT file_name, thumb_name FROM media_assets')) {
          for (const [dir, name] of [['media', r.file_name], ['thumbs', r.thumb_name]] as const) {
            const info = name ? await stat(join(this.paths[dir], name)).catch(() => null) : null;
            if (!name || !info) continue;
            files.push({ dir, name, size: info.size });
            entries.push({ name: `${dir}/${name}`, file: join(this.paths[dir], name) });
          }
        }
      }
      const manifest: Manifest = { format: 'chancel-backup', version: 1, id, createdAt, reason, includesMedia: includeMedia, files };
      const local = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())} ${pad(local.getHours())}.${pad(local.getMinutes())}.${pad(local.getSeconds())}`;
      const fileName = `Graceland ${stamp}${reason === 'before-restore' ? ' before restore' : ''} ${id.slice(0, 4)}${EXT}`;
      const target = join(this.paths.backups, fileName);
      await writeZip(target, [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest)) }, { name: 'chancel.db', file: copy }, ...entries]);
      const record: BackupRecord = { id, fileName, createdAt, size: (await stat(target)).size, includesMedia: includeMedia, valid: null, reason };
      this.insert(record);
      return record;
    } finally { await rm(work, { recursive: true, force: true }); }
  }

  private async unpackDatabase(file: string, work: string): Promise<{ check: BackupCheck; manifest: Manifest | null }> {
    const check: BackupCheck = { valid: false, problems: [], createdAt: null, counts: {}, includesMedia: false };
    let zip: ZipReader;
    try { zip = await ZipReader.open(file); } catch (e) { check.problems.push(toUserMessage(e)); return { check, manifest: null }; }
    try {
      const manifest = manifestSchema.parse(parseJson((await zip.read('manifest.json', 64 * 1024 * 1024)).toString('utf8'), basename(file)));
      check.createdAt = manifest.createdAt;
      check.includesMedia = manifest.includesMedia;
      const lost = manifest.files.filter((f) => zip.size(`${f.dir}/${f.name}`) !== f.size).length;
      if (lost) check.problems.push(tn(lost, '{n} media file is missing or incomplete.', '{n} media files are missing or incomplete.'));
      const dbFile = join(work, 'chancel.db');
      await zip.extract('chancel.db', dbFile);
      check.problems.push(...this.inspect(dbFile, check.counts));
      check.valid = !check.problems.length;
      return { check, manifest };
    } catch (e) {
      check.problems.push(e instanceof z.ZodError ? t('It is not a Graceland backup.') : toUserMessage(e));
      return { check, manifest: null };
    } finally { zip.close(); }
  }

  private inspect(file: string, counts: Record<string, number>): string[] {
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
      if (version > SCHEMA_VERSION) return [t('It was made by a newer version of Graceland. Install the latest version to use it.')];
      if (version < 1) return [t('Its library is not a Graceland library.')];
      if (Object.values(db.prepare('PRAGMA integrity_check').get() ?? {})[0] !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) return [t('Its library is damaged.')];
      for (const [label, table] of Object.entries(COUNTED)) counts[label] = Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n);
      return [];
    } catch { return [t('Its library is damaged.')]; } finally { db?.close(); }
  }

  private async manifestOf(file: string): Promise<Manifest> {
    const zip = await ZipReader.open(file);
    try { return manifestSchema.parse(parseJson((await zip.read('manifest.json', 64 * 1024 * 1024)).toString('utf8'), t('This backup'))); } finally { zip.close(); }
  }

  private async workDir(): Promise<string> {
    const dir = join(this.paths.temp, `backup-${uid()}`);
    await mkdir(dir, { recursive: true });
    return dir;
  }

  private row(id: string): Row | undefined { return this.db.get<Row>('SELECT * FROM backup_records WHERE id = ?', id); }

  private insert(r: BackupRecord): void {
    this.db.run('INSERT OR REPLACE INTO backup_records (id, file_name, created_at, size, includes_media, valid, reason) VALUES (?, ?, ?, ?, ?, ?, ?)', r.id, r.fileName, r.createdAt, r.size, Number(r.includesMedia), r.valid === null ? null : Number(r.valid), r.reason);
  }

  private async exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.busy) throw new UserError(t('Another backup or restore is still running. Wait for it to finish.'));
    this.busy = true;
    try { return await work(); } finally { this.busy = false; }
  }
}
