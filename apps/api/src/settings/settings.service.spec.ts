import { PrismaService } from '../prisma/prisma.service';
import { publicSettings, SETTINGS_TTL_MS, settingsSchema, SettingsService } from './settings.service';

type Row = { key: string; value: unknown };

/** A stand-in for the Setting table whose reads can be held open, to stage races. */
function fakeDb(rows: Row[]) {
  const pending: (() => void)[] = [];
  let reads = 0;
  let gated = false;
  const db = {
    setting: {
      findMany: async () => {
        reads++;
        const snapshot = rows.map((r) => ({ ...r }));
        if (gated) await new Promise<void>((resolve) => pending.push(resolve));
        return snapshot;
      },
    },
  };
  return {
    prisma: db as unknown as PrismaService,
    rows,
    reads: () => reads,
    gate: () => (gated = true),
    release: () => {
      gated = false;
      pending.splice(0).forEach((resolve) => resolve());
    },
  };
}

describe('SettingsService cache', () => {
  afterEach(() => jest.restoreAllMocks());

  it('serves from memory within the lifetime and reads again after it', async () => {
    const db = fakeDb([{ key: 'holdMinutes', value: 8 }]);
    const settings = new SettingsService(db.prisma);
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    expect((await settings.get()).holdMinutes).toBe(8);
    db.rows[0].value = 12;
    clock.mockReturnValue(start + SETTINGS_TTL_MS - 1);
    expect((await settings.get()).holdMinutes).toBe(8);
    expect(db.reads()).toBe(1);
    clock.mockReturnValue(start + SETTINGS_TTL_MS);
    expect((await settings.get()).holdMinutes).toBe(12);
    expect(db.reads()).toBe(2);
  });

  it('invalidate() forces the next read to go to the database', async () => {
    const db = fakeDb([]);
    const settings = new SettingsService(db.prisma);
    expect((await settings.get()).holdMinutes).toBe(6);
    db.rows.push({ key: 'holdMinutes', value: 10 });
    settings.invalidate();
    expect((await settings.get()).holdMinutes).toBe(10);
  });

  it('a read that started before an invalidation is not cached after it', async () => {
    const db = fakeDb([{ key: 'holdMinutes', value: 8 }]);
    const settings = new SettingsService(db.prisma);
    db.gate();
    const slow = settings.get(); // has taken its snapshot (8) but not returned yet
    await Promise.resolve();
    db.rows[0].value = 12; // a change commits…
    settings.invalidate(); // …and the cache is dropped
    db.release();
    expect((await slow).holdMinutes).toBe(8);
    // The stale snapshot must not have been stored.
    expect((await settings.get()).holdMinutes).toBe(12);
  });
});

describe('publicSettings', () => {
  it('exposes exactly the customer-facing keys', () => {
    const all = settingsSchema.parse({});
    expect(Object.keys(publicSettings(all)).sort()).toEqual(
      ['advancePercent', 'advanceRefundMinHours', 'fullPaymentRefundTiers', 'holdMinutes', 'maxAdvanceDays', 'minLeadMinutes', 'supportEmail', 'supportPhone'],
    );
  });
});
