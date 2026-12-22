import { BookingStatus } from '@prisma/client';

/** Every permitted move. Anything not listed is refused. */
export const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  HELD: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CANCELLED', 'EXPIRED'],
  PENDING_PAYMENT: ['CONFIRMED', 'CANCELLED', 'EXPIRED'],
  PENDING_CONFIRMATION: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED', 'NO_SHOW'],
  IN_PROGRESS: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  EXPIRED: [],
  REJECTED: [],
  NO_SHOW: [],
};

export const canTransition = (from: BookingStatus, to: BookingStatus): boolean => TRANSITIONS[from].includes(to);

/** Statuses in which the vehicle is still reserved for the booking. */
export const OCCUPYING: BookingStatus[] = ['HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS'];

/** Statuses a customer may cancel from. */
export const CUSTOMER_CANCELLABLE: BookingStatus[] = ['HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'];

export const isFinal = (s: BookingStatus): boolean => TRANSITIONS[s].length === 0;
