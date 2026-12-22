'use client';

import { useState, type FormEvent } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { Alert, Badge, Card, PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api, errorCode, errorMessage } from '@/lib/api';
import { useNow, useQuery } from '@/lib/hooks';
import { formatDateTime, relativeTime } from '@/lib/time';
import type { Me, SessionRow } from '@/lib/types';
import { StepUpFields, proofReady, type StepUpProof } from './step-up';

const h2 = 'text-lg font-bold';

/** A short, readable name for a browser from its user-agent string. */
function deviceName(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

export function Security() {
  const { user } = useAuth();
  if (!user) return <PageLoading />;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">Password & security</h1>
      <PasswordForm user={user} />
      <Sessions />
    </div>
  );
}

function PasswordForm({ user }: { user: Me }) {
  const { setUser } = useAuth();
  const toast = useToast();
  const [proof, setProof] = useState<StepUpProof>({});
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!proofReady(user.hasPassword, proof)) errs.proof = user.hasPassword ? 'Enter your current password' : 'Enter the 6-digit code from your email';
    if (password.length < 10) errs.password = 'Use at least 10 characters';
    if (again !== password) errs.again = 'The two passwords do not match';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    try {
      await api('/auth/password/change', { method: 'POST', body: user.hasPassword ? { currentPassword: proof.password, newPassword: password } : { stepUpCode: proof.code, newPassword: password } });
      toast(user.hasPassword ? 'Password changed. Other devices have been signed out.' : 'Password set. You can now sign in with it.', 'success');
      setProof({});
      setPassword('');
      setAgain('');
      setUser(await api<Me>('/auth/me'));
    } catch (err) {
      setError(errorCode(err) === 'STEP_UP_REQUIRED' ? (user.hasPassword ? 'Your current password is not right.' : 'That confirmation code is not right or has expired.') : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <h2 className={h2}>{user.hasPassword ? 'Change password' : 'Set a password'}</h2>
      {!user.hasPassword && <p className="mt-1 text-sm text-secondary">You sign in with Google or a one-time code. Setting a password gives you another way in.</p>}
      <form onSubmit={submit} noValidate className="mt-4 flex max-w-md flex-col gap-4" data-testid="password-form">
        {error && <Alert testId="password-error">{error}</Alert>}
        <StepUpFields hasPassword={user.hasPassword} proof={proof} onChange={setProof} error={errors.proof} idPrefix="password-stepup" />
        <Input label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint="At least 10 characters. Avoid your name and common passwords." maxLength={128} data-testid="password-new" />
        <Input label="Repeat new password" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} error={errors.again} maxLength={128} data-testid="password-new-again" />
        <div>
          <Button type="submit" loading={busy} data-testid="password-submit">
            {user.hasPassword ? 'Change password' : 'Set password'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Sessions() {
  const toast = useToast();
  const now = useNow();
  const query = useQuery('sessions', (signal) => api<SessionRow[]>('/auth/sessions', { signal }));
  const [revoking, setRevoking] = useState<string | null>(null);

  const revoke = async (s: SessionRow) => {
    setRevoking(s.id);
    try {
      await api(`/auth/sessions/${s.id}`, { method: 'DELETE' });
      toast('That device has been signed out.', 'success');
      query.reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setRevoking(null);
    }
  };

  return (
    <Card className="p-5">
      <h2 className={h2}>Where you are signed in</h2>
      <p className="mt-1 text-sm text-secondary">Sign out any device you do not recognise, then change your password.</p>
      <div className="mt-4" aria-busy={query.loading}>
        {query.error ? (
          <Alert>
            Your sessions could not be loaded.{' '}
            <button type="button" className="font-bold underline" onClick={query.reload}>
              Try again
            </button>
          </Alert>
        ) : !query.data ? (
          <PageLoading label="Loading sessions…" />
        ) : (
          <ul className="flex flex-col gap-2" data-testid="sessions-list">
            {query.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-btn bg-page px-4 py-3" data-testid="session-row">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-bold">
                    {deviceName(s.userAgent)}
                    {s.current && <Badge tone="green">This device</Badge>}
                  </span>
                  <span className="block text-xs text-secondary">
                    {s.ip ? `${s.ip} · ` : ''}Signed in {formatDateTime(s.createdAt)}
                    {s.lastSeenAt && now ? ` · Active ${relativeTime(s.lastSeenAt, now)}` : ''}
                  </span>
                </span>
                {!s.current && (
                  <Button variant="outline" size="sm" loading={revoking === s.id} onClick={() => revoke(s)} data-testid="session-revoke">
                    Sign out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
