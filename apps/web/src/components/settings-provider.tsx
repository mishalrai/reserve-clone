'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { parseSettings, type SiteSettings } from '@/lib/settings';

interface Value {
  settings: SiteSettings;
  refresh: () => Promise<SiteSettings>;
}

const SettingsContext = createContext<Value | null>(null);

/** Older than this (or not live at all) and the browser asks the API itself. */
const STALE_MS = 30_000;

/**
 * Makes the public settings available to client components. The server reads them once and
 * passes them in, so the first paint is already right; the browser only asks again when what
 * it was given is the fallback or has gone stale (a page served from cache).
 */
export function SettingsProvider({ initial, children }: { initial: SiteSettings; children: ReactNode }) {
  const [fetched, setFetched] = useState<SiteSettings | null>(null);
  // Whichever is newer: what this page was rendered with, or what the browser has read since.
  const settings = fetched && fetched.fetchedAt >= initial.fetchedAt ? fetched : initial;
  const latest = useRef(settings);
  useEffect(() => {
    latest.current = settings;
  });
  const inFlight = useRef<Promise<SiteSettings> | null>(null);

  const refresh = useCallback((): Promise<SiteSettings> => {
    inFlight.current ??= (async () => {
      try {
        const res = await fetch('/api/v1/settings/public', { cache: 'no-store', headers: { Accept: 'application/json' } });
        const parsed = res.ok ? parseSettings(await res.json()) : null;
        if (!parsed) return latest.current;
        const next: SiteSettings = { ...parsed, live: true, fetchedAt: Date.now() };
        setFetched(next);
        return next;
      } catch {
        // Unreachable: keep whatever we have. The next page load tries again.
        return latest.current;
      } finally {
        inFlight.current = null;
      }
    })();
    return inFlight.current;
  }, []);

  useEffect(() => {
    if (!initial.live || Date.now() - initial.fetchedAt > STALE_MS) void refresh();
  }, [initial.live, initial.fetchedAt, refresh]);

  const value = useMemo(() => ({ settings, refresh }), [settings, refresh]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

function useValue(): Value {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings must be used inside SettingsProvider');
  return value;
}

/** The public settings (lead time, hold length, advance, refund rules, support contact). */
export const useSettings = (): SiteSettings => useValue().settings;

/** Reads the settings again now; for screens where an amount depends on them (checkout). */
export const useRefreshSettings = (): (() => Promise<SiteSettings>) => useValue().refresh;
