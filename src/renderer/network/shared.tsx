import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import type { NetworkView } from '@shared/network';
import type { Connection, PairResult, Snapshot } from './connection';
import { t } from './i18n';

export const useConnection = <V extends NetworkView>(c: Connection<V>): Snapshot<V> => useSyncExternalStore(c.subscribe, c.get);

function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? t('Android phone') : t('Android tablet');
  return t('Browser');
}
const problems = (): Record<Exclude<PairResult, 'ok'>, string> => ({
  wrong: t('That code is not right. Look at the number on the computer again.'), wait: t('Too many wrong codes. Wait one minute, then try again.'),
  full: t('Too many devices are connected. Remove one on the computer first.'), failed: t('The computer does not answer. Check that this device is on the same Wi-Fi.'),
});

export function Pairing({ connection, title, churchName, code: given, removed }: { connection: { pair: Connection<NetworkView>['pair'] }; title: string; churchName: string; code: string; removed: boolean }) {
  const [code, setCode] = useState(given);
  const [name, setName] = useState(deviceName);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || code.length !== 6) return;
    setBusy(true);
    const result = await connection.pair(code, name.trim());
    setBusy(false);
    if (result === 'ok') return;
    setProblem(problems()[result]);
    if (result === 'wrong') setCode('');
  };
  return (
    <main className="pairing">
      <form onSubmit={(e) => void submit(e)}>
        <h1>{title}</h1>
        {removed && <p className="warn" role="status" data-testid="removed">{t('This device was disconnected on the computer. Type the code to connect again.')}</p>}
        <p className="muted">{churchName ? `${churchName}. ` : ''}{t('Type the 6 digits shown in Graceland on the computer, under Settings > Phones and livestream.')}</p>
        <label htmlFor="code">{t('Code')}</label>
        <input id="code" data-testid="pair-code" className="code" value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-invalid={!!problem} aria-describedby="problem" onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setProblem(null); }} />
        <p id="problem" role="alert" className="warn">{problem}</p>
        <label htmlFor="name">{t('Name of this device')}</label>
        <input id="name" data-testid="pair-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="main" disabled={busy || code.length !== 6} data-testid="pair-submit">{busy ? t('Connecting…') : t('Connect')}</button>
      </form>
    </main>
  );
}

/** Before the first news, and when there is none for longer than usual. */
export function Waiting() {
  const [long, setLong] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setLong(true), 3000); return () => clearTimeout(timer); }, []);
  return <main className="pairing"><div role="status"><h1>{t('Connecting…')}</h1>{long && <p className="muted">{t('The computer does not answer. Check that this device is on the same Wi-Fi.')}</p>}</div></main>;
}

/** Said once: over plain http a page cannot keep the screen awake itself. */
export function useOnce(key: string): [boolean, () => void] {
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem(`Graceland.${key}`) === '1'; } catch { return false; } });
  return [!seen, () => { setSeen(true); try { localStorage.setItem(`Graceland.${key}`, '1'); } catch { /* Shown again next time. */ } }];
}
