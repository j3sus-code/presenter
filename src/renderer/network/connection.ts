/**
 * The link between a phone page and Graceland. Updates come as server-sent events read with fetch(), because EventSource
 * cannot send the token in a header. Nothing is ever kept for later: a command either goes out now or not at all.
 */
import type { Hello, NetworkRole, NetworkView, PairReply, PairRequest, RemoteCommand } from '@shared/network';
import { setLanguage } from './i18n';

/** 'pairing': this device is not known (yet). 'lost': known, but there is no fresh news from the computer. */
export type Phase = 'starting' | 'pairing' | 'connected' | 'lost';
export type PairResult = 'ok' | 'wrong' | 'wait' | 'full' | 'failed';
export type SendResult = 'ok' | 'changed' | 'failed' | 'busy';
export interface Snapshot<V extends NetworkView> { phase: Phase; view: V | null; churchName: string; /** Add to this device's clock to get the computer's. */ clockOffset: number; /** From the link that opened the page. */ code: string; /** This device was connected, and the computer no longer knows it. */ removed: boolean }
export interface Connection<V extends NetworkView> {
  get(): Snapshot<V>;
  subscribe(listener: () => void): () => void;
  pair(code: string, name: string): Promise<PairResult>;
  send(command: RemoteCommand): Promise<SendResult>;
  /** When the computer last said anything, on this device's clock. */
  heardAt(): number;
}

/** The computer says something every 2 s. */
const SILENCE_MS = 4300;
const RETRY_MS = 1000;
const COMMAND_MS = 2500;

export const stored = {
  get(key: string): string | null { try { return localStorage.getItem(`Graceland.${key}`); } catch { return null; } },
  set(key: string, value: string | null): void { try { if (value === null) localStorage.removeItem(`Graceland.${key}`); else localStorage.setItem(`Graceland.${key}`, value); } catch { /* Private browsing: this visit only. */ } },
};

/** fetch that gives up, so a phone out of range does not wait for minutes. */
async function ask(url: string, init: RequestInit, ms: number): Promise<Response> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try { return await fetch(url, { cache: 'no-store', credentials: 'omit', ...init, signal: stop.signal }); } finally { clearTimeout(timer); }
}

/** Reads "#code=123456" or "#token=…" once and takes it out of the address bar and the history. */
function fromLink(): { code: string; token: string } {
  const p = new URLSearchParams(location.hash.slice(1));
  if (location.hash) history.replaceState(null, '', location.pathname);
  return { code: (p.get('code') ?? '').replace(/\D/g, '').slice(0, 6), token: p.get('token') ?? '' };
}

export function openConnection<V extends NetworkView>(role: NetworkRole, merge: (before: V | null, next: V) => V = (_before, next) => next): Connection<V> {
  const link = fromLink();
  if (link.token) stored.set(`${role}.token`, link.token);
  let token = link.token || stored.get(`${role}.token`);
  let state: Snapshot<V> = { phase: 'starting', view: null, churchName: '', clockOffset: 0, code: link.code, removed: false };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<Snapshot<V>>) => { state = { ...state, ...patch }; for (const l of listeners) l(); };

  let heardAt = 0;
  let triedAt = 0;
  let stream: AbortController | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let sending = false;

  const again = (ms: number) => { clearTimeout(retry); retry = setTimeout(() => void run(), ms); };
  const lose = () => { stream?.abort(); stream = null; if (state.phase !== 'pairing') { set({ phase: 'lost' }); again(RETRY_MS); } };
  const forget = () => { token = null; stored.set(`${role}.token`, null); stream?.abort(); stream = null; clearTimeout(retry); set({ phase: 'pairing', view: null, removed: true }); };

  async function greet(): Promise<void> {
    const res = await ask('/api/hello', {}, 4000);
    if (!res.ok) throw new Error(String(res.status));
    const hello = (await res.json()) as Hello;
    setLanguage(hello.language);
    set({ churchName: hello.churchName });
  }

  function take(event: string, data: string, own: AbortController): void {
    if (stream !== own) return;
    heardAt = Date.now();
    if (event !== 'view') {
      const { now } = JSON.parse(data || '{}') as { now?: number };
      const offset = typeof now === 'number' ? now - Date.now() : state.clockOffset;
      if (state.phase === 'lost' || Math.abs(offset - state.clockOffset) > 300) set({ phase: state.view ? 'connected' : state.phase, clockOffset: offset });
      return;
    }
    set({ phase: 'connected', view: merge(state.view, JSON.parse(data) as V) });
  }

  async function run(): Promise<void> {
    clearTimeout(retry);
    stream?.abort();
    const own = (stream = new AbortController());
    triedAt = Date.now();
    try {
      await greet();
      if (stream !== own) return;
      if (!token) { set({ phase: 'pairing' }); return; }
      const res = await fetch('/api/events', { headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' }, cache: 'no-store', credentials: 'omit', signal: own.signal });
      if (stream !== own) return;
      if (res.status === 401) { forget(); return; }
      if (!res.ok || !res.body) throw new Error(String(res.status));
      // The timers are kept as a time of day on the computer, and a phone's clock can be minutes away from that. The pings say it exactly.
      const there = Date.parse(res.headers.get('Date') ?? '');
      const offset = there - Date.now();
      set({ clockOffset: Number.isFinite(offset) && Math.abs(offset) > 1500 ? offset : 0 });
      const reader = res.body.getReader();
      const text = new TextDecoder();
      let rest = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done || stream !== own) break;
        rest += text.decode(value, { stream: true }).replace(/\r/g, '');
        for (let end = rest.indexOf('\n\n'); end >= 0; end = rest.indexOf('\n\n')) {
          const lines = rest.slice(0, end).split('\n');
          rest = rest.slice(end + 2);
          const field = (name: string) => lines.filter((l) => l.startsWith(`${name}:`)).map((l) => l.slice(name.length + 1).replace(/^ /, ''));
          take(field('event')[0] ?? 'message', field('data').join('\n'), own);
        }
      }
    } catch { /* Handled below: whatever went wrong, the page says so and tries again. */ }
    if (stream === own) lose();
  }

  setInterval(() => { if (stream && state.phase !== 'pairing' && Date.now() - Math.max(heardAt, triedAt) > SILENCE_MS) lose(); }, 250);
  // A phone taken out of a pocket: what it shows is old, so ask at once instead of waiting for the silence to be noticed.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && token && Date.now() - heardAt > 3000) { if (state.phase === 'connected') set({ phase: 'lost' }); void run(); } });
  void run();

  return {
    get: () => state,
    heardAt: () => heardAt,
    subscribe: (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    async pair(code, name) {
      const body: PairRequest = { code, role, name };
      try {
        const res = await ask('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 5000);
        if (res.status === 429) return 'wait';
        if (res.status === 409) return 'full';
        if (!res.ok) return res.status >= 500 ? 'failed' : 'wrong';
        token = ((await res.json()) as PairReply).token;
        stored.set(`${role}.token`, token);
        set({ phase: 'starting', code: '', removed: false });
        void run();
        return 'ok';
      } catch { return 'failed'; }
    },
    async send(command) {
      if (state.phase !== 'connected' || !token) return 'failed';
      // One at a time: presses must never pile up in the phone and arrive together later.
      if (sending) return 'busy';
      sending = true;
      try {
        const res = await ask('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(command) }, COMMAND_MS);
        if (res.status === 401) { forget(); return 'failed'; }
        return res.status === 409 ? 'changed' : res.ok ? 'ok' : 'failed';
      } catch { return 'failed'; } finally { sending = false; }
    },
  };
}
