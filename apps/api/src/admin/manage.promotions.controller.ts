import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PromoType, ServiceType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsDate, IsEnum, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { AuthUser, CurrentUser, Permissions } from '../common/decorators';
import { PageQuery, paged } from '../common/pagination';
import { ManagePromotionsService } from './manage.promotions.service';
import { defined, MAX_PAISA, toBool, trim, trimUpper } from './manage.util';

const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,29}$/;
const notNull = (_: unknown, v: unknown) => v !== null;

class PromoQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) search?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}

class PromoDto {
  /** Stored and matched in upper case. */
  @Transform(trimUpper) @IsString() @Matches(CODE_RE, { message: 'code must be 3-30 letters, digits, dashes or underscores' }) code: string;
  @Transform(trim) @IsString() @Length(1, 200) description: string;
  @IsEnum(PromoType) type: PromoType;
  /** PERCENT: 1-100. FIXED: an amount in paisa. */
  @IsInt() @Min(1) @Max(MAX_PAISA) value: number;
  @IsOptional() @ValidateIf(notNull) @IsInt() @Min(1) @Max(MAX_PAISA) maxDiscountPaisa?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PAISA) minAmountPaisa?: number;
  @Type(() => Date) @IsDate() startsAt: Date;
  @Type(() => Date) @IsDate() endsAt: Date;
  @IsOptional() @ValidateIf(notNull) @IsInt() @Min(1) @Max(10_000_000) usageLimit?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(1000) perUserLimit?: number;
  /** Empty means every service. */
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsEnum(ServiceType, { each: true }) serviceTypes?: ServiceType[];
}

class PromoPatchDto {
  @IsOptional() @Transform(trimUpper) @IsString() @Matches(CODE_RE) code?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) description?: string;
  @IsOptional() @IsEnum(PromoType) type?: PromoType;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_PAISA) value?: number;
  @IsOptional() @ValidateIf(notNull) @IsInt() @Min(1) @Max(MAX_PAISA) maxDiscountPaisa?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PAISA) minAmountPaisa?: number;
  @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @IsOptional() @ValidateIf(notNull) @IsInt() @Min(1) @Max(10_000_000) usageLimit?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(1000) perUserLimit?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsEnum(ServiceType, { each: true }) serviceTypes?: ServiceType[];
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@ApiTags('admin: promotions')
@ApiBearerAuth()
@Controller('admin/promotions')
export class ManagePromotionsController {
  constructor(private readonly promos: ManagePromotionsService) {}

  @Get()
  @Permissions('promotions.manage')
  async list(@Query() q: PromoQuery) {
    const { items, total } = await this.promos.list({ search: q.search, isActive: q.isActive, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post()
  @Permissions('promotions.manage')
  create(@CurrentUser() user: AuthUser, @Body() dto: PromoDto) {
    return this.promos.create(user, defined(dto));
  }

  @Patch(':id')
  @Permissions('promotions.manage')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PromoPatchDto) {
    return this.promos.update(user, id, defined(dto));
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @Permissions('promotions.manage')
  deactivate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.promos.deactivate(user, id);
  }

  @Get(':id/redemptions')
  @Permissions('promotions.manage')
  async redemptions(@Param('id') id: string, @Query() q: PageQuery) {
    const { items, total } = await this.promos.redemptions(id, { take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }
}
