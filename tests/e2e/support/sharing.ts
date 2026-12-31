/** Several church computers on one shared folder. They run one after the other, each with its own data folder. */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { contentHash } from '../../../src/main/modules/sharing/planner';
import type { Song } from '../../../src/shared/model';
import type { SharedArea, SharingStatus } from '../../../src/shared/sharing';
import { song } from '../../fixtures';
import { Graceland, expect } from './app';

export const SHARE = 'Graceland shared library';
export const statusOf = (op: Page): Promise<SharingStatus> => op.evaluate(() => window.Graceland.sharing.status());

export async function joinShare(c: Graceland, drive: string, name: string): Promise<void> {
  await c.chooseFiles([drive]);
  await c.op.evaluate(async (n) => { await window.Graceland.sharing.setComputerName(n); await window.Graceland.sharing.choose(); await window.Graceland.sharing.join(); }, name);
  await synced(c.op);
}
/** Two complete rounds: one that was already running may have looked before the last change. */
export async function synced(op: Page): Promise<SharingStatus> {
  for (let i = 0; i < 2; i++) {
    const before = (await statusOf(op)).lastSync;
    await op.evaluate(() => window.Graceland.sharing.syncNow().then(() => undefined));
    await expect.poll(async () => { const s = await statusOf(op); return s.lastSync !== before && (s.state === 'idle' || s.state === 'asking') ? 'done' : s.state; }, { timeout: 30_000 }).toBe('done');
  }
  return statusOf(op);
}

/* ---------- Documents, straight through the app's own interface ---------- */

export const ownSong = (title: string, text: string): Song => song({ title, category: 'Worship', arrangements: [], sections: [{ id: 'v', kind: 'verse', label: 'Verse 1', text, translation: '' }] });
export const saveSongs = (op: Page, songs: Song[]): Promise<void> => op.evaluate(async (all) => { for (const s of all) await window.Graceland.songs.save(s); }, songs);
export const removeSongs = (op: Page, ids: string[]): Promise<void> => op.evaluate(async (all) => { for (const id of all) await window.Graceland.songs.remove(id); }, ids);
/** Rewrites the words of one song, as somebody else at this computer would. */
export const reword = (op: Page, id: string, text: string): Promise<void> => op.evaluate(async ([i, words]) => { const s = await window.Graceland.songs.get(i); await window.Graceland.songs.save({ ...s, sections: [{ ...s.sections[0]!, text: words }] }); }, [id, text] as const);
/** Title to words, without the songs that came with Graceland. */
export const wordsIn = (op: Page): Promise<Record<string, string>> => op.evaluate(() => window.Graceland.songs.list({}).then((all) => Object.fromEntries(all.filter((s) => s.category !== 'Hymn').map((s) => [s.title, s.sections.map((x) => x.text).join('|')]).sort())));
export const countSongs = (op: Page): Promise<number> => op.evaluate(() => window.Graceland.songs.list({ category: 'Worship' }).then((all) => all.length));

/* ---------- The folder itself ---------- */

export const itemsIn = (drive: string, area: SharedArea): string[] => { const dir = join(drive, SHARE, 'items', area); return existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.json')) : []; };
interface Item<T> { deleted: boolean; by: string; seen: string[]; data: T }
const itemFile = (drive: string, area: SharedArea, id: string): string => join(drive, SHARE, 'items', area, `${id}.json`);
const readItem = <T>(drive: string, area: SharedArea, id: string): Item<T> => JSON.parse(readFileSync(itemFile(drive, area, id), 'utf8')) as Item<T>;
export const readSong = (drive: string, id: string): Item<Song> => readItem<Song>(drive, 'songs', id);
/** What another computer writes when somebody there changes a document. */
export function editElsewhere<T extends object>(drive: string, area: SharedArea, id: string, change: (doc: T) => T): void {
  const item = readItem<T>(drive, area, id);
  const file = itemFile(drive, area, id);
  writeFileSync(`${file}.tmp`, JSON.stringify({ ...item, by: 'other-computer', seen: [...item.seen, contentHash(item.data)], data: change(item.data) }));
  renameSync(`${file}.tmp`, file);
}
export const changedElsewhere = (drive: string, id: string, text: string): void => editElsewhere<Song>(drive, 'songs', id, (s) => ({ ...s, sections: [{ ...s.sections[0]!, text }] }));
