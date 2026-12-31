import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, type Stats } from 'node:fs';
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { sharedAreas, type SharedArea } from '../../../shared/sharing';
import { codeOf } from '../../core/errors';

export const FOLDER_NAME = 'Graceland shared library';
/** Its name until 0.3.1. One that exists is joined, never doubled. */
export const OLD_FOLDER_NAME = 'Chancel shared library';
export const FORMAT_VERSION = 1;
const MARKER = 'chancel-share.json';
const MAX_ITEM = 32 * 1024 * 1024;
const MAX_FILES = 50_000;

/** Used in file names, so nothing but plain characters, and none of the names Windows keeps for devices. */
export const safeId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(id);
const shareId = z.string().refine(safeId);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const markerSchema = z.object({ format: z.literal('chancel-share'), version: z.number().int().min(1), id: shareId });
const itemSchema = z.object({ area: z.enum(sharedAreas), id: shareId, updatedAt: z.string().max(40), by: z.string().max(64), deleted: z.boolean(), data: z.unknown(), seen: z.array(hash).max(1000).default([]) });
export type Item = z.infer<typeof itemSchema>;
const computerSchema = z.object({ name: z.string().trim().min(1).max(60), lastSeen: z.string().max(40), version: z.string().max(40) });
export type Computer = z.infer<typeof computerSchema>;

export type Look = { kind: 'share'; id: string } | { kind: 'none' } | { kind: 'newer' } | { kind: 'unreadable' };
export interface Found { stamp: string; id: string }

/** The shared folder is no longer there, or no longer whole. */
export class FolderGone extends Error { override name = 'FolderGone'; }

/** File access to the shared folder. Everything in it is untrusted: links are not followed, sizes are limited, names never become paths. */
export class ShareFolder {
  constructor(readonly root: string) {}

  /** What the folder is. A missing or unreachable one counts as unreadable, never as empty. */
  async look(): Promise<Look> {
    try { if (!(await stat(this.root)).isDirectory()) return { kind: 'unreadable' }; } catch { return { kind: 'unreadable' }; }
    let text: string;
    try { text = await this.read(join(this.root, MARKER), 10_000); } catch (e) { return codeOf(e) === 'ENOENT' ? { kind: 'none' } : { kind: 'unreadable' }; }
    try {
      const m = markerSchema.parse(JSON.parse(text));
      return m.version > FORMAT_VERSION ? { kind: 'newer' } : { kind: 'share', id: m.id };
    } catch { return { kind: 'unreadable' }; }
  }

  /** Starts a library here. An id written by another computer in the meantime wins. */
  async create(): Promise<Look> {
    // Not recursive: a drive that has just gone must not be made up again as an empty folder.
    await mkdir(this.root).catch((e: unknown) => { if (codeOf(e) !== 'EEXIST') throw e; });
    try { await writeFile(join(this.root, MARKER), JSON.stringify({ format: 'chancel-share', version: FORMAT_VERSION, id: randomUUID() }), { flag: 'wx', flush: true }); } catch (e) { if (codeOf(e) !== 'EEXIST') throw e; }
    return this.look();
  }

  /** Part of a shared library without its main file: damaged, or still arriving. */
  async hasRemains(): Promise<boolean> { return lstat(join(this.root, 'items')).then(() => true, () => false); }

  /** Adds folders that are missing inside the library, never the library itself. */
  async prepare(): Promise<void> {
    let sure = false;
    for (const dir of ['items', ...sharedAreas.map((a) => join('items', a)), 'media', 'computers']) {
      const path = join(this.root, dir);
      const info = await lstat(path).catch(() => null);
      // A link in place of a folder would lead out of the library.
      if (info && !info.isDirectory()) throw new Error('not a folder');
      if (info) continue;
      if (!sure && (await this.look()).kind !== 'share') throw new FolderGone();
      sure = true;
      await mkdir(path);
    }
  }

  /** The documents of an area with something that changes when a file does, and names that do not belong there. */
  async list(area: SharedArea): Promise<{ found: Found[]; strange: string[] }> {
    const dir = join(this.root, 'items', area);
    const names = (await this.names(dir)).filter((n) => n.endsWith('.json'));
    const strange: string[] = [];
    const found: Found[] = [];
    // A few at a time: a slow network drive must not use up the threads that also read media for the audience.
    for (let i = 0; i < names.length; i += 2) {
      await Promise.all(names.slice(i, i + 2).map(async (n) => {
        const id = n.slice(0, -5);
        const info = await lstat(join(dir, n)).catch(() => null);
        if (!info) return;
        if (!safeId(id) || !info.isFile() || info.size > MAX_ITEM) strange.push(n);
        else found.push({ id, stamp: stampOf(info) });
      }));
    }
    return { found, strange };
  }

  /** null when the file is half-written, damaged, or not what its name says. */
  async item(area: SharedArea, id: string): Promise<Item | null> {
    let text: string;
    try { text = await this.read(this.itemPath(area, id), MAX_ITEM); } catch (e) { if (codeOf(e) === 'ENOENT') return null; throw e; }
    try {
      const parsed = itemSchema.parse(JSON.parse(text));
      return parsed.area === area && parsed.id === id ? parsed : null;
    } catch { return null; }
  }
  async stampOf(area: SharedArea, id: string): Promise<string | null> { const info = await lstat(this.itemPath(area, id)).catch(() => null); return info ? stampOf(info) : null; }

  async writeItem(item: Item): Promise<string> {
    return this.replace(this.itemPath(item.area, item.id), JSON.stringify(item));
  }
  async removeItem(area: SharedArea, id: string): Promise<void> { await rm(this.itemPath(area, id), { force: true }); }

  /* ---------- Media ---------- */

  async sendMedia(source: string, sha: string, ext: string, size: number, signal: AbortSignal): Promise<void> {
    const target = this.mediaPath(sha, ext);
    const there = await lstat(target).catch(() => null);
    if (there?.isFile() && there.size === size) return;
    const part = `${target}.${randomUUID().slice(0, 8)}.part`;
    try {
      await pipeline(createReadStream(source), createWriteStream(part, { flags: 'wx', flush: true }), { signal });
      await rename(part, target);
    } catch (e) { await rm(part, { force: true }).catch(() => undefined); throw e; }
  }

  /** Copies a media file here if it is complete and really the one meant. false = it has not arrived yet. */
  async fetchMedia(sha: string, ext: string, size: number, target: string, signal: AbortSignal): Promise<boolean> {
    const source = this.mediaPath(sha, ext);
    const info = await lstat(source).catch(() => null);
    if (!info?.isFile() || info.size !== size) return false;
    const digest = createHash('sha256');
    const check = new Transform({ transform(chunk: Buffer, _enc, done) { digest.update(chunk); done(null, chunk); } });
    await pipeline(createReadStream(source), check, createWriteStream(target, { flags: 'wx' }), { signal });
    return digest.digest('hex') === sha;
  }
  /** A media file's ending, when only its content is known. */
  async mediaExt(sha: string): Promise<string | null> { return (await this.names(join(this.root, 'media'))).find((n) => n.startsWith(`${sha}.`) && !n.endsWith('.part'))?.slice(sha.length + 1) ?? null; }
  async removeMedia(sha: string, ext: string): Promise<void> { await rm(this.mediaPath(sha, ext), { force: true }); }

  /* ---------- Computers ---------- */

  async computers(): Promise<(Computer & { id: string })[]> {
    const out: (Computer & { id: string })[] = [];
    for (const n of (await this.names(join(this.root, 'computers')).catch(() => [])).filter((x) => x.endsWith('.json') && safeId(x.slice(0, -5))).slice(0, 200)) {
      try { out.push({ id: n.slice(0, -5), ...computerSchema.parse(JSON.parse(await this.read(join(this.root, 'computers', n), 10_000))) }); } catch { /* shown again once it is complete */ }
    }
    return out;
  }
  async writeComputer(id: string, c: Computer): Promise<void> { await this.replace(join(this.root, 'computers', `${id}.json`), JSON.stringify(c)); }

  /* ---------- Inside ---------- */

  private itemPath(area: SharedArea, id: string): string {
    if (!safeId(id)) throw new Error('unsafe id');
    return join(this.root, 'items', area, `${id}.json`);
  }
  private mediaPath(sha: string, ext: string): string {
    if (!/^[0-9a-f]{64}$/.test(sha) || !/^[a-z0-9]{2,5}$/.test(ext)) throw new Error('unsafe media name');
    return join(this.root, 'media', `${sha}.${ext}`);
  }
  private async names(dir: string): Promise<string[]> {
    if (!(await lstat(dir)).isDirectory()) throw new Error('not a folder');
    return (await readdir(dir)).slice(0, MAX_FILES);
  }
  private async read(file: string, max: number): Promise<string> {
    const info = await lstat(file);
    if (!info.isFile() || info.size > max) throw new Error('not usable');
    return readFile(file, 'utf8');
  }
  /**
   * The file is either the old one or the new one, never half of it. Returns the stamp of the file written here, taken before it
   * gets its name: afterwards another computer's file may already stand in its place, and would pass for this one, never to be read.
   */
  private async replace(target: string, text: string): Promise<string> {
    const part = `${target}.${randomUUID().slice(0, 8)}.part`;
    try {
      await writeFile(part, text, { flag: 'wx', flush: true });
      const stamp = stampOf(await lstat(part));
      await rename(part, target);
      return stamp;
    } catch (e) { await rm(part, { force: true }).catch(() => undefined); throw e; }
  }
}
const stampOf = (s: Stats): string => `${s.mtimeMs}:${s.size}:${s.ino}`;
