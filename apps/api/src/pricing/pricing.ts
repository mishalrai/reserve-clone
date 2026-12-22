import { PromoType, ServiceType } from '@prisma/client';
import { rentalDays } from '../common/time';

export interface PriceBreakdown {
  /** Fare before any discount. */
  transportPaisa: number;
  pickupDropPaisa: number;
  /** Standing discount on the vehicle. */
  discountPaisa: number;
  promoDiscountPaisa: number;
  totalPaisa: number;
  /** How the transport figure was reached, for display and for the booking-time snapshot. */
  basis: string;
  days?: number;
}

export interface FareInput {
  oneWayPaisa: number;
  roundTripPaisa: number;
  extraDayPaisa: number;
}

export interface PricingRules {
  lumpSumMaxDays: number;
  roundTripIncludedDays: number;
}

export type TransportInput =
  | { service: 'ONE_WAY'; fare: FareInput }
  | { service: 'ROUND_TRIP'; fare: FareInput; dailyWithDriverPaisa: number; pickupAt: Date; returnAt: Date; rules: PricingRules }
  | { service: 'SELF_DRIVE'; dailyPaisa: number; pickupAt: Date; returnAt: Date }
  | { service: 'TOUR_PACKAGE'; packagePaisa: number }
  | { service: 'HOURLY'; planPaisa: number }
  | { service: 'HOT_DEAL'; dealPaisa: number };

const assertMoney = (n: number, what: string): void => {
  if (!Number.isInteger(n) || n < 0) throw new Error(`${what} must be a non-negative whole number of paisa`);
};

/** The fare for the journey itself, before charges and discounts. */
export function transportCost(input: TransportInput): { paisa: number; basis: string; days?: number } {
  switch (input.service) {
    case 'ONE_WAY':
      return { paisa: input.fare.oneWayPaisa, basis: 'One-way route fare' };
    case 'ROUND_TRIP': {
      const days = rentalDays(input.pickupAt, input.returnAt);
      if (days <= input.rules.lumpSumMaxDays) {
        const extraDays = Math.max(0, days - input.rules.roundTripIncludedDays);
        return {
          paisa: input.fare.roundTripPaisa + extraDays * input.fare.extraDayPaisa,
          basis: extraDays ? `Round-trip fare plus ${extraDays} extra day(s)` : 'Round-trip fare',
          days,
        };
      }
      // Long hires are charged by the day rather than by the route.
      return { paisa: days * input.dailyWithDriverPaisa, basis: `${days} days at the daily rate`, days };
    }
    case 'SELF_DRIVE': {
      const days = rentalDays(input.pickupAt, input.returnAt);
      return { paisa: days * input.dailyPaisa, basis: `${days} day(s) self-drive`, days };
    }
    case 'TOUR_PACKAGE':
      return { paisa: input.packagePaisa, basis: 'Package price' };
    case 'HOURLY':
      return { paisa: input.planPaisa, basis: 'Hourly plan price' };
    case 'HOT_DEAL':
      return { paisa: input.dealPaisa, basis: 'Hot deal fixed price' };
  }
}

export interface PromoInput {
  type: PromoType;
  /** Whole percent for PERCENT, paisa for FIXED. */
  value: number;
  maxDiscountPaisa?: number | null;
}

/** Promo discount on an amount; never more than the amount itself. */
export function promoDiscount(amountPaisa: number, promo: PromoInput): number {
  const raw = promo.type === 'PERCENT' ? Math.floor((amountPaisa * promo.value) / 100) : promo.value;
  const capped = promo.maxDiscountPaisa != null ? Math.min(raw, promo.maxDiscountPaisa) : raw;
  return Math.max(0, Math.min(capped, amountPaisa));
}

export function priceBooking(args: {
  transport: TransportInput;
  pickupDropPaisa: number;
  /** Vehicle's standing discount in basis points (100 = 1%). Ignored for hot deals, which are already a fixed price. */
  discountBps: number;
  promo?: PromoInput | null;
}): PriceBreakdown {
  const t = transportCost(args.transport);
  assertMoney(t.paisa, 'transport');
  assertMoney(args.pickupDropPaisa, 'pickup/drop-off charge');
  if (!Number.isInteger(args.discountBps) || args.discountBps < 0 || args.discountBps > 9000) {
    throw new Error('discount must be between 0 and 9000 basis points');
  }
  const discountPaisa = args.transport.service === 'HOT_DEAL' ? 0 : Math.floor((t.paisa * args.discountBps) / 10_000);
  const beforePromo = t.paisa - discountPaisa + args.pickupDropPaisa;
  const promoDiscountPaisa = args.promo ? promoDiscount(beforePromo, args.promo) : 0;
  return {
    transportPaisa: t.paisa,
    pickupDropPaisa: args.pickupDropPaisa,
    discountPaisa,
    promoDiscountPaisa,
    totalPaisa: beforePromo - promoDiscountPaisa,
    basis: t.basis,
    days: t.days,
  };
}

/** What has to be paid online now. Cash bookings pay nothing online. */
export function amountDueNow(totalPaisa: number, method: 'CASH' | 'CONNECT_IPS' | 'CARD', plan: 'FULL' | 'ADVANCE', advancePercent: number): number {
  if (method === 'CASH') return 0;
  if (plan === 'FULL') return totalPaisa;
  return Math.min(totalPaisa, Math.ceil((totalPaisa * advancePercent) / 100));
}

export const DRIVEN_SERVICES: ServiceType[] = ['ONE_WAY', 'ROUND_TRIP', 'TOUR_PACKAGE', 'HOURLY', 'HOT_DEAL'];
