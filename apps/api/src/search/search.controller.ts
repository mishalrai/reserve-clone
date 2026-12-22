import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { EngineType, ServiceType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsArray, IsDate, IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Public } from '../common/decorators';
import { PageQuery } from '../common/pagination';
import { SearchService, SearchSort } from './search.service';

const toArray = ({ value }: { value: unknown }) => (value == null || value === '' ? undefined : Array.isArray(value) ? value : String(value).split(','));

export class TripFields extends PageQuery {
  @IsEnum(ServiceType) service: ServiceType;
  @IsString() @MaxLength(40) pickupLocationId: string;
  @IsOptional() @IsString() @MaxLength(40) destinationLocationId?: string;
  @Type(() => Date) @IsDate() pickupAt: Date;
  @IsOptional() @Type(() => Date) @IsDate() returnAt?: Date;
  @IsOptional() @IsString() @MaxLength(40) tourPackageId?: string;
  @IsOptional() @IsString() @MaxLength(40) hourlyPlanId?: string;
  @IsOptional() @IsString() @MaxLength(40) hotDealId?: string;
}

class SearchQuery extends TripFields {
  @IsOptional() @IsString() @MaxLength(40) vehicleTypeId?: string;
  @IsOptional() @Transform(toArray) @IsArray() @IsEnum(EngineType, { each: true }) engine?: EngineType[];
  @IsOptional() @IsIn(['price_asc', 'price_desc', 'year_desc', 'year_asc']) sort?: SearchSort;
}

@ApiTags('search')
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get('vehicles')
  @Public()
  async vehicles(@Query() q: SearchQuery) {
    const res = await this.searchService.search(
      {
        service: q.service,
        pickupLocationId: q.pickupLocationId,
        destinationLocationId: q.destinationLocationId,
        pickupAt: q.pickupAt,
        returnAt: q.returnAt,
        tourPackageId: q.tourPackageId,
        hourlyPlanId: q.hourlyPlanId,
        hotDealId: q.hotDealId,
      },
      { vehicleTypeId: q.vehicleTypeId, engines: q.engine, sort: q.sort, take: q.pageSize, skip: q.skip },
    );
    return { ...res, page: q.page, pageSize: q.pageSize };
  }
}
