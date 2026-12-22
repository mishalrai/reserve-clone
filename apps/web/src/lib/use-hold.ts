'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { ApiError, api, errorCode, errorMessage, newIdempotencyKey } from './api';
import { tripErrorMessage } from './search';
import type { Booking, ServiceType } from './types';

export interface HoldRequest {
  service: ServiceType;
  vehicleId: string;
  pickupLocationId: string;
  destinationLocationId?: string;
  pickupAt: string;
  returnAt?: string;
  tourPackageId?: string;
  hourlyPlanId?: string;
  hotDealId?: string;
}

const BACK_PREFIX = 'sawari:back:';

/** Where "search again" on the checkout page should lead for a booking started in this tab. */
export function rememberedSearch(bookingId: string): string | null {
  try {
    const v = sessionStorage.getItem(BACK_PREFIX + bookingId);
    return v && v.startsWith('/') && !v.startsWith('//') ? v : null;
  } catch {
    return null;
  }
}

/**
 * Reserves a vehicle and moves on to checkout. Signed-out customers are asked to sign in
 * first and the reservation then continues by itself.
 *
 * One Idempotency-Key is made per chosen vehicle and trip and reused if that same choice is
 * retried, so a double click or a retry after a dropped connection cannot create two holds.
 */
export function useHold(onRefused?: (code: string | null) => void) {
  const { requireAuth } = useAuth();
  const router = useRouter();
  const keys = useRef(new Map<string, string>());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(
    (request: HoldRequest, busyKey: string = request.vehicleId) => {
      const signature = JSON.stringify(request);
      requireAuth(() => {
        void (async () => {
          let key = keys.current.get(signature);
          if (!key) {
            key = newIdempotencyKey();
            keys.current.set(signature, key);
          }
          setBusyId(busyKey);
          setError(null);
          try {
            const booking = await api<Booking>('/bookings/holds', { method: 'POST', body: request, idempotencyKey: key });
            try {
              sessionStorage.setItem(BACK_PREFIX + booking.id, window.location.pathname + window.location.search);
            } catch {
              // Private browsing: the checkout page falls back to rebuilding the search.
            }
            router.push(`/checkout/${booking.id}`);
          } catch (e) {
            // A definite refusal used nothing up; the next attempt is a new action with a new key.
            // After a network failure or server error the outcome is unknown, so the key is kept.
            if (e instanceof ApiError && e.status >= 400 && e.status < 500) keys.current.delete(signature);
            const code = errorCode(e);
            const notFound = e instanceof ApiError && e.status === 404;
            setError(notFound ? 'This vehicle is no longer available for that time. Please pick another one.' : tripErrorMessage(code, errorMessage(e)));
            setBusyId(null);
            onRefused?.(notFound ? 'UNAVAILABLE' : code);
          }
        })();
      });
    },
    [requireAuth, router, onRefused],
  );

  return { start, busyId, error, clearError: () => setError(null) };
}
