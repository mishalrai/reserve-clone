import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { HotDealStatus, LocationType, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { fileUrl } from '../catalog/views';
import { AuthUser } from '../common/decorators';
import { DAY } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { slugify } from './manage.util';

interface Page {
  take: number;
  skip: number;
}

export interface ItineraryItem {
  day: number;
  title: string;
  detail: string;
}

const cityName = { select: { id: true, name: true } } as const;
const typeName = { select: { id: true, name: true } } as const;

const routeInclude = {
  fromCity: cityName,
  toCity: cityName,
  fares: { include: { vehicleType: typeName }, orderBy: { oneWayPaisa: 'asc' } },
} satisfies Prisma.RouteInclude;

const packageInclude = {
  prices: { include: { vehicleType: typeName }, orderBy: { pricePaisa: 'asc' } },
} satisfies Prisma.TourPackageInclude;

type AdminPackage = Prisma.TourPackageGetPayload<{ include: typeof packageInclude }>;

/** Bookings in these states still depend on the deal they were made from. */
const OPEN_BOOKING: Prisma.BookingWhereInput['status'] = { in: ['HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS'] };

export const MAX_HOT_DEAL_WINDOW_MS = DAY;

@Injectable()
export class ManageCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  private async city(id: string, what = 'City') {
    const city = await this.prisma.location.findUnique({ where: { id } });
    if (!city || city.type !== 'CITY') throw new BadRequestException(`${what} must be an existing city`);
    return city;
  }

  private async vehicleType(id: string) {
    const type = await this.prisma.vehicleType.findUnique({ where: { id } });
    if (!type) throw new NotFoundException('Vehicle category not found');
    return type;
  }

  // ───────────── locations ─────────────

  async locations(q: Page & { search?: string; type?: LocationType; isActive?: boolean; cityId?: string }) {
    const where: Prisma.LocationWhereInput = {
      ...(q.type ? { type: q.type } : {}),
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.cityId ? { cityId: q.cityId } : {}),
      ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { district: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.location.findMany({ where, include: { city: cityName }, orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.location.count({ where }),
    ]);
    return { items, total };
  }

  async createLocation(
    actor: AuthUser,
    data: { name: string; district: string; type: LocationType; cityId?: string; lat?: number; lng?: number; pickupChargePaisa?: number; isPopular?: boolean },
  ) {
    if (data.type === 'CITY') {
      if (data.cityId) throw new BadRequestException('A city cannot belong to another city');
    } else {
      if (!data.cityId) throw new BadRequestException('Airports, hotels and landmarks must belong to a city');
      await this.city(data.cityId, 'cityId');
    }
    const location = await this.prisma.location.create({ data, include: { city: cityName } });
    await this.audit.log({ actor, action: 'location.created', targetType: 'Location', targetId: location.id, meta: { name: location.name, type: location.type } });
    return location;
  }

  async updateLocation(
    actor: AuthUser,
    id: string,
    data: { name?: string; district?: string; cityId?: string; lat?: number | null; lng?: number | null; pickupChargePaisa?: number; isPopular?: boolean; isActive?: boolean },
  ) {
    const current = await this.prisma.location.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Location not found');
    if (data.cityId !== undefined) {
      if (current.type === 'CITY') throw new BadRequestException('A city cannot belong to another city');
      if (data.cityId === id) throw new BadRequestException('A location cannot belong to itself');
      await this.city(data.cityId, 'cityId');
    }
    const location = await this.prisma.location.update({ where: { id }, data, include: { city: cityName } });
    await this.audit.log({ actor, action: 'location.updated', targetType: 'Location', targetId: id, meta: { fields: Object.keys(data) } });
    return location;
  }

  async deactivateLocation(actor: AuthUser, id: string) {
    const current = await this.prisma.location.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Location not found');
    const location = await this.prisma.location.update({ where: { id }, data: { isActive: false }, include: { city: cityName } });
    await this.audit.log({ actor, action: 'location.deactivated', targetType: 'Location', targetId: id });
    return location;
  }

  // ───────────── routes ─────────────

  async routes(q: Page & { fromCityId?: string; toCityId?: string; isActive?: boolean }) {
    const where: Prisma.RouteWhereInput = {
      ...(q.fromCityId ? { fromCityId: q.fromCityId } : {}),
      ...(q.toCityId ? { toCityId: q.toCityId } : {}),
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.route.findMany({ where, include: routeInclude, orderBy: [{ fromCity: { name: 'asc' } }, { toCity: { name: 'asc' } }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.route.count({ where }),
    ]);
    return { items, total };
  }

  /** Creates a route and, when asked, the return direction too (left alone if it already exists). */
  async createRoute(actor: AuthUser, data: { fromCityId: string; toCityId: string; distanceKm: number; durationMin: number; bothDirections?: boolean }) {
    const { bothDirections, ...route } = data;
    if (route.fromCityId === route.toCityId) throw new BadRequestException('A route must connect two different cities');
    const from = await this.city(route.fromCityId, 'fromCityId');
    const to = await this.city(route.toCityId, 'toCityId');
    const exists = () =>
      new ConflictException({ statusCode: 409, code: 'ROUTE_EXISTS', message: `A route from ${from.name} to ${to.name} already exists. Edit that route instead of adding it again.` });
    if (await this.prisma.route.findUnique({ where: { fromCityId_toCityId: { fromCityId: route.fromCityId, toCityId: route.toCityId } }, select: { id: true } })) throw exists();
    return this.runRouteCreate(actor, route, bothDirections).catch((e: unknown) => {
      // Two requests for the same pair at once: the unique index decides, and the loser gets the same answer.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw exists();
      throw e;
    });
  }

  private runRouteCreate(actor: AuthUser, route: { fromCityId: string; toCityId: string; distanceKm: number; durationMin: number }, bothDirections?: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.route.create({ data: route, include: routeInclude });
      await this.audit.log({ actor, action: 'route.created', targetType: 'Route', targetId: created.id, meta: { fromCityId: route.fromCityId, toCityId: route.toCityId } }, tx);
      let reverse = null;
      if (bothDirections) {
        const back = { fromCityId: route.toCityId, toCityId: route.fromCityId };
        const existing = await tx.route.findUnique({ where: { fromCityId_toCityId: back } });
        if (!existing) {
          reverse = await tx.route.create({ data: { ...back, distanceKm: route.distanceKm, durationMin: route.durationMin }, include: routeInclude });
          await this.audit.log({ actor, action: 'route.created', targetType: 'Route', targetId: reverse.id, meta: back }, tx);
        }
      }
      return { route: created, reverse };
    });
  }

  async updateRoute(actor: AuthUser, id: string, data: { distanceKm?: number; durationMin?: number; isActive?: boolean }) {
    if (!(await this.prisma.route.findUnique({ where: { id } }))) throw new NotFoundException('Route not found');
    const route = await this.prisma.route.update({ where: { id }, data, include: routeInclude });
    await this.audit.log({ actor, action: 'route.updated', targetType: 'Route', targetId: id, meta: data });
    return route;
  }

  async setRouteFare(actor: AuthUser, routeId: string, vehicleTypeId: string, fare: { oneWayPaisa: number; roundTripPaisa: number; extraDayPaisa: number }) {
    if (!(await this.prisma.route.findUnique({ where: { id: routeId } }))) throw new NotFoundException('Route not found');
    await this.vehicleType(vehicleTypeId);
    const row = await this.prisma.routeFare.upsert({
      where: { routeId_vehicleTypeId: { routeId, vehicleTypeId } },
      create: { routeId, vehicleTypeId, ...fare },
      update: fare,
      include: { vehicleType: typeName },
    });
    await this.audit.log({ actor, action: 'route.fare_changed', targetType: 'Route', targetId: routeId, meta: { vehicleTypeId, fare } });
    return row;
  }

  async removeRouteFare(actor: AuthUser, routeId: string, vehicleTypeId: string): Promise<void> {
    const res = await this.prisma.routeFare.deleteMany({ where: { routeId, vehicleTypeId } });
    if (res.count === 0) throw new NotFoundException('Fare not found');
    await this.audit.log({ actor, action: 'route.fare_removed', targetType: 'Route', targetId: routeId, meta: { vehicleTypeId } });
  }

  // ───────────── vehicle types ─────────────

  async vehicleTypes(q: Page) {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vehicleType.findMany({ include: { _count: { select: { vehicles: true } } }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.vehicleType.count(),
    ]);
    return { items, total };
  }

  async createVehicleType(actor: AuthUser, data: { name: string; seatMin: number; seatMax: number; dailyWithDriverPaisa: number; sortOrder?: number }) {
    if (data.seatMin > data.seatMax) throw new BadRequestException('seatMin cannot be more than seatMax');
    const type = await this.prisma.vehicleType.create({ data: { ...data, slug: slugify(data.name) } });
    await this.audit.log({ actor, action: 'vehicle_type.created', targetType: 'VehicleType', targetId: type.id, meta: { name: type.name } });
    return type;
  }

  async updateVehicleType(
    actor: AuthUser,
    id: string,
    data: { name?: string; seatMin?: number; seatMax?: number; dailyWithDriverPaisa?: number; sortOrder?: number; isActive?: boolean },
  ) {
    const current = await this.vehicleType(id);
    if ((data.seatMin ?? current.seatMin) > (data.seatMax ?? current.seatMax)) throw new BadRequestException('seatMin cannot be more than seatMax');
    const type = await this.prisma.vehicleType.update({ where: { id }, data });
    await this.audit.log({ actor, action: 'vehicle_type.updated', targetType: 'VehicleType', targetId: id, meta: data });
    return type;
  }

  // ───────────── hourly plans ─────────────

  async hourlyPlans(q: Page & { cityId?: string }) {
    const where: Prisma.HourlyPlanWhereInput = q.cityId ? { cityId: q.cityId } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.hourlyPlan.findMany({
        where,
        include: { prices: { include: { vehicleType: typeName }, orderBy: { pricePaisa: 'asc' } } },
        orderBy: [{ cityId: 'asc' }, { hours: 'asc' }, { km: 'asc' }],
        take: q.take,
        skip: q.skip,
      }),
      this.prisma.hourlyPlan.count({ where }),
    ]);
    return { items, total };
  }

  async createHourlyPlan(actor: AuthUser, data: { cityId: string; name: string; hours: number; km: number }) {
    await this.city(data.cityId, 'cityId');
    const plan = await this.prisma.hourlyPlan.create({ data, include: { prices: true } });
    await this.audit.log({ actor, action: 'hourly_plan.created', targetType: 'HourlyPlan', targetId: plan.id, meta: { cityId: data.cityId, hours: data.hours, km: data.km } });
    return plan;
  }

  async updateHourlyPlan(actor: AuthUser, id: string, data: { name?: string; hours?: number; km?: number; isActive?: boolean }) {
    if (!(await this.prisma.hourlyPlan.findUnique({ where: { id } }))) throw new NotFoundException('Hourly plan not found');
    const plan = await this.prisma.hourlyPlan.update({ where: { id }, data, include: { prices: { include: { vehicleType: typeName } } } });
    await this.audit.log({ actor, action: 'hourly_plan.updated', targetType: 'HourlyPlan', targetId: id, meta: data });
    return plan;
  }

  async setHourlyPrice(actor: AuthUser, planId: string, vehicleTypeId: string, pricePaisa: number) {
    if (!(await this.prisma.hourlyPlan.findUnique({ where: { id: planId } }))) throw new NotFoundException('Hourly plan not found');
    await this.vehicleType(vehicleTypeId);
    const row = await this.prisma.hourlyPlanPrice.upsert({
      where: { planId_vehicleTypeId: { planId, vehicleTypeId } },
      create: { planId, vehicleTypeId, pricePaisa },
      update: { pricePaisa },
      include: { vehicleType: typeName },
    });
    await this.audit.log({ actor, action: 'hourly_plan.price_changed', targetType: 'HourlyPlan', targetId: planId, meta: { vehicleTypeId, pricePaisa } });
    return row;
  }

  async removeHourlyPrice(actor: AuthUser, planId: string, vehicleTypeId: string): Promise<void> {
    const res = await this.prisma.hourlyPlanPrice.deleteMany({ where: { planId, vehicleTypeId } });
    if (res.count === 0) throw new NotFoundException('Price not found');
    await this.audit.log({ actor, action: 'hourly_plan.price_removed', targetType: 'HourlyPlan', targetId: planId, meta: { vehicleTypeId } });
  }

  // ───────────── tour packages ─────────────

  private packageView(p: AdminPackage) {
    const { imageFileId, ...rest } = p;
    return { ...rest, image: fileUrl(imageFileId) };
  }

  async tourPackages(q: Page & { search?: string; cityId?: string; isActive?: boolean }) {
    const where: Prisma.TourPackageWhereInput = {
      ...(q.cityId ? { cityId: q.cityId } : {}),
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.search ? { OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { slug: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.tourPackage.findMany({ where, include: packageInclude, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.tourPackage.count({ where }),
    ]);
    return { items: rows.map((p) => this.packageView(p)), total };
  }

  async tourPackage(id: string) {
    const p = await this.prisma.tourPackage.findUnique({ where: { id }, include: packageInclude });
    if (!p) throw new NotFoundException('Tour package not found');
    return this.packageView(p);
  }

  private static itinerary(items: ItineraryItem[]): Prisma.InputJsonValue {
    const days = items.map((i) => i.day);
    if (new Set(days).size !== days.length) throw new BadRequestException('Each itinerary day can appear only once');
    // Copied field by field: only these three keys are ever stored.
    return [...items].sort((a, b) => a.day - b.day).map((i) => ({ day: i.day, title: i.title, detail: i.detail }));
  }

  async createTourPackage(
    actor: AuthUser,
    data: { cityId: string; title: string; slug?: string; nights: number; days: number; summary: string; itinerary?: ItineraryItem[]; isPopular?: boolean },
  ) {
    await this.city(data.cityId, 'cityId');
    const { itinerary, slug, ...rest } = data;
    if (itinerary?.some((i) => i.day > rest.days)) throw new BadRequestException('The itinerary has a day beyond the length of the package');
    const p = await this.prisma.tourPackage.create({
      // New packages start hidden: there is nothing to sell until at least one price is set.
      data: { ...rest, slug: slug ?? slugify(rest.title), itinerary: ManageCatalogService.itinerary(itinerary ?? []), isActive: false },
      include: packageInclude,
    });
    await this.audit.log({ actor, action: 'tour_package.created', targetType: 'TourPackage', targetId: p.id, meta: { slug: p.slug } });
    return this.packageView(p);
  }

  async updateTourPackage(
    actor: AuthUser,
    id: string,
    data: { cityId?: string; title?: string; slug?: string; nights?: number; days?: number; summary?: string; itinerary?: ItineraryItem[]; isPopular?: boolean; isActive?: boolean },
  ) {
    const current = await this.prisma.tourPackage.findUnique({ where: { id }, include: { _count: { select: { prices: true } } } });
    if (!current) throw new NotFoundException('Tour package not found');
    if (data.cityId) await this.city(data.cityId, 'cityId');
    const { itinerary, ...rest } = data;
    const days = rest.days ?? current.days;
    const nextItinerary = itinerary ?? (Array.isArray(current.itinerary) ? (current.itinerary as unknown as ItineraryItem[]) : []);
    if (nextItinerary.some((i) => i.day > days)) throw new BadRequestException('The itinerary has a day beyond the length of the package');
    if (rest.isActive === true && current._count.prices === 0) throw new ConflictException('Set at least one price before publishing the package');
    const p = await this.prisma.tourPackage.update({
      where: { id },
      data: { ...rest, ...(itinerary ? { itinerary: ManageCatalogService.itinerary(itinerary) } : {}) },
      include: packageInclude,
    });
    await this.audit.log({ actor, action: 'tour_package.updated', targetType: 'TourPackage', targetId: id, meta: { fields: Object.keys(data) } });
    return this.packageView(p);
  }

  /** Removes a package that was never booked. One with bookings is kept for the record; deactivate it instead. */
  async removeTourPackage(actor: AuthUser, id: string): Promise<void> {
    const current = await this.prisma.tourPackage.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Tour package not found');
    if (await this.prisma.booking.count({ where: { tourPackageId: id } })) {
      throw new ConflictException({ statusCode: 409, code: 'IN_USE', message: 'This package has bookings; deactivate it instead' });
    }
    await this.prisma.tourPackage.delete({ where: { id } });
    if (current.imageFileId) await this.storage.remove(current.imageFileId);
    await this.audit.log({ actor, action: 'tour_package.deleted', targetType: 'TourPackage', targetId: id, meta: { slug: current.slug } });
  }

  async setTourPackageImage(actor: AuthUser, id: string, file: Buffer) {
    const current = await this.prisma.tourPackage.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Tour package not found');
    const stored = await this.storage.save(file, { ownerUserId: actor.id, purpose: 'package', visibility: 'PUBLIC', imagesOnly: true });
    await this.prisma.tourPackage.update({ where: { id }, data: { imageFileId: stored.id } });
    if (current.imageFileId) await this.storage.remove(current.imageFileId);
    await this.audit.log({ actor, action: 'tour_package.image_changed', targetType: 'TourPackage', targetId: id });
    return { image: fileUrl(stored.id) };
  }

  async setTourPackagePrice(actor: AuthUser, packageId: string, vehicleTypeId: string, pricePaisa: number) {
    if (!(await this.prisma.tourPackage.findUnique({ where: { id: packageId } }))) throw new NotFoundException('Tour package not found');
    await this.vehicleType(vehicleTypeId);
    const row = await this.prisma.tourPackagePrice.upsert({
      where: { packageId_vehicleTypeId: { packageId, vehicleTypeId } },
      create: { packageId, vehicleTypeId, pricePaisa },
      update: { pricePaisa },
      include: { vehicleType: typeName },
    });
    await this.audit.log({ actor, action: 'tour_package.price_changed', targetType: 'TourPackage', targetId: packageId, meta: { vehicleTypeId, pricePaisa } });
    return row;
  }

  async removeTourPackagePrice(actor: AuthUser, packageId: string, vehicleTypeId: string): Promise<void> {
    const res = await this.prisma.tourPackagePrice.deleteMany({ where: { packageId, vehicleTypeId } });
    if (res.count === 0) throw new NotFoundException('Price not found');
    await this.audit.log({ actor, action: 'tour_package.price_removed', targetType: 'TourPackage', targetId: packageId, meta: { vehicleTypeId } });
  }

  // ───────────── hot deals ─────────────

  /** Every deal, past ones included, newest window first. */
  async hotDeals(q: Page & { status?: HotDealStatus; vehicleId?: string }) {
    const where: Prisma.HotDealWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.vehicleId ? { vehicleId: q.vehicleId } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.hotDeal.findMany({
        where,
        include: { vehicle: { select: { id: true, name: true, plateNumber: true } } },
        orderBy: [{ availableFrom: 'desc' }, { id: 'asc' }],
        take: q.take,
        skip: q.skip,
      }),
      this.prisma.hotDeal.count({ where }),
    ]);
    const ids = [...new Set(rows.flatMap((d) => [d.fromLocationId, d.toLocationId]))];
    const names = new Map((await this.prisma.location.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((l) => [l.id, l.name]));
    const now = new Date();
    return {
      items: rows.map((d) => ({ ...d, from: names.get(d.fromLocationId) ?? null, to: names.get(d.toLocationId) ?? null, isPast: d.availableUntil <= now })),
      total,
    };
  }

  async createHotDeal(actor: AuthUser, data: { vehicleId: string; fromLocationId: string; toLocationId: string; availableFrom: Date; availableUntil: Date; pricePaisa: number }) {
    if (data.fromLocationId === data.toLocationId) throw new BadRequestException('A deal must run between two different locations');
    if (data.pricePaisa <= 0) throw new BadRequestException('The price must be more than zero');
    if (data.availableFrom <= new Date()) throw new BadRequestException('The deal must start in the future');
    if (data.availableUntil <= data.availableFrom) throw new BadRequestException('The deal must end after it starts');
    if (data.availableUntil.getTime() - data.availableFrom.getTime() > MAX_HOT_DEAL_WINDOW_MS) throw new BadRequestException('A deal can be open for at most 24 hours');
    const vehicle = await this.prisma.vehicle.findUnique({ where: { id: data.vehicleId } });
    if (!vehicle || vehicle.status !== 'ACTIVE') throw new BadRequestException('The vehicle must be active');
    const places = await this.prisma.location.findMany({ where: { id: { in: [data.fromLocationId, data.toLocationId] }, isActive: true }, select: { id: true } });
    if (places.length !== 2) throw new BadRequestException('Both locations must exist and be active');
    const deal = await this.prisma.hotDeal.create({ data });
    await this.audit.log({
      actor,
      action: 'hot_deal.created',
      targetType: 'HotDeal',
      targetId: deal.id,
      meta: { vehicleId: deal.vehicleId, pricePaisa: deal.pricePaisa, availableFrom: deal.availableFrom.toISOString(), availableUntil: deal.availableUntil.toISOString() },
    });
    return deal;
  }

  /** Withdraws a deal nobody has taken. A booked deal, or one a customer is checking out, stays. */
  async cancelHotDeal(actor: AuthUser, id: string) {
    return this.prisma.$transaction(async (tx) => {
      // The lock a checkout takes on the vehicle: a hold already being written finishes first and is then counted below.
      const current = await tx.hotDeal.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Hot deal not found');
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'vehicle:' + current.vehicleId}))::text`;
      const open = await tx.booking.count({ where: { hotDealId: id, status: OPEN_BOOKING } });
      const res = open ? { count: 0 } : await tx.hotDeal.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'CANCELLED' } });
      if (res.count === 0) {
        const now = await tx.hotDeal.findUniqueOrThrow({ where: { id } });
        if (now.status === 'CANCELLED' && !open) return now;
        throw new ConflictException({ statusCode: 409, code: 'DEAL_BOOKED', message: 'This deal has been booked and cannot be cancelled' });
      }
      await this.audit.log({ actor, action: 'hot_deal.cancelled', targetType: 'HotDeal', targetId: id }, tx);
      return tx.hotDeal.findUniqueOrThrow({ where: { id } });
    });
  }
}
