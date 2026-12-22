import { BadRequestException, ForbiddenException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { DriverStatus, EngineType, GearType, ReviewStatus, VehicleStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { PHONE_RE } from '../auth/dto';
import { AuthUser, CurrentUser, Permissions } from '../common/decorators';
import { PageQuery, paged } from '../common/pagination';
import { can } from '../rbac/permissions';
import { singleUpload } from '../users/users.controller';
import { FleetService, VEHICLE_DOCUMENT_TYPES, VehicleDocumentType } from './fleet.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** A date from a multipart form field. A browser sends an untouched date input as an empty string: that means "none". */
const toDate = ({ value }: { value: unknown }) => (typeof value !== 'string' ? value : value.trim() === '' ? undefined : new Date(value.trim()));
const toUpper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const MAX_PAISA = 100_000_000_00; // Rs. 10 crore: far above any real fare, low enough to catch typos

/**
 * For update bodies. `@IsOptional()` skips a field that is `null` as well as one that is left
 * out, so a `null` for a column that cannot be empty would reach the database. These two say
 * which is meant:
 * - `Given()`: the field may be left out; when sent it must be a real value (`null` is refused).
 * - `Clearable()`: the field may be left out, set, or sent as `null` to remove the stored value.
 */
const Given = () => ValidateIf((_, value) => value !== undefined);
const Clearable = () => ValidateIf((_, value) => value !== undefined && value !== null);

class SupplierDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @IsOptional() @Transform(trim) @Matches(PHONE_RE) phone?: string;
  @IsOptional() @Transform(trim) @IsEmail() @MaxLength(254) email?: string;
}
class SupplierPatchDto {
  @Given() @Transform(trim) @IsString() @Length(2, 80) name?: string;
  /** `null` removes the stored number. */
  @Clearable() @Transform(trim) @Matches(PHONE_RE) phone?: string | null;
  /** `null` removes the stored address. */
  @Clearable() @Transform(trim) @IsEmail() @MaxLength(254) email?: string | null;
  @Given() @IsBoolean() isActive?: boolean;
}

class DriverDto {
  @Transform(trim) @IsString() @Length(2, 80) fullName: string;
  @Transform(trim) @Matches(PHONE_RE) phone: string;
  @Transform(trim) @IsString() @Matches(/^[A-Za-z0-9 /-]{3,40}$/) licenseNumber: string;
  @IsOptional() @Type(() => Date) @IsDate() licenseExpiresOn?: Date;
  @IsOptional() @IsString() @MaxLength(40) supplierId?: string;
}
class DriverPatchDto {
  @Given() @Transform(trim) @IsString() @Length(2, 80) fullName?: string;
  @Given() @Transform(trim) @Matches(PHONE_RE) phone?: string;
  @Given() @Transform(trim) @IsString() @Matches(/^[A-Za-z0-9 /-]{3,40}$/) licenseNumber?: string;
  /** `null` removes the recorded expiry date. */
  @Clearable() @Type(() => Date) @IsDate() licenseExpiresOn?: Date | null;
  /** `null` detaches the driver from their supplier. */
  @Clearable() @IsString() @MaxLength(40) supplierId?: string | null;
  @Given() @IsEnum(DriverStatus) status?: DriverStatus;
}

class VehicleDto {
  @IsString() @MaxLength(40) supplierId: string;
  @IsString() @MaxLength(40) vehicleTypeId: string;
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @Transform(trim) @IsString() @Matches(/^[A-Za-z0-9 -]{4,20}$/, { message: 'Plate number looks wrong' }) plateNumber: string;
  @IsEnum(EngineType) engine: EngineType;
  @IsEnum(GearType) gear: GearType;
  @IsInt() @Min(1) @Max(60) seats: number;
  @IsInt() @Min(1990) @Max(2100) year: number;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(30) color?: string;
  @IsString() @MaxLength(40) baseCityId: string;
  @IsOptional() @IsBoolean() withDriver?: boolean;
  @IsOptional() @IsBoolean() selfDrive?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_PAISA) selfDriveDailyPaisa?: number;
  @IsOptional() @IsInt() @Min(0) @Max(9000) discountBps?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) features?: string[];
}
class VehiclePatchDto {
  @Given() @IsString() @MaxLength(40) supplierId?: string;
  @Given() @IsString() @MaxLength(40) vehicleTypeId?: string;
  @Given() @Transform(trim) @IsString() @Length(2, 80) name?: string;
  @Given() @Transform(trim) @IsString() @Matches(/^[A-Za-z0-9 -]{4,20}$/) plateNumber?: string;
  @Given() @IsEnum(EngineType) engine?: EngineType;
  @Given() @IsEnum(GearType) gear?: GearType;
  @Given() @IsInt() @Min(1) @Max(60) seats?: number;
  @Given() @IsInt() @Min(1990) @Max(2100) year?: number;
  /** `null` removes the stored colour. */
  @Clearable() @Transform(trim) @IsString() @MaxLength(30) color?: string | null;
  @Given() @IsString() @MaxLength(40) baseCityId?: string;
  @Given() @IsBoolean() withDriver?: boolean;
  @Given() @IsBoolean() selfDrive?: boolean;
  @Clearable() @IsInt() @Min(1) @Max(MAX_PAISA) selfDriveDailyPaisa?: number | null;
  @Given() @IsInt() @Min(0) @Max(9000) discountBps?: number;
  @Given() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) features?: string[];
  /** ACTIVE lists the vehicle for booking; INACTIVE takes it off sale. */
  @Given() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
}

class VehicleQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) search?: string;
  @IsOptional() @IsEnum(VehicleStatus) status?: VehicleStatus;
  @IsOptional() @IsString() @MaxLength(40) supplierId?: string;
  @IsOptional() @IsString() @MaxLength(40) vehicleTypeId?: string;
}
class SearchQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) search?: string;
}

class FareDto {
  @IsInt() @Min(1) @Max(MAX_PAISA) oneWayPaisa: number;
  @IsInt() @Min(1) @Max(MAX_PAISA) roundTripPaisa: number;
  @IsInt() @Min(0) @Max(MAX_PAISA) extraDayPaisa: number;
}

class BlockDto {
  @Type(() => Date) @IsDate() startsAt: Date;
  @Type(() => Date) @IsDate() endsAt: Date;
  @Transform(trim) @IsString() @Length(3, 200) reason: string;
}
class VehicleDocumentDto {
  @Transform(toUpper) @IsIn(VEHICLE_DOCUMENT_TYPES) type: VehicleDocumentType;
  /** Expiry date printed on the document, when it has one. */
  @IsOptional() @Transform(toDate) @IsDate() expiresOn?: Date;
}
class VehicleDocumentQuery extends PageQuery {
  @IsOptional() @IsEnum(ReviewStatus) status?: ReviewStatus;
}
class VehicleDocumentReviewDto {
  @IsBoolean() approve: boolean;
  /** Required to reject: staff need to know what to upload instead. */
  @IsOptional() @Transform(trim) @IsString() @Length(3, 300) note?: string;
}
class CalendarQuery {
  @Type(() => Date) @IsDate() from: Date;
  @Type(() => Date) @IsDate() to: Date;
}

/** Rates and discounts are prices: changing them needs the pricing permission as well as the vehicle one. */
function requirePricingFor(user: AuthUser, dto: { selfDriveDailyPaisa?: number | null; discountBps?: number }): void {
  if ((dto.selfDriveDailyPaisa !== undefined || dto.discountBps !== undefined) && !can(user.role, 'pricing.manage')) throw new ForbiddenException();
}

@ApiTags('admin: fleet')
@ApiBearerAuth()
@Controller('admin')
export class FleetController {
  constructor(private readonly fleet: FleetService) {}

  @Get('suppliers')
  @Permissions('vehicles.view')
  suppliers() {
    return this.fleet.suppliers();
  }

  @Post('suppliers')
  @Permissions('suppliers.manage')
  createSupplier(@CurrentUser() user: AuthUser, @Body() dto: SupplierDto) {
    return this.fleet.createSupplier(user, dto);
  }

  @Patch('suppliers/:id')
  @Permissions('suppliers.manage')
  updateSupplier(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SupplierPatchDto) {
    return this.fleet.updateSupplier(user, id, dto);
  }

  @Post('suppliers/:id/logo')
  @Permissions('suppliers.manage')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleUpload())
  logo(@CurrentUser() user: AuthUser, @Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('A file is required');
    return this.fleet.setSupplierLogo(user, id, file.buffer);
  }

  @Get('drivers')
  @Permissions('drivers.manage')
  async drivers(@Query() q: SearchQuery) {
    const [items, total] = await this.fleet.drivers({ search: q.search, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('drivers')
  @Permissions('drivers.manage')
  createDriver(@CurrentUser() user: AuthUser, @Body() dto: DriverDto) {
    return this.fleet.createDriver(user, dto);
  }

  @Patch('drivers/:id')
  @Permissions('drivers.manage')
  updateDriver(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: DriverPatchDto) {
    return this.fleet.updateDriver(user, id, dto);
  }

  @Get('vehicles')
  @Permissions('vehicles.view')
  async vehicles(@Query() q: VehicleQuery) {
    const { items, total } = await this.fleet.vehicles({ ...q, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Get('vehicles/:id')
  @Permissions('vehicles.view')
  vehicle(@Param('id') id: string) {
    return this.fleet.vehicle(id);
  }

  @Post('vehicles')
  @Permissions('vehicles.manage')
  createVehicle(@CurrentUser() user: AuthUser, @Body() dto: VehicleDto) {
    requirePricingFor(user, dto);
    return this.fleet.createVehicle(user, dto);
  }

  @Patch('vehicles/:id')
  @Permissions('vehicles.manage')
  updateVehicle(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: VehiclePatchDto) {
    requirePricingFor(user, dto);
    return this.fleet.updateVehicle(user, id, dto);
  }

  @Post('vehicles/:id/images')
  @Permissions('vehicles.manage')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleUpload())
  addImage(@CurrentUser() user: AuthUser, @Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('A file is required');
    return this.fleet.addImage(user, id, file.buffer);
  }

  @Delete('vehicles/:id/images/:imageId')
  @HttpCode(204)
  @Permissions('vehicles.manage')
  async removeImage(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('imageId') imageId: string) {
    await this.fleet.removeImage(user, id, imageId);
  }

  // ───────────── vehicle paperwork ─────────────

  @Get('vehicles/:id/documents')
  @Permissions('vehicles.view')
  vehicleDocuments(@Param('id') id: string) {
    return this.fleet.vehicleDocuments(id);
  }

  @Post('vehicles/:id/documents')
  @Permissions('vehicles.manage')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleUpload())
  addVehicleDocument(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: VehicleDocumentDto, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('A file is required');
    return this.fleet.addVehicleDocument(user, id, file.buffer, dto);
  }

  /** The review queue across all vehicles: pending documents unless another status is asked for. */
  @Get('vehicle-documents')
  @Permissions('verification.review', 'vehicles.view')
  async vehicleDocumentQueue(@Query() q: VehicleDocumentQuery) {
    const { items, total } = await this.fleet.vehicleDocumentQueue({ status: q.status, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('vehicle-documents/:id/review')
  @HttpCode(200)
  @Permissions('verification.review', 'vehicles.view')
  reviewVehicleDocument(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: VehicleDocumentReviewDto) {
    return this.fleet.reviewVehicleDocument(user, id, dto.approve, dto.note);
  }

  @Put('vehicles/:id/fares/:routeId')
  @Permissions('pricing.manage')
  setFare(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('routeId') routeId: string, @Body() dto: FareDto) {
    return this.fleet.setRouteFare(user, id, routeId, dto);
  }

  @Delete('vehicles/:id/fares/:routeId')
  @Permissions('pricing.manage')
  clearFare(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('routeId') routeId: string) {
    return this.fleet.setRouteFare(user, id, routeId, null);
  }

  @Get('vehicles/:id/calendar')
  @Permissions('vehicles.view')
  calendar(@Param('id') id: string, @Query() q: CalendarQuery) {
    return this.fleet.calendar(id, q.from, q.to);
  }

  @Post('vehicles/:id/blocks')
  @Permissions('vehicles.manage')
  addBlock(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: BlockDto) {
    return this.fleet.addBlock(user, id, dto);
  }

  @Delete('vehicles/:id/blocks/:blockId')
  @HttpCode(204)
  @Permissions('vehicles.manage')
  async removeBlock(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('blockId') blockId: string) {
    await this.fleet.removeBlock(user, id, blockId);
  }
}
