'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Select } from '@/components/ui/field';
import { Icon } from '@/components/ui/icons';
import { Alert, Badge } from '@/components/ui/misc';
import { useSettings } from '@/components/settings-provider';
import { formatMoney } from '@/lib/money';
import { ENGINE_LABEL } from '@/lib/search';
import { minutesLabel } from '@/lib/settings';
import { formatDate, formatDateTime, formatTime, ktmDayKey } from '@/lib/time';
import type { HotDeal } from '@/lib/types';
import type { HoldRequest } from '@/lib/use-hold';
import { VehiclePhoto } from './vehicle-art';
import { Spec } from './vehicle-card';

const HALF_HOUR = 30 * 60_000;

/** Half-hour pickup times inside the deal's window that are still far enough ahead. */
export function dealSlots(deal: HotDeal, now: number, minLeadMinutes: number): string[] {
  const from = new Date(deal.availableFrom).getTime();
  const until = new Date(deal.availableUntil).getTime();
  const earliest = Math.max(from, now + minLeadMinutes * 60_000);
  // Kathmandu is UTC+5:45, so its :00 and :30 fall on :15 and :45 UTC.
  const offset = 15 * 60_000;
  let t = Math.ceil((earliest - offset) / HALF_HOUR) * HALF_HOUR + offset;
  const out: string[] = [];
  for (; t <= until && out.length < 200; t += HALF_HOUR) out.push(new Date(t).toISOString());
  return out;
}

export function DealCard({ deal, selecting, disabled, onSelect }: { deal: HotDeal; selecting: boolean; disabled?: boolean; onSelect: (request: HoldRequest) => void }) {
  const [open, setOpen] = useState(false);
  const [slots, setSlots] = useState<string[]>([]);
  const [pickupAt, setPickupAt] = useState('');
  const sameDay = ktmDayKey(deal.availableFrom) === ktmDayKey(deal.availableUntil);
  const v = deal.vehicle;
  const { minLeadMinutes } = useSettings();

  const begin = () => {
    const list = dealSlots(deal, Date.now(), minLeadMinutes);
    setSlots(list);
    setPickupAt(list[0] ?? '');
    setOpen(true);
  };

  const confirm = () => {
    if (!pickupAt || !deal.from) return;
    setOpen(false);
    onSelect({ service: 'HOT_DEAL', vehicleId: v.id, pickupLocationId: deal.from.id, hotDealId: deal.id, pickupAt });
  };

  return (
    <article className="flex h-full flex-col rounded-card bg-surface p-4 shadow-card" data-testid="deal-card" data-deal-id={deal.id}>
      <div className="flex items-center justify-between gap-2">
        <Badge tone="red" className="!bg-hot !text-white">
          <Icon name="flame" size={12} /> Hot deal
        </Badge>
        <span className="text-xs font-semibold text-secondary">Limited time offer</span>
      </div>
      <VehiclePhoto src={v.images[0]} alt={v.name} className="mt-3 aspect-[16/9] w-full rounded-card" />
      <h3 className="mt-3 truncate text-lg font-bold">{v.name}</h3>
      <p className="flex items-center gap-2 text-sm font-semibold text-ink" data-testid="deal-route">
        <span className="truncate">{deal.from?.name ?? 'Pickup'}</span>
        <Icon name="arrowRight" size={16} className="shrink-0 text-primary" />
        <span className="truncate">{deal.to?.name ?? 'Destination'}</span>
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-2 rounded-btn bg-page p-3 text-xs">
        <div>
          <dt className="font-semibold text-secondary">Available from</dt>
          <dd className="font-bold">
            {formatDate(deal.availableFrom)} | {formatTime(deal.availableFrom)}
          </dd>
        </div>
        <div>
          <dt className="font-semibold text-secondary">Available up to</dt>
          <dd className="font-bold">
            {sameDay ? formatTime(deal.availableUntil) : `${formatDate(deal.availableUntil)} | ${formatTime(deal.availableUntil)}`}
          </dd>
        </div>
      </dl>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        <Spec icon="fuel">{ENGINE_LABEL[v.engine]}</Spec>
        <Spec icon="seat">{v.seats} seats</Spec>
        <Spec icon="calendar">{v.year}</Spec>
      </div>
      <div className="mt-auto flex items-end justify-between gap-3 pt-4">
        <span className="text-xl font-extrabold text-hot" data-testid="deal-price">
          {formatMoney(deal.pricePaisa)}
        </span>
        <Button onClick={begin} loading={selecting} disabled={disabled} data-testid="deal-select">
          Select
        </Button>
      </div>

      <Dialog open={open} onClose={() => setOpen(false)} title="Choose your pickup time" size="sm" testId="deal-time-dialog">
        <p className="text-sm text-secondary">
          <strong className="text-ink">
            {deal.from?.name} → {deal.to?.name}
          </strong>{' '}
          in the {v.name} for <strong className="text-ink">{formatMoney(deal.pricePaisa)}</strong>. This deal can start any time between {formatDateTime(deal.availableFrom)} and{' '}
          {sameDay ? formatTime(deal.availableUntil) : formatDateTime(deal.availableUntil)} (Nepal time).
        </p>
        {slots.length === 0 ? (
          <Alert tone="warn" className="mt-4" testId="deal-no-slots">
            There is no pickup time left in this deal’s window.{minLeadMinutes > 0 && ` Pickups must be at least ${minutesLabel(minLeadMinutes)} ahead.`}
          </Alert>
        ) : (
          <>
            <Select label="Pickup time" value={pickupAt} onChange={(e) => setPickupAt(e.target.value)} icon="clock" wrapClassName="mt-4" data-testid="deal-pickup-at">
              {slots.map((iso) => (
                <option key={iso} value={iso}>
                  {formatDateTime(iso)}
                </option>
              ))}
            </Select>
            <Button className="mt-5 w-full" size="lg" onClick={confirm} data-testid="deal-confirm">
              Reserve this deal
            </Button>
          </>
        )}
      </Dialog>
    </article>
  );
}
