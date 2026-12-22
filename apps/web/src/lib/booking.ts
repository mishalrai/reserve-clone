import { SERVICE_LABEL, searchFormHref, searchHref, slugOf } from './search';
import { ktmDayKey } from './time';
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

type Rebuildable = Pick<Booking, 'serviceType' | 'pickup' | 'destination' | 'pickupAt' | 'returnAt' | 'tourPackageId' | 'hourlyPlanId' | 'hotDealId'>;

/**
 * A fresh search for the same trip, rebuilt from the booking: the same service, places, package
 * or hourly plan.
 *
 * The dates are kept only while the pickup is still ahead (a reservation that just ran out).
 * For a trip in the past the link has no date, and the search page opens its form with
 * everything else filled in, asking only for when.
 */
export function searchAgainHref(b: Rebuildable, now: number = Date.now()): string {
  const upcoming = new Date(b.pickupAt).getTime() > now;
  if (b.serviceType === 'HOT_DEAL') {
    // A deal is a one-off, so there is nothing to search "again" but the same route's deals.
    const q = new URLSearchParams();
    q.set('from', b.pickup.id);
    if (b.destination) q.set('to', b.destination.id);
    if (upcoming) q.set('date', ktmDayKey(b.pickupAt));
    return `/hot-deals?${q.toString()}`;
  }
  const service = slugOf(b.serviceType);
  if (!service) return '/';
  // For packages and hourly hire the "pickup" of the booking is the city that was searched.
  const trip = {
    service,
    from: b.pickup.id,
    to: service === 'one-way' || service === 'round-trip' ? b.destination?.id : undefined,
    packageId: service === 'package' ? (b.tourPackageId ?? undefined) : undefined,
    planId: service === 'hourly' ? (b.hourlyPlanId ?? undefined) : undefined,
  };
  const complete = (service !== 'package' || trip.packageId) && (service !== 'hourly' || trip.planId) && (service === 'self-drive' || service === 'package' || service === 'hourly' || trip.to);
  const needsReturn = service === 'round-trip' || service === 'self-drive';
  if (!upcoming || !complete || (needsReturn && !b.returnAt)) return searchFormHref(trip);
  return searchHref({ ...trip, pickupAt: b.pickupAt, returnAt: needsReturn ? (b.returnAt ?? undefined) : undefined, engine: [], sort: 'price_asc', page: 1 });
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
