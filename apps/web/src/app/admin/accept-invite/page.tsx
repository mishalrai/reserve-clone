'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { adminError } from '@/components/admin/util';
import { Button, LinkButton } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { Alert, PageLoading } from '@/components/ui/misc';
import { api, errorCode } from '@/lib/api';

/**
 * The token travels in the URL fragment (`#token=…`), which browsers never send to a server,
 * so it stays out of access logs and Referer headers. The query string is deliberately ignored.
 */
const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
const readToken = (): string => new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') ?? '';

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10" data-testid="admin-accept-invite">
      <p className="mb-2 text-center text-lg font-extrabold text-primary">Sawari Admin</p>
      <div className="rounded-card bg-surface p-6 shadow-card">{children}</div>
    </div>
  );
}

export default function AcceptInvitePage() {
  // `null` while rendering on the server and during hydration, when the fragment cannot be read.
  const token = useSyncExternalStore<string | null>(subscribe, readToken, () => null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [errs, setErrs] = useState<{ password?: string; again?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dead, setDead] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const next: typeof errs = {};
    if (password.length < 10) next.password = 'Password must be at least 10 characters';
    else if (password.length > 128) next.password = 'Password must be at most 128 characters';
    if (again !== password) next.again = 'The two passwords do not match';
    setErrs(next);
    if (next.password || next.again) return;
    setBusy(true);
    setError(null);
    try {
      await api('/auth/invite/accept', { method: 'POST', body: { token, password } });
      // The link is spent; take it out of the address bar and the history entry.
      window.history.replaceState(null, '', window.location.pathname);
      setDone(true);
    } catch (err) {
      if (errorCode(err) === 'INVITE_INVALID') setDead(true);
      else setError(adminError(err));
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Frame>
        <h1 className="mb-3 text-xl font-extrabold">Your password is set</h1>
        <Alert tone="success" testId="invite-done">
          Sign in with your email and new password. You will set up a second sign-in step straight after.
        </Alert>
        <LinkButton href="/admin/sign-in" className="mt-4 w-full" data-testid="invite-sign-in">
          Go to sign in
        </LinkButton>
      </Frame>
    );
  }
  if (token === null) {
    return (
      <Frame>
        <PageLoading />
      </Frame>
    );
  }
  const malformed = token.length < 20 || token.length > 200;
  if (dead || malformed) {
    return (
      <Frame>
        <h1 className="mb-3 text-xl font-extrabold">This invitation cannot be used</h1>
        <Alert testId="invite-invalid">
          {dead ? 'This invitation is invalid or has expired. Each link works once and only for a few days.' : 'The link is incomplete. Open it again from the invitation email, making sure the whole address is copied.'}
        </Alert>
        <p className="mt-4 text-sm text-secondary">
          Ask a super admin to send you a new invitation. If you have already chosen a password,{' '}
          <Link href="/admin/sign-in" className="font-semibold text-primary underline">
            sign in
          </Link>
          .
        </p>
      </Frame>
    );
  }
  return (
    <Frame>
      <h1 className="mb-1 text-xl font-extrabold">Choose your password</h1>
      <p className="mb-4 text-sm text-secondary">You have been invited to the Sawari staff area. Choose a password of at least 10 characters that you do not use anywhere else.</p>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-testid="invite-form">
        <Input label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errs.password} required maxLength={128} autoFocus data-testid="invite-password" />
        <Input label="New password again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} error={errs.again} required maxLength={128} data-testid="invite-password-again" />
        {error && <Alert testId="invite-error">{error}</Alert>}
        <Button type="submit" loading={busy} data-testid="invite-submit">
          Set password
        </Button>
      </form>
    </Frame>
  );
}
