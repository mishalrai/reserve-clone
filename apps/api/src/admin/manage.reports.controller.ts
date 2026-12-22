import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import type { Response } from 'express';
import { Permissions } from '../common/decorators';
import { ManageReportsService } from './manage.reports.service';
import { DayRangeQuery, sendCsv, toPeriod } from './manage.util';

class LimitedRangeQuery extends DayRangeQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) limit?: number;
}

/**
 * Every report needs `from` and `to` (Kathmandu calendar days, both included, at most 366 days)
 * and answers JSON, or a CSV download with `?format=csv`.
 */
@ApiTags('admin: reports')
@ApiBearerAuth()
@Controller('admin/reports')
export class ManageReportsController {
  constructor(private readonly reports: ManageReportsService) {}

  @Get('bookings')
  @Permissions('reports.view')
  async bookings(@Query() q: DayRangeQuery, @Res({ passthrough: true }) res: Response) {
    const period = toPeriod(q);
    const rows = await this.reports.bookingsByDay(period);
    if (q.format === 'csv') {
      return sendCsv(res, `bookings_${q.from}_${q.to}`, ['day', 'status', 'bookings', 'total_paisa'], rows.map((r) => [r.day, r.status, r.count, r.totalPaisa]));
    }
    return { from: q.from, to: q.to, rows };
  }

  @Get('revenue')
  @Permissions('reports.view')
  async revenue(@Query() q: DayRangeQuery, @Res({ passthrough: true }) res: Response) {
    const period = toPeriod(q);
    const report = await this.reports.revenue(period);
    if (q.format === 'csv') {
      return sendCsv(
        res,
        `revenue_${q.from}_${q.to}`,
        ['day', 'method', 'payments', 'credited_paisa', 'refunds', 'refunded_paisa', 'net_paisa'],
        report.rows.map((r) => [r.day, r.method, r.payments, r.creditedPaisa, r.refunds, r.refundedPaisa, r.netPaisa]),
      );
    }
    return { from: q.from, to: q.to, ...report };
  }

  @Get('top-routes')
  @Permissions('reports.view')
  async topRoutes(@Query() q: LimitedRangeQuery, @Res({ passthrough: true }) res: Response) {
    const period = toPeriod(q);
    const rows = await this.reports.topRoutes(period, q.limit ?? 20);
    if (q.format === 'csv') {
      return sendCsv(res, `top-routes_${q.from}_${q.to}`, ['from', 'to', 'bookings', 'total_paisa'], rows.map((r) => [r.from, r.to, r.bookings, r.totalPaisa]));
    }
    return { from: q.from, to: q.to, rows };
  }

  @Get('vehicle-utilisation')
  @Permissions('reports.view')
  async utilisation(@Query() q: LimitedRangeQuery, @Res({ passthrough: true }) res: Response) {
    const period = toPeriod(q);
    const report = await this.reports.vehicleUtilisation(period, q.limit ?? 100);
    if (q.format === 'csv') {
      return sendCsv(
        res,
        `vehicle-utilisation_${q.from}_${q.to}`,
        ['vehicle', 'plate_number', 'booked_hours', 'blocked_hours', 'period_hours', 'utilisation'],
        report.items.map((r) => [r.name, r.plateNumber, r.bookedHours, r.blockedHours, report.periodHours, r.utilisation]),
      );
    }
    return { from: q.from, to: q.to, ...report };
  }
}
