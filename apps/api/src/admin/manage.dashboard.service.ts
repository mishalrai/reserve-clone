import { Injectable } from '@nestjs/common';
import { AuthUser } from '../common/decorators';
import { DAY, fromKtm, KTM_OFFSET_MIN, ktmParts, ktmStartOfDay, MINUTE } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { can } from '../rbac/permissions';
import { ManageAuditService } from './manage.audit.service';
import { ManageReportsService } from './manage.reports.service';

@Injectable()
export class ManageDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ManageReportsService,
    private readonly audit: ManageAuditService,
  ) {}

  private async bookingsSince(since: Date) {
    const rows = await this.prisma.booking.groupBy({ by: ['status'], where: { createdAt: { gte: since } }, _count: { _all: true } });
    return { total: rows.reduce((n, r) => n + r._count._all, 0), byStatus: Object.fromEntries(rows.map((r) => [r.status, r._count._all])) };
  }

  /** Days, weeks (starting Sunday) and months are Kathmandu calendar ones. */
  async summary(user: AuthUser, now = new Date()) {
    const today = ktmStartOfDay(now);
    const weekday = new Date(now.getTime() + KTM_OFFSET_MIN * MINUTE).getUTCDay();
    const week = new Date(today.getTime() - weekday * DAY);
    const parts = ktmParts(now);
    const month = fromKtm(parts.year, parts.month, 1);

    const [bookingsToday, bookingsThisWeek, pendingConfirmations, refundsRequested, refundsAwaitingSettlement, userDocuments, vehicleDocuments, activeVehicles, revenueToday, revenueThisMonth] =
      await Promise.all([
        this.bookingsSince(today),
        this.bookingsSince(week),
        this.prisma.booking.count({ where: { status: 'PENDING_CONFIRMATION' } }),
        this.prisma.refund.count({ where: { status: 'REQUESTED' } }),
        this.prisma.refund.count({ where: { status: 'APPROVED' } }),
        this.prisma.userDocument.count({ where: { status: 'PENDING' } }),
        this.prisma.vehicleDocument.count({ where: { status: 'PENDING' } }),
        this.prisma.vehicle.count({ where: { status: 'ACTIVE' } }),
        this.reports.revenueTotal(today, now),
        this.reports.revenueTotal(month, now),
      ]);

    return {
      asOf: now,
      bookings: { today: bookingsToday, thisWeek: bookingsThisWeek },
      pendingConfirmations,
      pendingRefunds: refundsRequested,
      refundsAwaitingSettlement,
      pendingDocumentReviews: userDocuments + vehicleDocuments,
      activeVehicles,
      // Money figures only for roles that may see reports; support staff get the operational counts.
      ...(can(user.role, 'reports.view') ? { revenue: { today: revenueToday, thisMonth: revenueThisMonth } } : {}),
      // The audit trail has its own permission; without it the key is simply absent.
      ...(can(user.role, 'audit.view') ? { recentAudit: await this.audit.latest(10) } : {}),
    };
  }
}
