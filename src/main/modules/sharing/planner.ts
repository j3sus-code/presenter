import { createHash } from 'node:crypto';

/** What a document is, apart from when it was saved and who likes it. */
const IGNORED = new Set(['createdAt', 'updatedAt', 'favorite', 'builtIn']);
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k, x]) => !IGNORED.has(k) && x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)]));
}
/** The same content gives the same hash on every computer. */
export const contentHash = (doc: unknown): string => createHash('sha256').update(JSON.stringify(sorted(doc))).digest('hex');

/** The version this computer last had in common with the folder, and the versions that one replaced. */
export interface Base { hash: string; seen: string[] }
/** What is in the folder. `seen`: every version the writer knew and replaced. */
export interface There { hash: string; seen: string[]; deleted: boolean }
export type Action = 'none' | 'record' | 'forget' | 'send' | 'take' | 'conflict' | 'deleteHere' | 'deleteThere';

export const MAX_SEEN = 200;
export const history = (...parts: (readonly string[] | string | undefined)[]): string[] => [...new Set(parts.flatMap((p) => p ?? []))].slice(-MAX_SEEN);

/**
 * Three-way comparison of one document. Clocks play no part. A version in the folder replaces ours only if its writer
 * had seen ours: two computers that write at the same moment overwrite each other's file, and this is how it is noticed.
 */
export function decide(here: string | null, base: Base | null, there: There | null): Action {
  // A single missing file says nothing: it may not have arrived yet. A real deletion leaves a marker.
  if (!there) return here ? 'send' : base ? 'forget' : 'none';
  if (there.deleted) {
    if (!here) return base ? 'forget' : 'none';
    return base?.hash === here && there.seen.includes(here) ? 'deleteHere' : 'send';
  }
  if (!here) {
    if (!base) return 'take';
    return there.hash === base.hash || (base.seen.includes(there.hash) && !there.seen.includes(base.hash)) ? 'deleteThere' : 'take';
  }
  if (here === there.hash) return base?.hash === here && there.seen.every((s) => base.seen.includes(s)) ? 'none' : 'record';
  if (there.hash === base?.hash) return 'send';
  const untouched = !base || base.hash === here;
  if (untouched && there.seen.includes(here)) return 'take';
  // The folder went back to something older, as cloud folders do while they catch up.
  if (base?.seen.includes(there.hash)) return 'send';
  return 'conflict';
}

/** Deletions are asked about when there are more than 20 of them and more than a quarter of the area. */
export const tooManyDeletions = (count: number, total: number): boolean => count > 20 && count > total / 4;
