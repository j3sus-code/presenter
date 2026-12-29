import { createHash } from 'node:crypto';
import { t } from '../../shared/i18n';
import { UserError } from './errors';

/** Case-, accent- and punctuation-insensitive form used for searching. SQLite's own LIKE only folds ASCII. */
export const fold = (s: string): string =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const searchTerms = (query: string | undefined): string[] => fold(query ?? '').split(' ').filter(Boolean).slice(0, 12);

/** Deterministic id, so regenerated slides keep their identity between playlists. */
export const stableId = (...parts: (string | number)[]): string => createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 32);

export const nowIso = (): string => new Date().toISOString();

/** Decodes text files of unknown origin: BOM, then strict UTF-8, then the likelier Windows code page. */
export function decodeText(buf: Uint8Array): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* legacy encoding */ }
  // Cyrillic text has runs of high bytes; accented Latin has isolated ones.
  let pairs = 0;
  let high = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i]! >= 0xc0) { high++; if (buf[i + 1]! >= 0xc0) pairs++; }
  return new TextDecoder(pairs > high / 2 ? 'windows-1251' : 'windows-1252').decode(buf);
}

export function parseJson(text: string, what: string): unknown {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new UserError(t('{file} is damaged or is not the right kind of file.', { file: what })); }
}

/** Lets timers, input and IPC run between batches of synchronous work. */
export const breathe = (): Promise<void> => new Promise((r) => setImmediate(r));

export function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) { const k = key(r); const list = out.get(k); if (list) list.push(r); else out.set(k, [r]); }
  return out;
}
