import { SERVICE_LABEL, searchHref, slugOf } from './search';
import type { Booking, BookingStatus, PaymentMethod, PaymentStatus } from './types';

export const STATUS_LABEL: Record<BookingStatus, string> = {
  HELD: 'Reserved, not booked yet',
  PENDING_PAYMENT: 'Awaiting payment',
  PENDING_CONFIRMATION: 'Awaiting confirmation',
  CONFIRMED: 'Confirmed',
  IN_PROGRESS: 'Trip in progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  REJECTED: 'Declined',
  NO_SHOW: 'No-show',
};

export const statusTone = (s: BookingStatus): 'green' | 'amber' | 'red' | 'blue' | 'neutral' =>
  s === 'CONFIRMED' || s === 'COMPLETED' ? 'green' : s === 'IN_PROGRESS' ? 'blue' : s === 'PENDING_PAYMENT' || s === 'PENDING_CONFIRMATION' || s === 'HELD' ? 'amber' : s === 'EXPIRED' ? 'neutral' : 'red';

export const METHOD_LABEL: Record<PaymentMethod, string> = { CASH: 'Cash', CONNECT_IPS: 'connectIPS', CARD: 'Card' };

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  INITIATED: 'Waiting for the bank',
  SUCCEEDED: 'Paid',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Timed out',
};

/** "Kathmandu → Pokhara", a package title, or the city and hourly plan. */
export function routeLine(b: Pick<Booking, 'pickup' | 'destination' | 'packageTitle' | 'hourlyPlanName'>): string {
  if (b.packageTitle) return b.packageTitle;
  if (b.hourlyPlanName) return `${b.pickup.name ?? 'City'}, ${b.hourlyPlanName}`;
  if (b.destination) return `${b.pickup.name ?? 'Pickup'} → ${b.destination.name ?? 'Destination'}`;
  return b.pickup.name ?? 'Pickup';
}

export const serviceLine = (b: Booking): string => SERVICE_LABEL[b.serviceType];

/** A fresh search for the same trip, as far as the booking lets us rebuild it. */
export function searchAgainHref(b: Booking): string {
  if (b.serviceType === 'HOT_DEAL') return '/hot-deals';
  const service = slugOf(b.serviceType);
  if (service === 'one-way' || service === 'round-trip' || service === 'self-drive') {
    return searchHref({
      service,
      from: b.pickup.id,
      to: b.destination?.id,
      pickupAt: b.pickupAt,
      returnAt: b.returnAt ?? undefined,
      engine: [],
      sort: 'price_asc',
      page: 1,
    });
  }
  return '/';
}

/**
 * Sends the browser to the bank with a real form POST, exactly as the gateway expects.
 * The fields are signed by the API; nothing is added or changed here.
 */
export function postToGateway(url: string, fields: Record<string, string>): void {
  const target = new URL(url, window.location.origin);
  if (target.protocol !== 'https:' && target.protocol !== 'http:') throw new Error('Unexpected payment address');
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = target.toString();
  form.style.display = 'none';
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = String(value);
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}
