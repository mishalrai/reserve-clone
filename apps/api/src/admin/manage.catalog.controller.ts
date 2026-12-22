import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { HotDealStatus, LocationType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsEnum, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, Permissions } from '../common/decorators';
import { PageQuery, paged } from '../common/pagination';
import { singleUpload } from '../users/users.controller';
import { ManageCatalogService } from './manage.catalog.service';
import { defined, MAX_PAISA, requirePermission, toBool, trim, trimLower } from './manage.util';

const SLUG_RE = /^[a-z0-9-]{2,60}$/;

class LocationQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) search?: string;
  @IsOptional() @IsEnum(LocationType) type?: LocationType;
  @IsOptional() @IsString() @MaxLength(40) cityId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}
class LocationDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @Transform(trim) @IsString() @Length(2, 60) district: string;
  @IsEnum(LocationType) type: LocationType;
  @IsOptional() @IsString() @MaxLength(40) cityId?: string;
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PAISA) pickupChargePaisa?: number;
  @IsOptional() @IsBoolean() isPopular?: boolean;
}
class LocationPatchDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 80) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(2, 60) district?: string;
  @IsOptional() @IsString() @Length(1, 40) cityId?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsNumber() @Min(-90) @Max(90) lat?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsNumber() @Min(-180) @Max(180) lng?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PAISA) pickupChargePaisa?: number;
  @IsOptional() @IsBoolean() isPopular?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class RouteQuery extends PageQuery {
  @IsOptional() @IsString() @MaxLength(40) fromCityId?: string;
  @IsOptional() @IsString() @MaxLength(40) toCityId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}
class RouteDto {
  @IsString() @Length(1, 40) fromCityId: string;
  @IsString() @Length(1, 40) toCityId: string;
  @IsInt() @Min(1) @Max(5000) distanceKm: number;
  @IsInt() @Min(1) @Max(10_000) durationMin: number;
  /** Also create the return direction with the same distance and duration. */
  @IsOptional() @IsBoolean() bothDirections?: boolean;
}
class RoutePatchDto {
  @IsOptional() @IsInt() @Min(1) @Max(5000) distanceKm?: number;
  @IsOptional() @IsInt() @Min(1) @Max(10_000) durationMin?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class FareDto {
  @IsInt() @Min(1) @Max(MAX_PAISA) oneWayPaisa: number;
  @IsInt() @Min(1) @Max(MAX_PAISA) roundTripPaisa: number;
  @IsInt() @Min(0) @Max(MAX_PAISA) extraDayPaisa: number;
}
class PriceDto {
  @IsInt() @Min(1) @Max(MAX_PAISA) pricePaisa: number;
}

class VehicleTypeDto {
  @Transform(trim) @IsString() @Length(2, 60) name: string;
  @IsInt() @Min(1) @Max(80) seatMin: number;
  @IsInt() @Min(1) @Max(80) seatMax: number;
  @IsInt() @Min(1) @Max(MAX_PAISA) dailyWithDriverPaisa: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) sortOrder?: number;
}
class VehicleTypePatchDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(80) seatMin?: number;
  @IsOptional() @IsInt() @Min(1) @Max(80) seatMax?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_PAISA) dailyWithDriverPaisa?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) sortOrder?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class HourlyPlanQuery extends PageQuery {
  @IsOptional() @IsString() @MaxLength(40) cityId?: string;
}
class HourlyPlanDto {
  @IsString() @Length(1, 40) cityId: string;
  @Transform(trim) @IsString() @Length(2, 60) name: string;
  @IsInt() @Min(1) @Max(24) hours: number;
  @IsInt() @Min(1) @Max(2000) km: number;
}
class HourlyPlanPatchDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(24) hours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(2000) km?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class ItineraryItemDto {
  @IsInt() @Min(1) @Max(60) day: number;
  @Transform(trim) @IsString() @Length(1, 120) title: string;
  @Transform(trim) @IsString() @MaxLength(2000) detail: string;
}
class TourPackageQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) search?: string;
  @IsOptional() @IsString() @MaxLength(40) cityId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}
class TourPackageDto {
  @IsString() @Length(1, 40) cityId: string;
  @Transform(trim) @IsString() @Length(3, 120) title: string;
  @IsOptional() @Transform(trimLower) @IsString() @Matches(SLUG_RE) slug?: string;
  @IsInt() @Min(0) @Max(60) nights: number;
  @IsInt() @Min(1) @Max(60) days: number;
  @Transform(trim) @IsString() @Length(1, 500) summary: string;
  @IsOptional() @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => ItineraryItemDto) itinerary?: ItineraryItemDto[];
  @IsOptional() @IsBoolean() isPopular?: boolean;
}
class TourPackagePatchDto {
  @IsOptional() @IsString() @Length(1, 40) cityId?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(3, 120) title?: string;
  @IsOptional() @Transform(trimLower) @IsString() @Matches(SLUG_RE) slug?: string;
  @IsOptional() @IsInt() @Min(0) @Max(60) nights?: number;
  @IsOptional() @IsInt() @Min(1) @Max(60) days?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) summary?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => ItineraryItemDto) itinerary?: ItineraryItemDto[];
  @IsOptional() @IsBoolean() isPopular?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class HotDealQuery extends PageQuery {
  @IsOptional() @IsEnum(HotDealStatus) status?: HotDealStatus;
  @IsOptional() @IsString() @MaxLength(40) vehicleId?: string;
}
class HotDealDto {
  @IsString() @Length(1, 40) vehicleId: string;
  @IsString() @Length(1, 40) fromLocationId: string;
  @IsString() @Length(1, 40) toLocationId: string;
  @Type(() => Date) @IsDate() availableFrom: Date;
  @Type(() => Date) @IsDate() availableUntil: Date;
  @IsInt() @Min(1) @Max(MAX_PAISA) pricePaisa: number;
}

/** Structure needs catalog.manage; anything that sets a price needs pricing.manage as well. */
@ApiTags('admin: catalogue')
@ApiBearerAuth()
@Controller('admin')
export class ManageCatalogController {
  constructor(private readonly catalog: ManageCatalogService) {}

  // ───────────── locations ─────────────

  @Get('locations')
  @Permissions('catalog.manage')
  async locations(@Query() q: LocationQuery) {
    const { items, total } = await this.catalog.locations({ search: q.search, type: q.type, cityId: q.cityId, isActive: q.isActive, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('locations')
  @Permissions('catalog.manage')
  createLocation(@CurrentUser() user: AuthUser, @Body() dto: LocationDto) {
    if (dto.pickupChargePaisa !== undefined) requirePermission(user, 'pricing.manage');
    return this.catalog.createLocation(user, defined(dto));
  }

  @Patch('locations/:id')
  @Permissions('catalog.manage')
  updateLocation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LocationPatchDto) {
    if (dto.pickupChargePaisa !== undefined) requirePermission(user, 'pricing.manage');
    return this.catalog.updateLocation(user, id, defined(dto));
  }

  @Post('locations/:id/deactivate')
  @HttpCode(200)
  @Permissions('catalog.manage')
  deactivateLocation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.catalog.deactivateLocation(user, id);
  }

  // ───────────── routes ─────────────

  @Get('routes')
  @Permissions('catalog.manage')
  async routes(@Query() q: RouteQuery) {
    const { items, total } = await this.catalog.routes({ fromCityId: q.fromCityId, toCityId: q.toCityId, isActive: q.isActive, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('routes')
  @Permissions('catalog.manage')
  createRoute(@CurrentUser() user: AuthUser, @Body() dto: RouteDto) {
    return this.catalog.createRoute(user, defined(dto));
  }

  @Patch('routes/:id')
  @Permissions('catalog.manage')
  updateRoute(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: RoutePatchDto) {
    return this.catalog.updateRoute(user, id, defined(dto));
  }

  @Put('routes/:id/fares/:vehicleTypeId')
  @Permissions('pricing.manage')
  setRouteFare(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('vehicleTypeId') vehicleTypeId: string, @Body() dto: FareDto) {
    return this.catalog.setRouteFare(user, id, vehicleTypeId, defined(dto));
  }

  @Delete('routes/:id/fares/:vehicleTypeId')
  @HttpCode(204)
  @Permissions('pricing.manage')
  async removeRouteFare(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('vehicleTypeId') vehicleTypeId: string) {
    await this.catalog.removeRouteFare(user, id, vehicleTypeId);
  }

  // ───────────── vehicle types ─────────────

  @Get('vehicle-types')
  @Permissions('catalog.manage')
  async vehicleTypes(@Query() q: PageQuery) {
    const { items, total } = await this.catalog.vehicleTypes({ take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('vehicle-types')
  @Permissions('catalog.manage', 'pricing.manage')
  createVehicleType(@CurrentUser() user: AuthUser, @Body() dto: VehicleTypeDto) {
    return this.catalog.createVehicleType(user, defined(dto));
  }

  @Patch('vehicle-types/:id')
  @Permissions('catalog.manage')
  updateVehicleType(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: VehicleTypePatchDto) {
    if (dto.dailyWithDriverPaisa !== undefined) requirePermission(user, 'pricing.manage');
    return this.catalog.updateVehicleType(user, id, defined(dto));
  }

  // ───────────── hourly plans ─────────────

  @Get('hourly-plans')
  @Permissions('catalog.manage')
  async hourlyPlans(@Query() q: HourlyPlanQuery) {
    const { items, total } = await this.catalog.hourlyPlans({ cityId: q.cityId, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('hourly-plans')
  @Permissions('catalog.manage')
  createHourlyPlan(@CurrentUser() user: AuthUser, @Body() dto: HourlyPlanDto) {
    return this.catalog.createHourlyPlan(user, defined(dto));
  }

  @Patch('hourly-plans/:id')
  @Permissions('catalog.manage')
  updateHourlyPlan(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: HourlyPlanPatchDto) {
    return this.catalog.updateHourlyPlan(user, id, defined(dto));
  }

  @Put('hourly-plans/:id/prices/:vehicleTypeId')
  @Permissions('pricing.manage')
  setHourlyPrice(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('vehicleTypeId') vehicleTypeId: string, @Body() dto: PriceDto) {
    return this.catalog.setHourlyPrice(user, id, vehicleTypeId, dto.pricePaisa);
  }

  @Delete('hourly-plans/:id/prices/:vehicleTypeId')
  @HttpCode(204)
  @Permissions('pricing.manage')
  async removeHourlyPrice(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('vehicleTypeId') vehicleTypeId: string) {
    await this.catalog.removeHourlyPrice(user, id, vehicleTypeId);
  }

  // ───────────── tour packages ─────────────

  @Get('tour-packages')
  @Permissions('catalog.manage')
  async tourPackages(@Query() q: TourPackageQuery) {
    const { items, total } = await this.catalog.tourPackages({ search: q.search, cityId: q.cityId, isActive: q.isActive, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Get('tour-packages/:id')
  @Permissions('catalog.manage')
  tourPackage(@Param('id') id: string) {
    return this.catalog.tourPackage(id);
  }

  @Post('tour-packages')
  @Permissions('catalog.manage')
  createTourPackage(@CurrentUser() user: AuthUser, @Body() dto: TourPackageDto) {
    return this.catalog.createTourPackage(user, defined(dto));
  }

  @Patch('tour-packages/:id')
  @Permissions('catalog.manage')
  updateTourPackage(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: TourPackagePatchDto) {
    return this.catalog.updateTourPackage(user, id, defined(dto));
  }

  @Delete('tour-packages/:id')
  @HttpCode(204)
  @Permissions('catalog.manage')
  async removeTourPackage(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.catalog.removeTourPackage(user, id);
  }

  @Post('tour-packages/:id/image')
  @Permissions('catalog.manage')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleUpload())
  tourPackageImage(@CurrentUser() user: AuthUser, @Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('A file is required');
    return this.catalog.setTourPackageImage(user, id, file.buffer);
  }

  @Put('tour-packages/:id/prices/:vehicleTypeId')
  @Permissions('pricing.manage')
  setTourPackagePrice(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('vehicleTypeId') vehicleTypeId: string, @Body() dto: PriceDto) {
    return this.catalog.setTourPackagePrice(user, id, vehicleTypeId, dto.pricePaisa);
  }

  @Delete('tour-packages/:id/prices/:vehicleTypeId')
  @HttpCode(204)
  @Permissions('pricing.manage')
  async removeTourPackagePrice(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('vehicleTypeId') vehicleTypeId: string) {
    await this.catalog.removeTourPackagePrice(user, id, vehicleTypeId);
  }

  // ───────────── hot deals ─────────────

  @Get('hot-deals')
  @Permissions('catalog.manage')
  async hotDeals(@Query() q: HotDealQuery) {
    const { items, total } = await this.catalog.hotDeals({ status: q.status, vehicleId: q.vehicleId, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('hot-deals')
  @Permissions('catalog.manage', 'pricing.manage')
  createHotDeal(@CurrentUser() user: AuthUser, @Body() dto: HotDealDto) {
    return this.catalog.createHotDeal(user, defined(dto));
  }

  @Post('hot-deals/:id/cancel')
  @HttpCode(200)
  @Permissions('catalog.manage')
  cancelHotDeal(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.catalog.cancelHotDeal(user, id);
  }
}
