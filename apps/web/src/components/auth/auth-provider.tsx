'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, onSessionChange, refreshSession, setAccessToken, logoutRequest } from '@/lib/api';
import type { Me, NotificationList, SessionTokens } from '@/lib/types';
import { AuthDialog } from './auth-dialog';
import type { AuthMode } from './auth-forms';

interface AuthContextValue {
  /** `loading` until the refresh cookie has been tried once after page load. */
  status: 'loading' | 'authed' | 'anon';
  user: Me | null;
  unread: number;
  /** True when this tab signed out (or closed the account) on purpose, as opposed to the session ending. */
  leftByChoice: boolean;
  /** Opens the sign-in dialog; `then` runs once the customer is signed in. */
  openAuth: (mode?: AuthMode, then?: () => void) => void;
  /** Runs the action now if signed in, otherwise after signing in through the dialog. */
  requireAuth: (action: () => void) => void;
  /** Stores a freshly issued access token (memory only) and loads the account. */
  acceptTokens: (tokens: SessionTokens) => Promise<Me>;
  signOut: () => Promise<void>;
  /** Clears local session state after the account has been closed server-side. */
  forget: () => void;
  setUser: (user: Me) => void;
  refreshUnread: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: 'loading' | 'authed' | 'anon'; user: Me | null }>({ status: 'loading', user: null });
  const [unread, setUnread] = useState(0);
  const [leftByChoice, setLeftByChoice] = useState(false);
  const [dialog, setDialog] = useState<{ open: boolean; mode: AuthMode }>({ open: false, mode: 'signin' });
  const pending = useRef<(() => void) | null>(null);

  const refreshUnread = useCallback(() => {
    api<NotificationList>('/notifications', { query: { pageSize: 1, unread: true } }).then(
      (res) => setUnread(res.unread),
      () => {},
    );
  }, []);

  // Restore the session from the httpOnly refresh cookie on load.
  useEffect(() => {
    let cancelled = false;
    refreshSession()
      .then((ok) => (ok ? api<Me>('/auth/me') : null))
      .then(
        (user) => {
          if (cancelled) return;
          setState(user ? { status: 'authed', user } : { status: 'anon', user: null });
          if (user) refreshUnread();
        },
        () => {
          if (!cancelled) setState({ status: 'anon', user: null });
        },
      );
    const off = onSessionChange((signedIn) => {
      if (!signedIn) setState({ status: 'anon', user: null });
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [refreshUnread]);

  // Keep the bell roughly current without a socket.
  useEffect(() => {
    if (state.status !== 'authed') return;
    const tick = () => {
      if (document.visibilityState === 'visible') refreshUnread();
    };
    const t = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [state.status, refreshUnread]);

  const acceptTokens = useCallback(
    async (tokens: SessionTokens) => {
      setAccessToken(tokens.accessToken);
      const user = await api<Me>('/auth/me');
      setLeftByChoice(false);
      setState({ status: 'authed', user });
      refreshUnread();
      return user;
    },
    [refreshUnread],
  );

  const forget = useCallback(() => {
    setAccessToken(null);
    setUnread(0);
    setLeftByChoice(true);
    // Only the navigation that follows signing out should go home; a later visit to an
    // account page while signed out is asked to sign in as usual.
    setTimeout(() => setLeftByChoice(false), 3000);
    setState({ status: 'anon', user: null });
  }, []);

  /** Rejects when the server could not be told; the page is signed out either way. */
  const signOut = useCallback(async () => {
    const result = await logoutRequest();
    forget();
    if (result !== 'done') throw new Error(result);
  }, [forget]);

  const openAuth = useCallback((mode: AuthMode = 'signin', then?: () => void) => {
    pending.current = then ?? null;
    setDialog({ open: true, mode });
  }, []);

  const requireAuth = useCallback(
    (action: () => void) => {
      if (state.status === 'authed') action();
      else openAuth('signin', action);
    },
    [state.status, openAuth],
  );

  const setUser = useCallback((user: Me) => setState({ status: 'authed', user }), []);

  const value = useMemo<AuthContextValue>(
    () => ({ status: state.status, user: state.user, unread, leftByChoice, openAuth, requireAuth, acceptTokens, signOut, forget, setUser, refreshUnread }),
    [state, unread, leftByChoice, openAuth, requireAuth, acceptTokens, signOut, forget, setUser, refreshUnread],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <AuthDialog
        open={dialog.open}
        mode={dialog.mode}
        onClose={() => {
          pending.current = null;
          setDialog((d) => ({ ...d, open: false }));
        }}
        onDone={() => {
          const then = pending.current;
          pending.current = null;
          setDialog((d) => ({ ...d, open: false }));
          then?.();
        }}
      />
    </AuthContext.Provider>
  );
}

/** What to tell someone whose sign-out did not reach the server. Never claims more than is true. */
export const signOutProblem = (e: unknown): string =>
  e instanceof Error && e.message === 'not-saved'
    ? 'We could not reach the server, so you are still signed in on this browser. Check your connection and sign out again before leaving this device.'
    : 'This page is signed out, but the server has not confirmed it yet. We will keep trying while this page is open; on a shared device, reconnect and reload to make sure before you leave.';
