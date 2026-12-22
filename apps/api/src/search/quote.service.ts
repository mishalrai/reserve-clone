import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { HotDeal, HourlyPlan, Location, Prisma, Route, ServiceType, TourPackage } from '@prisma/client';
import { addMinutes, DAY, HOUR, ktmParts, MINUTE } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { FareInput, priceBooking, PriceBreakdown, PromoInput, TransportInput } from '../pricing/pricing';
import { Settings, SettingsService } from '../settings/settings.service';

/** Time a vehicle needs after a job before it can start the next one. */
export const TURNAROUND_MIN = 60;

export interface TripRequest {
  service: ServiceType;
  /** A city, airport, hotel or landmark; for packages and hourly hire, the city. */
  pickupLocationId: string;
  destinationLocationId?: string;
  pickupAt: Date;
  returnAt?: Date;
  tourPackageId?: string;
  hourlyPlanId?: string;
  hotDealId?: string;
}

/** Everything about a request that does not depend on which vehicle is chosen. */
export interface TripPlan {
  request: TripRequest;
  service: ServiceType;
  pickup: Location;
  destination: Location | null;
  pickupCityId: string;
  route: Route | null;
  tourPackage: TourPackage | null;
  hourlyPlan: HourlyPlan | null;
  hotDeal: HotDeal | null;
  /** The period the vehicle is taken out of availability, including turnaround. */
  startsAt: Date;
  endsAt: Date;
  /** Expected arrival at the destination, where there is one. */
  etaAt: Date | null;
  pickupDropPaisa: number;
  settings: Settings;
}

export const vehicleForQuote = {
  images: { orderBy: { sortOrder: 'asc' } },
  supplier: true,
  vehicleType: true,
} satisfies Prisma.VehicleInclude;

export type QuoteVehicle = Prisma.VehicleGetPayload<{ include: typeof vehicleForQuote }>;

const cityOf = (l: Location): string => l.cityId ?? l.id;

const bad = (message: string, code = 'INVALID_REQUEST') => new BadRequestException({ statusCode: 400, code, message });

@Injectable()
export class QuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Validates a request and works out its route, period and fixed charges. */
  async plan(request: TripRequest, now = new Date()): Promise<TripPlan> {
    const settings = await this.settings.get();
    const { service, pickupAt, returnAt } = request;

    if (Number.isNaN(pickupAt.getTime())) throw bad('Pickup date and time is required');
    if (ktmParts(pickupAt).minute % 30 !== 0 || pickupAt.getUTCSeconds() !== 0 || pickupAt.getUTCMilliseconds() !== 0) {
      throw bad('Pickup time must be on the hour or half hour');
    }
    if (pickupAt.getTime() < now.getTime() + settings.minLeadMinutes * MINUTE) {
      throw bad(`Pickup must be at least ${settings.minLeadMinutes} minutes from now`, 'TOO_SOON');
    }
    if (pickupAt.getTime() > now.getTime() + settings.maxAdvanceDays * DAY) {
      throw bad(`Pickup cannot be more than ${settings.maxAdvanceDays} days ahead`, 'TOO_FAR');
    }
    const needsReturn = service === 'ROUND_TRIP' || service === 'SELF_DRIVE';
    if (needsReturn) {
      if (!returnAt || Number.isNaN(returnAt.getTime())) throw bad('Return date and time is required');
      if (ktmParts(returnAt).minute % 30 !== 0) throw bad('Return time must be on the hour or half hour');
      if (returnAt.getTime() - pickupAt.getTime() < HOUR) throw bad('Return must be at least one hour after pickup');
      if (returnAt.getTime() - pickupAt.getTime() > 60 * DAY) throw bad('Rentals are limited to 60 days');
    } else if (returnAt) {
      throw bad('This service has no return time');
    }

    const pickup = await this.prisma.location.findFirst({ where: { id: request.pickupLocationId, isActive: true } });
    if (!pickup) throw new NotFoundException('Pickup location not found');
    const pickupCityId = cityOf(pickup);

    let destination: Location | null = null;
    let route: Route | null = null;
    let tourPackage: TourPackage | null = null;
    let hourlyPlan: HourlyPlan | null = null;
    let hotDeal: HotDeal | null = null;
    const startsAt = pickupAt;
    let endsAt: Date;
    let etaAt: Date | null = null;

    const loadDestination = async (id: string | undefined): Promise<Location> => {
      if (!id) throw bad('Destination is required');
      const d = await this.prisma.location.findFirst({ where: { id, isActive: true } });
      if (!d) throw new NotFoundException('Destination not found');
      if (cityOf(d) === pickupCityId) throw bad('Pickup and destination must be in different cities; use hourly hire inside a city');
      return d;
    };
    const loadRoute = (toCityId: string) =>
      this.prisma.route.findFirst({ where: { fromCityId: pickupCityId, toCityId, isActive: true } });

    switch (service) {
      case 'ONE_WAY':
      case 'ROUND_TRIP': {
        destination = await loadDestination(request.destinationLocationId);
        route = await loadRoute(cityOf(destination));
        if (!route) throw bad('We do not serve this route yet', 'ROUTE_NOT_SERVED');
        etaAt = addMinutes(pickupAt, route.durationMin);
        endsAt =
          service === 'ONE_WAY'
            ? addMinutes(pickupAt, route.durationMin + TURNAROUND_MIN)
            : addMinutes(returnAt!, route.durationMin + TURNAROUND_MIN);
        break;
      }
      case 'SELF_DRIVE': {
        if (request.destinationLocationId) throw bad('Self-drive has no destination');
        endsAt = addMinutes(returnAt!, TURNAROUND_MIN);
        break;
      }
      case 'TOUR_PACKAGE': {
        tourPackage = request.tourPackageId
          ? await this.prisma.tourPackage.findFirst({ where: { id: request.tourPackageId, isActive: true } })
          : null;
        if (!tourPackage) throw new NotFoundException('Tour package not found');
        if (tourPackage.cityId !== pickupCityId) throw bad('This package does not start from the selected city');
        // Day trips keep the vehicle for the day; overnight packages until the evening of the last day.
        endsAt = addMinutes(pickupAt, (tourPackage.nights * 24 + 12) * 60 + TURNAROUND_MIN);
        break;
      }
      case 'HOURLY': {
        hourlyPlan = request.hourlyPlanId
          ? await this.prisma.hourlyPlan.findFirst({ where: { id: request.hourlyPlanId, isActive: true } })
          : null;
        if (!hourlyPlan) throw new NotFoundException('Hourly plan not found');
        if (hourlyPlan.cityId !== pickupCityId) throw bad('This plan is not offered in the selected city');
        endsAt = addMinutes(pickupAt, hourlyPlan.hours * 60 + TURNAROUND_MIN);
        break;
      }
      case 'HOT_DEAL': {
        hotDeal = request.hotDealId ? await this.prisma.hotDeal.findUnique({ where: { id: request.hotDealId } }) : null;
        if (!hotDeal || hotDeal.status !== 'ACTIVE') throw new NotFoundException('This deal is no longer available');
        if (hotDeal.fromLocationId !== pickup.id) throw bad('This deal starts from a different location');
        if (pickupAt < hotDeal.availableFrom || pickupAt > hotDeal.availableUntil) {
          throw bad('Pickup time is outside the deal window', 'OUTSIDE_DEAL_WINDOW');
        }
        destination = await this.prisma.location.findUnique({ where: { id: hotDeal.toLocationId } });
        if (!destination) throw new NotFoundException('Destination not found');
        route = await loadRoute(cityOf(destination));
        const minutes = route?.durationMin ?? 6 * 60;
        etaAt = addMinutes(pickupAt, minutes);
        endsAt = addMinutes(pickupAt, minutes + TURNAROUND_MIN);
        break;
      }
      default:
        throw bad('Unknown service');
    }

    return {
      request,
      service,
      pickup,
      destination,
      pickupCityId,
      route,
      tourPackage,
      hourlyPlan,
      hotDeal,
      startsAt,
      endsAt,
      etaAt,
      pickupDropPaisa: pickup.pickupChargePaisa + (destination?.pickupChargePaisa ?? 0),
      settings,
    };
  }

  /** Whether a vehicle may be offered for this plan at all (availability is checked separately). */
  eligible(plan: TripPlan, v: QuoteVehicle): boolean {
    if (v.status !== 'ACTIVE' || !v.supplier.isActive || !v.vehicleType.isActive) return false;
    if (plan.service === 'HOT_DEAL') return v.id === plan.hotDeal!.vehicleId;
    if (v.baseCityId !== plan.pickupCityId) return false;
    return plan.service === 'SELF_DRIVE' ? v.selfDrive && !!v.selfDriveDailyPaisa : v.withDriver;
  }

  /** Prices a set of vehicles for a plan. Vehicles with no applicable fare are left out. */
  /** Pass the transaction client when pricing inside a transaction, so no second connection is needed. */
  async price(plan: TripPlan, vehicles: QuoteVehicle[], promo?: PromoInput | null, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Map<string, PriceBreakdown>> {
    const out = new Map<string, PriceBreakdown>();
    if (!vehicles.length) return out;
    const typeIds = [...new Set(vehicles.map((v) => v.vehicleTypeId))];
    const { request } = plan;

    let routeFares = new Map<string, FareInput>();
    let vehicleFares = new Map<string, FareInput>();
    let typePrices = new Map<string, number>();

    if ((plan.service === 'ONE_WAY' || plan.service === 'ROUND_TRIP') && plan.route) {
      const [fares, overrides] = await Promise.all([
        db.routeFare.findMany({ where: { routeId: plan.route.id, vehicleTypeId: { in: typeIds } } }),
        db.vehicleRouteFare.findMany({ where: { routeId: plan.route.id, vehicleId: { in: vehicles.map((v) => v.id) } } }),
      ]);
      routeFares = new Map(fares.map((f) => [f.vehicleTypeId, f]));
      vehicleFares = new Map(overrides.map((f) => [f.vehicleId, f]));
    } else if (plan.service === 'TOUR_PACKAGE') {
      const rows = await db.tourPackagePrice.findMany({ where: { packageId: plan.tourPackage!.id, vehicleTypeId: { in: typeIds } } });
      typePrices = new Map(rows.map((r) => [r.vehicleTypeId, r.pricePaisa]));
    } else if (plan.service === 'HOURLY') {
      const rows = await db.hourlyPlanPrice.findMany({ where: { planId: plan.hourlyPlan!.id, vehicleTypeId: { in: typeIds } } });
      typePrices = new Map(rows.map((r) => [r.vehicleTypeId, r.pricePaisa]));
    }

    for (const v of vehicles) {
      let transport: TransportInput | null = null;
      switch (plan.service) {
        case 'ONE_WAY': {
          const fare = vehicleFares.get(v.id) ?? routeFares.get(v.vehicleTypeId);
          if (fare) transport = { service: 'ONE_WAY', fare };
          break;
        }
        case 'ROUND_TRIP': {
          const fare = vehicleFares.get(v.id) ?? routeFares.get(v.vehicleTypeId);
          if (fare) {
            transport = {
              service: 'ROUND_TRIP',
              fare,
              dailyWithDriverPaisa: v.vehicleType.dailyWithDriverPaisa,
              pickupAt: request.pickupAt,
              returnAt: request.returnAt!,
              rules: plan.settings,
            };
          }
          break;
        }
        case 'SELF_DRIVE':
          if (v.selfDriveDailyPaisa) {
            transport = { service: 'SELF_DRIVE', dailyPaisa: v.selfDriveDailyPaisa, pickupAt: request.pickupAt, returnAt: request.returnAt! };
          }
          break;
        case 'TOUR_PACKAGE': {
          const p = typePrices.get(v.vehicleTypeId);
          if (p != null) transport = { service: 'TOUR_PACKAGE', packagePaisa: p };
          break;
        }
        case 'HOURLY': {
          const p = typePrices.get(v.vehicleTypeId);
          if (p != null) transport = { service: 'HOURLY', planPaisa: p };
          break;
        }
        case 'HOT_DEAL':
          transport = { service: 'HOT_DEAL', dealPaisa: plan.hotDeal!.pricePaisa };
          break;
      }
      if (!transport) continue;
      out.set(v.id, priceBooking({ transport, pickupDropPaisa: plan.pickupDropPaisa, discountBps: v.discountBps, promo }));
    }
    return out;
  }

  /** Filter that excludes vehicles with a live allocation overlapping the plan's period. */
  freeDuring(plan: Pick<TripPlan, 'startsAt' | 'endsAt'>, now = new Date()): Prisma.VehicleWhereInput {
    return {
      allocations: {
        none: {
          active: true,
          startsAt: { lt: plan.endsAt },
          endsAt: { gt: plan.startsAt },
          // A hold that has run out no longer blocks anyone, even before the sweeper tidies it up.
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      },
    };
  }
}
