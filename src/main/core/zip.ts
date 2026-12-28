import { createWriteStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { openPromise, type Entry, type ZipFile } from 'yauzl';
import { ZipFile as ZipWriter } from 'yazl';
import { codeOf, UserError } from './errors';

const GB = 1024 ** 3;
export const ZIP_LIMITS = { entries: 20_000, total: 64 * GB, entry: 8 * GB, ratio: 200, ratioFloor: 50 * 1024 * 1024 };

/** Reads an archive by entry name. Names are only looked up here; they never become output paths. */
export class ZipReader {
  private constructor(private readonly zip: ZipFile, private readonly entries: Map<string, Entry>) {}

  static async open(file: string, limits: Partial<typeof ZIP_LIMITS> = {}): Promise<ZipReader> {
    const max = { ...ZIP_LIMITS, ...limits };
    let zip: ZipFile;
    try { zip = await openPromise(file, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true }); } catch (e) {
      if (codeOf(e)) throw e;
      throw new UserError('This file is damaged or is not the right kind of file.');
    }
    const entries = new Map<string, Entry>();
    try {
      let total = 0;
      for await (const entry of zip.eachEntry()) {
        if (entry.fileName.endsWith('/')) continue;
        total += entry.uncompressedSize;
        const bomb = entry.uncompressedSize > max.ratioFloor && entry.uncompressedSize > entry.compressedSize * max.ratio;
        if (entries.size >= max.entries || total > max.total || entry.uncompressedSize > max.entry || bomb) throw new UserError('This file is too large or has been tampered with, so it was not opened.');
        if (entries.has(entry.fileName)) throw new UserError('This file is damaged: it contains the same entry twice.');
        entries.set(entry.fileName, entry);
      }
    } catch (e) {
      zip.close();
      throw e instanceof UserError ? e : new UserError('This file is damaged or has been tampered with, so it was not opened.');
    }
    return new ZipReader(zip, entries);
  }

  get names(): string[] { return [...this.entries.keys()]; }
  size(name: string): number | null { return this.entries.get(name)?.uncompressedSize ?? null; }

  async stream(name: string): Promise<Readable> {
    const entry = this.entries.get(name);
    if (!entry) throw new UserError('This file is incomplete: part of its contents is missing.');
    if (entry.isEncrypted()) throw new UserError('This file is password protected. Remove the password first.');
    return this.zip.openReadStreamPromise(entry);
  }

  async read(name: string, maxBytes: number): Promise<Buffer> {
    if ((this.size(name) ?? 0) > maxBytes) throw new UserError('This file is too large or has been tampered with, so it was not opened.');
    const chunks: Buffer[] = [];
    try { for await (const c of await this.stream(name)) chunks.push(c as Buffer); } catch (e) { throw this.damaged(e); }
    return Buffer.concat(chunks);
  }

  /** The caller chooses the output path. */
  async extract(name: string, target: string): Promise<void> {
    try { await pipeline(await this.stream(name), createWriteStream(target, { flags: 'wx' })); } catch (e) { throw this.damaged(e); }
  }

  close(): void { this.zip.close(); }

  private damaged(e: unknown): unknown {
    const system = /^(ENOSPC|EACCES|EPERM|EBUSY)$/.test(codeOf(e) ?? '');
    return e instanceof UserError || system ? e : new UserError('This file is damaged: part of its contents cannot be read.');
  }
}

export interface ZipInput { name: string; data?: Buffer; file?: string }

/** Streams entries into a new archive; the target appears only once it is complete. */
export async function writeZip(target: string, entries: ZipInput[]): Promise<void> {
  const zip = new ZipWriter();
  const partial = `${target}.part`;
  const failed = new Promise<never>((_, reject) => { zip.on('error', reject); });
  for (const e of entries) {
    if (e.file) zip.addFile(e.file, e.name, { compress: !/\.(jpg|png|webp|gif|mp4|webm|mp3|m4a|ogg|flac|weba|aac)$/.test(e.file) });
    else zip.addBuffer(e.data ?? Buffer.alloc(0), e.name);
  }
  zip.end();
  try {
    await Promise.race([pipeline(zip.outputStream, createWriteStream(partial)), failed]);
    await rename(partial, target);
  } catch (e) {
    await rm(partial, { force: true }).catch(() => undefined);
    throw e;
  }
}
