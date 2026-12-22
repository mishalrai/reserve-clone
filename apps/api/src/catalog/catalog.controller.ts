import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { EngineType, LocationType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDate, IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Public } from '../common/decorators';
import { PageQuery } from '../common/pagination';
import { CatalogService } from './catalog.service';

const toArray = ({ value }: { value: unknown }) => (value == null || value === '' ? undefined : Array.isArray(value) ? value : String(value).split(','));
const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

class LocationQuery extends PageQuery {
  @IsOptional() @IsString() @MaxLength(60) search?: string;
  @IsOptional() @IsString() @MaxLength(40) exclude?: string;
  @IsOptional() @IsEnum(LocationType) type?: LocationType;
}

class PackageQuery {
  @IsOptional() @IsString() @MaxLength(40) cityId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() popular?: boolean;
}

class CityQuery {
  @IsString() @MaxLength(40) cityId: string;
}

export class HotDealQuery extends PageQuery {
  @IsOptional() @IsString() @MaxLength(40) fromLocationId?: string;
  @IsOptional() @IsString() @MaxLength(40) toLocationId?: string;
  @IsOptional() @Type(() => Date) @IsDate() date?: Date;
  @IsOptional() @Transform(toArray) @IsArray() @IsEnum(EngineType, { each: true }) engine?: EngineType[];
  @IsOptional() @IsIn(['price_asc', 'price_desc', 'year_desc', 'year_asc']) sort?: 'price_asc' | 'price_desc' | 'year_desc' | 'year_asc';
}

@ApiTags('catalog')
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('locations')
  @Public()
  async locations(@Query() q: LocationQuery) {
    const { items, total } = await this.catalog.locations({ search: q.search, exclude: q.exclude, type: q.type, take: q.pageSize, skip: q.skip });
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  @Get('locations/:id')
  @Public()
  location(@Param('id') id: string) {
    return this.catalog.location(id);
  }

  @Get('vehicle-types')
  @Public()
  vehicleTypes() {
    return this.catalog.vehicleTypes();
  }

  @Get('tour-packages/cities')
  @Public()
  packageCities() {
    return this.catalog.packageCities();
  }

  @Get('tour-packages')
  @Public()
  tourPackages(@Query() q: PackageQuery) {
    return this.catalog.tourPackages(q);
  }

  @Get('tour-packages/:idOrSlug')
  @Public()
  tourPackage(@Param('idOrSlug') idOrSlug: string) {
    return this.catalog.tourPackage(idOrSlug);
  }

  @Get('hourly/cities')
  @Public()
  hourlyCities() {
    return this.catalog.hourlyCities();
  }

  @Get('hourly/plans')
  @Public()
  hourlyPlans(@Query() q: CityQuery) {
    return this.catalog.hourlyPlans(q.cityId);
  }

  @Get('hourly/classes')
  @Public()
  hourlyClasses(@Query() q: CityQuery) {
    return this.catalog.hourlyClasses(q.cityId);
  }

  @Get('hot-deals')
  @Public()
  async hotDeals(@Query() q: HotDealQuery) {
    const res = await this.catalog.hotDeals({ fromLocationId: q.fromLocationId, toLocationId: q.toLocationId, date: q.date, engines: q.engine, sort: q.sort, take: q.pageSize, skip: q.skip });
    return { ...res, page: q.page, pageSize: q.pageSize };
  }
}
