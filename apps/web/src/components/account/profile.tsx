'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Switch, fieldBox, labelClass } from '@/components/ui/field';
import { Alert, Badge, Card, PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api, errorCode, errorMessage, fetchFile } from '@/lib/api';
import { PHONE_RE } from '@/lib/config';
import { useMinute, useQuery } from '@/lib/hooks';
import { formatDate, ktmDayKey } from '@/lib/time';
import type { Me, UserDocument } from '@/lib/types';
import { StepUpFields, proofReady, type StepUpProof } from './step-up';

const h2 = 'text-lg font-bold';
const DOC_TYPES: Record<UserDocument['type'], string> = { DRIVING_LICENSE: 'Driving licence', NATIONAL_ID: 'National ID', PASSPORT: 'Passport' };
const stepUpMessage = (e: unknown, hasPassword: boolean) =>
  errorCode(e) === 'STEP_UP_REQUIRED' ? (hasPassword ? 'That password is not right.' : 'That confirmation code is not right or has expired.') : errorMessage(e);

export function Profile() {
  const { user } = useAuth();
  if (!user) return <PageLoading />;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">My profile</h1>
      <PersonalInfo user={user} />
      <PhoneSection user={user} />
      <DocumentsSection />
      <DeleteAccount user={user} />
    </div>
  );
}

function PersonalInfo({ user }: { user: Me }) {
  const { setUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user.fullName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [marketingBusy, setMarketingBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setNameError('Full name is required');
    setNameError(null);
    setBusy(true);
    setError(null);
    try {
      setUser(await api<Me>('/users/me', { method: 'PATCH', body: { fullName: name.trim() } }));
      toast('Your name has been updated.', 'success');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleMarketing = async (value: boolean) => {
    setMarketingBusy(true);
    try {
      setUser(await api<Me>('/users/me', { method: 'PATCH', body: { marketingOptIn: value } }));
      toast(value ? 'You will receive offers by email.' : 'You will no longer receive offers by email.', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setMarketingBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <h2 className={h2}>Personal information</h2>
      <form onSubmit={save} noValidate className="mt-4 grid gap-4 md:grid-cols-2">
        {error && (
          <Alert className="md:col-span-2" testId="profile-error">
            {error}
          </Alert>
        )}
        <Input label="Full name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={nameError} maxLength={80} data-testid="profile-name" />
        <Input label="Email address" value={user.email} readOnly disabled hint={user.emailVerified ? 'Verified. Contact support to change it.' : 'Not verified yet.'} data-testid="profile-email" />
        <div className="md:col-span-2">
          <Button type="submit" loading={busy} disabled={name.trim() === user.fullName} data-testid="profile-save">
            Save changes
          </Button>
        </div>
      </form>
      <div className="mt-4 border-t border-line/50 pt-3">
        <Switch label="Email me offers and travel ideas" checked={user.marketingOptIn} onChange={toggleMarketing} disabled={marketingBusy} testId="profile-marketing" />
      </div>
    </Card>
  );
}

function PhoneSection({ user }: { user: Me }) {
  const { setUser } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState<'number' | 'verify'>('number');
  const [phone, setPhone] = useState(user.phone ?? '+977');
  const [code, setCode] = useState('');
  const [proof, setProof] = useState<StepUpProof>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const clean = phone.replace(/[\s()-]/g, '');

  const reset = () => {
    setEditing(false);
    setStep('number');
    setCode('');
    setProof({});
    setErrors({});
    setError(null);
  };

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!PHONE_RE.test(clean)) return setErrors({ phone: 'Enter the number with country code, e.g. +9779800000000' });
    setErrors({});
    setBusy(true);
    setError(null);
    try {
      await api('/users/me/phone', { method: 'POST', body: { phone: clean } });
      setStep('verify');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!/^\d{6}$/.test(code)) errs.code = 'Enter the 6-digit code from the text message';
    if (!proofReady(user.hasPassword, proof)) errs.proof = user.hasPassword ? 'Enter your password' : 'Enter the 6-digit code from your email';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    try {
      setUser(await api<Me>('/users/me/phone/verify', { method: 'POST', body: { phone: clean, code, password: proof.password || undefined, stepUpCode: proof.code || undefined } }));
      toast('Your phone number is verified.', 'success');
      reset();
    } catch (err) {
      setError(errorCode(err) === 'INVALID_CODE' ? 'The code from the text message is not right or has expired.' : stepUpMessage(err, user.hasPassword));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5" data-testid="profile-phone-section">
      <h2 className={h2}>Mobile number</h2>
      {!editing ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            {user.phone ? (
              <>
                <span className="font-bold" data-testid="profile-phone-current">
                  {user.phone}
                </span>{' '}
                {user.phoneVerified && <Badge tone="green">Verified</Badge>}
              </>
            ) : (
              <span className="text-secondary">No mobile number yet. Add one to get booking updates by SMS and to sign in with a text code.</span>
            )}
          </p>
          <Button variant="outline" onClick={() => setEditing(true)} data-testid="profile-phone-edit">
            {user.phone ? 'Change number' : 'Add number'}
          </Button>
        </div>
      ) : step === 'number' ? (
        <form onSubmit={sendCode} noValidate className="mt-4 flex max-w-md flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <Input label="Mobile number" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} error={errors.phone} hint="With country code. We will text a code to this number." icon="phone" data-testid="profile-phone" />
          <div className="flex gap-3">
            <Button type="submit" loading={busy} data-testid="profile-phone-send">
              Text me a code
            </Button>
            <Button variant="ghost" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={verify} noValidate className="mt-4 flex max-w-md flex-col gap-4">
          <p className="text-sm text-secondary">
            If <strong className="text-ink">{clean}</strong> can be used, we have texted it a 6-digit code. A phone number can sign in to your account, so we also need to confirm it is you.
          </p>
          {error && <Alert testId="profile-phone-error">{error}</Alert>}
          <Input label="Code from the text message" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} error={errors.code} data-testid="profile-phone-code" />
          <StepUpFields hasPassword={user.hasPassword} proof={proof} onChange={setProof} error={errors.proof} idPrefix="profile-phone-stepup" />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={busy} data-testid="profile-phone-verify">
              Verify number
            </Button>
            <Button variant="ghost" onClick={() => setStep('number')}>
              Use a different number
            </Button>
            <Button variant="ghost" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function DocumentsSection() {
  const toast = useToast();
  const fileId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const docs = useQuery('documents', (signal) => api<UserDocument[]>('/users/me/documents', { signal }));
  const [type, setType] = useState<UserDocument['type']>('DRIVING_LICENSE');
  const [number, setNumber] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const minute = useMinute();
  const today = minute ? ktmDayKey(new Date(minute)) : undefined;

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!file) errs.file = 'Choose a photo or PDF of the document';
    else if (file.size > 5 * 1024 * 1024) errs.file = 'The file is larger than 5 MB';
    else if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type)) errs.file = 'Use a JPEG, PNG, WebP or PDF file';
    if (number.trim() && !/^[A-Za-z0-9 /-]{3,40}$/.test(number.trim())) errs.number = 'Use 3–40 letters, digits, spaces, / or -';
    setErrors(errs);
    if (Object.keys(errs).length || !file) return;
    const form = new FormData();
    form.set('type', type);
    if (number.trim()) form.set('number', number.trim());
    if (expiresOn) form.set('expiresOn', `${expiresOn}T23:59:59+05:45`);
    form.set('file', file);
    setBusy(true);
    setError(null);
    try {
      await api<UserDocument>('/users/me/documents', { method: 'POST', form });
      toast('Document uploaded. We will review it shortly.', 'success');
      setFile(null);
      setNumber('');
      setExpiresOn('');
      if (fileInput.current) fileInput.current.value = '';
      docs.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (doc: UserDocument) => {
    setRemoving(doc.id);
    try {
      await api(`/users/me/documents/${doc.id}`, { method: 'DELETE' });
      toast('Document withdrawn.', 'success');
      docs.reload();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRemoving(null);
    }
  };

  const view = async (doc: UserDocument) => {
    try {
      const blob = await fetchFile(doc.file);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${DOC_TYPES[doc.type].toLowerCase().replace(/\s+/g, '-')}.${blob.type === 'application/pdf' ? 'pdf' : (blob.type.split('/')[1] ?? 'jpg')}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast('The file could not be opened.', 'error');
    }
  };

  return (
    <Card className="scroll-mt-24 p-5" id="documents" data-testid="profile-documents">
      <h2 className={h2}>Identity documents</h2>
      <p className="mt-1 text-sm text-secondary">Self-drive rentals need an approved driving licence. Files are stored privately and seen only by the staff who review them.</p>

      <div className="mt-4" aria-busy={docs.loading}>
        {docs.error ? (
          <Alert>
            Your documents could not be loaded.{' '}
            <button type="button" className="font-bold underline" onClick={docs.reload}>
              Try again
            </button>
          </Alert>
        ) : !docs.data ? (
          <PageLoading label="Loading documents…" />
        ) : docs.data.length === 0 ? (
          <p className="rounded-btn bg-page px-4 py-3 text-sm text-secondary" data-testid="documents-empty">
            No documents uploaded yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="documents-list">
            {docs.data.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-btn bg-page px-4 py-3" data-testid="document-row">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-bold">
                    {DOC_TYPES[d.type]}
                    <Badge tone={d.status === 'APPROVED' ? 'green' : d.status === 'REJECTED' ? 'red' : 'amber'}>{d.status === 'APPROVED' ? 'Approved' : d.status === 'REJECTED' ? 'Not accepted' : 'Waiting for review'}</Badge>
                  </span>
                  <span className="block text-xs text-secondary">
                    {d.number && `No. ${d.number} · `}
                    {d.expiresOn && `Expires ${formatDate(d.expiresOn)} · `}Uploaded {formatDate(d.createdAt)}
                  </span>
                  {d.reviewNote && <span className="block text-xs text-danger">Reviewer’s note: {d.reviewNote}</span>}
                </span>
                <span className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => view(d)} data-testid="document-download">
                    Download
                  </Button>
                  {d.status !== 'APPROVED' && (
                    <Button variant="outline" size="sm" loading={removing === d.id} onClick={() => withdraw(d)} data-testid="document-withdraw">
                      Withdraw
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form onSubmit={upload} noValidate className="mt-5 grid gap-4 border-t border-line/50 pt-4 md:grid-cols-2" data-testid="document-form">
        <h3 className="text-sm font-bold md:col-span-2">Upload a document</h3>
        {error && (
          <Alert className="md:col-span-2" testId="document-error">
            {error}
          </Alert>
        )}
        <Select label="Document type" value={type} onChange={(e) => setType(e.target.value as UserDocument['type'])} data-testid="document-type">
          {Object.entries(DOC_TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Input label="Document number (optional)" value={number} onChange={(e) => setNumber(e.target.value)} error={errors.number} maxLength={40} data-testid="document-number" />
        <Input label="Expiry date (optional)" type="date" min={today} value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} data-testid="document-expiry" />
        <div>
          <label htmlFor={fileId} className={labelClass}>
            File
          </label>
          <input
            ref={fileInput}
            id={fileId}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            aria-invalid={errors.file ? true : undefined}
            aria-describedby={`${fileId}-help`}
            className={`${fieldBox} file:mr-3 file:rounded-btn file:border-0 file:bg-tint file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-primary-dark`}
            data-testid="document-file"
          />
          <p id={`${fileId}-help`} role={errors.file ? 'alert' : undefined} className={`mt-1.5 text-xs ${errors.file ? 'font-medium text-danger' : 'text-secondary'}`}>
            {errors.file ?? 'JPEG, PNG, WebP or PDF, up to 5 MB.'}
          </p>
        </div>
        <div className="md:col-span-2">
          <Button type="submit" loading={busy} data-testid="document-upload">
            Upload document
          </Button>
        </div>
      </form>
    </Card>
  );
}

function DeleteAccount({ user }: { user: Me }) {
  const { forget } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [proof, setProof] = useState<StepUpProof>({});
  const [agree, setAgree] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setOpen(false);
    setProof({});
    setAgree('');
    setErrors({});
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!proofReady(user.hasPassword, proof)) errs.proof = user.hasPassword ? 'Enter your password' : 'Enter the 6-digit code from your email';
    if (agree.trim().toUpperCase() !== 'DELETE') errs.agree = 'Type DELETE to confirm';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    try {
      await api('/users/me/delete', { method: 'POST', body: user.hasPassword ? { password: proof.password } : { code: proof.code } });
      forget();
      toast('Your account has been closed and your personal details erased.', 'success');
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'OPEN_BOOKINGS'
          ? 'You have bookings that are still open. Cancel or complete them first.'
          : code === 'OPEN_REFUNDS'
            ? 'A refund is still being processed. You can close your account once it has been paid.'
            : stepUpMessage(err, user.hasPassword),
      );
      setBusy(false);
    }
  };

  return (
    <Card className="border border-danger/30 p-5">
      <h2 className={h2}>Close my account</h2>
      <p className="mt-1 text-sm text-secondary">This erases your personal details and documents and cannot be undone. Past bookings are kept as anonymous financial records.</p>
      <Button variant="outline" className="mt-3 !border-danger !text-danger" onClick={() => setOpen(true)} data-testid="account-delete">
        Close my account
      </Button>
      <Dialog open={open} onClose={close} title="Close your account?" size="sm" testId="account-delete-dialog">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Alert tone="warn">This is permanent. You will be signed out everywhere and will not be able to recover this account.</Alert>
          {error && <Alert testId="account-delete-error">{error}</Alert>}
          <StepUpFields hasPassword={user.hasPassword} proof={proof} onChange={setProof} error={errors.proof} idPrefix="account-delete-stepup" />
          <Input label="Type DELETE to confirm" value={agree} onChange={(e) => setAgree(e.target.value)} error={errors.agree} autoComplete="off" autoCapitalize="characters" data-testid="account-delete-confirm-text" />
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="outline" onClick={close} disabled={busy}>
              Keep my account
            </Button>
            <Button type="submit" variant="danger" loading={busy} data-testid="account-delete-submit">
              Close account
            </Button>
          </div>
        </form>
      </Dialog>
    </Card>
  );
}
