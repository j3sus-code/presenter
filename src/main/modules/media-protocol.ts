import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import type { Media } from './media';

export type ByteRange = { start: number; end: number };

/** A single `bytes=` range. null = no usable range (send everything); 'invalid' = cannot be satisfied. */
export function parseRange(header: string | null, size: number): ByteRange | 'invalid' | null {
  const m = /^\s*bytes=(\d*)-(\d*)\s*$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || (!m[1] && Number(m[2]) === 0)) return 'invalid';
  return start > end ? null : { start, end };
}

const plain = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers });

/** Answers media://asset/<id> and media://thumb/<id>. */
export async function serveMedia(media: Pick<Media, 'file'>, request: { url: string; method: string; headers: Headers }): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405);
  let kind: string;
  let id: string;
  try {
    const url = new URL(request.url);
    kind = url.hostname;
    id = decodeURIComponent(url.pathname.slice(1));
  } catch { return plain(400); }
  if (kind !== 'asset' && kind !== 'thumb') return plain(404);
  const file = media.file(id, kind);
  const info = file && (await stat(file.path).catch(() => null));
  if (!file || !info?.isFile()) return plain(404);
  const headers: Record<string, string> = {
    'Content-Type': file.mime, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
  };
  const range = parseRange(request.headers.get('range'), info.size);
  if (range === 'invalid') return plain(416, { 'Content-Range': `bytes */${info.size}` });
  const { start, end } = range ?? { start: 0, end: info.size - 1 };
  headers['Content-Length'] = String(end - start + 1);
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
  const body = request.method === 'HEAD' ? null : (Readable.toWeb(createReadStream(file.path, { start, end })) as ReadableStream<Uint8Array>);
  return new Response(body as BodyInit | null, { status: range ? 206 : 200, headers });
}
