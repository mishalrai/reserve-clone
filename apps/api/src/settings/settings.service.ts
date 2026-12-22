import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';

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

@Injectable()
export class SettingsService {
  private cache: { at: number; value: Settings } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<Settings> {
    if (this.cache && Date.now() - this.cache.at < 10_000) return this.cache.value;
    const rows = await this.prisma.setting.findMany();
    const raw = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const value = settingsSchema.parse(raw);
    this.cache = { at: Date.now(), value };
    return value;
  }

  /** Validates the whole resulting configuration before writing anything. */
  async update(patch: Record<string, unknown>): Promise<Settings> {
    const current = await this.get();
    const unknown = Object.keys(patch).filter((k) => !(k in settingsSchema.shape));
    if (unknown.length) throw new Error(`Unknown settings: ${unknown.join(', ')}`);
    const next = settingsSchema.parse({ ...current, ...patch });
    await this.prisma.$transaction(
      Object.keys(patch).map((key) =>
        this.prisma.setting.upsert({
          where: { key },
          create: { key, value: (next as any)[key] },
          update: { value: (next as any)[key] },
        }),
      ),
    );
    this.cache = null;
    return next;
  }

  invalidate(): void {
    this.cache = null;
  }
}
