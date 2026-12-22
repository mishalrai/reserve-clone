import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { PaymentMethod, PaymentPlan, ServiceType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDate, IsEmail, IsEnum, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { PHONE_RE } from '../auth/dto';
import { Authenticated, AuthUser, CurrentUser } from '../common/decorators';
import { PageQuery } from '../common/pagination';
import { BookingsService } from './bookings.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);
const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

class HoldDto {
  @IsEnum(ServiceType) service: ServiceType;
  @IsString() @MaxLength(40) vehicleId: string;
  @IsString() @MaxLength(40) pickupLocationId: string;
  @IsOptional() @IsString() @MaxLength(40) destinationLocationId?: string;
  @Type(() => Date) @IsDate() pickupAt: Date;
  @IsOptional() @Type(() => Date) @IsDate() returnAt?: Date;
  @IsOptional() @IsString() @MaxLength(40) tourPackageId?: string;
  @IsOptional() @IsString() @MaxLength(40) hourlyPlanId?: string;
  @IsOptional() @IsString() @MaxLength(40) hotDealId?: string;
}

class ConfirmDto {
  @Transform(trim) @IsString() @Length(2, 80) contactName: string;
  @Transform(trim) @Matches(PHONE_RE, { message: 'Phone number must be in international format, e.g. +9779800000000' }) contactPhone: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() @MaxLength(254) contactEmail: string;
  @Transform(trim) @IsString() @Length(3, 200) pickupPoint: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(200) dropoffPoint?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @Matches(/^[A-Za-z0-9 -]{2,10}$/, { message: 'Flight number looks wrong' }) flightNumber?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(500) notes?: string;
  @IsOptional() @IsInt() @Min(1) @Max(60) passengers?: number;
  @IsEnum(PaymentMethod) paymentMethod: PaymentMethod;
  @IsOptional() @IsEnum(PaymentPlan) paymentPlan?: PaymentPlan;
  @IsOptional() @IsBoolean() marketingOptIn?: boolean;
}

class PromoDto {
  @Transform(trim) @IsString() @Length(3, 30) @Matches(/^[A-Za-z0-9-]+$/) code: string;
}

class CancelDto {
  @Transform(trim) @IsString() @Length(3, 300) reason: string;
}

class ListQuery extends PageQuery {
  @IsOptional() @Transform(toBool) @IsBoolean() includeCancelled?: boolean;
}

@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post('holds')
  @Authenticated()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async hold(@CurrentUser() user: AuthUser, @Body() dto: HoldDto, @Headers('idempotency-key') key?: string) {
    if (!key || !/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new BadRequestException('Idempotency-Key header is required');
    const { vehicleId, ...request } = dto;
    return this.bookings.view(await this.bookings.createHold(user, request, vehicleId, key));
  }

  @Get()
  @Authenticated()
  async list(@CurrentUser() user: AuthUser, @Query() q: ListQuery) {
    const { items, total } = await this.bookings.listOwn(user, { includeCancelled: !!q.includeCancelled, take: q.pageSize, skip: q.skip });
    return { items: items.map((b) => this.bookings.view(b)), total, page: q.page, pageSize: q.pageSize };
  }

  @Get('payment-methods')
  @Authenticated()
  methods() {
    return { methods: ['CASH', ...this.bookings.onlineMethods()] };
  }

  @Get(':id')
  @Authenticated()
  async get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bookings.view(await this.bookings.getOwn(user, id));
  }

  @Post(':id/promo')
  @HttpCode(200)
  @Authenticated()
  async promo(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PromoDto) {
    return this.bookings.view(await this.bookings.applyPromo(user, id, dto.code));
  }

  @Delete(':id/promo')
  @Authenticated()
  async removePromo(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bookings.view(await this.bookings.applyPromo(user, id, null));
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @Authenticated()
  async confirm(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ConfirmDto) {
    return this.bookings.view(
      await this.bookings.confirm(user, id, { ...dto, passengers: dto.passengers ?? 1, paymentPlan: dto.paymentPlan ?? 'FULL' }),
    );
  }

  @Get(':id/cancellation-quote')
  @Authenticated()
  quote(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bookings.cancellationQuote(user, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Authenticated()
  async cancel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CancelDto) {
    return this.bookings.view(await this.bookings.cancelOwn(user, id, dto.reason));
  }
}
