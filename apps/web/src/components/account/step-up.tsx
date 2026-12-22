'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PasswordField, TextField } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api';

export interface StepUpProof {
  password?: string;
  code?: string;
}

export const proofReady = (hasPassword: boolean, proof: StepUpProof): boolean => (hasPassword ? Boolean(proof.password) : /^\d{6}$/.test(proof.code ?? ''));

/**
 * "Confirm it is you" for sensitive changes. Accounts with a password type it; accounts
 * without one (Google or code sign-in) ask for a code by email instead.
 */
export function StepUpFields({ hasPassword, proof, onChange, error, idPrefix }: { hasPassword: boolean; proof: StepUpProof; onChange: (p: StepUpProof) => void; error?: string | null; idPrefix: string }) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  if (hasPassword) {
    return (
      <PasswordField
        label="Your current password"
       
        autoComplete="current-password"
        value={proof.password ?? ''}
        onChange={(e) => onChange({ password: e.target.value })}
        error={error}
        hint="Needed to confirm it is really you."
        data-testid={`${idPrefix}-password`}
      />
    );
  }

  const request = async () => {
    setSending(true);
    setSendError(null);
    try {
      await api('/auth/step-up/request', { method: 'POST' });
      setSent(true);
    } catch (e) {
      setSendError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-secondary">Your account has no password, so we confirm it is you with a code sent to your email.</p>
      <div>
        <Button variant="outline" onClick={request} loading={sending} data-testid={`${idPrefix}-send-code`}>
          {sent ? 'Send another code' : 'Email me a confirmation code'}
        </Button>
        <p role="status" className="mt-2 text-xs text-secondary">
          {sent ? 'If the request was accepted, a 6-digit code is in your inbox. Codes can be requested once a minute.' : ''}
        </p>
        {sendError && (
          <p role="alert" className="mt-1 text-xs font-medium text-danger">
            {sendError}
          </p>
        )}
      </div>
      <TextField
        label="Confirmation code from your email"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={proof.code ?? ''}
        onChange={(e) => onChange({ code: e.target.value.replace(/\D/g, '').slice(0, 6) })}
        error={error}
        data-testid={`${idPrefix}-code`}
      />
    </div>
  );
}
