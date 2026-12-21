// A single shared data context: the overview, its refresh cadence, and the theme.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Overview } from '../../../contracts/api.ts';
import type { Run } from '../../../contracts/types.ts';
import { call } from './api.ts';
import { isActive } from './stage.ts';
import { currentTheme, initTheme, type Theme } from './theme.ts';

export interface AppState {
  overview: Overview | null;
  loading: boolean;
  error: string | null;
  lastUpdated: Date | null;
  theme: Theme;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [theme, setTheme] = useState<Theme>(() => currentTheme());

  const refresh = useCallback(async () => {
    const reply = await call('getOverview', {});
    if (reply.ok) {
      setOverview(reply.data);
      setError(null);
      setLastUpdated(new Date());
    } else {
      setError(reply.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => initTheme(setTheme), []);

  // Refresh every 4s while a run is running or waiting, every 30s otherwise,
  // and pause entirely while the tab is hidden.
  const active = overview?.current ? isActive(overview.current.status) : false;
  const interval = active ? 4000 : 30000;
  const busyRef = useRef(false);

  useEffect(() => {
    let timer: number | null = null;
    const tick = () => {
      if (busyRef.current) return;
      busyRef.current = true;
      void refresh().finally(() => { busyRef.current = false; });
    };
    const start = () => {
      if (timer !== null) window.clearInterval(timer);
      timer = window.setInterval(tick, interval);
    };
    const stop = () => {
      if (timer !== null) { window.clearInterval(timer); timer = null; }
    };
    if (!document.hidden) start();
    const onVisibility = () => {
      if (document.hidden) { stop(); return; }
      tick();
      start();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [interval, refresh]);

  const value = useMemo<AppState>(() => ({ overview, loading, error, lastUpdated, theme, refresh }), [overview, loading, error, lastUpdated, theme, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const value = useContext(Ctx);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}

/** A run detail for the Work and Proof pages. Falls back to the overview's current run. */
export function useRun(id: string | null): { run: Run | null; loading: boolean; error: string | null } {
  const { overview } = useApp();
  const [run, setRun] = useState<Run | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // A specific run id: fetch once, whenever the id changes.
  useEffect(() => {
    if (!id) return;
    let live = true;
    setLoading(true);
    setError(null);
    void (async () => {
      const reply = await call('getRun', { runId: id });
      if (!live) return;
      if (reply.ok) { setRun(reply.data); setError(null); }
      else { setRun(null); setError(reply.error.message); }
      setLoading(false);
    })();
    return () => { live = false; };
  }, [id]);

  // No id: follow the newest run from the overview.
  useEffect(() => {
    if (id) return;
    setRun(overview?.current ?? null);
    setError(null);
    setLoading(false);
  }, [id, overview]);

  return { run, loading, error };
}
