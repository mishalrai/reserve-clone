import { Injectable, NotFoundException } from '@nestjs/common';
import { EngineType, LocationType, Prisma } from '@prisma/client';
import { ktmStartOfDay, DAY } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { vehicleForQuote } from '../search/quote.service';
import { fileUrl, publicVehicle } from './views';

const locationView = { id: true, name: true, district: true, type: true, cityId: true } as const;

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  /** Search-as-you-type. Without a term, popular places come first. */
  async locations(q: { search?: string; exclude?: string; type?: LocationType; take: number; skip: number }) {
    const term = q.search?.trim();
    const where: Prisma.LocationWhereInput = {
      isActive: true,
      ...(q.exclude ? { id: { not: q.exclude } } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(term
        ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { district: { contains: term, mode: 'insensitive' } }] }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.location.findMany({
        where,
        select: locationView,
        orderBy: [{ isPopular: 'desc' }, { type: 'asc' }, { name: 'asc' }],
        take: q.take,
        skip: q.skip,
      }),
      this.prisma.location.count({ where }),
    ]);
    if (term) {
      // Names that start with the term read better at the top.
      const t = term.toLowerCase();
      items.sort((a, b) => Number(b.name.toLowerCase().startsWith(t)) - Number(a.name.toLowerCase().startsWith(t)));
    }
    return { items, total };
  }

  /** One active location, with the same fields as the list. Inactive ones are reported as not found. */
  async location(id: string) {
    const location = await this.prisma.location.findFirst({ where: { id, isActive: true }, select: locationView });
    if (!location) throw new NotFoundException('Location not found');
    return location;
  }

  vehicleTypes() {
    return this.prisma.vehicleType.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, slug: true, seatMin: true, seatMax: true },
    });
  }

  /** Cities that have at least one active tour package. */
  async packageCities() {
    const rows = await this.prisma.tourPackage.findMany({ where: { isActive: true }, distinct: ['cityId'], select: { cityId: true } });
    return this.prisma.location.findMany({ where: { id: { in: rows.map((r) => r.cityId) }, isActive: true }, select: locationView, orderBy: { name: 'asc' } });
  }

  async tourPackages(q: { cityId?: string; popular?: boolean }) {
    const rows = await this.prisma.tourPackage.findMany({
      where: { isActive: true, ...(q.cityId ? { cityId: q.cityId } : {}), ...(q.popular ? { isPopular: true } : {}) },
      include: { prices: { orderBy: { pricePaisa: 'asc' }, take: 1 } },
      orderBy: [{ isPopular: 'desc' }, { title: 'asc' }],
    });
    return rows.map(({ prices, imageFileId, ...p }) => ({ ...p, image: fileUrl(imageFileId), fromPaisa: prices[0]?.pricePaisa ?? null }));
  }

  async tourPackage(idOrSlug: string) {
    const p = await this.prisma.tourPackage.findFirst({
      where: { isActive: true, OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
      include: { prices: { include: { vehicleType: { select: { id: true, name: true } } }, orderBy: { pricePaisa: 'asc' } } },
    });
    if (!p) throw new NotFoundException('Tour package not found');
    const { imageFileId, ...rest } = p;
    return { ...rest, image: fileUrl(imageFileId) };
  }

  /** Cities that offer hourly hire. */
  async hourlyCities() {
    const rows = await this.prisma.hourlyPlan.findMany({ where: { isActive: true }, distinct: ['cityId'], select: { cityId: true } });
    return this.prisma.location.findMany({ where: { id: { in: rows.map((r) => r.cityId) }, isActive: true }, select: locationView, orderBy: { name: 'asc' } });
  }

  hourlyPlans(cityId: string) {
    return this.prisma.hourlyPlan.findMany({
      where: { cityId, isActive: true },
      include: { prices: { include: { vehicleType: { select: { id: true, name: true, seatMin: true, seatMax: true } } } } },
      orderBy: { hours: 'asc' },
    });
  }

  /** Vehicle classes on offer for hourly hire in a city, with a representative vehicle for each. */
  async hourlyClasses(cityId: string) {
    const types = await this.prisma.vehicleType.findMany({
      where: { isActive: true, hourlyPrices: { some: { plan: { cityId, isActive: true } } } },
      orderBy: { sortOrder: 'asc' },
      include: {
        vehicles: {
          where: { status: 'ACTIVE', baseCityId: cityId, withDriver: true, supplier: { isActive: true } },
          include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 } },
          orderBy: { year: 'desc' },
          take: 1,
        },
        hourlyPrices: { where: { plan: { cityId, isActive: true } }, orderBy: { pricePaisa: 'asc' }, take: 1 },
      },
    });
    return types
      .filter((t) => t.vehicles.length)
      .map((t) => ({
        vehicleType: { id: t.id, name: t.name, seatMin: t.seatMin, seatMax: t.seatMax },
        sample: { name: t.vehicles[0].name, engine: t.vehicles[0].engine, year: t.vehicles[0].year, image: fileUrl(t.vehicles[0].images[0]?.fileId) },
        fromPaisa: t.hourlyPrices[0]?.pricePaisa ?? null,
      }));
  }

  /** Deals that can still be booked: active, window not over, vehicle bookable. */
  async hotDeals(q: {
    fromLocationId?: string;
    toLocationId?: string;
    date?: Date;
    engines?: EngineType[];
    sort?: 'price_asc' | 'price_desc' | 'year_desc' | 'year_asc';
    take: number;
    skip: number;
  }) {
    const now = new Date();
    const dayStart = q.date ? ktmStartOfDay(q.date) : null;
    const where: Prisma.HotDealWhereInput = {
      status: 'ACTIVE',
      availableUntil: { gt: now },
      ...(dayStart ? { availableFrom: { lt: new Date(dayStart.getTime() + DAY) }, availableUntil: { gt: dayStart > now ? dayStart : now } } : {}),
      ...(q.fromLocationId ? { fromLocationId: q.fromLocationId } : {}),
      ...(q.toLocationId ? { toLocationId: q.toLocationId } : {}),
      vehicle: { status: 'ACTIVE', supplier: { isActive: true }, ...(q.engines?.length ? { engine: { in: q.engines } } : {}) },
    };
    const orderBy: Prisma.HotDealOrderByWithRelationInput[] =
      q.sort === 'price_asc' ? [{ pricePaisa: 'asc' }]
      : q.sort === 'price_desc' ? [{ pricePaisa: 'desc' }]
      : q.sort === 'year_asc' ? [{ vehicle: { year: 'asc' } }]
      : q.sort === 'year_desc' ? [{ vehicle: { year: 'desc' } }]
      : [{ availableFrom: 'asc' }, { pricePaisa: 'asc' }];
    const [rows, total, grouped] = await Promise.all([
      this.prisma.hotDeal.findMany({ where, include: { vehicle: { include: vehicleForQuote } }, orderBy, take: q.take, skip: q.skip }),
      this.prisma.hotDeal.count({ where }),
      this.prisma.hotDeal.groupBy({
        by: ['fromLocationId', 'toLocationId'],
        where: { status: 'ACTIVE', availableUntil: { gt: now }, vehicle: { status: 'ACTIVE', supplier: { isActive: true } } },
        _count: { _all: true },
      }),
    ]);
    const ids = [...new Set([...rows.flatMap((r) => [r.fromLocationId, r.toLocationId]), ...grouped.flatMap((g) => [g.fromLocationId, g.toLocationId])])];
    const names = new Map((await this.prisma.location.findMany({ where: { id: { in: ids } }, select: locationView })).map((l) => [l.id, l]));
    return {
      items: rows.map((d) => ({
        id: d.id,
        from: names.get(d.fromLocationId),
        to: names.get(d.toLocationId),
        availableFrom: d.availableFrom,
        availableUntil: d.availableUntil,
        pricePaisa: d.pricePaisa,
        vehicle: publicVehicle(d.vehicle),
      })),
      total,
      routes: grouped
        .map((g) => ({ from: names.get(g.fromLocationId), to: names.get(g.toLocationId), count: g._count._all }))
        .sort((a, b) => b.count - a.count),
    };
  }
}
