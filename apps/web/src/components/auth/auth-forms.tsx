'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Input } from '@/components/ui/field';
import { Alert } from '@/components/ui/misc';
import { ApiError, api, errorCode, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { EMAIL_RE, PHONE_RE } from '@/lib/config';
import { useNow } from '@/lib/hooks';
import type { SessionTokens } from '@/lib/types';
import { useAuth } from './auth-provider';
import { GoogleButton } from './google-button';

export type AuthMode = 'signin' | 'register' | 'otp' | 'forgot';
type Screen = AuthMode | 'verify-email' | 'otp-code' | 'forgot-sent';

export const AUTH_TITLES: Record<AuthMode, string> = {
  signin: 'Sign in',
  register: 'Create your account',
  otp: 'Sign in with a code',
  forgot: 'Reset your password',
};

const modeOf = (s: Screen): AuthMode => (s === 'verify-email' ? 'register' : s === 'otp-code' ? 'otp' : s === 'forgot-sent' ? 'forgot' : s);

const TextLink = ({ onClick, children, testId }: { onClick: () => void; children: ReactNode; testId?: string }) => (
  <button type="button" onClick={onClick} data-testid={testId} className="rounded-btn text-sm font-semibold text-primary underline-offset-2 hover:underline">
    {children}
  </button>
);

const validEmail = (v: string) => EMAIL_RE.test(v.trim());

/**
 * Every way of getting signed in, as one small state machine. Used inside the dialog and on
 * the standalone /sign-in and /register pages.
 */
export function AuthForms({
  initialMode = 'signin',
  onDone,
  onModeChange,
  onNavigate,
}: {
  initialMode?: AuthMode;
  onDone: () => void;
  onModeChange?: (mode: AuthMode) => void;
  /** Called when a link leaves the form (so a dialog can close). */
  onNavigate?: () => void;
}) {
  const { acceptTokens } = useAuth();
  const [screen, setScreenState] = useState<Screen>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  // The password stays in component memory only: it is needed again for the verification call
  // and is dropped as soon as this form unmounts.
  const [password, setPassword] = useState('');
  const [marketing, setMarketing] = useState(false);
  const [channel, setChannel] = useState<'email' | 'phone'>('email');
  const [phone, setPhone] = useState('+977');
  const [code, setCode] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const now = useNow();
  const heading = useRef<HTMLParagraphElement>(null);

  const setScreen = (next: Screen) => {
    setScreenState(next);
    setError(null);
    setFieldErrors({});
    setCode('');
    onModeChange?.(modeOf(next));
  };

  // Announce and focus the top of each new step for keyboard and screen-reader users.
  useEffect(() => {
    if (screen === 'verify-email' || screen === 'otp-code' || screen === 'forgot-sent') heading.current?.focus();
  }, [screen]);

  const finish = async (tokens: SessionTokens) => {
    const user = await acceptTokens(tokens);
    setPassword('');
    if (user.role !== 'CUSTOMER' && tokens.mfaRequired) {
      setNotice('Signed in. Staff tools need the second factor, which is completed in the admin area.');
    }
    onDone();
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const identifier = channel === 'email' ? email.trim().toLowerCase() : phone.replace(/[\s-]/g, '');
  const cooldown = Math.max(0, Math.ceil((resendAt - now) / 1000));
  // `now` ticks every second, which is precise enough for a one-minute resend limit.
  const startCooldown = () => setResendAt(now + 60_000);

  const submitSignIn = (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!validEmail(email)) errs.email = 'Enter a valid email address';
    if (!password) errs.password = 'Password is required';
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    void run(async () => {
      try {
        await finish(await api<SessionTokens>('/auth/login', { method: 'POST', body: { email: email.trim(), password } }));
      } catch (err) {
        if (errorCode(err) === 'EMAIL_NOT_VERIFIED') {
          await api('/auth/resend-verification', { method: 'POST', body: { email: email.trim() } }).catch(() => {});
          startCooldown();
          setScreen('verify-email');
          setNotice('Your email is not verified yet. We have sent you a new code.');
          return;
        }
        if (err instanceof ApiError && err.status === 401) throw new ApiError(401, 'The email or password is not right.');
        throw err;
      }
    });
  };

  const submitRegister = (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) errs.fullName = 'Full name is required';
    if (!validEmail(email)) errs.email = 'Enter a valid email address';
    if (password.length < 10) errs.password = 'Use at least 10 characters';
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    void run(async () => {
      await api('/auth/register', { method: 'POST', body: { fullName: fullName.trim(), email: email.trim(), password, marketingOptIn: marketing } });
      startCooldown();
      setScreen('verify-email');
    });
  };

  const submitVerifyEmail = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setFieldErrors({ code: 'Enter the 6-digit code' });
    setFieldErrors({});
    void run(async () => {
      await finish(await api<SessionTokens>('/auth/verify-email', { method: 'POST', body: { email: email.trim(), code, password } }));
    });
  };

  const submitOtpRequest = (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (channel === 'email' && !validEmail(email)) errs.email = 'Enter a valid email address';
    if (channel === 'phone' && !PHONE_RE.test(identifier)) errs.phone = 'Enter the number with country code, e.g. +9779800000000';
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    void run(async () => {
      await api('/auth/otp/request', { method: 'POST', body: { identifier } });
      startCooldown();
      setScreen('otp-code');
    });
  };

  const submitOtpVerify = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setFieldErrors({ code: 'Enter the 6-digit code' });
    setFieldErrors({});
    void run(async () => {
      await finish(await api<SessionTokens>('/auth/otp/verify', { method: 'POST', body: { identifier, code } }));
    });
  };

  const submitForgot = (e: FormEvent) => {
    e.preventDefault();
    if (!validEmail(email)) return setFieldErrors({ email: 'Enter a valid email address' });
    setFieldErrors({});
    void run(async () => {
      await api('/auth/password/forgot', { method: 'POST', body: { email: email.trim() } });
      setScreen('forgot-sent');
    });
  };

  const resend = (path: string, body: Record<string, string>) =>
    run(async () => {
      await api(path, { method: 'POST', body });
      startCooldown();
      setNotice('If the details are valid, a new code is on its way.');
    });

  const google = (idToken: string) =>
    void run(async () => {
      await finish(await api<SessionTokens>('/auth/google', { method: 'POST', body: { idToken } }));
    });

  const codeField = (
    <Input
      label="6-digit code"
      value={code}
      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      maxLength={6}
      error={fieldErrors.code}
      autoFocus
      className="text-center text-lg font-bold tracking-[0.4em]"
      data-testid="auth-code"
    />
  );

  const resendRow = (onResend: () => void) => (
    <p className="text-center text-sm text-secondary">
      Nothing arrived?{' '}
      {cooldown > 0 ? (
        <span aria-live="off">You can ask again in {cooldown}s.</span>
      ) : (
        <TextLink onClick={onResend} testId="auth-resend">
          Send a new code
        </TextLink>
      )}
    </p>
  );

  return (
    <div className="flex flex-col gap-4" data-testid={`auth-screen-${screen}`}>
      {error && <Alert testId="auth-error">{error}</Alert>}
      {notice && <Alert tone="info">{notice}</Alert>}

      {screen === 'signin' && (
        <>
          <form onSubmit={submitSignIn} noValidate className="flex flex-col gap-4">
            <Input label="Email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} icon="mail" data-testid="auth-email" />
            <Input label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fieldErrors.password} icon="lock" data-testid="auth-password" />
            <div className="-mt-1 text-right">
              <TextLink onClick={() => setScreen('forgot')} testId="auth-forgot">
                Forgot password?
              </TextLink>
            </div>
            <Button type="submit" size="lg" loading={busy} data-testid="auth-submit">
              Sign in
            </Button>
          </form>
          <Button variant="outline" onClick={() => setScreen('otp')} data-testid="auth-use-code">
            Sign in with a one-time code
          </Button>
          <GoogleButton onCredential={google} />
          <p className="text-center text-sm text-secondary">
            New to Sawari?{' '}
            <TextLink onClick={() => setScreen('register')} testId="auth-to-register">
              Create an account
            </TextLink>
          </p>
        </>
      )}

      {screen === 'register' && (
        <>
          <form onSubmit={submitRegister} noValidate className="flex flex-col gap-4">
            <Input label="Full name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} error={fieldErrors.fullName} icon="user" maxLength={80} data-testid="auth-name" />
            <Input label="Email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} icon="mail" data-testid="auth-email" />
            <Input
              label="Password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fieldErrors.password}
              hint="At least 10 characters. Avoid your name and common passwords."
              icon="lock"
              maxLength={128}
              data-testid="auth-password"
            />
            <Checkbox label="Send me offers and travel ideas by email (optional)" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} data-testid="auth-marketing" />
            <p className="text-xs text-secondary">
              By creating an account you agree to our{' '}
              <Link href="/terms" onClick={onNavigate} className="font-semibold text-primary underline">
                Terms
              </Link>{' '}
              and{' '}
              <Link href="/privacy" onClick={onNavigate} className="font-semibold text-primary underline">
                Privacy Policy
              </Link>
              .
            </p>
            <Button type="submit" size="lg" loading={busy} data-testid="auth-submit">
              Create account
            </Button>
          </form>
          <GoogleButton onCredential={google} />
          <p className="text-center text-sm text-secondary">
            Already registered?{' '}
            <TextLink onClick={() => setScreen('signin')} testId="auth-to-signin">
              Sign in
            </TextLink>
          </p>
        </>
      )}

      {screen === 'verify-email' && (
        <form onSubmit={submitVerifyEmail} noValidate className="flex flex-col gap-4">
          <p ref={heading} tabIndex={-1} className="text-sm text-secondary outline-none">
            If <strong className="text-ink">{email.trim()}</strong> can be registered, we have emailed it a 6-digit code. Enter it to finish creating your account. The code lasts 10 minutes.
          </p>
          {codeField}
          <Button type="submit" size="lg" loading={busy} data-testid="auth-submit">
            Verify and continue
          </Button>
          {resendRow(() => void resend('/auth/resend-verification', { email: email.trim() }))}
          <div className="text-center">
            <TextLink onClick={() => setScreen('register')}>Use a different email</TextLink>
          </div>
        </form>
      )}

      {screen === 'otp' && (
        <>
          <form onSubmit={submitOtpRequest} noValidate className="flex flex-col gap-4">
            <div role="radiogroup" aria-label="Where to send the code" className="grid grid-cols-2 gap-1 rounded-tab bg-field p-1">
              {(['email', 'phone'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={channel === c}
                  onClick={() => {
                    setChannel(c);
                    setFieldErrors({});
                  }}
                  data-testid={`auth-otp-${c}`}
                  className={cn('rounded-[8px] px-3 py-2 text-sm font-semibold', channel === c ? 'bg-surface text-primary shadow-card' : 'text-secondary')}
                >
                  {c === 'email' ? 'Email address' : 'Phone number'}
                </button>
              ))}
            </div>
            {channel === 'email' ? (
              <Input label="Email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} icon="mail" data-testid="auth-email" />
            ) : (
              <Input
                label="Phone number"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                error={fieldErrors.phone}
                hint="With country code. The number must already be verified on your account."
                icon="phone"
                data-testid="auth-phone"
              />
            )}
            <Button type="submit" size="lg" loading={busy} data-testid="auth-submit">
              Continue
            </Button>
          </form>
          <Button variant="outline" onClick={() => setScreen('signin')} data-testid="auth-use-password">
            Sign in with password
          </Button>
          <GoogleButton onCredential={google} />
        </>
      )}

      {screen === 'otp-code' && (
        <form onSubmit={submitOtpVerify} noValidate className="flex flex-col gap-4">
          <p ref={heading} tabIndex={-1} className="text-sm text-secondary outline-none">
            If <strong className="text-ink">{identifier}</strong> belongs to an account, a 6-digit code has been sent to it. The code lasts 10 minutes.
          </p>
          {codeField}
          <Button type="submit" size="lg" loading={busy} data-testid="auth-submit">
            Sign in
          </Button>
          {resendRow(() => void resend('/auth/otp/request', { identifier }))}
          <div className="text-center">
            <TextLink onClick={() => setScreen('otp')}>Change email or phone</TextLink>
          </div>
        </form>
      )}

      {screen === 'forgot' && (
        <form onSubmit={submitForgot} noValidate className="flex flex-col gap-4">
          <p className="text-sm text-secondary">Enter the email on your account and we will send a link to choose a new password.</p>
          <Input label="Email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} icon="mail" data-testid="auth-email" />
          <Button type="submit" size="lg" loading={busy} data-testid="auth-submit">
            Send reset link
          </Button>
          <div className="text-center">
            <TextLink onClick={() => setScreen('signin')}>Back to sign in</TextLink>
          </div>
        </form>
      )}

      {screen === 'forgot-sent' && (
        <div className="flex flex-col gap-4">
          <p ref={heading} tabIndex={-1} className="text-sm text-secondary outline-none" data-testid="auth-forgot-sent">
            If <strong className="text-ink">{email.trim()}</strong> has an account, a reset link is on its way. The link works once and expires after 30 minutes.
          </p>
          <Button variant="outline" onClick={() => setScreen('signin')}>
            Back to sign in
          </Button>
        </div>
      )}
    </div>
  );
}
