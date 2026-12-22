import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService, Tx } from '../prisma/prisma.service';

const tier = z.object({ minHoursBefore: z.number().min(0), refundPercent: z.number().int().min(0).max(100) });

/** Every tunable business rule, with its allowed range. Defaults follow the published policy. */
export const settingsSchema = z.object({
  holdMinutes: z.number().int().min(2).max(60).default(6),
  minLeadMinutes: z.number().int().min(0).max(7 * 24 * 60).default(60),
  maxAdvanceDays: z.number().int().min(1).max(730).default(365),
  advancePercent: z.number().int().min(5).max(90).default(20),
  lumpSumMaxDays: z.number().int().min(1).max(30).default(4),
  roundTripIncludedDays: z.number().int().min(1).max(7).default(2),
  cashConfirmationRequired: z.boolean().default(true),
  /** Cash bookings not confirmed by staff within this many hours are released automatically. */
  confirmationDeadlineHours: z.number().min(1).max(168).default(12),
  /** Bookings a customer may have open at once with nothing paid on them. */
  maxUnpaidBookings: z.number().int().min(1).max(50).default(3),
  /** Refund tiers for bookings paid in full, most generous first. */
  fullPaymentRefundTiers: z.array(tier).default([
    { minHoursBefore: 48, refundPercent: 90 },
    { minHoursBefore: 12, refundPercent: 50 },
  ]),
  /** Advance payments are refunded in full (less the transaction fee) this many hours ahead, otherwise not at all. */
  advanceRefundMinHours: z.number().min(0).default(48),
  refundTransactionFeePaisa: z.number().int().min(0).default(0),
  supportPhone: z.string().default('+977-0000000000'),
  supportEmail: z.string().default('support@example.test'),
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

/** The settings the customer website needs. Everything else stays behind `settings.manage`. */
export const publicSettings = (s: Settings) => ({
  holdMinutes: s.holdMinutes,
  minLeadMinutes: s.minLeadMinutes,
  maxAdvanceDays: s.maxAdvanceDays,
  advancePercent: s.advancePercent,
  supportPhone: s.supportPhone,
  supportEmail: s.supportEmail,
  fullPaymentRefundTiers: s.fullPaymentRefundTiers.map((t) => ({ minHoursBefore: t.minHoursBefore, refundPercent: t.refundPercent })),
  advanceRefundMinHours: s.advanceRefundMinHours,
});

export type PublicSettings = ReturnType<typeof publicSettings>;

/**
 * How long one API process may keep serving the settings it last read. This is also the longest
 * another instance can lag behind a change: there is no cross-process invalidation, so the
 * bound is kept short instead. The instance that makes a change drops its copy at once.
 */
export const SETTINGS_TTL_MS = 2_000;

@Injectable()
export class SettingsService {
  private cache: { at: number; value: Settings } | null = null;
  /** Bumped on every invalidation, so a read that began before a change cannot be cached after it. */
  private generation = 0;

  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<Settings> {
    if (this.cache && Date.now() - this.cache.at < SETTINGS_TTL_MS) return this.cache.value;
    const generation = this.generation;
    const at = Date.now();
    const value = await this.read(this.prisma);
    if (generation === this.generation) this.cache = { at, value };
    return value;
  }

  private async read(db: Tx | PrismaService): Promise<Settings> {
    const rows = await db.setting.findMany();
    return settingsSchema.parse(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  }

  /**
   * Validates the whole resulting configuration before writing anything.
   *
   * Pass the caller's transaction to commit the change together with something else (its audit
   * entry). The caller must then call `invalidate()` once that transaction has committed: until
   * then other requests on this instance still read, and may re-cache, the old values.
   */
  async update(patch: Record<string, unknown>, tx?: Tx): Promise<Settings> {
    const unknown = Object.keys(patch).filter((k) => !(k in settingsSchema.shape));
    if (unknown.length) throw new Error(`Unknown settings: ${unknown.join(', ')}`);
    const apply = async (db: Tx): Promise<Settings> => {
      // One change at a time, each validated against the stored values rather than a cached copy.
      await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'settings'}))::text`;
      const next = settingsSchema.parse({ ...(await this.read(db)), ...patch });
      for (const key of Object.keys(patch)) {
        const value = (next as Record<string, unknown>)[key] as Prisma.InputJsonValue;
        await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
      }
      return next;
    };
    const next = tx ? await apply(tx) : await this.prisma.$transaction(apply);
    this.invalidate();
    return next;
  }

  invalidate(): void {
    this.generation++;
    this.cache = null;
  }
}
