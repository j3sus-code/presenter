import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { networkRoles, type NetworkRole } from '../../../shared/network';
import { uid } from '../../../shared/model';

const iso = z.string().max(40);
const deviceSchema = z.object({
  id: z.string().min(1).max(64), name: z.string().max(60), role: z.enum(networkRoles), hash: z.string().regex(/^[0-9a-f]{64}$/), pairedAt: iso, lastSeen: iso,
  /** An address given out for OBS that nothing has opened yet. */
  unused: z.boolean(),
});
export type Device = z.infer<typeof deviceSchema>;

export const MAX_DEVICES = 20;
const MAX_UNUSED = 3;
const WRONG_LIMIT = 5;
const WINDOW_MS = 60_000;
/** Guessing from many addresses at once is answered with a new code. */
const WRONG_IN_TOTAL = 30;

const sha = (s: string): Buffer => createHash('sha256').update(s).digest();
export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');

export type PairResult = { ok: true; token: string; device: Device } | { ok: false; reason: 'wrong' | 'wait' | 'full' };

/** Who may connect: the code on the screen, and the tokens it was exchanged for. Only hashes of tokens are stored. */
export class Access {
  code: string = newCode();
  private devices: Device[] = [];
  private wrong = new Map<string, { count: number; since: number; until: number }>();
  private wrongInTotal = 0;

  constructor(private readonly file: string, private readonly clock: () => number = Date.now) {
    try { this.devices = z.array(deviceSchema).max(100).parse(JSON.parse(readFileSync(file, 'utf8'))); } catch { /* none yet, or unreadable: every device pairs again */ }
  }

  list(): Device[] { return this.devices.filter((d) => !d.unused); }
  renewCode(): void { this.code = newCode(); this.wrongInTotal = 0; }

  pair(from: string, code: string, role: NetworkRole, name: string): PairResult {
    const now = this.clock();
    for (const [key, w] of this.wrong) if (now - w.since > WINDOW_MS && now > w.until) this.wrong.delete(key);
    const w = this.wrong.get(from);
    if (w && now < w.until) return { ok: false, reason: 'wait' };
    if (!timingSafeEqual(sha(code), sha(this.code))) {
      const next = w ? { ...w, count: w.count + 1 } : { count: 1, since: now, until: 0 };
      if (next.count >= WRONG_LIMIT) { next.count = 0; next.since = now; next.until = now + WINDOW_MS; }
      this.wrong.set(from, next);
      if (++this.wrongInTotal >= WRONG_IN_TOTAL) this.renewCode();
      return { ok: false, reason: 'wrong' };
    }
    this.wrong.delete(from);
    if (this.list().length >= MAX_DEVICES) return { ok: false, reason: 'full' };
    return { ok: true, ...this.add(role, name, false) };
  }

  /** For a program that cannot type a code. null when there is no room for another device. */
  give(role: NetworkRole, name: string): string | null {
    if (this.list().length >= MAX_DEVICES) return null;
    for (const old of this.devices.filter((d) => d.unused).slice(0, -(MAX_UNUSED - 1))) this.devices = this.devices.filter((d) => d !== old);
    return this.add(role, name, true).token;
  }

  /** The device behind an Authorization header. */
  find(authorization: string | undefined): Device | null {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? '')?.[1];
    if (!token) return null;
    const hash = sha(token);
    return this.devices.find((d) => timingSafeEqual(Buffer.from(d.hash, 'hex'), hash)) ?? null;
  }

  seen(id: string): void {
    const d = this.devices.find((x) => x.id === id);
    if (!d) return;
    d.lastSeen = new Date(this.clock()).toISOString();
    d.unused = false;
    this.save();
  }
  remove(id: string): void { this.devices = this.devices.filter((d) => d.id !== id); this.save(); }
  removeAll(): void { this.devices = []; this.save(); }

  private add(role: NetworkRole, name: string, unused: boolean): { token: string; device: Device } {
    const token = randomBytes(32).toString('base64url');
    const at = new Date(this.clock()).toISOString();
    const device: Device = { id: uid(), name, role, hash: sha(token).toString('hex'), pairedAt: at, lastSeen: at, unused };
    this.devices.push(device);
    this.save();
    return { token, device };
  }
  private save(): void {
    try {
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.devices));
      renameSync(`${this.file}.tmp`, this.file);
    } catch { /* The devices stay known until the app ends. */ }
  }
}
