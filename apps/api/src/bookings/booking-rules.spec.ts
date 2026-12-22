import { BookingStatus } from '@prisma/client';
import { customerRefund } from './cancellation';
import { canTransition, isFinal, TRANSITIONS } from './state';

describe('booking state machine', () => {
  const all = Object.keys(TRANSITIONS) as BookingStatus[];

  it('allows the normal paths', () => {
    expect(canTransition('HELD', 'PENDING_PAYMENT')).toBe(true);
    expect(canTransition('PENDING_PAYMENT', 'CONFIRMED')).toBe(true);
    expect(canTransition('HELD', 'PENDING_CONFIRMATION')).toBe(true);
    expect(canTransition('PENDING_CONFIRMATION', 'CONFIRMED')).toBe(true);
    expect(canTransition('CONFIRMED', 'IN_PROGRESS')).toBe(true);
    expect(canTransition('IN_PROGRESS', 'COMPLETED')).toBe(true);
  });

  it('final states lead nowhere', () => {
    for (const s of ['COMPLETED', 'CANCELLED', 'EXPIRED', 'REJECTED', 'NO_SHOW'] as BookingStatus[]) {
      expect(isFinal(s)).toBe(true);
      for (const to of all) expect(canTransition(s, to)).toBe(false);
    }
  });

  it('refuses skipping payment, reviving, and cancelling a trip under way', () => {
    expect(canTransition('HELD', 'IN_PROGRESS')).toBe(false);
    expect(canTransition('HELD', 'COMPLETED')).toBe(false);
    expect(canTransition('PENDING_PAYMENT', 'IN_PROGRESS')).toBe(false);
    expect(canTransition('EXPIRED', 'CONFIRMED')).toBe(false);
    expect(canTransition('CANCELLED', 'CONFIRMED')).toBe(false);
    expect(canTransition('IN_PROGRESS', 'CANCELLED')).toBe(false);
    expect(canTransition('CONFIRMED', 'COMPLETED')).toBe(false);
  });

  it('no state transitions to itself', () => {
    for (const s of all) expect(canTransition(s, s)).toBe(false);
  });
});

describe('customer refund policy', () => {
  const rules = {
    fullPaymentRefundTiers: [
      { minHoursBefore: 48, refundPercent: 90 },
      { minHoursBefore: 12, refundPercent: 50 },
    ],
    advanceRefundMinHours: 48,
    refundTransactionFeePaisa: 2_000,
  };
  const now = new Date('2027-01-10T00:00:00Z');
  const inHours = (h: number) => new Date(now.getTime() + h * 3_600_000);
  const full = (h: number, paid = 1_000_000, refunded = 0) =>
    customerRefund({ paidPaisa: paid, alreadyRefundedPaisa: refunded, plan: 'FULL', pickupAt: inHours(h), now, rules });
  const adv = (h: number, paid = 200_000) =>
    customerRefund({ paidPaisa: paid, alreadyRefundedPaisa: 0, plan: 'ADVANCE', pickupAt: inHours(h), now, rules });

  it.each([
    [72, 900_000],
    [48, 900_000],
    [47.99, 500_000],
    [24, 500_000],
    [12, 500_000],
    [11.99, 0],
    [1, 0],
    [0, 0],
    [-5, 0],
  ])('full payment cancelled %s hours ahead refunds %i', (hours, expected) => {
    expect(full(hours).refundPaisa).toBe(expected);
  });

  it.each([
    [72, 198_000],
    [48, 198_000],
    [47.99, 0],
    [2, 0],
  ])('advance cancelled %s hours ahead refunds %i', (hours, expected) => {
    expect(adv(hours).refundPaisa).toBe(expected);
  });

  it('refunds nothing when nothing was paid', () => {
    expect(full(100, 0).refundPaisa).toBe(0);
  });

  it('never refunds more than what is still refundable', () => {
    expect(full(100, 1_000_000, 600_000).refundPaisa).toBe(360_000);
    expect(full(100, 1_000_000, 1_000_000).refundPaisa).toBe(0);
  });

  it('a fee larger than the advance cannot make the refund negative', () => {
    expect(adv(72, 1_000).refundPaisa).toBe(0);
  });

  it('tier order in configuration does not matter', () => {
    const shuffled = { ...rules, fullPaymentRefundTiers: [...rules.fullPaymentRefundTiers].reverse() };
    expect(customerRefund({ paidPaisa: 1_000_000, alreadyRefundedPaisa: 0, plan: 'FULL', pickupAt: inHours(72), now, rules: shuffled }).refundPaisa).toBe(900_000);
  });
});
