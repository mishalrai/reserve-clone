'use client';

import { useState, type FormEvent } from 'react';
import { ConfirmDialog, ErrorBox, Grid, PageHeader, Panel, useFields } from '@/components/admin/kit';
import { Require } from '@/components/admin/session';
import { decimal, email, integer, length, money, rupeesText, toPaisa, type Rule } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, MoneyField, NumberField, TextField } from '@/components/ui/controls';
import { Alert, PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api, ApiError } from '@/lib/api';
import { useQuery } from '@/lib/hooks';
import { adminError } from '@/components/admin/util';

interface Tier {
  minHoursBefore: number;
  refundPercent: number;
}
interface Settings {
  holdMinutes: number;
  minLeadMinutes: number;
  maxAdvanceDays: number;
  advancePercent: number;
  lumpSumMaxDays: number;
  roundTripIncludedDays: number;
  cashConfirmationRequired: boolean;
  confirmationDeadlineHours: number;
  maxUnpaidBookings: number;
  fullPaymentRefundTiers: Tier[];
  advanceRefundMinHours: number;
  refundTransactionFeePaisa: number;
  supportPhone: string;
  supportEmail: string;
}

/** Whole-number settings with the range the API enforces (apps/api settings schema). */
const NUMBERS: { key: keyof Settings; label: string; min: number; max: number; unit: string; help: string; whole: boolean }[] = [
  { key: 'holdMinutes', label: 'Checkout hold', min: 2, max: 60, unit: 'minutes', help: 'How long a vehicle stays reserved while a customer checks out.', whole: true },
  { key: 'minLeadMinutes', label: 'Earliest pickup', min: 0, max: 10080, unit: 'minutes from now', help: 'The shortest notice a booking can be made with.', whole: true },
  { key: 'maxAdvanceDays', label: 'Furthest pickup', min: 1, max: 730, unit: 'days ahead', help: 'How far in advance a booking can be made.', whole: true },
  { key: 'advancePercent', label: 'Advance payment', min: 5, max: 90, unit: '% of the total', help: 'What a customer pays now when choosing to pay an advance.', whole: true },
  { key: 'lumpSumMaxDays', label: 'Lump-sum fare limit', min: 1, max: 30, unit: 'days', help: 'Trips up to this long use the route fare; longer ones are priced per day.', whole: true },
  { key: 'roundTripIncludedDays', label: 'Days in a round-trip fare', min: 1, max: 7, unit: 'days', help: 'Days covered before extra-day charges apply.', whole: true },
  { key: 'confirmationDeadlineHours', label: 'Confirmation deadline', min: 1, max: 168, unit: 'hours', help: 'Cash bookings staff have not confirmed in this time are released.', whole: false },
  { key: 'maxUnpaidBookings', label: 'Open unpaid bookings per customer', min: 1, max: 50, unit: 'bookings', help: 'How many bookings with nothing paid a customer may hold at once.', whole: true },
  { key: 'advanceRefundMinHours', label: 'Advance refund cut-off', min: 0, max: 8760, unit: 'hours before pickup', help: 'An advance is refunded only when the booking is cancelled at least this early.', whole: false },
];

interface TierLine {
  key: number;
  minHoursBefore: string;
  refundPercent: string;
}

function Form({ settings, onSaved }: { settings: Settings; onSaved: (s: Settings) => void }) {
  const toast = useToast();
  const f = useFields({
    ...(Object.fromEntries(NUMBERS.map((n) => [n.key, String(settings[n.key])])) as Record<string, string>),
    cashConfirmationRequired: settings.cashConfirmationRequired,
    refundFee: rupeesText(settings.refundTransactionFeePaisa),
    supportPhone: settings.supportPhone,
    supportEmail: settings.supportEmail,
  } as Record<string, string | boolean>);
  const [tiers, setTiers] = useState<TierLine[]>(() => settings.fullPaymentRefundTiers.map((t, key) => ({ key, minHoursBefore: String(t.minHoursBefore), refundPercent: String(t.refundPercent) })));
  const [nextKey, setNextKey] = useState(tiers.length);
  const [tierError, setTierError] = useState<string | null>(null);
  const [error, setError] = useState<string[] | null>(null);
  const [pending, setPending] = useState<Partial<Settings> | null>(null);

  const checkTiers = (): string | null => {
    if (tiers.length > 10) return 'At most 10 refund tiers';
    for (const t of tiers) {
      if (decimal(0, 8760)(t.minHoursBefore)) return 'Hours before pickup must be a number from 0 to 8760';
      if (integer(0, 100)(t.refundPercent)) return 'Refund must be a whole percentage from 0 to 100';
    }
    return null;
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const rules: Record<string, Rule> = {
      refundFee: money(0, 'The fee'),
      supportPhone: length(3, 30, 'Support phone'),
      supportEmail: email,
    };
    for (const n of NUMBERS) rules[n.key] = n.whole ? integer(n.min, n.max, n.label) : decimal(n.min, n.max, n.label);
    const ok = f.validate(rules);
    const tp = checkTiers();
    setTierError(tp);
    setError(null);
    if (!ok || tp) return;

    // Only what changed is sent; the server validates the whole resulting configuration.
    const patch: Record<string, unknown> = {};
    for (const n of NUMBERS) if (Number(f.v[n.key]) !== settings[n.key]) patch[n.key] = Number(f.v[n.key]);
    if (f.v.cashConfirmationRequired !== settings.cashConfirmationRequired) patch.cashConfirmationRequired = f.v.cashConfirmationRequired;
    const fee = toPaisa(String(f.v.refundFee))!;
    if (fee !== settings.refundTransactionFeePaisa) patch.refundTransactionFeePaisa = fee;
    if (String(f.v.supportPhone).trim() !== settings.supportPhone) patch.supportPhone = String(f.v.supportPhone).trim();
    if (String(f.v.supportEmail).trim().toLowerCase() !== settings.supportEmail) patch.supportEmail = String(f.v.supportEmail).trim().toLowerCase();
    const nextTiers = tiers.map((t) => ({ minHoursBefore: Number(t.minHoursBefore), refundPercent: Number(t.refundPercent) }));
    if (JSON.stringify(nextTiers) !== JSON.stringify(settings.fullPaymentRefundTiers)) patch.fullPaymentRefundTiers = nextTiers;
    if (Object.keys(patch).length === 0) return setError(['Nothing has changed.']);
    setPending(patch as Partial<Settings>);
  };

  const text = (key: string) => f.text(key) as { value: string; onChange: React.ChangeEventHandler<HTMLInputElement>; error: string | null };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5" data-testid="settings-form">
      <Panel title="Booking rules">
        <Grid>
          {NUMBERS.map((n) => (
            <TextField key={n.key} label={`${n.label} (${n.unit})`} {...text(n.key)} inputMode={n.whole ? 'numeric' : 'decimal'} hint={`${n.help} Allowed: ${n.min} to ${n.max}.`} data-testid={`setting-${n.key}`} />
          ))}
        </Grid>
        <Checkbox className="mt-4" label="Cash bookings need staff confirmation before they are confirmed" checked={f.v.cashConfirmationRequired as boolean} onChange={(e) => f.set('cashConfirmationRequired', e.target.checked)} data-testid="setting-cashConfirmationRequired" />
      </Panel>

      <Panel title="Refunds for bookings paid in full">
        <p className="mb-3 text-sm text-secondary">Most generous first. A cancellation gets the first tier whose notice it meets; with less notice than the last tier there is no refund.</p>
        {tiers.length === 0 && <p className="text-sm text-secondary">No tiers: cancellations of fully paid bookings are not refunded.</p>}
        <ol className="flex flex-col gap-3">
          {tiers.map((t, i) => (
            <li key={t.key} className="flex flex-wrap items-end gap-3" data-testid="setting-tier">
              <NumberField label={`Tier ${i + 1}: at least this many hours before pickup`} value={t.minHoursBefore} onChange={(e) => setTiers((ts) => ts.map((x) => (x.key === t.key ? { ...x, minHoursBefore: e.target.value } : x)))} decimal wrapClassName="w-full sm:w-72" data-testid="setting-tier-hours" />
              <NumberField label={`Tier ${i + 1}: refund (%)`} value={t.refundPercent} onChange={(e) => setTiers((ts) => ts.map((x) => (x.key === t.key ? { ...x, refundPercent: e.target.value } : x)))} wrapClassName="w-full sm:w-40" data-testid="setting-tier-percent" />
              <Button size="sm" variant="ghost" className="text-danger" onClick={() => setTiers((ts) => ts.filter((x) => x.key !== t.key))} data-testid="setting-tier-remove">
                Remove tier {i + 1}
              </Button>
            </li>
          ))}
        </ol>
        <Button
          size="sm"
          variant="outline"
          className="mt-3"
          disabled={tiers.length >= 10}
          onClick={() => {
            setTiers((ts) => [...ts, { key: nextKey, minHoursBefore: '', refundPercent: '' }]);
            setNextKey((k) => k + 1);
          }}
          data-testid="setting-tier-add"
        >
          Add a tier
        </Button>
        {tierError && (
          <p role="alert" className="mt-2 text-xs font-medium text-danger" data-testid="setting-tier-error">
            {tierError}
          </p>
        )}
        <div className="mt-4 max-w-xs">
          <MoneyField label="Transaction fee kept from a refund" {...text('refundFee')} hint="0 or more." data-testid="setting-refundTransactionFeePaisa" />
        </div>
      </Panel>

      <Panel title="Support contact">
        <Grid>
          <TextField label="Support phone" {...text('supportPhone')} maxLength={30} hint="3 to 30 characters, shown to customers." data-testid="setting-supportPhone" />
          <TextField label="Support email" type="email" {...text('supportEmail')} maxLength={254} data-testid="setting-supportEmail" />
        </Grid>
      </Panel>

      {error && (
        <Alert title={error.length > 1 ? 'The settings were not saved' : undefined} testId="settings-error">
          {error.length > 1 ? (
            <ul className="list-disc pl-5">
              {error.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : (
            error[0]
          )}
        </Alert>
      )}
      <div>
        <Button type="submit" data-testid="settings-save">
          Save settings
        </Button>
      </div>

      {pending && (
        <ConfirmDialog
          title="Change these settings?"
          confirmLabel="Save settings"
          testId="settings-confirm"
          onClose={() => setPending(null)}
          onConfirm={async () => {
            try {
              onSaved(await api<Settings>('/admin/settings', { method: 'PATCH', body: pending }));
              toast('Settings saved.', 'success');
            } catch (e) {
              // Shown on the form as well, where every message from the API fits.
              setError(e instanceof ApiError && e.status === 400 ? e.messages : [adminError(e)]);
              throw e;
            }
          }}
        >
          <p>They apply to new bookings and cancellations straight away. Changing:</p>
          <ul className="mt-2 list-disc pl-5" data-testid="settings-changes">
            {Object.keys(pending).map((k) => (
              <li key={k}>{NUMBERS.find((n) => n.key === k)?.label ?? { cashConfirmationRequired: 'Cash confirmation', refundTransactionFeePaisa: 'Refund transaction fee', supportPhone: 'Support phone', supportEmail: 'Support email', fullPaymentRefundTiers: 'Refund tiers' }[k] ?? k}</li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </form>
  );
}

function SettingsView() {
  const q = useQuery('admin:settings', (signal) => api<Settings>('/admin/settings', { signal }));
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} title="The settings could not be loaded" testId="settings-load-error" />;
  if (!q.data) return <PageLoading label="Loading settings…" />;
  return <Form key={JSON.stringify(q.data)} settings={q.data} onSaved={q.mutate} />;
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Business rules for bookings, payments and refunds." />
      <Require permission="settings.manage">
        <SettingsView />
      </Require>
    </>
  );
}
