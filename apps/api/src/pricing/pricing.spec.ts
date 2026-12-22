import { amountDueNow, priceBooking, promoDiscount, transportCost } from './pricing';

const fare = { oneWayPaisa: 1_200_000, roundTripPaisa: 2_000_000, extraDayPaisa: 400_000 };
const rules = { lumpSumMaxDays: 4, roundTripIncludedDays: 2 };
const at = (iso: string) => new Date(iso);

describe('transportCost', () => {
  it('one-way uses the route fare', () => {
    expect(transportCost({ service: 'ONE_WAY', fare }).paisa).toBe(1_200_000);
  });

  it('round trip within the included days is the round-trip fare', () => {
    const r = transportCost({ service: 'ROUND_TRIP', fare, dailyWithDriverPaisa: 900_000, rules, pickupAt: at('2027-01-10T03:15:00Z'), returnAt: at('2027-01-11T12:00:00Z') });
    expect(r).toMatchObject({ paisa: 2_000_000, days: 2 });
  });

  it('round trip adds extra days up to the lump-sum limit', () => {
    const r = transportCost({ service: 'ROUND_TRIP', fare, dailyWithDriverPaisa: 900_000, rules, pickupAt: at('2027-01-10T03:15:00Z'), returnAt: at('2027-01-14T03:15:00Z') });
    expect(r).toMatchObject({ paisa: 2_000_000 + 2 * 400_000, days: 4 });
  });

  it('round trip beyond the lump-sum limit is charged per day', () => {
    const r = transportCost({ service: 'ROUND_TRIP', fare, dailyWithDriverPaisa: 900_000, rules, pickupAt: at('2027-01-10T03:15:00Z'), returnAt: at('2027-01-15T03:15:00Z') });
    expect(r).toMatchObject({ paisa: 5 * 900_000, days: 5 });
  });

  it('self-drive charges whole days, rounding a started day up, minimum one', () => {
    const base = { service: 'SELF_DRIVE' as const, dailyPaisa: 1_350_000, pickupAt: at('2027-01-10T03:15:00Z') };
    expect(transportCost({ ...base, returnAt: at('2027-01-12T03:15:00Z') }).paisa).toBe(2_700_000);
    expect(transportCost({ ...base, returnAt: at('2027-01-12T03:45:00Z') }).paisa).toBe(4_050_000);
    expect(transportCost({ ...base, returnAt: at('2027-01-10T06:15:00Z') }).paisa).toBe(1_350_000);
  });

  it('package, hourly and hot deal use their fixed prices', () => {
    expect(transportCost({ service: 'TOUR_PACKAGE', packagePaisa: 1_650_000 }).paisa).toBe(1_650_000);
    expect(transportCost({ service: 'HOURLY', planPaisa: 500_000 }).paisa).toBe(500_000);
    expect(transportCost({ service: 'HOT_DEAL', dealPaisa: 700_000 }).paisa).toBe(700_000);
  });
});

describe('promoDiscount', () => {
  it('percent with and without a cap', () => {
    expect(promoDiscount(1_000_000, { type: 'PERCENT', value: 10 })).toBe(100_000);
    expect(promoDiscount(1_000_000, { type: 'PERCENT', value: 10, maxDiscountPaisa: 50_000 })).toBe(50_000);
  });
  it('fixed amounts never exceed the amount being discounted', () => {
    expect(promoDiscount(1_000_000, { type: 'FIXED', value: 150_000 })).toBe(150_000);
    expect(promoDiscount(100_000, { type: 'FIXED', value: 150_000 })).toBe(100_000);
  });
  it('rounds down to whole paisa', () => {
    expect(promoDiscount(999, { type: 'PERCENT', value: 15 })).toBe(149);
  });
});

describe('priceBooking', () => {
  it('applies the vehicle discount to transport only, then charges, then promo', () => {
    const p = priceBooking({ transport: { service: 'ONE_WAY', fare }, pickupDropPaisa: 50_000, discountBps: 2500, promo: { type: 'PERCENT', value: 10 } });
    expect(p).toMatchObject({ transportPaisa: 1_200_000, discountPaisa: 300_000, pickupDropPaisa: 50_000, promoDiscountPaisa: 95_000, totalPaisa: 855_000 });
  });

  it('the parts always add up to the total', () => {
    for (const bps of [0, 1, 999, 2500, 9000]) {
      for (const promo of [null, { type: 'PERCENT' as const, value: 33 }, { type: 'FIXED' as const, value: 77_777 }]) {
        const p = priceBooking({ transport: { service: 'HOURLY', planPaisa: 512_345 }, pickupDropPaisa: 12_345, discountBps: bps, promo });
        expect(p.transportPaisa + p.pickupDropPaisa - p.discountPaisa - p.promoDiscountPaisa).toBe(p.totalPaisa);
        expect(p.totalPaisa).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(p.totalPaisa)).toBe(true);
      }
    }
  });

  it('hot deals ignore the vehicle discount', () => {
    expect(priceBooking({ transport: { service: 'HOT_DEAL', dealPaisa: 700_000 }, pickupDropPaisa: 0, discountBps: 2500 }).totalPaisa).toBe(700_000);
  });

  it('refuses nonsense inputs', () => {
    expect(() => priceBooking({ transport: { service: 'HOURLY', planPaisa: -1 }, pickupDropPaisa: 0, discountBps: 0 })).toThrow();
    expect(() => priceBooking({ transport: { service: 'HOURLY', planPaisa: 100 }, pickupDropPaisa: 0, discountBps: 9500 })).toThrow();
    expect(() => priceBooking({ transport: { service: 'HOURLY', planPaisa: 100.5 }, pickupDropPaisa: 0, discountBps: 0 })).toThrow();
  });
});

describe('amountDueNow', () => {
  it('cash pays nothing online', () => expect(amountDueNow(1_000_000, 'CASH', 'FULL', 20)).toBe(0));
  it('full pays everything', () => expect(amountDueNow(1_000_000, 'CONNECT_IPS', 'FULL', 20)).toBe(1_000_000));
  it('advance pays the configured share, rounded up', () => {
    expect(amountDueNow(1_000_000, 'CONNECT_IPS', 'ADVANCE', 20)).toBe(200_000);
    expect(amountDueNow(999, 'CONNECT_IPS', 'ADVANCE', 20)).toBe(200);
  });
});
