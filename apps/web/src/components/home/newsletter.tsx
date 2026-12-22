'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, api, errorMessage } from '@/lib/api';
import { EMAIL_RE } from '@/lib/config';

type Result = { tone: 'ok' | 'neutral' | 'error'; text: string } | null;

export function Newsletter() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) return setResult({ tone: 'error', text: 'Enter a valid email address.' });
    setBusy(true);
    setResult(null);
    try {
      await api('/newsletter', { method: 'POST', body: { email: email.trim().toLowerCase() } });
      setResult({ tone: 'ok', text: 'Thank you. You are on the list.' });
      setEmail('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // The sign-up service is not switched on in this environment.
        setResult({ tone: 'neutral', text: 'Newsletter sign-up is not open yet. Please try again another day.' });
      } else if (err instanceof ApiError && err.status === 409) {
        setResult({ tone: 'ok', text: 'You are already on the list.' });
      } else {
        setResult({ tone: 'error', text: errorMessage(err) });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="newsletter-title" className="overflow-hidden rounded-[20px] bg-primary text-white" data-testid="newsletter">
      <div className="grid items-center gap-6 p-6 md:grid-cols-[1fr_1.2fr] md:p-10">
        <svg viewBox="0 0 320 180" className="mx-auto hidden w-full max-w-xs md:block" aria-hidden="true">
          <rect x="40" y="40" width="240" height="120" rx="14" fill="#D6E4FD" />
          <path d="M40 54l120 62 120-62" fill="none" stroke="#264BC8" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="262" cy="46" r="22" fill="#FFD166" />
          <path d="M254 46l6 6 11-12" fill="none" stroke="#1A202C" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div>
          <h2 id="newsletter-title" className="text-2xl font-extrabold">
            Deals and route ideas, once in a while
          </h2>
          <p className="mt-1 text-sm text-white/85">Leave your email and we will send new hot deals and seasonal routes. No spam, unsubscribe any time.</p>
          <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-3 sm:flex-row">
            <label htmlFor="newsletter-email" className="sr-only">
              Email address
            </label>
            <input
              id="newsletter-email"
              type="email"
              autoComplete="email"
              placeholder="Your email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-describedby="newsletter-result"
              aria-invalid={result?.tone === 'error' ? true : undefined}
              className="min-h-12 min-w-0 flex-1 rounded-btn border-2 border-transparent bg-white px-4 text-sm text-ink placeholder:text-secondary focus:border-[#FFD166] focus:outline-none"
              data-testid="newsletter-email"
            />
            <Button type="submit" size="lg" loading={busy} className="!bg-white !text-primary hover:!bg-tint" data-testid="newsletter-submit">
              Subscribe
            </Button>
          </form>
          <p id="newsletter-result" role="status" aria-live="polite" className="mt-2 min-h-5 text-sm font-semibold" data-testid="newsletter-result" data-tone={result?.tone ?? ''}>
            {result?.text}
          </p>
        </div>
      </div>
    </section>
  );
}
