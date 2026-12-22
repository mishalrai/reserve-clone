import { PaymentPlan } from '@prisma/client';
import { HOUR } from '../common/time';

export interface RefundRules {
  fullPaymentRefundTiers: { minHoursBefore: number; refundPercent: number }[];
  advanceRefundMinHours: number;
  refundTransactionFeePaisa: number;
}

export interface RefundQuote {
  refundPaisa: number;
  refundPercent: number;
  hoursBeforePickup: number;
  rule: string;
}

/**
 * Refund owed when the customer cancels, following the published policy:
 * - paid in full: the most generous tier whose notice period is met, else nothing;
 * - advance only: the whole advance less the transaction fee with enough notice, else nothing.
 */
export function customerRefund(args: {
  paidPaisa: number;
  alreadyRefundedPaisa: number;
  plan: PaymentPlan;
  pickupAt: Date;
  now: Date;
  rules: RefundRules;
}): RefundQuote {
  const hours = (args.pickupAt.getTime() - args.now.getTime()) / HOUR;
  const refundable = Math.max(0, args.paidPaisa - args.alreadyRefundedPaisa);
  const none = (rule: string): RefundQuote => ({ refundPaisa: 0, refundPercent: 0, hoursBeforePickup: hours, rule });
  if (refundable === 0) return none('Nothing has been paid');
  if (hours <= 0) return none('Pickup time has passed');

  if (args.plan === 'ADVANCE') {
    if (hours < args.rules.advanceRefundMinHours) {
      return none(`Advance is not refunded within ${args.rules.advanceRefundMinHours} hours of pickup`);
    }
    return {
      refundPaisa: Math.max(0, refundable - args.rules.refundTransactionFeePaisa),
      refundPercent: 100,
      hoursBeforePickup: hours,
      rule: 'Advance refunded in full, less transaction costs',
    };
  }

  const tiers = [...args.rules.fullPaymentRefundTiers].sort((a, b) => b.minHoursBefore - a.minHoursBefore);
  const tier = tiers.find((t) => hours >= t.minHoursBefore);
  if (!tier) return none('Too close to pickup for a refund');
  return {
    refundPaisa: Math.floor((refundable * tier.refundPercent) / 100),
    refundPercent: tier.refundPercent,
    hoursBeforePickup: hours,
    rule: `${tier.refundPercent}% refund with at least ${tier.minHoursBefore} hours' notice`,
  };
}
