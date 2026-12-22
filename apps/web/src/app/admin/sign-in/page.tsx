'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { NotAvailable } from '@/components/admin/shell';
import { isStaffRole, type AdminMe } from '@/components/admin/session';
import { adminError } from '@/components/admin/util';
import { signOutProblem, useAuth } from '@/components/auth/auth-provider';
import { Button } from '@/components/ui/button';
import { Checkbox, PasswordField, TextField } from '@/components/ui/controls';
import { Alert, PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { Me, SessionTokens } from '@/lib/types';

/** Only ever continue to an address inside the admin area. */
/**
 * Where to go after signing in: only a page inside /admin on this site. The value is parsed the
 * way the browser will parse it and checked after normalising, so `/admin/../…`, backslashes or
 * control characters cannot smuggle in another destination.
 */
const safeNext = (next: string | null): string => {
  const fallback = '/admin';
  if (!next || !next.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  try {
    const base = 'http://internal.invalid';
    const u = new URL(next, base);
    if (u.origin !== base || !/^\/admin(\/|$)/.test(u.pathname) || /^\/admin\/sign-in(\/|$)/.test(u.pathname)) return fallback;
    return u.pathname + u.search;
  } catch {
    return fallback;
  }
};

function Frame({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10" data-testid={testId}>
      <p className="mb-2 text-center text-lg font-extrabold text-primary">Sawari Admin</p>
      <div className="rounded-card bg-surface p-6 shadow-card">
        <h1 className="mb-4 text-xl font-extrabold">{title}</h1>
        {children}
      </div>
    </div>
  );
}

function PasswordStep() {
  const { acceptTokens } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errs, setErrs] = useState<{ email?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errs = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Enter your work email address';
    if (!password) next.password = 'Enter your password';
    setErrs(next);
    if (next.email || next.password) return;
    setBusy(true);
    setError(null);
    try {
      const tokens = await api<SessionTokens>('/auth/login', { method: 'POST', body: { email: email.trim().toLowerCase(), password } });
      // The page re-renders from the session: second factor next for staff, "not available" for customers.
      await acceptTokens(tokens);
    } catch (err) {
      setError(adminError(err));
      setBusy(false);
    }
  };

  return (
    <Frame title="Staff sign in" testId="admin-sign-in">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} error={errs.email} required maxLength={254} data-testid="admin-email" />
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errs.password} required maxLength={128} data-testid="admin-password" />
        {error && <Alert testId="admin-sign-in-error">{error}</Alert>}
        <Button type="submit" loading={busy} data-testid="admin-sign-in-submit">
          Continue
        </Button>
      </form>
    </Frame>
  );
}

function useFinish() {
  const { setUser } = useAuth();
  /** Reloads the account so the session shows as verified; the page then moves on by itself. */
  return async () => setUser(await api<Me>('/auth/me'));
}

function SignOutLink() {
  const { signOut } = useAuth();
  const toast = useToast();
  return (
    <button
      type="button"
      className="mt-4 text-sm font-semibold text-primary hover:underline"
      data-testid="admin-mfa-sign-out"
      onClick={() => {
        signOut().catch((e) => toast(signOutProblem(e), 'error'));
      }}
    >
      Sign in as someone else
    </button>
  );
}

function CodeStep() {
  const finish = useFinish();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = code.trim();
    if (value.length < 6 || value.length > 32) {
      setFieldError('Enter the 6-digit code from your authenticator app, or a recovery code');
      return;
    }
    setFieldError(null);
    setBusy(true);
    setError(null);
    try {
      await api('/auth/mfa/verify', { method: 'POST', body: { code: value } });
      await finish();
    } catch (err) {
      setError(adminError(err));
      setBusy(false);
    }
  };

  return (
    <Frame title="Second factor" testId="admin-mfa-verify">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Authenticator or recovery code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          error={fieldError}
          hint="The 6-digit code from your authenticator app. If you have lost it, enter one of your recovery codes."
          autoComplete="one-time-code"
          autoFocus
          maxLength={32}
          data-testid="admin-mfa-code"
        />
        {error && <Alert testId="admin-mfa-error">{error}</Alert>}
        <Button type="submit" loading={busy} data-testid="admin-mfa-submit">
          Verify
        </Button>
      </form>
      <SignOutLink />
    </Frame>
  );
}

function EnrolStep() {
  const finish = useFinish();
  const started = useRef<Promise<{ secret: string; otpauthUri: string }> | null>(null);
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    // One request only: each call issues a new secret and would invalidate the one on screen.
    started.current ??= api<{ secret: string; otpauthUri: string }>('/auth/mfa/setup', { method: 'POST' });
    let live = true;
    started.current.then(
      (s) => live && setSetup(s),
      (e: unknown) => live && setSetupError(adminError(e)),
    );
    return () => {
      live = false;
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) {
      setFieldError('Enter the 6-digit code your app shows');
      return;
    }
    setFieldError(null);
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ recoveryCodes: string[] }>('/auth/mfa/enable', { method: 'POST', body: { code: code.trim() } });
      setRecovery(res.recoveryCodes);
    } catch (err) {
      setError(adminError(err));
    }
    setBusy(false);
  };

  if (recovery) {
    return (
      <Frame title="Save your recovery codes" testId="admin-mfa-recovery">
        <p className="text-sm text-secondary">Each code works once if you lose your authenticator. They are shown only now. Keep them somewhere safe.</p>
        <ul className="my-4 grid grid-cols-2 gap-2 rounded-card bg-field p-3 font-mono text-sm" data-testid="admin-recovery-codes">
          {recovery.map((c) => (
            <li key={c} className="break-all">
              {c}
            </li>
          ))}
        </ul>
        <Checkbox label="I have saved them" checked={saved} onChange={(e) => setSaved(e.target.checked)} data-testid="admin-recovery-saved" />
        {error && (
          <Alert className="mt-3" testId="admin-mfa-error">
            {error}
          </Alert>
        )}
        <Button
          className="mt-4 w-full"
          disabled={!saved}
          loading={busy}
          data-testid="admin-recovery-continue"
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await finish();
            } catch (err) {
              setError(adminError(err));
              setBusy(false);
            }
          }}
        >
          Continue to the dashboard
        </Button>
      </Frame>
    );
  }

  return (
    <Frame title="Set up your second factor" testId="admin-mfa-enrol">
      <p className="text-sm text-secondary">Staff accounts need an authenticator app (any app that supports time-based codes). Add a new account in the app with the details below, then enter the code it shows.</p>
      {setupError ? (
        <Alert className="mt-4" testId="admin-mfa-error">
          {setupError}
        </Alert>
      ) : !setup ? (
        <PageLoading label="Preparing…" />
      ) : (
        <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-4">
          <div>
            <p className="text-sm font-semibold">Secret key</p>
            <p className="mt-1 break-all rounded-btn bg-field px-3 py-2 font-mono text-sm" data-testid="admin-mfa-secret">
              {setup.secret}
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold">Setup address (for apps that accept one)</p>
            <p className="mt-1 break-all rounded-btn bg-field px-3 py-2 font-mono text-xs" data-testid="admin-mfa-uri">
              {setup.otpauthUri}
            </p>
          </div>
          <TextField label="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} error={fieldError} inputMode="numeric" autoComplete="one-time-code" maxLength={6} data-testid="admin-mfa-code" />
          {error && <Alert testId="admin-mfa-error">{error}</Alert>}
          <Button type="submit" loading={busy} data-testid="admin-mfa-submit">
            Turn on second factor
          </Button>
        </form>
      )}
      <SignOutLink />
    </Frame>
  );
}

function SignIn() {
  const { status, user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const me = user as AdminMe | null;
  const staff = isStaffRole(me?.role);
  const done = status === 'authed' && staff && !!me?.mfaVerified;
  // Enrolment is one flow (secret, then recovery codes); it must not be swapped out half way
  // when the account starts reporting itself as enrolled.
  const [enrolling, setEnrolling] = useState(false);
  const needsEnrol = status === 'authed' && staff && !me?.mfaEnrolled && !me?.mfaVerified;
  if (needsEnrol && !enrolling) setEnrolling(true);
  if (status === 'anon' && enrolling) setEnrolling(false);

  useEffect(() => {
    if (done) router.replace(safeNext(params.get('next')));
  }, [done, params, router]);

  if (status === 'loading' || done) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <PageLoading label={done ? 'Opening the dashboard…' : 'Checking your session…'} />
      </div>
    );
  }
  if (status === 'anon' || !me) return <PasswordStep />;
  if (!staff) return <NotAvailable />;
  return enrolling ? <EnrolStep /> : <CodeStep />;
}

export default function AdminSignInPage() {
  return (
    <Suspense fallback={null}>
      <SignIn />
    </Suspense>
  );
}
