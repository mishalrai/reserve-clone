'use client';

import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { Button, LinkButton } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { Alert, Card } from '@/components/ui/misc';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from './auth-provider';

function subscribeToHash(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function ResetPassword() {
  // The emailed link carries the token in the URL fragment (#token=…). Fragments are never sent
  // to a server, so the token stays out of proxy logs and Referer headers.
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => '');
  const token = /(?:^#|&)token=([A-Za-z0-9_-]+)/.exec(hash)?.[1] ?? '';
  const tokenOk = token.length >= 20 && token.length <= 200;
  const { openAuth } = useAuth();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (password.length < 10) errs.password = 'Use at least 10 characters';
    if (again !== password) errs.again = 'The two passwords do not match';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    try {
      await api('/auth/password/reset', { method: 'POST', body: { token, password } });
      setPassword('');
      setAgain('');
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <Card className="p-6">
        <h1 className="mb-4 text-2xl font-extrabold">Choose a new password</h1>
        {!tokenOk ? (
          <div className="flex flex-col gap-4" data-testid="reset-invalid">
            <Alert>This reset link is incomplete or has expired. Ask for a new one and use the newest email.</Alert>
            <Button onClick={() => openAuth('forgot')}>Send a new reset link</Button>
          </div>
        ) : done ? (
          <div className="flex flex-col gap-4" data-testid="reset-done">
            <Alert tone="success" title="Your password has been changed">
              You have been signed out everywhere. Sign in with your new password.
            </Alert>
            <LinkButton href="/sign-in">Sign in</LinkButton>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            {error && (
              <Alert testId="reset-error">
                {error}{' '}
                <button type="button" onClick={() => openAuth('forgot')} className="font-bold text-primary underline">
                  Send a new link
                </button>
              </Alert>
            )}
            <Input label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint="At least 10 characters. Avoid your name and common passwords." maxLength={128} data-testid="reset-password" />
            <Input label="Repeat new password" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} error={errors.again} maxLength={128} data-testid="reset-password-again" />
            <Button type="submit" size="lg" loading={busy} data-testid="reset-submit">
              Save new password
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
