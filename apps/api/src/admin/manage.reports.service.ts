import { Injectable } from '@nestjs/common';
import { HOUR, KTM_OFFSET_MIN } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { Period, sqlTs } from './manage.util';

/**
 * Reports bucket by Kathmandu calendar day. Columns hold UTC in `timestamp` (no zone), so a day
 * is found by adding the fixed Nepal offset; nothing here depends on the database session's
 * time zone, and range bounds are passed as UTC text cast to `timestamp`.
 */

export interface BookingDayRow {
  day: string;
  status: string;
  count: number;
  totalPaisa: number;
}

export interface RevenueRow {
  day: string;
  method: string;
  payments: number;
  /** Successful payments, less any part that was never credited to a booking (duplicates, late payments). */
  creditedPaisa: number;
  refunds: number;
  /** Settled refunds of money that had been credited. */
  refundedPaisa: number;
  netPaisa: number;
}

export interface RevenueTotals {
  creditedPaisa: number;
  refundedPaisa: number;
  netPaisa: number;
}

export interface TopRouteRow {
  fromCityId: string;
  from: string;
  toCityId: string;
  to: string;
  bookings: number;
  totalPaisa: number;
}

export interface UtilisationRow {
  vehicleId: string;
  name: string;
  plateNumber: string;
  bookedHours: number;
  blockedHours: number;
  /** Booked hours as a share of the period, 0 to 1. */
  utilisation: number;
}

const round = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;

function sumBy<T extends RevenueTotals, K extends string>(rows: T[], key: (r: T) => K): (RevenueTotals & { key: K })[] {
  const out = new Map<K, RevenueTotals & { key: K }>();
  for (const r of rows) {
    const k = key(r);
    const acc = out.get(k) ?? { key: k, creditedPaisa: 0, refundedPaisa: 0, netPaisa: 0 };
    acc.creditedPaisa += r.creditedPaisa;
    acc.refundedPaisa += r.refundedPaisa;
    acc.netPaisa += r.netPaisa;
    out.set(k, acc);
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
}

@Injectable()
export class ManageReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Bookings by the day they were made and their present status. */
  async bookingsByDay(p: Period): Promise<BookingDayRow[]> {
    const rows = await this.prisma.$queryRaw<{ day: string; status: string; count: number; totalPaisa: bigint }[]>`
      SELECT to_char(b."createdAt" + make_interval(mins => ${KTM_OFFSET_MIN}::int), 'YYYY-MM-DD') AS "day",
             b."status"::text AS "status",
             count(*)::int AS "count",
             coalesce(sum(b."totalPaisa"), 0)::bigint AS "totalPaisa"
      FROM "Booking" b
      WHERE b."createdAt" >= ${sqlTs(p.start)}::timestamp AND b."createdAt" < ${sqlTs(p.end)}::timestamp
      GROUP BY 1, 2
      ORDER BY 1, 2`;
    return rows.map((r) => ({ day: r.day, status: r.status, count: r.count, totalPaisa: Number(r.totalPaisa) }));
  }

  /** Money in and out for each day and payment method. */
  async revenueRows(p: Period): Promise<RevenueRow[]> {
    const start = sqlTs(p.start);
    const end = sqlTs(p.end);
    const [paid, refunded] = await Promise.all([
      this.prisma.$queryRaw<{ day: string; method: string; payments: number; paisa: bigint }[]>`
        SELECT to_char(coalesce(p."verifiedAt", p."createdAt") + make_interval(mins => ${KTM_OFFSET_MIN}::int), 'YYYY-MM-DD') AS "day",
               p."method"::text AS "method",
               count(*)::int AS "payments",
               coalesce(sum(p."amountPaisa" - coalesce(s."surplusPaisa", 0)), 0)::bigint AS "paisa"
        FROM "Payment" p
        LEFT JOIN (
          SELECT r."paymentId", sum(r."amountPaisa") AS "surplusPaisa"
          FROM "Refund" r
          WHERE r."surplus" = true AND r."paymentId" IS NOT NULL
          GROUP BY r."paymentId"
        ) s ON s."paymentId" = p."id"
        WHERE p."status" = 'SUCCEEDED'
          AND coalesce(p."verifiedAt", p."createdAt") >= ${start}::timestamp
          AND coalesce(p."verifiedAt", p."createdAt") < ${end}::timestamp
        GROUP BY 1, 2`,
      this.prisma.$queryRaw<{ day: string; method: string; refunds: number; paisa: bigint }[]>`
        SELECT to_char(r."settledAt" + make_interval(mins => ${KTM_OFFSET_MIN}::int), 'YYYY-MM-DD') AS "day",
               coalesce(p."method"::text, b."paymentMethod"::text, 'UNKNOWN') AS "method",
               count(*)::int AS "refunds",
               coalesce(sum(r."amountPaisa"), 0)::bigint AS "paisa"
        FROM "Refund" r
        JOIN "Booking" b ON b."id" = r."bookingId"
        LEFT JOIN "Payment" p ON p."id" = r."paymentId"
        WHERE r."status" = 'SETTLED' AND r."surplus" = false
          AND r."settledAt" >= ${start}::timestamp AND r."settledAt" < ${end}::timestamp
        GROUP BY 1, 2`,
    ]);
    const cells = new Map<string, RevenueRow>();
    const cell = (day: string, method: string): RevenueRow => {
      const k = `${day}|${method}`;
      let row = cells.get(k);
      if (!row) cells.set(k, (row = { day, method, payments: 0, creditedPaisa: 0, refunds: 0, refundedPaisa: 0, netPaisa: 0 }));
      return row;
    };
    for (const r of paid) {
      const c = cell(r.day, r.method);
      c.payments = r.payments;
      c.creditedPaisa = Number(r.paisa);
    }
    for (const r of refunded) {
      const c = cell(r.day, r.method);
      c.refunds = r.refunds;
      c.refundedPaisa = Number(r.paisa);
    }
    const rows = [...cells.values()];
    for (const r of rows) r.netPaisa = r.creditedPaisa - r.refundedPaisa;
    return rows.sort((a, b) => a.day.localeCompare(b.day) || a.method.localeCompare(b.method));
  }

  async revenue(p: Period) {
    const rows = await this.revenueRows(p);
    const total = rows.reduce<RevenueTotals>(
      (t, r) => ({ creditedPaisa: t.creditedPaisa + r.creditedPaisa, refundedPaisa: t.refundedPaisa + r.refundedPaisa, netPaisa: t.netPaisa + r.netPaisa }),
      { creditedPaisa: 0, refundedPaisa: 0, netPaisa: 0 },
    );
    return {
      rows,
      byDay: sumBy(rows, (r) => r.day).map(({ key, ...t }) => ({ day: key, ...t })),
      byMethod: sumBy(rows, (r) => r.method).map(({ key, ...t }) => ({ method: key, ...t })),
      total,
    };
  }

  async revenueTotal(start: Date, end: Date): Promise<RevenueTotals> {
    return (await this.revenue({ from: '', to: '', start, end })).total;
  }

  /** Most-booked city pairs. Airports, hotels and landmarks count towards their city. Abandoned and cancelled bookings are left out. */
  async topRoutes(p: Period, limit: number): Promise<TopRouteRow[]> {
    const rows = await this.prisma.$queryRaw<{ fromCityId: string; from: string; toCityId: string; to: string; bookings: number; totalPaisa: bigint }[]>`
      SELECT fc."id" AS "fromCityId", fc."name" AS "from", tc."id" AS "toCityId", tc."name" AS "to",
             count(*)::int AS "bookings",
             coalesce(sum(b."totalPaisa"), 0)::bigint AS "totalPaisa"
      FROM "Booking" b
      JOIN "Location" pl ON pl."id" = b."pickupLocationId"
      JOIN "Location" dl ON dl."id" = b."destinationLocationId"
      JOIN "Location" fc ON fc."id" = coalesce(pl."cityId", pl."id")
      JOIN "Location" tc ON tc."id" = coalesce(dl."cityId", dl."id")
      WHERE b."createdAt" >= ${sqlTs(p.start)}::timestamp AND b."createdAt" < ${sqlTs(p.end)}::timestamp
        AND b."status" IN ('PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW')
      GROUP BY fc."id", fc."name", tc."id", tc."name"
      ORDER BY "bookings" DESC, "totalPaisa" DESC, fc."name", tc."name"
      LIMIT ${limit}::int`;
    return rows.map((r) => ({ ...r, totalPaisa: Number(r.totalPaisa) }));
  }

  /** Hours each vehicle was out on bookings, as a share of the period. Manual blocks are shown beside it. */
  async vehicleUtilisation(p: Period, limit: number): Promise<{ periodHours: number; items: UtilisationRow[] }> {
    const start = sqlTs(p.start);
    const end = sqlTs(p.end);
    const periodHours = (p.end.getTime() - p.start.getTime()) / HOUR;
    const rows = await this.prisma.$queryRaw<{ vehicleId: string; name: string; plateNumber: string; bookedSeconds: number; blockedSeconds: number }[]>`
      SELECT v."id" AS "vehicleId", v."name", v."plateNumber",
             coalesce(sum(CASE WHEN a."kind" = 'BOOKING' THEN extract(epoch FROM (least(a."endsAt", ${end}::timestamp) - greatest(a."startsAt", ${start}::timestamp))) END), 0)::float8 AS "bookedSeconds",
             coalesce(sum(CASE WHEN a."kind" = 'BLOCK' THEN extract(epoch FROM (least(a."endsAt", ${end}::timestamp) - greatest(a."startsAt", ${start}::timestamp))) END), 0)::float8 AS "blockedSeconds"
      FROM "Vehicle" v
      LEFT JOIN "VehicleAllocation" a
        ON a."vehicleId" = v."id" AND a."active" = true
       AND a."startsAt" < ${end}::timestamp AND a."endsAt" > ${start}::timestamp
       AND (a."kind" = 'BLOCK' OR EXISTS (
             SELECT 1 FROM "Booking" b
             WHERE b."id" = a."bookingId" AND b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW')))
      WHERE v."status" IN ('ACTIVE', 'INACTIVE')
      GROUP BY v."id", v."name", v."plateNumber"
      ORDER BY "bookedSeconds" DESC, v."name", v."id"
      LIMIT ${limit}::int`;
    return {
      periodHours: round(periodHours, 2),
      items: rows.map((r) => ({
        vehicleId: r.vehicleId,
        name: r.name,
        plateNumber: r.plateNumber,
        bookedHours: round(r.bookedSeconds / 3600, 2),
        blockedHours: round(r.blockedSeconds / 3600, 2),
        utilisation: round(Math.min(1, r.bookedSeconds / 3600 / periodHours), 4),
      })),
    };
  }
}
