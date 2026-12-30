import { useCallback, useEffect, useRef, useState } from 'react';
import type { EventPayloads } from '@shared/contract';
import { api, errorText } from './api';

export type Area = EventPayloads['data.changed']['areas'][number];

export interface Query<T> { data: T | undefined; error: string | null; loading: boolean; reload: () => void }

/** One subscription serves every query on the page. */
const watchers = new Set<(areas: Area[]) => void>();
api.on('data.changed', (e) => watchers.forEach((w) => w(e.areas)));

/** Fetches when `key` changes and again whenever main reports a change in one of `areas`. Old data stays visible while refetching. */
export function useQuery<T>(key: string, areas: Area[], fetcher: () => Promise<T>): Query<T> {
  const [state, setState] = useState<{ data: T | undefined; error: string | null; key: string | null }>({ data: undefined, error: null, key: null });
  const [version, setVersion] = useState(0);
  const latest = useRef(fetcher);
  const areaKey = areas.join();
  useEffect(() => { latest.current = fetcher; });
  useEffect(() => {
    const watch = (changed: Area[]) => { if (changed.some((a) => areaKey.split(',').includes(a))) setVersion((v) => v + 1); };
    watchers.add(watch);
    return () => { watchers.delete(watch); };
  }, [areaKey]);
  useEffect(() => {
    let current = true;
    latest.current().then(
      (data) => { if (current) setState({ data, error: null, key }); },
      (e: unknown) => { if (current) setState((s) => ({ data: s.key === key ? s.data : undefined, error: errorText(e), key })); },
    );
    return () => { current = false; };
  }, [key, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: state.data, error: state.error, loading: state.key !== key, reload };
}

export function useDebounced<T>(value: T, ms = 180): T {
  const [v, setV] = useState(value);
  useEffect(() => { const x1 = setTimeout(() => setV(value), ms); return () => clearTimeout(x1); }, [value, ms]);
  return v;
}
