import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { z } from 'zod';
import { t } from '../../../shared/i18n';
import { uid } from '../../../shared/model';
import { sharedAreas, type SharedArea, type SharingConflict, type SharingOffer, type SharingStatus } from '../../../shared/sharing';
import { codeOf, toUserMessage, UserError } from '../../core/errors';
import type { Logger } from '../../core/logger';
import type { DataPaths } from '../../core/paths';
import { breathe, nowIso, parseJson } from '../../core/text';
import type { Backups } from '../backup';
import type { LiveController } from '../live';
import type { MusicController } from '../music';
import { FOLDER_NAME, FolderGone, OLD_FOLDER_NAME, safeId, ShareFolder, type Item } from './folder';
import { LocalLibrary, nameOf, type DocArea, type Local, type LocalDeps, type MediaData } from './library';
import { decide, history, tooManyDeletions, type Action, type Base, type There } from './planner';

const EVERY_MS = 60_000;
const AFTER_SAVE_MS = 3000;
/** Everything is read again now and then: a cloud folder may bring back a file with its old time and size. */
const REREAD_MS = 30 * 60_000;
const HERE_I_AM_MS = 10 * 60_000;
const MARKER_DAYS = 180;
const MAX_PROBLEMS = 20;
/** Rounds a document may stay unsettled before the operator hears of it. */
const STUCK_ROUNDS = 3;
/** What others refer to comes first, so a service rarely arrives before its songs. */
const ORDER: readonly SharedArea[] = ['media', 'themes', 'songs', 'presentations', 'announcements', 'services'];

const configSchema = z.object({ computerId: z.string().refine(safeId), computerName: z.string().trim().min(1).max(60), folder: z.string().max(4096).nullable(), shareId: z.string().refine(safeId).nullable(), lastSync: z.string().max(40).nullable(), /** Sharing ended because of a restore; said until the operator joins again or leaves. */ restored: z.boolean().default(false) });
type Config = z.infer<typeof configSchema>;
interface Step { area: SharedArea; id: string; action: Action; here: Local | null; base: Base | null; there: There | null }
/** What was read from one file. `there` null = not usable. */
interface Read { stamp: string; there: There | null; by: string; updatedAt: string; sha: string | null }

/** Raised when a running sync has to give way: something went live, a restore starts, or the app ends. */
class Interrupted extends Error { override name = 'Interrupted'; }

export interface SharingDeps extends LocalDeps {
  paths: DataPaths; log: Logger; backups: Backups; live: LiveController; music: Pick<MusicController, 'uses'>;
  version: string; hostName: string;
  onStatus(s: SharingStatus): void; onChanged(areas: SharedArea[]): void;
  /** Off in tests, which call sync() themselves. */
  automatic?: boolean;
}

/** Keeps this library and the ones on other computers alike through a folder they can all reach. */
export class Sharing {
  readonly library: LocalLibrary;
  private config: Config;
  private state: SharingStatus['state'];
  private folder: ShareFolder | null = null;
  private offered: { folder: string; existing: boolean } | null = null;
  private files = new Map<string, Read>();
  private rereadAt = 0;
  private greetedAt = -Infinity;
  private computers: (SharingStatus['computers'][number] & { id: string })[] = [];
  private waiting = 0;
  private progress: SharingStatus['progress'] = null;
  private problems: string[] = [];
  /** Deletions held back until the operator decides, and what was decided. */
  private held: { area: SharedArea; id: string; name: string }[] = [];
  private answer: { choice: 'delete' | 'keep'; keys: Set<string> } | null = null;
  /** Documents that could not be settled, and for how many rounds in the same state. */
  private stuck = new Map<string, { state: string; rounds: number }>();
  private deferred = new Map<string, Step>();
  private running: Promise<void> | null = null;
  private again = false;
  private stopper = new AbortController();
  private suspended = false;
  private closed = false;
  private timer: NodeJS.Timeout | null = null;
  private wasLive = false;

  constructor(private readonly d: SharingDeps) {
    this.library = new LocalLibrary(d);
    this.config = this.load();
    if (this.config.folder) this.folder = new ShareFolder(this.config.folder);
    this.state = this.folder ? 'idle' : 'off';
    d.live.onChange((s) => {
      if (s.live === this.wasLive) return;
      this.wasLive = s.live;
      if (!this.folder) return;
      if (s.live) { this.stopper.abort(new Interrupted()); this.set('paused'); } else this.wake(500);
    });
  }

  status(): SharingStatus {
    const areas = sharedAreas.filter((a) => this.held.some((x) => x.area === a));
    return {
      state: this.state, folder: this.config.folder, computerName: this.config.computerName, lastSync: this.config.lastSync, waiting: this.folder ? this.waiting : 0, progress: this.progress, computers: this.folder ? this.computers.map(({ name, lastSeen, thisOne }) => ({ name, lastSeen, thisOne })) : [],
      conflicts: this.d.db.all<SharingConflict>('SELECT id, area, name, copy_name AS copyName, at FROM share_conflicts ORDER BY at DESC').map((c) => ({ ...c })),
      deletions: areas.map((area) => { const list = this.held.filter((x) => x.area === area); return { area, count: list.length, names: list.slice(0, 50).map((x) => x.name) }; }),
      problems: [...(this.config.restored ? [t('Sharing was turned off because a backup was restored. Join the shared library again when everything is as it should be.')] : []), ...this.problems],
    };
  }

  /* ---------- What the operator does ---------- */

  start(): void { if (this.folder) this.wake(1500); }

  /** Only looks. The folder may be the shared one itself, or the place where it is or should be. */
  async inspect(picked: string): Promise<SharingOffer> {
    this.offered = null;
    const own = relative(resolve(this.d.paths.root), resolve(picked));
    if (!own || (!own.startsWith('..') && !/^[A-Za-z]:/.test(own) && own !== resolve(picked))) throw new UserError(t('This folder belongs to Graceland itself. Choose one that the other computers can reach as well.'));
    let folder = new ShareFolder(picked);
    let look = await folder.look();
    if (look.kind === 'none' && ![FOLDER_NAME, OLD_FOLDER_NAME].includes(basename(picked))) { folder = new ShareFolder(join(picked, existsSync(join(picked, OLD_FOLDER_NAME)) ? OLD_FOLDER_NAME : FOLDER_NAME)); look = await folder.look(); if (look.kind === 'unreadable') look = { kind: 'none' }; }
    if (look.kind === 'unreadable') throw new UserError(t('This folder cannot be read. Check that it is connected.'));
    if (look.kind === 'newer') throw new UserError(t('This shared library was made by a newer version of Graceland. Install the latest version on this computer.'));
    if (look.kind === 'none' && (await folder.hasRemains())) throw new UserError(t('This folder holds part of a shared library, but its main file is missing. It may still be arriving. Wait a little, or choose another folder.'));
    const there: SharingOffer['there'] = {};
    let computers: string[] = [];
    if (look.kind === 'share') {
      for (const area of sharedAreas) {
        let n = 0;
        for (const f of (await folder.list(area).catch(() => ({ found: [] }))).found) { const item = await folder.item(area, f.id).catch(() => null); if (item && !item.deleted) n++; }
        there[area] = n;
      }
      computers = (await folder.computers()).filter((c) => c.id !== this.config.computerId).map((c) => c.name);
    }
    const here = Object.fromEntries(sharedAreas.map((area) => [area, this.here(area).size])) as SharingOffer['here'];
    this.offered = { folder: folder.root, existing: look.kind === 'share' };
    return { folder: folder.root, existing: look.kind === 'share', there, here, computers };
  }

  async join(): Promise<SharingStatus> {
    const { offered } = this;
    if (!offered) throw new UserError(t('Choose the folder first.'));
    if (this.d.live.state.live) throw new UserError(t('A presentation is live. Join the shared library when it has ended.'));
    await this.interrupt();
    const folder = new ShareFolder(offered.folder);
    const look = offered.existing ? await folder.look() : await folder.create();
    if (look.kind !== 'share') throw new UserError(t('This folder cannot be read. Check that it is connected.'));
    await folder.prepare();
    await this.d.backups.create({ includeMedia: false });
    this.reset();
    this.setShareInDb(look.id);
    this.folder = folder;
    this.offered = null;
    this.save({ folder: folder.root, shareId: look.id, lastSync: null, restored: false });
    this.set('idle');
    this.wake(0);
    return this.status();
  }

  async leave(): Promise<SharingStatus> {
    await this.interrupt();
    this.reset();
    this.folder = null;
    this.save({ folder: null, shareId: null, lastSync: null, restored: false });
    return this.set('off');
  }

  syncNow(): SharingStatus { this.rereadAt = 0; this.wake(0); return this.status(); }

  setComputerName(computerName: string): SharingStatus {
    this.save({ computerName });
    this.greetedAt = -Infinity;
    this.wake(1000);
    return this.changed();
  }

  async answerDeletions(choice: 'delete' | 'keep'): Promise<SharingStatus> {
    if (!this.held.length) return this.status();
    if (choice === 'delete') await this.d.backups.create({ includeMedia: this.held.some((x) => x.area === 'media') });
    // Only what was listed: anything deleted since then is asked about again.
    this.answer = { choice, keys: new Set(this.held.map((x) => `${x.area}:${x.id}`)) };
    this.held = [];
    this.set('idle');
    this.wake(0);
    return this.status();
  }

  dismissConflict(id: string): SharingStatus { this.d.db.run('DELETE FROM share_conflicts WHERE id = ?', id); return this.changed(); }

  /* ---------- What happens around it ---------- */

  /** Something was saved here. */
  nudge(): void { if (this.folder && !this.d.live.state.live) this.wake(AFTER_SAVE_MS); }

  /**
   * Called before a document from an editor is stored. If a version from another computer arrived while it was open,
   * the editor never showed it, and saving would silently replace it: that version is kept as a copy.
   */
  beforeSave(area: DocArea, incoming: { id: string; updatedAt: string }): void {
    if (!this.folder) return;
    const now = this.library.updatedAt(area, incoming.id);
    const base = this.d.db.get<{ taken_at: string | null; taken_from: string | null }>('SELECT taken_at, taken_from FROM share_base WHERE area = ? AND id = ?', area, incoming.id);
    if (!now || base?.taken_at !== now || incoming.updatedAt === now) return;
    this.d.db.tx(() => { this.keepCopy(area, incoming.id, base.taken_from ?? t('another computer')); });
  }

  /** A restore brings back an older library on purpose. Syncing would undo that at once, so sharing ends with it. */
  async duringRestore(work: () => Promise<void>): Promise<void> {
    this.suspended = true;
    try {
      await this.interrupt();
      await work();
      this.library.forget();
      if (!this.folder) return;
      this.reset();
      this.folder = null;
      this.save({ folder: null, shareId: null, lastSync: null, restored: true });
      this.set('off');
    } finally { this.suspended = false; }
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stopper.abort(new Interrupted());
  }

  /* ---------- Syncing ---------- */

  /** One complete round. Never throws; resolves when it is over. A call during a round starts another one after it. */
  sync(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    if (!this.folder || this.closed || this.suspended) return Promise.resolve();
    if (this.d.live.state.live) { this.set('paused'); return Promise.resolve(); }
    this.stopper = new AbortController();
    this.running = this.round(this.folder).catch((e: unknown) => {
      this.progress = null;
      if (this.closed || this.suspended) return;
      if (e instanceof Interrupted || this.stopper.signal.aborted) { this.set(this.d.live.state.live ? 'paused' : 'idle'); return; }
      // A folder that vanished in the middle is simply out of reach.
      const gone = e instanceof FolderGone || codeOf(e) === 'ENOENT';
      if (!gone) this.d.log.error('Syncing the shared library failed', e);
      this.problems = gone ? [] : [toUserMessage(e)];
      this.set('unreachable');
    }).finally(() => {
      this.running = null;
      if (this.closed) return;
      const soon = this.again;
      this.again = false;
      this.wake(soon ? 1000 : EVERY_MS);
    });
    return this.running;
  }

  private wake(ms: number): void {
    if (this.closed || !this.folder || this.d.automatic === false) return;
    if (this.running) { if (ms < EVERY_MS) this.again = true; return; }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.sync(); }, ms);
    this.timer.unref();
  }

  private check(): void { if (this.stopper.signal.aborted) throw this.stopper.signal.reason; }

  private async round(folder: ShareFolder): Promise<void> {
    const look = await folder.look();
    this.check();
    this.countWaiting();
    if (look.kind !== 'share' || look.id !== this.config.shareId) {
      this.problems = look.kind === 'share' ? [t('The folder now holds a different shared library. Choose it again to join that one.')] : look.kind === 'newer' ? [t('This shared library was made by a newer version of Graceland. Install the latest version on this computer.')] : [];
      this.set('unreachable');
      return;
    }
    // The bookkeeping in a library from elsewhere belongs to another folder: start afresh, which never deletes anything.
    if (this.shareInDb() !== look.id) { this.clearBase(); this.setShareInDb(look.id); }
    this.set('syncing');
    this.problems = [];
    this.deferred.clear();
    await folder.prepare();
    if (Date.now() - this.rereadAt > REREAD_MS || Date.now() < this.rereadAt) { this.files.clear(); this.rereadAt = Date.now(); }

    const steps: Step[] = [];
    for (const area of ORDER) { steps.push(...(await this.plan(folder, area))); this.check(); }
    const held = this.holdBack(steps);
    const answer = this.answer;
    const todo = steps.filter((s) => !held.has(keyOf(s)));
    const touched = new Set<SharedArea>();
    // Deletions come last and in reverse, so nothing refers to what is already gone.
    const deletions = todo.filter((s) => s.action === 'deleteHere' || s.action === 'deleteThere').reverse();
    const work = [...todo.filter((s) => !deletions.includes(s)), ...deletions];
    this.waiting = work.filter((s) => s.action === 'send' || s.action === 'deleteThere' || s.action === 'conflict').length;
    let done = 0;
    let told = 0;
    try {
      for (const s of work) {
        this.check();
        try { if (await this.perform(folder, s)) touched.add(s.area); } catch (e) {
          if (e instanceof Interrupted || this.stopper.signal.aborted) throw new Interrupted();
          // One document that cannot be handled must not hold up the others.
          if (!(e instanceof UserError)) this.d.log.error(`Sharing one of the ${s.area} failed`, e);
          this.problem(t('“{name}”: {reason}', { name: s.here?.name ?? s.id, reason: toUserMessage(e) }));
        }
        done++;
        if (Date.now() - told > 200) { told = Date.now(); this.progress = { done, total: work.length }; this.changed(); await breathe(); }
      }
    } finally {
      if (touched.size && !this.closed) this.d.onChanged([...touched]);
    }
    if (this.answer === answer) this.answer = null;
    await this.greet(folder);
    this.check();
    this.progress = null;
    this.countWaiting();
    this.save({ lastSync: nowIso() });
    this.reportStuck(held);
    this.held = steps.filter((s) => held.has(keyOf(s))).map((s) => ({ area: s.area, id: s.id, name: s.here?.name ?? s.id }));
    this.set(this.held.length ? 'asking' : 'idle');
  }

  private async plan(folder: ShareFolder, area: SharedArea): Promise<Step[]> {
    const { found, strange } = await folder.list(area);
    for (const n of strange) this.problem(t('“{file}” in the shared folder is not a Graceland document and was skipped.', { file: n.slice(0, 100) }));
    const there = new Map<string, Read>();
    const present = new Set(found.map((x) => `${area}:${x.id}`));
    for (const key of this.files.keys()) if (key.startsWith(`${area}:`) && !present.has(key)) this.files.delete(key);
    for (const f of found) {
      const key = `${area}:${f.id}`;
      let read = this.files.get(key);
      if (read?.stamp !== f.stamp) {
        this.check();
        read = this.interpret(area, f.id, f.stamp, await folder.item(area, f.id));
        this.files.set(key, read);
      }
      if (!read.there) this.problem(t('“{file}” in the shared folder is damaged, incomplete or from a newer version of Graceland, and was skipped.', { file: `${f.id}.json` }));
      there.set(f.id, read);
    }
    this.check();
    const here = this.here(area, new Set(there.keys()));
    const bases = this.bases(area);
    const steps: Step[] = [];
    for (const id of new Set([...here.keys(), ...there.keys(), ...bases.keys()])) {
      const read = there.get(id);
      if (read && !read.there) continue;
      const s = { area, id, here: here.get(id) ?? null, base: bases.get(id) ?? null, there: read?.there ?? null };
      const action = decide(s.here?.hash ?? null, s.base, s.there);
      if (read && read.there?.deleted && action === 'none' && isOld(read.updatedAt)) { await folder.removeItem(area, id); this.files.delete(`${area}:${id}`); }
      if (action !== 'none') steps.push({ ...s, action });
    }
    return steps;
  }

  private interpret(area: SharedArea, id: string, stamp: string, item: Item | null): Read {
    const none: Read = { stamp, there: null, by: '', updatedAt: '', sha: null };
    if (!item) return none;
    const rest = { stamp, by: item.by, updatedAt: item.updatedAt };
    if (item.deleted) return { ...rest, there: { hash: '', seen: item.seen, deleted: true }, sha: null };
    const read = this.library.read(area, id, item.data);
    return read ? { ...rest, there: { hash: read.hash, seen: item.seen, deleted: false }, sha: area === 'media' ? (read.doc as unknown as MediaData).sha256 : null } : none;
  }

  /** Keys of deletions that need the operator's yes. */
  private holdBack(steps: Step[]): Set<string> {
    const held = new Set<string>();
    for (const area of sharedAreas) {
      const list = steps.filter((s) => s.area === area && s.action === 'deleteHere');
      for (const s of list) if (this.answer?.choice === 'keep' && this.answer.keys.has(keyOf(s))) s.action = 'send';
      const open = list.filter((s) => s.action === 'deleteHere' && !this.answer?.keys.has(keyOf(s)));
      if (tooManyDeletions(open.length, this.here(area).size)) for (const s of open) held.add(keyOf(s));
    }
    return held;
  }

  /** Does one step. True when this library changed. */
  private async perform(folder: ShareFolder, s: Step): Promise<boolean> {
    switch (s.action) {
      case 'none': return false;
      case 'forget': this.d.db.run('DELETE FROM share_base WHERE area = ? AND id = ?', s.area, s.id); return false;
      case 'record': this.setBase(s, s.there!.hash, history(s.base?.seen, s.there!.seen)); return false;
      case 'send': await this.send(folder, s); return false;
      case 'deleteThere': await this.deleteThere(folder, s); return false;
      case 'deleteHere': return this.deleteHere(s);
      case 'take': case 'conflict': return s.area === 'media' ? this.takeMedia(folder, s) : this.take(folder, s, s.area);
    }
  }

  /** The file must still be the one the decision was made about. */
  private async unchanged(folder: ShareFolder, s: Step): Promise<boolean> {
    const stamp = await folder.stampOf(s.area, s.id);
    this.check();
    const same = stamp === (this.files.get(keyOf(s))?.stamp ?? null);
    if (!same) this.later(s);
    return same;
  }

  /** The plan no longer fits. Everything remembered about the document is dropped, so the next round decides on fresh facts. */
  private later(s: Step): false {
    this.library.forgetOne(s.area, s.id);
    this.files.delete(keyOf(s));
    this.deferred.set(keyOf(s), s);
    if ((this.stuck.get(keyOf(s))?.rounds ?? 0) < STUCK_ROUNDS) this.again = true;
    return false;
  }

  /** Whatever the reason: a document that stays unsettled round after round is reported, never just waited for. */
  private reportStuck(held: ReadonlySet<string>): void {
    const now = new Map([...this.unsent(), ...[...this.deferred].map(([key, s]) => [key, { state: 'deferred', name: s.here?.name || this.library.nameOf(s.area, s.id) }] as const)]);
    const before = this.stuck;
    this.stuck = new Map();
    for (const [key, { state, name }] of now) {
      if (held.has(key)) continue;
      const known = before.get(key);
      const rounds = known?.state === state ? known.rounds + 1 : 1;
      this.stuck.set(key, { state, rounds });
      if (rounds >= STUCK_ROUNDS) this.problem(t('“{name}” is still not the same on all computers. Graceland keeps trying. If this does not go away, open it here, change something and save it.', { name }));
    }
  }

  private async send(folder: ShareFolder, s: Step): Promise<void> {
    if (!safeId(s.id)) return;
    if (s.area === 'media') {
      const [data, file] = [this.library.portable('media', s.id) as unknown as MediaData | null, this.d.media.originalFile(s.id)];
      if (!data || !file) return;
      if (!this.d.media.find(s.id)?.available) { this.problem(t('“{name}” cannot be shared: its file is missing on this computer.', { name: data.name })); return; }
      await folder.sendMedia(file.path, data.sha256, data.ext, data.size, this.stopper.signal);
    }
    if (!(await this.unchanged(folder, s))) return;
    const doc = this.library.portable(s.area, s.id);
    if (!doc) return;
    const read = this.library.read(s.area, s.id, doc);
    if (!read) return;
    const seen = history(s.base?.seen, s.there?.seen, s.base?.hash, s.there?.hash || undefined).filter((h) => h !== read.hash);
    await this.write(folder, { area: s.area, id: s.id, updatedAt: nowIso(), by: this.config.computerId, deleted: false, data: read.doc, seen });
    this.setBase(s, read.hash, seen);
  }

  private async deleteThere(folder: ShareFolder, s: Step): Promise<void> {
    const sha = this.files.get(keyOf(s))?.sha;
    if (!(await this.unchanged(folder, s)) || this.library.portable(s.area, s.id)) return;
    await this.write(folder, { area: s.area, id: s.id, updatedAt: nowIso(), by: this.config.computerId, deleted: true, data: null, seen: history(s.base?.seen, s.there?.seen, s.base?.hash, s.there?.hash) });
    this.d.db.run('DELETE FROM share_base WHERE area = ? AND id = ?', s.area, s.id);
    // The file itself goes when no other entry uses it.
    if (sha && s.area === 'media' && ![...this.files.values()].some((f) => f.sha === sha)) {
      const ext = await folder.mediaExt(sha);
      if (ext) await folder.removeMedia(sha, ext);
    }
  }

  private async deleteHere(s: Step): Promise<boolean> {
    if (this.library.hashNow(s.area, s.id) !== s.here?.hash) return this.later(s);
    // Playing right now; the next round tries again.
    if (s.area === 'media' && this.d.music.uses(s.id)) return false;
    this.d.db.run('DELETE FROM share_base WHERE area = ? AND id = ?', s.area, s.id);
    await this.library.remove(s.area, s.id);
    return true;
  }

  /** Takes the folder's version over. In a conflict this computer's version is first kept as a copy. */
  private async take(folder: ShareFolder, s: Step, area: DocArea): Promise<boolean> {
    const item = await folder.item(area, s.id);
    this.check();
    const read = item && !item.deleted ? this.library.read(area, s.id, item.data) : null;
    // Both sides may have moved on since the plan was made; then the next round decides anew.
    if (!item || read?.hash !== s.there!.hash || this.library.hashNow(area, s.id) !== (s.here?.hash ?? null)) return this.later(s);
    this.d.db.tx(() => {
      if (s.action === 'conflict') this.keepCopy(area, s.id, this.config.computerName);
      this.library.save(area, read.doc);
      const from = this.computers.find((c) => c.id === item.by)?.name ?? null;
      this.setBase(s, read.hash, history(s.base?.seen, item.seen), this.library.updatedAt(area, s.id), from);
    });
    return true;
  }

  private async takeMedia(folder: ShareFolder, s: Step): Promise<boolean> {
    const item = await folder.item('media', s.id);
    this.check();
    const read = item && !item.deleted ? this.library.read('media', s.id, item.data) : null;
    if (!item || read?.hash !== s.there!.hash) return this.later(s);
    const data = read.doc as unknown as MediaData;
    const mine = this.library.portable('media', s.id) as unknown as MediaData | null;
    const done = () => this.setBase(s, read.hash, history(s.base?.seen, item.seen));
    if (mine?.sha256 === data.sha256 && this.d.media.find(s.id)?.available) {
      this.d.db.tx(() => {
        // Only its name or use differs, and the file is the same: a second copy would help nobody. The other name is reported.
        if (s.action === 'conflict' && mine.name !== data.name) this.reportConflict('media', data.name, mine.name);
        this.d.media.update(s.id, { name: data.name, category: data.category });
        done();
      });
      return true;
    }
    const temp = join(this.d.paths.temp, `shared-${uid()}`);
    try {
      if (!(await folder.fetchMedia(data.sha256, data.ext, data.size, temp, this.stopper.signal))) { this.problem(t('“{name}” has not arrived in the shared folder completely yet.', { name: data.name })); return false; }
      this.check();
      if (mine && mine.sha256 !== data.sha256) {
        const id = uid();
        const name = this.copyName(mine.name, this.config.computerName);
        this.d.db.tx(() => { this.d.media.changeId(s.id, id); this.d.media.update(id, { name }); this.reportConflict('media', data.name, name); });
      }
      await this.d.media.adopt(temp, data);
      this.check();
      done();
      return true;
    } finally { await rm(temp, { force: true }).catch(() => undefined); }
  }

  private async write(folder: ShareFolder, item: Item): Promise<void> {
    const stamp = await folder.writeItem(item);
    this.files.set(`${item.area}:${item.id}`, this.interpret(item.area, item.id, stamp, item));
    if (this.closed) throw new Interrupted();
  }

  private async greet(folder: ShareFolder): Promise<void> {
    if (Date.now() - this.greetedAt > HERE_I_AM_MS || this.greetedAt > Date.now()) {
      await folder.writeComputer(this.config.computerId, { name: this.config.computerName, lastSeen: nowIso(), version: this.d.version });
      this.greetedAt = Date.now();
    }
    this.computers = (await folder.computers()).map((c) => ({ id: c.id, name: c.name, lastSeen: c.lastSeen, thisOne: c.id === this.config.computerId }));
  }

  /* ---------- Bookkeeping ---------- */

  /** Documents here that take part. Samples nobody edited do so only when something needs them or they already do. */
  private here(area: SharedArea, there: ReadonlySet<string> = new Set()): Map<string, Local> {
    const out = new Map<string, Local>();
    const needed = area === 'songs' ? this.library.neededSongs() : new Set<string>();
    const bases = area === 'songs' || area === 'services' ? this.bases(area) : new Map<string, Base>();
    for (const { id, stamp } of this.library.stamps(area)) {
      const local = this.library.local(area, id, stamp);
      if (local && (!local.sample || needed.has(id) || bases.has(id) || there.has(id))) out.set(id, local);
    }
    return out;
  }
  private bases(area: SharedArea): Map<string, Base> {
    return new Map(this.d.db.all<{ id: string; hash: string; seen: string }>('SELECT id, hash, seen FROM share_base WHERE area = ?', area).map((r) => [r.id, { hash: r.hash, seen: z.array(z.string()).parse(JSON.parse(r.seen)) }]));
  }
  private setBase(s: Pick<Step, 'area' | 'id'>, hash: string, seen: string[], takenAt: string | null = null, from: string | null = null): void {
    this.d.db.run('INSERT OR REPLACE INTO share_base (area, id, hash, seen, taken_at, taken_from) VALUES (?, ?, ?, ?, ?, ?)', s.area, s.id, hash, JSON.stringify(seen), takenAt, from);
  }
  /** What this computer has and the folder does not, or not in this version. */
  private unsent(): Map<string, { state: string; name: string }> {
    const out = new Map<string, { state: string; name: string }>();
    for (const area of sharedAreas) {
      const [here, bases] = [this.here(area), this.bases(area)];
      for (const [id, local] of here) if (bases.get(id)?.hash !== local.hash) out.set(`${area}:${id}`, { state: local.hash, name: local.name });
      for (const id of bases.keys()) if (!here.has(id)) out.set(`${area}:${id}`, { state: 'deleted', name: id });
    }
    return out;
  }
  private countWaiting(): void { this.waiting = this.unsent().size; }

  private copyName(name: string, computer: string): string { return t('{name} (from {computer})', { name: name.slice(0, 120), computer }); }
  private keepCopy(area: DocArea, id: string, computer: string): void {
    const name = nameOf(this.library.portable(area, id)!);
    const copyName = this.copyName(name, computer);
    this.library.copy(area, id, copyName);
    this.reportConflict(area, name, copyName);
  }
  private reportConflict(area: SharedArea, name: string, copyName: string): void {
    this.d.db.run('INSERT INTO share_conflicts (id, area, name, copy_name, at) VALUES (?, ?, ?, ?, ?)', uid(), area, name, copyName, nowIso());
  }

  private shareInDb(): string | null { return this.d.db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'share:id'")?.value ?? null; }
  private setShareInDb(id: string): void { this.d.db.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('share:id', ?)", id); }
  private clearBase(): void { this.d.db.run('DELETE FROM share_base'); }
  private reset(): void {
    this.clearBase();
    this.d.db.run("DELETE FROM meta WHERE key = 'share:id'");
    this.files.clear();
    this.library.forget();
    this.stuck.clear();
    this.deferred.clear();
    this.rereadAt = 0;
    this.greetedAt = -Infinity;
    [this.held, this.problems, this.computers, this.answer, this.waiting, this.progress] = [[], [], [], null, 0, null];
  }

  /** Ends a running round and waits until nothing touches the library any more. */
  private async interrupt(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stopper.abort(new Interrupted());
    await this.running;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private problem(text: string): void { if (this.problems.length < MAX_PROBLEMS && !this.problems.includes(text)) this.problems.push(text); }
  private set(state: SharingStatus['state']): SharingStatus { this.state = state; return this.changed(); }
  private changed(): SharingStatus {
    const s = this.status();
    this.d.onStatus(s);
    return s;
  }

  private load(): Config {
    try { return configSchema.parse(parseJson(readFileSync(this.d.paths.sharing, 'utf8'), 'sharing.json')); } catch {
      return { computerId: randomUUID(), computerName: this.d.hostName.trim().slice(0, 60) || 'Graceland', folder: null, shareId: null, lastSync: null, restored: false };
    }
  }
  private save(patch: Partial<Config>): void {
    this.config = { ...this.config, ...patch };
    const file = this.d.paths.sharing;
    try { writeFileSync(`${file}.tmp`, JSON.stringify(this.config), { flush: true }); renameSync(`${file}.tmp`, file); } catch (e) { rmSync(`${file}.tmp`, { force: true }); this.d.log.error('Saving the sharing settings failed', e); }
  }
}
const keyOf = (s: { area: SharedArea; id: string }): string => `${s.area}:${s.id}`;
const isOld = (at: string): boolean => { const age = Date.now() - Date.parse(at); return age > MARKER_DAYS * 86_400_000; };
