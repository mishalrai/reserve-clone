'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Card, PageLoading } from '@/components/ui/misc';
import { AUTH_TITLES, AuthForms, type AuthMode } from './auth-forms';
import { useAuth } from './auth-provider';

/** Only same-site paths are accepted as a place to return to after signing in. */
/**
 * Where to go after signing in. Only a path on this site is accepted: the value is parsed the
 * way a browser would parse it, must stay on the same origin, and may not contain control
 * characters or backslashes (which browsers can reinterpret as a different host).
 */
export const safeNext = (v: string | null): string => {
  const fallback = '/account/bookings';
  if (!v || !v.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(v)) return fallback;
  try {
    const base = 'http://internal.invalid';
    const u = new URL(v, base);
    if (u.origin !== base || u.pathname.startsWith('//')) return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
};

export function AuthPage({ mode }: { mode: AuthMode }) {
  const { status } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [current, setCurrent] = useState<AuthMode>(mode);

  useEffect(() => {
    if (status === 'authed') router.replace(next);
  }, [status, next, router]);

  if (status !== 'anon') {
    return (
      <div className="py-16">
        <PageLoading />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <Card className="p-6">
        <h1 className="mb-5 text-2xl font-extrabold">{AUTH_TITLES[current]}</h1>
        <AuthForms initialMode={mode} onModeChange={setCurrent} onDone={() => router.replace(next)} />
      </Card>
    </div>
  );
}
