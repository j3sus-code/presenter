/** The shared library. Rules: docs/SHARED_LIBRARY.md. */
export const sharedAreas = ['songs', 'presentations', 'services', 'announcements', 'themes', 'media'] as const;
export type SharedArea = (typeof sharedAreas)[number];

export interface SharingConflict { id: string; area: SharedArea; name: string; /** Name given to this computer's version. */ copyName: string; at: string }
export interface SharingStatus {
  /** 'paused' while something is live. 'asking' when a sync would delete unusually much: see `deletions`. */
  state: 'off' | 'idle' | 'syncing' | 'paused' | 'unreachable' | 'asking';
  folder: string | null; computerName: string;
  lastSync: string | null;
  /** Documents changed here and not yet in the folder. */
  waiting: number;
  progress: { done: number; total: number } | null;
  computers: { name: string; lastSeen: string; thisOne: boolean }[];
  conflicts: SharingConflict[];
  deletions: { area: SharedArea; count: number; names: string[] }[];
  /** Files that could not be used, in plain words. */
  problems: string[];
}
/** What was found in a folder the operator picked, before anything is changed. */
export interface SharingOffer { folder: string; existing: boolean; there: Partial<Record<SharedArea, number>>; here: Partial<Record<SharedArea, number>>; computers: string[] }
