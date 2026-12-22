import { Injectable } from '@nestjs/common';
import { EngineType, Prisma } from '@prisma/client';
import { publicVehicle, serviceTerms } from '../catalog/views';
import { PrismaService } from '../prisma/prisma.service';
import { QuoteService, TripRequest, vehicleForQuote } from './quote.service';

export type SearchSort = 'price_asc' | 'price_desc' | 'year_desc' | 'year_asc';

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly quotes: QuoteService,
  ) {}

  /**
   * Vehicles that can actually be booked for the request, each with its price.
   * Prices depend on per-vehicle fares, so sorting and paging happen after pricing; the
   * candidate set is bounded by city, class and availability and stays small.
   */
  async search(request: TripRequest, opts: { vehicleTypeId?: string; engines?: EngineType[]; sort?: SearchSort; take: number; skip: number }) {
    const plan = await this.quotes.plan(request);
    const where: Prisma.VehicleWhereInput = {
      status: 'ACTIVE',
      supplier: { isActive: true },
      ...(plan.service === 'HOT_DEAL' ? { id: plan.hotDeal!.vehicleId } : { baseCityId: plan.pickupCityId }),
      ...(opts.vehicleTypeId ? { vehicleTypeId: opts.vehicleTypeId } : {}),
      ...(opts.engines?.length ? { engine: { in: opts.engines } } : {}),
      ...(plan.service === 'SELF_DRIVE' ? { selfDrive: true } : { withDriver: true }),
      ...this.quotes.freeDuring(plan),
    };
    const candidates = (await this.prisma.vehicle.findMany({ where, include: vehicleForQuote, take: 500 })).filter((v) => this.quotes.eligible(plan, v));
    const prices = await this.quotes.price(plan, candidates);
    const priced = candidates.filter((v) => prices.has(v.id)).map((v) => ({ v, price: prices.get(v.id)! }));

    const sort = opts.sort ?? 'price_asc';
    priced.sort((a, b) => {
      switch (sort) {
        case 'price_desc': return b.price.totalPaisa - a.price.totalPaisa || a.v.id.localeCompare(b.v.id);
        case 'year_desc': return b.v.year - a.v.year || a.price.totalPaisa - b.price.totalPaisa;
        case 'year_asc': return a.v.year - b.v.year || a.price.totalPaisa - b.price.totalPaisa;
        default: return a.price.totalPaisa - b.price.totalPaisa || a.v.id.localeCompare(b.v.id);
      }
    });

    const terms = serviceTerms(plan.service);
    return {
      summary: {
        service: plan.service,
        pickup: { id: plan.pickup.id, name: plan.pickup.name },
        destination: plan.destination ? { id: plan.destination.id, name: plan.destination.name } : null,
        pickupAt: request.pickupAt,
        returnAt: request.returnAt ?? null,
        etaAt: plan.etaAt,
        distanceKm: plan.route?.distanceKm ?? null,
        tourPackage: plan.tourPackage ? { id: plan.tourPackage.id, title: plan.tourPackage.title } : null,
        hourlyPlan: plan.hourlyPlan ? { id: plan.hourlyPlan.id, name: plan.hourlyPlan.name } : null,
      },
      terms,
      total: priced.length,
      items: priced.slice(opts.skip, opts.skip + opts.take).map(({ v, price }) => ({ vehicle: publicVehicle(v), price })),
    };
  }
}
