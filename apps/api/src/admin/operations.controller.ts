import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BookingStatus, PaymentMethod, PaymentStatus, RefundStatus, ReviewStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDate, IsEnum, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { AuthUser, CurrentUser, Permissions } from '../common/decorators';
import { PageQuery, paged } from '../common/pagination';
import { OperationsService } from './operations.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

class BookingQuery extends PageQuery {
  @IsOptional() @IsEnum(BookingStatus) status?: BookingStatus;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) search?: string;
  @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}
class ReasonDto {
  @Transform(trim) @IsString() @Length(3, 300) reason: string;
}
class StaffCancelDto extends ReasonDto {
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_00) refundPaisa?: number;
}
class DriverDto {
  @IsString() @MaxLength(40) driverId: string;
}
class CashDto {
  @IsInt() @Min(1) @Max(100_000_000_00) amountPaisa: number;
}
class PaymentQuery extends PageQuery {
  @IsOptional() @IsEnum(PaymentStatus) status?: PaymentStatus;
  @IsOptional() @IsEnum(PaymentMethod) method?: PaymentMethod;
  @IsOptional() @Transform(toBool) @IsBoolean() reconciled?: boolean;
  @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}
class RefundQuery extends PageQuery {
  @IsOptional() @IsEnum(RefundStatus) status?: RefundStatus;
}
class DecisionDto {
  @IsBoolean() approve: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(3, 300) note?: string;
}
class DocumentDecisionDto extends DecisionDto {
  /** Expiry date as printed on the document; required to approve a driving licence that has none recorded. */
  @IsOptional() @Type(() => Date) @IsDate() expiresOn?: Date;
}
class SettleDto {
  @Transform(trim) @IsString() @Matches(/^[A-Za-z0-9 /_.-]{3,60}$/, { message: 'Reference looks wrong' }) reference: string;
}
class AssignableDriverQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) search?: string;
}
class DocumentQuery extends PageQuery {
  @IsOptional() @IsEnum(ReviewStatus) status?: ReviewStatus;
}

@ApiTags('admin: operations')
@ApiBearerAuth()
@Controller('admin')
export class OperationsController {
  constructor(private readonly ops: OperationsService) {}

  @Get('bookings')
  @Permissions('bookings.view')
  async bookings(@Query() q: BookingQuery) {
    const { items, total } = await this.ops.list({ ...q, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Get('bookings/:id')
  @Permissions('bookings.view')
  booking(@Param('id') id: string) {
    return this.ops.get(id);
  }

  @Post('bookings/:id/approve')
  @HttpCode(200)
  @Permissions('bookings.manage')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ops.approve(user, id);
  }

  @Post('bookings/:id/reject')
  @HttpCode(200)
  @Permissions('bookings.manage')
  reject(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.ops.reject(user, id, dto.reason);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @Permissions('bookings.manage')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: StaffCancelDto) {
    return this.ops.cancel(user, id, dto.reason, dto.refundPaisa);
  }

  /**
   * The driver picker on a booking. Staff who run bookings need to choose a driver without
   * being able to manage driver records, so this returns only what the picker shows.
   */
  @Get('assignable-drivers')
  @Permissions('bookings.manage')
  async assignableDrivers(@Query() q: AssignableDriverQuery) {
    const { items, total } = await this.ops.assignableDrivers({ search: q.search, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('bookings/:id/driver')
  @HttpCode(200)
  @Permissions('bookings.manage')
  driver(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: DriverDto) {
    return this.ops.assignDriver(user, id, dto.driverId);
  }

  @Post('bookings/:id/start')
  @HttpCode(200)
  @Permissions('bookings.manage')
  start(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ops.start(user, id);
  }

  @Post('bookings/:id/complete')
  @HttpCode(200)
  @Permissions('bookings.manage')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ops.complete(user, id);
  }

  @Post('bookings/:id/no-show')
  @HttpCode(200)
  @Permissions('bookings.manage')
  noShow(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ops.noShow(user, id);
  }

  @Post('bookings/:id/cash')
  @HttpCode(200)
  @Permissions('payments.record')
  cash(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CashDto, @Headers('idempotency-key') key?: string) {
    if (!key || !/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new BadRequestException('Idempotency-Key header is required');
    return this.ops.recordCash(user, id, dto.amountPaisa, key);
  }

  @Get('payments')
  @Permissions('payments.view')
  async payments(@Query() q: PaymentQuery) {
    const { items, total } = await this.ops.payments({ ...q, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('payments/:id/reconcile')
  @HttpCode(200)
  @Permissions('payments.reconcile')
  reconcile(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ops.reconcile(user, id);
  }

  @Get('refunds')
  @Permissions('refunds.view')
  async refunds(@Query() q: RefundQuery) {
    const { items, total } = await this.ops.refunds({ status: q.status, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('refunds/:id/decision')
  @HttpCode(200)
  @Permissions('refunds.decide')
  decide(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: DecisionDto) {
    return this.ops.decideRefund(user, id, dto.approve, dto.note);
  }

  @Post('refunds/:id/settle')
  @HttpCode(200)
  @Permissions('refunds.decide')
  settle(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SettleDto) {
    return this.ops.settleRefund(user, id, dto.reference);
  }

  @Get('documents')
  @Permissions('verification.review')
  async documents(@Query() q: DocumentQuery) {
    const { items, total } = await this.ops.documents({ status: q.status, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('documents/:id/review')
  @HttpCode(200)
  @Permissions('verification.review')
  review(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: DocumentDecisionDto) {
    return this.ops.reviewDocument(user, id, dto.approve, dto.note, dto.expiresOn);
  }
}
