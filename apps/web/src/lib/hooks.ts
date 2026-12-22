'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

interface QueryState<T> {
  id: string;
  key: string;
  data?: T;
  error?: unknown;
}

export interface Query<T> {
  data: T | undefined;
  error: unknown;
  /** True while a request for the current key is in flight (stale data may still be shown). */
  loading: boolean;
  reload: () => void;
  /** Replaces the data without a request, e.g. with the response of a mutation. */
  mutate: (data: T) => void;
}

/**
 * Loads data for a key and reloads when the key changes. A null key means "not yet"
 * (for example, while the session is still being restored).
 */
export function useQuery<T>(key: string | null, fetcher: (signal: AbortSignal) => Promise<T>): Query<T> {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<QueryState<T> | null>(null);
  const id = key === null ? null : `${key}#${nonce}`;
  const fetcherRef = useRef(fetcher);

  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  useEffect(() => {
    if (id === null || key === null) return;
    const ctrl = new AbortController();
    fetcherRef.current(ctrl.signal).then(
      (data) => {
        if (!ctrl.signal.aborted) setState({ id, key, data });
      },
      (error: unknown) => {
        if (!ctrl.signal.aborted) setState({ id, key, error });
      },
    );
    return () => ctrl.abort();
  }, [id, key]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const mutate = useCallback(
    (data: T) => {
      if (id !== null && key !== null) setState({ id, key, data });
    },
    [id, key],
  );

  const sameKey = state !== null && state.key === key;
  const current = state !== null && state.id === id;
  return {
    data: sameKey ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: id !== null && !current,
    reload,
    mutate,
  };
}

const subscribeSecond = (cb: () => void) => {
  const t = setInterval(cb, 1000);
  return () => clearInterval(t);
};
const snapshotSecond = () => Math.floor(Date.now() / 1000) * 1000;
const serverSecond = () => 0;

/** The current time, updated every second. 0 during server rendering. */
export function useNow(): number {
  return useSyncExternalStore(subscribeSecond, snapshotSecond, serverSecond);
}

const noopSubscribe = () => () => {};

/** False on the server and during hydration, true afterwards. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/** Runs the handler when a pointer goes down outside the element or Escape is pressed. */
export function useDismiss(ref: React.RefObject<HTMLElement | null>, active: boolean, onDismiss: () => void): void {
  const handler = useRef(onDismiss);
  useEffect(() => {
    handler.current = onDismiss;
  });
  useEffect(() => {
    if (!active) return;
    const down = (e: PointerEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) handler.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Close only this popover, not a dialog it may be sitting in.
        e.preventDefault();
        e.stopPropagation();
        handler.current();
      }
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [active, ref]);
}

const subscribeMinute = (cb: () => void) => {
  const t = setInterval(cb, 20_000);
  return () => clearInterval(t);
};
const snapshotMinute = () => Math.floor(Date.now() / 60_000) * 60_000;

/** The current time to the minute, for things like "earliest pickup". 0 during server rendering. */
export function useMinute(): number {
  return useSyncExternalStore(subscribeMinute, snapshotMinute, serverSecond);
}
