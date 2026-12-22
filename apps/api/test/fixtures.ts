import { fromKtm, ktmParts } from '../src/common/time';
import { TestApp } from './helpers';

/** A Kathmandu wall-clock time `days` from today, at the given hour. */
export function ktmAt(days: number, hour = 10, minute = 0): Date {
  const p = ktmParts(new Date(Date.now() + days * 86_400_000));
  return fromKtm(p.year, p.month, p.day, hour, minute);
}

export async function seedCatalog(t: TestApp) {
  const p = t.prisma;
  const supplier = await p.supplier.create({ data: { name: 'Himal Wheels', slug: 'himal-wheels' } });
  const ktm = await p.location.create({ data: { name: 'Kathmandu', district: 'Kathmandu', type: 'CITY', isPopular: true } });
  const pkr = await p.location.create({ data: { name: 'Pokhara', district: 'Kaski', type: 'CITY', isPopular: true } });
  const airport = await p.location.create({
    data: { name: 'Tribhuvan International Airport', district: 'Kathmandu', type: 'AIRPORT', cityId: ktm.id, pickupChargePaisa: 50_000 },
  });
  const hotel = await p.location.create({ data: { name: 'Lakeside Hotel', district: 'Kaski', type: 'HOTEL', cityId: pkr.id } });
  const route = await p.route.create({ data: { fromCityId: ktm.id, toCityId: pkr.id, distanceKm: 200, durationMin: 320 } });
  await p.route.create({ data: { fromCityId: pkr.id, toCityId: ktm.id, distanceKm: 200, durationMin: 320 } });
  const suv = await p.vehicleType.create({ data: { name: 'Car/SUV', slug: 'car-suv', seatMin: 3, seatMax: 4, dailyWithDriverPaisa: 900_000, sortOrder: 1 } });
  const hiace = await p.vehicleType.create({ data: { name: 'Hiace', slug: 'hiace', seatMin: 10, seatMax: 15, dailyWithDriverPaisa: 1_500_000, sortOrder: 2 } });
  await p.routeFare.create({ data: { routeId: route.id, vehicleTypeId: suv.id, oneWayPaisa: 1_200_000, roundTripPaisa: 2_000_000, extraDayPaisa: 400_000 } });

  const vehicle = (name: string, plate: string, extra: Record<string, unknown> = {}) =>
    p.vehicle.create({
      data: {
        supplierId: supplier.id, vehicleTypeId: suv.id, name, plateNumber: plate, engine: 'ELECTRIC', gear: 'AUTOMATIC',
        seats: 4, year: 2025, baseCityId: ktm.id, status: 'ACTIVE', ...extra,
      } as any,
    });
  const car1 = await vehicle('Atlas EV', 'BA 1 PA 1001', { discountBps: 2500 });
  const car2 = await vehicle('Compact SUV', 'BA 1 PA 1002', { year: 2023, engine: 'PETROL' });
  const selfDrive = await vehicle('City Hatch', 'BA 1 PA 1003', { withDriver: false, selfDrive: true, selfDriveDailyPaisa: 1_350_000 });
  const draft = await vehicle('Unlisted', 'BA 1 PA 1004', { status: 'PENDING_REVIEW' });

  const plan = await p.hourlyPlan.create({ data: { cityId: ktm.id, name: '8 Hours / 80 Km', hours: 8, km: 80 } });
  await p.hourlyPlanPrice.create({ data: { planId: plan.id, vehicleTypeId: suv.id, pricePaisa: 500_000 } });
  const pkg = await p.tourPackage.create({
    data: { cityId: ktm.id, title: 'Kathmandu to Kalinchowk', slug: 'kalinchowk', nights: 1, days: 2, summary: 'Two days in the snow', isPopular: true },
  });
  await p.tourPackagePrice.create({ data: { packageId: pkg.id, vehicleTypeId: suv.id, pricePaisa: 1_650_000 } });

  return { supplier, ktm, pkr, airport, hotel, route, suv, hiace, car1, car2, selfDrive, draft, plan, pkg };
}

export type Catalog = Awaited<ReturnType<typeof seedCatalog>>;

export const key = (): string => `test-${Math.random().toString(36).slice(2)}-${Date.now()}`;

export const contact = {
  contactName: 'Sita Sharma',
  contactPhone: '+9779800000000',
  contactEmail: 'sita@example.test',
  pickupPoint: 'Thamel Chowk, near the big tree',
  passengers: 2,
};
