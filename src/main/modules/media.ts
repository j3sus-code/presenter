import { createHash } from 'node:crypto';
import { createReadStream, existsSync, renameSync, rmSync } from 'node:fs';
import { copyFile, open, readFile, rm, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { EventPayloads } from '../../shared/contract';
import { mediaPatchSchema, uid, type MediaAsset, type MediaCollection, type MediaImportResult, type MediaPatch } from '../../shared/model';
import type { Database } from '../core/database';
import { toUserMessage, UserError } from '../core/errors';
import type { DataPaths } from '../core/paths';
import { decodeText, fold, groupBy, nowIso, searchTerms } from '../core/text';
import type { Ffmpeg, Probe } from './ffmpeg';
import { checkSvg, FORMATS, identify, IMAGE_FAMILIES, jpegOrientation, webpSize, type Family, type Format } from './media-identify';
import type { SettingsStore } from './settings';
import { t } from '../../shared/i18n';

type Stage = EventPayloads['media.importProgress']['stage'];
interface Row {
  id: string; name: string; type: MediaAsset['type']; category: MediaAsset['category']; original_name: string; file_name: string; thumb_name: string | null; mime: string; size: number;
  width: number | null; height: number | null; duration_sec: number | null; favorite: number; converted: number; source_sha: string; file_sha: string; created_at: string;
}
interface Plan { type: MediaAsset['type']; format: Format; convert: string[] | null; width: number | null; height: number | null; durationSec: number | null; thumbFilter: string | null }

const MAX_SVG = 5_000_000;
const CONVERT_TIMEOUT = 45 * 60_000;
const H264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-threads', '4', '-vf', "scale='trunc(min(3840,iw)/2)*2':-2"];
const AAC = ['-c:a', 'aac', '-b:a', '192k'];
/** EXIF orientation to FFmpeg filters. */
const ORIENT: Record<number, string> = { 2: 'hflip,', 3: 'hflip,vflip,', 4: 'vflip,', 5: 'transpose=0,', 6: 'transpose=1,', 7: 'transpose=3,', 8: 'transpose=2,' };

export async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export class Media {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Database, private readonly paths: DataPaths, private readonly ffmpeg: Ffmpeg, private readonly settings: SettingsStore,
    private readonly onProgress: (p: EventPayloads['media.importProgress']) => void = () => undefined,
  ) {}

  /* ---------- Library ---------- */

  list(filter: { query?: string; type?: MediaAsset['type']; category?: string; collectionId?: string; favorites?: boolean } = {}): MediaAsset[] {
    const terms = searchTerms(filter.query);
    const where = terms.map(() => 'instr(search, ?) > 0');
    const params: string[] = [...terms];
    if (filter.type) { where.push('type = ?'); params.push(filter.type); }
    if (filter.category) { where.push('category = ?'); params.push(filter.category); }
    if (filter.collectionId) { where.push('id IN (SELECT media_id FROM media_collection_items WHERE collection_id = ?)'); params.push(filter.collectionId); }
    if (filter.favorites) where.push('favorite = 1');
    const rows = this.db.all<Row>(`SELECT * FROM media_assets ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, rowid DESC`, ...params);
    const collections = groupBy(this.db.all<{ collection_id: string; media_id: string }>('SELECT collection_id, media_id FROM media_collection_items'), (r) => r.media_id);
    return rows.map((r) => this.toAsset(r, (collections.get(r.id) ?? []).map((c) => c.collection_id)));
  }

  find(id: string): MediaAsset | null {
    const row = this.row(id);
    return row ? this.toAsset(row, this.db.all<{ id: string }>('SELECT collection_id AS id FROM media_collection_items WHERE media_id = ?', id).map((c) => c.id)) : null;
  }

  typeOf(id: string): MediaAsset['type'] | null { return this.row(id)?.type ?? null; }

  /** File behind a media:// address. The id is only ever looked up, never used as a path. */
  file(id: string, kind: 'asset' | 'thumb'): { path: string; mime: string } | null {
    const r = this.row(id);
    if (!r) return null;
    if (kind === 'thumb' && r.thumb_name) return { path: join(this.paths.thumbs, r.thumb_name), mime: r.thumb_name.endsWith('.png') ? 'image/png' : 'image/jpeg' };
    if (kind === 'thumb' && r.type !== 'image') return null;
    return { path: join(this.paths.media, r.file_name), mime: r.mime };
  }

  originalFile(id: string): { path: string; sha: string } | null {
    const r = this.row(id);
    return r ? { path: join(this.paths.media, r.file_name), sha: r.file_sha } : null;
  }

  update(id: string, input: MediaPatch): MediaAsset {
    const patch = mediaPatchSchema.parse(input);
    const r = this.row(id);
    if (!r) throw new UserError(t('That media file no longer exists.'));
    this.db.tx(() => {
      const name = patch.name ?? r.name;
      this.db.run('UPDATE media_assets SET name = ?, category = ?, favorite = ?, search = ? WHERE id = ?', name, patch.category ?? r.category, Number(patch.favorite ?? !!r.favorite), fold(`${name} ${r.original_name}`), id);
      if (patch.collectionIds) {
        this.db.run('DELETE FROM media_collection_items WHERE media_id = ?', id);
        for (const c of new Set(patch.collectionIds)) this.db.run('INSERT INTO media_collection_items (collection_id, media_id) SELECT id, ? FROM media_collections WHERE id = ?', id, c);
      }
    });
    return this.find(id)!;
  }

  async remove(id: string): Promise<void> {
    const r = this.row(id);
    if (!r) return;
    this.db.run('DELETE FROM media_assets WHERE id = ?', id);
    await rm(join(this.paths.media, r.file_name), { force: true });
    if (r.thumb_name) await rm(join(this.paths.thumbs, r.thumb_name), { force: true });
  }

  /** For the last moment before the app ends, when nothing can be waited for. */
  removeNow(id: string): void {
    const r = this.row(id);
    if (!r) return;
    this.db.run('DELETE FROM media_assets WHERE id = ?', id);
    for (const path of [join(this.paths.media, r.file_name), ...(r.thumb_name ? [join(this.paths.thumbs, r.thumb_name)] : [])]) try { rmSync(path, { force: true }); } catch { /* in use: it stays behind */ }
  }

  usage(id: string): string[] {
    const names = (sql: string, kind: string) => this.db.all<{ name: string }>(sql, id).map((r) => `${r.name} (${kind})`);
    const s = this.settings.get();
    return [
      ...names('SELECT DISTINCT p.name FROM presentations p JOIN slides s ON s.presentation_id = p.id LEFT JOIN slide_elements e ON e.presentation_id = s.presentation_id AND e.slide_id = s.id WHERE ?1 IN (e.media_id, json_extract(s.background, \'$.mediaId\')) ORDER BY p.name', t('presentation')),
      ...names("SELECT name FROM themes WHERE json_extract(data, '$.background.mediaId') = ? ORDER BY name", t('theme')),
      ...names('SELECT title AS name FROM announcements WHERE image_media_id = ? ORDER BY title', t('announcement')),
      ...names("SELECT DISTINCT v.name FROM services v JOIN service_items i ON i.service_id = v.id WHERE (i.type = 'media' AND i.ref_id = ?1) OR EXISTS (SELECT 1 FROM json_each(i.data, '$.music.mediaIds') m WHERE m.value = ?1) ORDER BY v.name", t('service')),
      ...(s.logoMediaId === id ? [t('Church logo (settings)')] : []),
      ...(s.defaultBackgroundMediaId === id ? [t('Default background (settings)')] : []),
      ...(s.lyrics.background && 'mediaId' in s.lyrics.background && s.lyrics.background.mediaId === id ? [t('Lyrics background (settings)')] : []),
    ];
  }

  collections(): MediaCollection[] {
    return this.db.all<MediaCollection>('SELECT c.id, c.name, (SELECT count(*) FROM media_collection_items i WHERE i.collection_id = c.id) AS count FROM media_collections c ORDER BY c.name').map((c) => ({ ...c }));
  }
  saveCollection(input: { id: string | null; name: string }): MediaCollection {
    const id = input.id ?? uid();
    if (this.collections().some((c) => c.id !== id && fold(c.name) === fold(input.name))) throw new UserError(t('There is already a collection with that name.'));
    this.db.run('INSERT INTO media_collections (id, name) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name', id, input.name);
    return this.collections().find((c) => c.id === id)!;
  }
  removeCollection(id: string): void { this.db.run('DELETE FROM media_collections WHERE id = ?', id); }

  /* ---------- Import ---------- */

  /** One file at a time, however many windows or archives ask: conversions are heavy. */
  import(files: { path: string; name?: string; category?: MediaAsset['category'] }[], o: { quiet?: boolean } = {}): Promise<MediaImportResult> {
    const work = this.queue.then(async () => {
      const result: MediaImportResult = { imported: [], failed: [] };
      for (const [done, f] of files.entries()) {
        const label = f.name ?? basename(f.path);
        try {
          result.imported.push(await this.importOne(f.path, label, f.category ?? 'general', (stage) => { if (!o.quiet) this.onProgress({ file: label, done, total: files.length, stage }); }));
        } catch (e) { result.failed.push({ file: label, reason: toUserMessage(e) }); }
      }
      return result;
    });
    this.queue = work.catch(() => undefined);
    return work;
  }

  /** A file from the shared library, which keeps its id. It is checked like any import, but must be playable as it is. */
  adopt(path: string, as: { id: string; name: string; originalName: string; category: MediaAsset['category'] }): Promise<MediaAsset> {
    const work = this.queue.then(() => this.importOne(path, as.originalName, as.category, () => undefined, as));
    this.queue = work.catch(() => undefined);
    return work;
  }
  /** Gives an asset another id, with its places in collections. Documents that mention the old id are not touched. */
  changeId(from: string, to: string): void {
    this.db.tx(() => {
      this.db.run('PRAGMA defer_foreign_keys = ON');
      this.db.run('UPDATE media_assets SET id = ? WHERE id = ?', to, from);
      this.db.run('UPDATE media_collection_items SET media_id = ? WHERE media_id = ?', to, from);
    });
  }

  private async importOne(source: string, originalName: string, category: MediaAsset['category'], stage: (s: Stage) => void, as?: { id: string; name: string }): Promise<MediaAsset> {
    stage('checking');
    const info = await stat(source);
    if (!info.isFile()) throw new UserError(t('That is a folder, not a file. Drop the files inside it instead.'));
    if (!info.size) throw new UserError(t('The file is empty.'));
    const head = await readHead(source, 256 * 1024);
    const family = identify(head);
    const sourceSha = await sha256(source);
    const known = as ? this.row(as.id) : this.db.get<Row>('SELECT * FROM media_assets WHERE source_sha = ?1 OR file_sha = ?1 LIMIT 1', sourceSha);
    if (known && existsSync(join(this.paths.media, known.file_name))) return this.find(known.id)!;

    const plan = await this.plan(source, family, head, info.size);
    if (as && plan.convert) throw new UserError(t('This is not a picture, video or sound file that Graceland can use.'));
    const key = uid();
    const fileName = `${key}.${plan.format.ext}`;
    // Everything is made in the temporary folder, which is emptied at each start, and moved over together with the entry.
    const target = join(this.paths.temp, fileName);
    let thumbName: string | null = null;
    try {
      if (plan.convert) {
        stage('converting');
        await this.ffmpeg.run([...plan.convert, `file:${target}`], CONVERT_TIMEOUT);
        const made = await this.ffmpeg.probe(target);
        plan.width = made.video?.width ?? plan.width;
        plan.height = made.video?.height ?? plan.height;
        if (plan.type !== 'image') plan.durationSec = made.durationSec ?? plan.durationSec;
      } else {
        stage('copying');
        await copyFile(source, target);
      }
      thumbName = await this.thumbnail(target, key, plan, family);
      const size = (await stat(target)).size;
      const fileSha = plan.convert ? await sha256(target) : sourceSha;
      const id = known?.id ?? as?.id ?? key;
      const name = known?.name ?? as?.name ?? (basename(originalName, extname(originalName)).trim().slice(0, 200) || t('Untitled'));
      this.db.tx(() => {
        // A known asset whose file went missing gets its file back under the same id.
        if (known) this.db.run('UPDATE media_assets SET file_name = ?, thumb_name = ?, mime = ?, size = ?, width = ?, height = ?, duration_sec = ?, converted = ?, file_sha = ? WHERE id = ?',
          fileName, thumbName, plan.format.mime, size, plan.width, plan.height, plan.durationSec, Number(!!plan.convert), fileSha, id);
        else this.db.run(
          `INSERT INTO media_assets (id, name, type, category, original_name, file_name, thumb_name, mime, size, width, height, duration_sec, favorite, converted, source_sha, file_sha, search, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
          id, name, plan.type, category, originalName.slice(0, 260), fileName, thumbName, plan.format.mime, size, plan.width, plan.height, plan.durationSec, Number(!!plan.convert), sourceSha, fileSha, fold(`${name} ${originalName}`), nowIso());
        renameSync(target, join(this.paths.media, fileName));
        if (thumbName) renameSync(join(this.paths.temp, `thumb-${thumbName}`), join(this.paths.thumbs, thumbName));
      });
      return this.find(id)!;
    } catch (e) {
      for (const path of [target, join(this.paths.media, fileName), ...(thumbName ? [join(this.paths.temp, `thumb-${thumbName}`), join(this.paths.thumbs, thumbName)] : [])]) await rm(path, { force: true });
      throw e;
    }
  }

  private async plan(source: string, family: Family, head: Buffer, size: number): Promise<Plan> {
    const input = ['-i', `file:${source}`];
    if (IMAGE_FAMILIES.includes(family)) return this.planImage(source, family, head, size, input);
    const direct = family === 'mp4' ? FORMATS.mp4 : family === 'webm' ? FORMATS.webm : family === 'mp3' ? FORMATS.mp3 : family === 'wav' ? FORMATS.wav : family === 'ogg' ? FORMATS.ogg : family === 'flac' ? FORMATS.flac : family === 'aac' ? FORMATS.aac : null;
    if (!this.ffmpeg.available) {
      if (!direct) throw new UserError(t('This file type needs the bundled converter, which is missing. Reinstall Graceland to repair it.'));
      return { type: direct.mime.startsWith('video') ? 'video' : 'audio', format: direct, convert: null, width: null, height: null, durationSec: null, thumbFilter: null };
    }
    const p = await this.ffmpeg.probe(source);
    if (!p.video && !p.audio) throw new UserError(t('This file is damaged: no picture or sound could be read from it.'));
    if (p.video) return this.planVideo(family, p, p.video, input);
    return this.planAudio(family, p, input, direct);
  }

  private async planImage(source: string, family: Family, head: Buffer, size: number, input: string[]): Promise<Plan> {
    const base = { type: 'image', convert: null, durationSec: null, thumbFilter: '' } as const;
    if (family === 'svg') {
      if (size > MAX_SVG) throw new UserError(t('This SVG is too large. Save it as PNG instead.'));
      return { ...base, format: FORMATS.svg, ...checkSvg(decodeText(await readFile(source))), thumbFilter: null };
    }
    if (family === 'bmp' || family === 'tiff') return { ...base, format: FORMATS.png, convert: [...input, '-frames:v', '1'], width: null, height: null };
    const format = FORMATS[family as 'png' | 'jpeg' | 'webp' | 'gif'];
    const video = this.ffmpeg.available ? (await this.ffmpeg.probe(source)).video : null;
    const [width, height] = video && video.width > 0 ? [video.width, video.height] : family === 'webp' ? [webpSize(head)?.width ?? null, webpSize(head)?.height ?? null] : [null, null];
    const turn = family === 'jpeg' ? jpegOrientation(head) : 1;
    return { ...base, format, width: turn >= 5 ? height : width, height: turn >= 5 ? width : height, thumbFilter: ORIENT[turn] ?? '' };
  }

  private planVideo(family: Family, p: Probe, v: NonNullable<Probe['video']>, input: string[]): Plan {
    const audio = p.audio?.codec ?? null;
    const h264 = v.codec === 'h264' && /^yuvj?420p$/.test(v.pixelFormat);
    const mp4Video = h264 || v.codec === 'vp9' || v.codec === 'av1';
    const mp4Audio = audio === null || audio === 'aac' || audio === 'mp3';
    const base = { type: 'video', width: v.width, height: v.height, durationSec: p.durationSec, thumbFilter: '' } as const;
    if (family === 'mp4' && mp4Video && mp4Audio) return { ...base, format: FORMATS.mp4, convert: null };
    if (family === 'webm' && /^(vp8|vp9|av1)$/.test(v.codec) && (audio === null || /^(opus|vorbis)$/.test(audio))) return { ...base, format: FORMATS.webm, convert: null };
    // Streams that already fit are repackaged without losing quality.
    const convert = [...input, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', ...(h264 ? ['-c:v', 'copy'] : H264), ...(audio === 'aac' ? ['-c:a', 'copy'] : AAC), '-movflags', '+faststart'];
    return { ...base, format: FORMATS.mp4, convert };
  }

  private planAudio(family: Family, p: Probe, input: string[], direct: Format | null): Plan {
    const codec = p.audio!.codec;
    const base = { type: 'audio', width: null, height: null, durationSec: p.durationSec, thumbFilter: null } as const;
    if (family === 'mp4' && codec === 'aac') return { ...base, format: FORMATS.m4a, convert: null };
    if (family === 'webm') return { ...base, format: FORMATS.weba, convert: null };
    const playable = /^(mp3|aac|flac|vorbis|opus|pcm_(u8|s16le|s24le|s32le|f32le))$/.test(codec);
    if (direct && family !== 'mp4' && playable) return { ...base, format: direct, convert: null };
    return { ...base, format: FORMATS.m4a, convert: [...input, '-map', '0:a:0', '-vn', ...AAC, '-movflags', '+faststart'] };
  }

  private async thumbnail(file: string, key: string, plan: Plan, family: Family): Promise<string | null> {
    if (plan.thumbFilter === null || !this.ffmpeg.available) return null;
    const ext = plan.type === 'image' && family !== 'jpeg' ? 'png' : 'jpg';
    const thumb = `${key}.${ext}`;
    const seek = plan.type === 'video' && plan.durationSec ? ['-ss', String(Math.min(2, plan.durationSec * 0.2).toFixed(2))] : [];
    const rotate = plan.type === 'image' ? ['-noautorotate'] : [];
    const out = join(this.paths.temp, `thumb-${thumb}`);
    const { code } = await this.ffmpeg.run([...seek, ...rotate, '-i', `file:${file}`, '-frames:v', '1', '-an', '-vf', `${plan.thumbFilter}scale='min(640,iw)':-2`, ...(ext === 'jpg' ? ['-q:v', '4'] : []), `file:${out}`], 60_000, true);
    if (code === 0 && existsSync(out)) return thumb;
    // FFmpeg cannot read animated WebP; everything else that will not decode is broken.
    if (family === 'webp' && plan.width) return null;
    throw new UserError(t('This file is damaged and cannot be shown.'));
  }

  private row(id: string): Row | undefined { return this.db.get<Row>('SELECT * FROM media_assets WHERE id = ?', id); }

  private toAsset(r: Row, collectionIds: string[]): MediaAsset {
    return {
      id: r.id, name: r.name, type: r.type, category: r.category, originalName: r.original_name, mime: r.mime, size: r.size, width: r.width, height: r.height, durationSec: r.duration_sec, favorite: !!r.favorite,
      collectionIds, hasThumbnail: !!r.thumb_name || r.type === 'image', converted: !!r.converted, available: existsSync(join(this.paths.media, r.file_name)), createdAt: r.created_at,
    };
  }
}

async function readHead(file: string, bytes: number): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(bytes), 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally { await handle.close(); }
}
