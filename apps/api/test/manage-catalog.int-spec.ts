import { Catalog, seedCatalog } from './fixtures';
import { resetDb, Signed, signInStaff, signUpCustomer, TestApp } from './helpers';
import { ADMIN, API, createManageApp, makeBooking, PNG } from './manage-helpers';

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

describe('catalogue management', () => {
  let t: TestApp;
  let ops: Signed;
  let c: Catalog;

  beforeAll(async () => {
    t = await createManageApp();
  });
  beforeEach(async () => {
    await resetDb(t);
    c = await seedCatalog(t);
    ops = await signInStaff(t, 'OPERATIONS_MANAGER');
  });
  afterAll(() => t.close());

  const audited = (action: string, targetId?: string) => t.prisma.auditLog.count({ where: { action, actorId: ops.id, ...(targetId ? { targetId } : {}) } });

  describe('locations', () => {
    it('creates a city and a place inside it, lists and searches them', async () => {
      const city = await t.http.post(`${ADMIN}/locations`).set(ops.auth).send({ name: ' Chitwan ', district: 'Chitwan', type: 'CITY', isPopular: true }).expect(201);
      expect(city.body).toMatchObject({ name: 'Chitwan', type: 'CITY', cityId: null, isActive: true, isPopular: true });
      const airport = await t.http.post(`${ADMIN}/locations`).set(ops.auth)
        .send({ name: 'Bharatpur Airport', district: 'Chitwan', type: 'AIRPORT', cityId: city.body.id, pickupChargePaisa: 30_000, lat: 27.67, lng: 84.43 }).expect(201);
      expect(airport.body).toMatchObject({ cityId: city.body.id, pickupChargePaisa: 30_000, city: { name: 'Chitwan' } });
      expect(await audited('location.created')).toBe(2);

      const found = await t.http.get(`${ADMIN}/locations`).query({ search: 'bharat' }).set(ops.auth).expect(200);
      expect(found.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
      expect(found.body.items[0].name).toBe('Bharatpur Airport');
      const cities = await t.http.get(`${ADMIN}/locations`).query({ type: 'CITY', pageSize: 2, page: 2 }).set(ops.auth).expect(200);
      expect(cities.body).toMatchObject({ total: 3, page: 2, pageSize: 2 });
      expect(cities.body.items).toHaveLength(1);
    });

    it('a place that is not a city must name a city, and a city cannot have one', async () => {
      const post = (body: object) => t.http.post(`${ADMIN}/locations`).set(ops.auth).send(body);
      await post({ name: 'Somewhere Hotel', district: 'Kaski', type: 'HOTEL' }).expect(400);
      await post({ name: 'Somewhere Hotel', district: 'Kaski', type: 'HOTEL', cityId: c.airport.id }).expect(400);
      await post({ name: 'Somewhere Hotel', district: 'Kaski', type: 'HOTEL', cityId: 'no-such-city' }).expect(400);
      await post({ name: 'Nested City', district: 'Kaski', type: 'CITY', cityId: c.ktm.id }).expect(400);
      await post({ name: 'Somewhere Hotel', district: 'Kaski', type: 'RESORT', cityId: c.pkr.id }).expect(400);
      await post({ name: 'X', district: 'Kaski', type: 'CITY' }).expect(400);
      await post({ name: 'Bad Coordinates', district: 'Kaski', type: 'CITY', lat: 123 }).expect(400);
      await post({ name: 'Bad Charge', district: 'Kaski', type: 'CITY', pickupChargePaisa: 10.5 }).expect(400);
      await post({ name: 'Bad Charge', district: 'Kaski', type: 'CITY', pickupChargePaisa: -1 }).expect(400);
      // The same name in the same district already exists.
      await post({ name: 'Kathmandu', district: 'Kathmandu', type: 'CITY' }).expect(409);
      expect(await t.prisma.location.count()).toBe(4);
    });

    it('refuses fields the caller may not set', async () => {
      for (const extra of [{ id: 'chosen-id' }, { isActive: false }, { createdAt: '2020-01-01' }, { children: [] }]) {
        await t.http.post(`${ADMIN}/locations`).set(ops.auth).send({ name: 'Lumbini', district: 'Rupandehi', type: 'CITY', ...extra }).expect(400);
      }
      for (const extra of [{ id: 'other' }, { type: 'CITY' }, { createdAt: '2020-01-01' }]) {
        await t.http.patch(`${ADMIN}/locations/${c.hotel.id}`).set(ops.auth).send(extra).expect(400);
      }
      expect(await t.prisma.location.count({ where: { name: 'Lumbini' } })).toBe(0);
      expect((await t.prisma.location.findUniqueOrThrow({ where: { id: c.hotel.id } })).type).toBe('HOTEL');
    });

    it('updates, moves between cities, deactivates and reactivates', async () => {
      const res = await t.http.patch(`${ADMIN}/locations/${c.hotel.id}`).set(ops.auth).send({ name: 'Lakeside Grand', cityId: c.ktm.id, pickupChargePaisa: 20_000 }).expect(200);
      expect(res.body).toMatchObject({ name: 'Lakeside Grand', cityId: c.ktm.id, pickupChargePaisa: 20_000 });
      await t.http.patch(`${ADMIN}/locations/${c.hotel.id}`).set(ops.auth).send({ cityId: c.airport.id }).expect(400);
      await t.http.patch(`${ADMIN}/locations/${c.ktm.id}`).set(ops.auth).send({ cityId: c.pkr.id }).expect(400);
      await t.http.patch(`${ADMIN}/locations/nope`).set(ops.auth).send({ name: 'Nowhere' }).expect(404);

      const off = await t.http.post(`${ADMIN}/locations/${c.hotel.id}/deactivate`).set(ops.auth).expect(200);
      expect(off.body.isActive).toBe(false);
      expect(await audited('location.deactivated', c.hotel.id)).toBe(1);
      // No longer offered to customers.
      const pub = await t.http.get(`${API}/locations`).query({ search: 'Lakeside' }).expect(200);
      expect(pub.body.total).toBe(0);
      expect((await t.http.get(`${ADMIN}/locations`).query({ isActive: 'false' }).set(ops.auth).expect(200)).body.total).toBe(1);
      await t.http.patch(`${ADMIN}/locations/${c.hotel.id}`).set(ops.auth).send({ isActive: true }).expect(200);
      await t.http.post(`${ADMIN}/locations/nope/deactivate`).set(ops.auth).expect(404);
    });
  });

  describe('routes and fares', () => {
    let chitwan: { id: string };
    beforeEach(async () => {
      chitwan = await t.prisma.location.create({ data: { name: 'Chitwan', district: 'Chitwan', type: 'CITY' } });
    });

    it('creates one direction or both', async () => {
      const both = await t.http.post(`${ADMIN}/routes`).set(ops.auth).send({ fromCityId: c.ktm.id, toCityId: chitwan.id, distanceKm: 150, durationMin: 300, bothDirections: true }).expect(201);
      expect(both.body.route).toMatchObject({ fromCityId: c.ktm.id, toCityId: chitwan.id, distanceKm: 150, isActive: true });
      expect(both.body.reverse).toMatchObject({ fromCityId: chitwan.id, toCityId: c.ktm.id, distanceKm: 150, durationMin: 300 });
      const one = await t.http.post(`${ADMIN}/routes`).set(ops.auth).send({ fromCityId: c.pkr.id, toCityId: chitwan.id, distanceKm: 140, durationMin: 280 }).expect(201);
      expect(one.body.reverse).toBeNull();
      expect(await t.prisma.route.count()).toBe(5);
      expect(await audited('route.created')).toBe(3);
      // The return leg exists already, so asking for both directions adds only the missing one.
      await t.prisma.route.deleteMany({ where: { fromCityId: c.pkr.id, toCityId: chitwan.id } });
      await t.prisma.route.create({ data: { fromCityId: chitwan.id, toCityId: c.pkr.id, distanceKm: 1, durationMin: 1 } });
      const again = await t.http.post(`${ADMIN}/routes`).set(ops.auth).send({ fromCityId: c.pkr.id, toCityId: chitwan.id, distanceKm: 140, durationMin: 280, bothDirections: true }).expect(201);
      expect(again.body.reverse).toBeNull();
      expect((await t.prisma.route.findFirstOrThrow({ where: { fromCityId: chitwan.id, toCityId: c.pkr.id } })).distanceKm).toBe(1);
    });

    it('rejects routes that make no sense', async () => {
      const post = (body: object) => t.http.post(`${ADMIN}/routes`).set(ops.auth).send(body);
      await post({ fromCityId: c.ktm.id, toCityId: c.ktm.id, distanceKm: 10, durationMin: 10 }).expect(400);
      await post({ fromCityId: c.ktm.id, toCityId: c.airport.id, distanceKm: 10, durationMin: 10 }).expect(400);
      await post({ fromCityId: c.ktm.id, toCityId: 'missing', distanceKm: 10, durationMin: 10 }).expect(400);
      await post({ fromCityId: c.ktm.id, toCityId: chitwan.id, distanceKm: 0, durationMin: 10 }).expect(400);
      await post({ fromCityId: c.ktm.id, toCityId: chitwan.id, distanceKm: 10.5, durationMin: 10 }).expect(400);
      await post({ fromCityId: c.ktm.id, toCityId: chitwan.id, distanceKm: 10, durationMin: 10, isActive: false }).expect(400);
      const again = await post({ fromCityId: c.ktm.id, toCityId: c.pkr.id, distanceKm: 10, durationMin: 10 }).expect(409);
      // Says which route, in words staff can act on, rather than the generic "Already exists".
      expect(again.body).toMatchObject({ statusCode: 409, code: 'ROUTE_EXISTS' });
      expect(again.body.message).toMatch(/route from Kathmandu to Pokhara already exists/i);
      // Nothing half-made when the first leg already exists.
      const both = await post({ fromCityId: c.ktm.id, toCityId: c.pkr.id, distanceKm: 10, durationMin: 10, bothDirections: true }).expect(409);
      expect(both.body.code).toBe('ROUTE_EXISTS');
      expect(await t.prisma.route.count()).toBe(2);
      expect(await t.prisma.auditLog.count({ where: { action: 'route.created' } })).toBe(0);
    });

    it('two simultaneous requests for the same new route: one is created, the other gets the same clear 409', async () => {
      const body = { fromCityId: c.ktm.id, toCityId: chitwan.id, distanceKm: 150, durationMin: 300 };
      const results = await Promise.all([1, 2, 3, 4].map(() => t.http.post(`${ADMIN}/routes`).set(ops.auth).send(body)));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
      for (const r of results.filter((x) => x.status === 409)) {
        expect(r.body.code).toBe('ROUTE_EXISTS');
        expect(r.body.message).toMatch(/Kathmandu to Chitwan already exists/);
      }
      expect(await t.prisma.route.count({ where: body })).toBe(1);
      expect(await t.prisma.auditLog.count({ where: { action: 'route.created' } })).toBe(1);
    });

    it('updates distance and duration, and switches a route off and on', async () => {
      const res = await t.http.patch(`${ADMIN}/routes/${c.route.id}`).set(ops.auth).send({ distanceKm: 205, durationMin: 330, isActive: false }).expect(200);
      expect(res.body).toMatchObject({ distanceKm: 205, durationMin: 330, isActive: false });
      await t.http.patch(`${ADMIN}/routes/${c.route.id}`).set(ops.auth).send({ fromCityId: chitwan.id }).expect(400);
      await t.http.patch(`${ADMIN}/routes/nope`).set(ops.auth).send({ distanceKm: 1 }).expect(404);
      const list = await t.http.get(`${ADMIN}/routes`).query({ isActive: 'false' }).set(ops.auth).expect(200);
      expect(list.body.total).toBe(1);
      expect(list.body.items[0]).toMatchObject({ fromCity: { name: 'Kathmandu' }, toCity: { name: 'Pokhara' } });
      expect(list.body.items[0].fares).toHaveLength(1);
    });

    it('sets, replaces and removes a fare per vehicle type', async () => {
      const url = `${ADMIN}/routes/${c.route.id}/fares/${c.hiace.id}`;
      await t.http.put(url).set(ops.auth).send({ oneWayPaisa: 2_000_000, roundTripPaisa: 3_500_000, extraDayPaisa: 600_000 }).expect(200);
      const second = await t.http.put(url).set(ops.auth).send({ oneWayPaisa: 2_100_000, roundTripPaisa: 3_600_000, extraDayPaisa: 0 }).expect(200);
      expect(second.body).toMatchObject({ oneWayPaisa: 2_100_000, extraDayPaisa: 0, vehicleType: { name: 'Hiace' } });
      expect(await t.prisma.routeFare.count({ where: { routeId: c.route.id } })).toBe(2);
      expect(await audited('route.fare_changed', c.route.id)).toBe(2);

      await t.http.put(url).set(ops.auth).send({ oneWayPaisa: 0, roundTripPaisa: 1, extraDayPaisa: 0 }).expect(400);
      await t.http.put(url).set(ops.auth).send({ oneWayPaisa: 100.5, roundTripPaisa: 1, extraDayPaisa: 0 }).expect(400);
      await t.http.put(url).set(ops.auth).send({ oneWayPaisa: '100', roundTripPaisa: 1, extraDayPaisa: 0 }).expect(400);
      await t.http.put(url).set(ops.auth).send({ oneWayPaisa: 100, roundTripPaisa: 1, extraDayPaisa: 0, routeId: 'other' }).expect(400);
      await t.http.put(`${ADMIN}/routes/nope/fares/${c.hiace.id}`).set(ops.auth).send({ oneWayPaisa: 1, roundTripPaisa: 1, extraDayPaisa: 0 }).expect(404);
      await t.http.put(`${ADMIN}/routes/${c.route.id}/fares/nope`).set(ops.auth).send({ oneWayPaisa: 1, roundTripPaisa: 1, extraDayPaisa: 0 }).expect(404);

      await t.http.delete(url).set(ops.auth).expect(204);
      await t.http.delete(url).set(ops.auth).expect(404);
      expect(await t.prisma.routeFare.count({ where: { routeId: c.route.id } })).toBe(1);
    });
  });

  describe('vehicle types', () => {
    it('creates, lists and updates, including the daily rate', async () => {
      const res = await t.http.post(`${ADMIN}/vehicle-types`).set(ops.auth).send({ name: 'Luxury Coach', seatMin: 20, seatMax: 35, dailyWithDriverPaisa: 3_000_000, sortOrder: 5 }).expect(201);
      expect(res.body).toMatchObject({ name: 'Luxury Coach', slug: 'luxury-coach', isActive: true });
      const upd = await t.http.patch(`${ADMIN}/vehicle-types/${res.body.id}`).set(ops.auth).send({ dailyWithDriverPaisa: 3_200_000, isActive: false }).expect(200);
      expect(upd.body).toMatchObject({ dailyWithDriverPaisa: 3_200_000, isActive: false, slug: 'luxury-coach' });
      const list = await t.http.get(`${ADMIN}/vehicle-types`).set(ops.auth).expect(200);
      expect(list.body.total).toBe(3);
      expect(list.body.items.map((v: { name: string }) => v.name)).toEqual(['Car/SUV', 'Hiace', 'Luxury Coach']);
      expect(list.body.items[0]._count.vehicles).toBe(4);
      // Customers no longer see the deactivated class.
      expect((await t.http.get(`${API}/vehicle-types`).expect(200)).body).toHaveLength(2);
      expect(await audited('vehicle_type.updated', res.body.id)).toBe(1);
    });

    it('validates seats, money and uniqueness', async () => {
      const post = (body: object) => t.http.post(`${ADMIN}/vehicle-types`).set(ops.auth).send(body);
      await post({ name: 'Backwards', seatMin: 9, seatMax: 4, dailyWithDriverPaisa: 1 }).expect(400);
      await post({ name: 'Free', seatMin: 1, seatMax: 4, dailyWithDriverPaisa: 0 }).expect(400);
      await post({ name: 'Rupees', seatMin: 1, seatMax: 4, dailyWithDriverPaisa: 9000.5 }).expect(400);
      await post({ name: 'Slugged', seatMin: 1, seatMax: 4, dailyWithDriverPaisa: 1, slug: 'mine' }).expect(400);
      await post({ name: 'Hiace', seatMin: 1, seatMax: 4, dailyWithDriverPaisa: 1 }).expect(409);
      await t.http.patch(`${ADMIN}/vehicle-types/${c.suv.id}`).set(ops.auth).send({ seatMin: 10 }).expect(400);
      await t.http.patch(`${ADMIN}/vehicle-types/${c.suv.id}`).set(ops.auth).send({ slug: 'renamed' }).expect(400);
      await t.http.patch(`${ADMIN}/vehicle-types/nope`).set(ops.auth).send({ seatMin: 1 }).expect(404);
      expect(await t.prisma.vehicleType.count()).toBe(2);
    });
  });

  describe('hourly plans', () => {
    it('creates a plan, prices it per vehicle type and updates it', async () => {
      const plan = await t.http.post(`${ADMIN}/hourly-plans`).set(ops.auth).send({ cityId: c.pkr.id, name: '4 Hours / 40 Km', hours: 4, km: 40 }).expect(201);
      const priceUrl = `${ADMIN}/hourly-plans/${plan.body.id}/prices/${c.suv.id}`;
      await t.http.put(priceUrl).set(ops.auth).send({ pricePaisa: 300_000 }).expect(200);
      expect((await t.http.put(priceUrl).set(ops.auth).send({ pricePaisa: 320_000 }).expect(200)).body.pricePaisa).toBe(320_000);
      const list = await t.http.get(`${ADMIN}/hourly-plans`).query({ cityId: c.pkr.id }).set(ops.auth).expect(200);
      expect(list.body.total).toBe(1);
      expect(list.body.items[0].prices).toEqual([expect.objectContaining({ pricePaisa: 320_000, vehicleType: { id: c.suv.id, name: 'Car/SUV' } })]);
      const upd = await t.http.patch(`${ADMIN}/hourly-plans/${plan.body.id}`).set(ops.auth).send({ name: 'Half day', isActive: false }).expect(200);
      expect(upd.body).toMatchObject({ name: 'Half day', isActive: false });
      await t.http.delete(priceUrl).set(ops.auth).expect(204);
      await t.http.delete(priceUrl).set(ops.auth).expect(404);
      expect(await audited('hourly_plan.price_changed', plan.body.id)).toBe(2);
    });

    it('validates the plan and its prices', async () => {
      const post = (body: object) => t.http.post(`${ADMIN}/hourly-plans`).set(ops.auth).send(body);
      await post({ cityId: c.airport.id, name: 'At the airport', hours: 4, km: 40 }).expect(400);
      await post({ cityId: c.ktm.id, name: 'Too long', hours: 25, km: 40 }).expect(400);
      await post({ cityId: c.ktm.id, name: 'Same again', hours: 8, km: 80 }).expect(409);
      await post({ cityId: c.ktm.id, name: 'Sneaky', hours: 2, km: 20, isActive: false }).expect(400);
      const url = `${ADMIN}/hourly-plans/${c.plan.id}/prices`;
      await t.http.put(`${url}/${c.hiace.id}`).set(ops.auth).send({ pricePaisa: 0 }).expect(400);
      await t.http.put(`${url}/${c.hiace.id}`).set(ops.auth).send({ pricePaisa: 1, planId: 'other' }).expect(400);
      await t.http.put(`${url}/nope`).set(ops.auth).send({ pricePaisa: 1 }).expect(404);
      await t.http.put(`${ADMIN}/hourly-plans/nope/prices/${c.hiace.id}`).set(ops.auth).send({ pricePaisa: 1 }).expect(404);
      expect(await t.prisma.hourlyPlanPrice.count()).toBe(1);
    });
  });

  describe('tour packages', () => {
    const body = () => ({
      cityId: c.pkr.id,
      title: 'Pokhara Lakes Weekend',
      nights: 2,
      days: 3,
      summary: 'Three lakes in three days',
      itinerary: [
        { day: 2, title: 'Begnas', detail: 'Boating and lunch' },
        { day: 1, title: 'Arrival', detail: 'Check in at Lakeside' },
      ],
    });

    it('creates hidden, prices, publishes, reads, updates and deletes', async () => {
      const made = await t.http.post(`${ADMIN}/tour-packages`).set(ops.auth).send(body()).expect(201);
      expect(made.body).toMatchObject({ slug: 'pokhara-lakes-weekend', isActive: false, image: null });
      expect(made.body.itinerary).toEqual([
        { day: 1, title: 'Arrival', detail: 'Check in at Lakeside' },
        { day: 2, title: 'Begnas', detail: 'Boating and lunch' },
      ]);
      const id = made.body.id as string;
      // Cannot go on sale with no price.
      await t.http.patch(`${ADMIN}/tour-packages/${id}`).set(ops.auth).send({ isActive: true }).expect(409);
      await t.http.put(`${ADMIN}/tour-packages/${id}/prices/${c.suv.id}`).set(ops.auth).send({ pricePaisa: 2_500_000 }).expect(200);
      await t.http.put(`${ADMIN}/tour-packages/${id}/prices/${c.hiace.id}`).set(ops.auth).send({ pricePaisa: 4_000_000 }).expect(200);
      const live = await t.http.patch(`${ADMIN}/tour-packages/${id}`).set(ops.auth).send({ isActive: true, isPopular: true, itinerary: [{ day: 3, title: 'Home', detail: '' }] }).expect(200);
      expect(live.body).toMatchObject({ isActive: true, isPopular: true, itinerary: [{ day: 3, title: 'Home', detail: '' }] });
      expect(live.body.prices.map((p: { pricePaisa: number }) => p.pricePaisa)).toEqual([2_500_000, 4_000_000]);
      expect((await t.http.get(`${API}/tour-packages/pokhara-lakes-weekend`).expect(200)).body.title).toBe('Pokhara Lakes Weekend');

      const one = await t.http.get(`${ADMIN}/tour-packages/${id}`).set(ops.auth).expect(200);
      expect(one.body.prices).toHaveLength(2);
      const list = await t.http.get(`${ADMIN}/tour-packages`).query({ search: 'lakes' }).set(ops.auth).expect(200);
      expect(list.body).toMatchObject({ total: 1, page: 1 });

      await t.http.delete(`${ADMIN}/tour-packages/${id}/prices/${c.hiace.id}`).set(ops.auth).expect(204);
      await t.http.delete(`${ADMIN}/tour-packages/${id}/prices/${c.hiace.id}`).set(ops.auth).expect(404);
      await t.http.delete(`${ADMIN}/tour-packages/${id}`).set(ops.auth).expect(204);
      await t.http.get(`${ADMIN}/tour-packages/${id}`).set(ops.auth).expect(404);
      expect(await t.prisma.tourPackagePrice.count({ where: { packageId: id } })).toBe(0);
      for (const action of ['tour_package.created', 'tour_package.updated', 'tour_package.price_changed', 'tour_package.price_removed', 'tour_package.deleted']) {
        expect(await audited(action, id)).toBeGreaterThan(0);
      }
    });

    it('validates the package and its itinerary', async () => {
      const post = (patch: object) => t.http.post(`${ADMIN}/tour-packages`).set(ops.auth).send({ ...body(), ...patch });
      await post({ cityId: c.hotel.id }).expect(400);
      await post({ days: 0 }).expect(400);
      await post({ slug: 'Has Spaces' }).expect(400);
      await post({ slug: 'kalinchowk' }).expect(409);
      await post({ itinerary: 'day one: arrive' }).expect(400);
      await post({ itinerary: [{ day: 1, title: 'No detail' }] }).expect(400);
      await post({ itinerary: [{ day: 0, title: 'Zero', detail: '' }] }).expect(400);
      await post({ itinerary: [{ day: 1, title: 'Extra', detail: '', html: '<script>alert(1)</script>' }] }).expect(400);
      await post({ itinerary: [{ day: 1, title: 'A', detail: '' }, { day: 1, title: 'B', detail: '' }] }).expect(400);
      await post({ itinerary: [{ day: 4, title: 'Beyond the end', detail: '' }] }).expect(400);
      await post({ isActive: true }).expect(400);
      await post({ imageFileId: 'some-file' }).expect(400);
      await post({ prices: [{ vehicleTypeId: c.suv.id, pricePaisa: 1 }] }).expect(400);
      expect(await t.prisma.tourPackage.count()).toBe(1);
      // Shortening a package below its itinerary is refused too.
      await t.prisma.tourPackage.update({ where: { id: c.pkg.id }, data: { itinerary: [{ day: 2, title: 'Snow', detail: '' }] } });
      await t.http.patch(`${ADMIN}/tour-packages/${c.pkg.id}`).set(ops.auth).send({ days: 1 }).expect(400);
      await t.http.patch(`${ADMIN}/tour-packages/nope`).set(ops.auth).send({ days: 1 }).expect(404);
    });

    it('takes a real image only, stores it publicly and replaces the old one', async () => {
      const url = `${ADMIN}/tour-packages/${c.pkg.id}/image`;
      const first = await t.http.post(url).set(ops.auth).attach('file', PNG, 'cover.png').expect(201);
      expect(first.body.image).toMatch(/^\/api\/v1\/files\//);
      const served = await t.http.get(first.body.image).expect(200);
      expect(served.headers['content-type']).toBe('image/png');
      const stored = await t.prisma.storedFile.findFirstOrThrow();
      expect(stored).toMatchObject({ visibility: 'PUBLIC', purpose: 'package' });

      await t.http.post(url).set(ops.auth).expect(400);
      await t.http.post(url).set(ops.auth).attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'x.png').expect(400);
      await t.http.post(url).set(ops.auth).attach('file', Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'), 'x.pdf').expect(400);
      await t.http.post(`${ADMIN}/tour-packages/nope/image`).set(ops.auth).attach('file', PNG, 'cover.png').expect(404);
      expect(await t.prisma.storedFile.count()).toBe(1);

      await t.http.post(url).set(ops.auth).attach('file', PNG, 'cover2.png').expect(201);
      expect(await t.prisma.storedFile.count()).toBe(1);
      await t.http.get(first.body.image).expect(404);
      expect(await audited('tour_package.image_changed', c.pkg.id)).toBe(2);
    });

    it('keeps a package that has bookings', async () => {
      const customer = await signUpCustomer(t);
      await makeBooking(t, { userId: customer.id, vehicleId: c.car1.id, pickupLocationId: c.ktm.id, serviceType: 'TOUR_PACKAGE', tourPackageId: c.pkg.id });
      const res = await t.http.delete(`${ADMIN}/tour-packages/${c.pkg.id}`).set(ops.auth).expect(409);
      expect(res.body.code).toBe('IN_USE');
      expect(await t.prisma.tourPackage.count()).toBe(1);
    });
  });

  describe('hot deals', () => {
    const deal = (patch: object = {}) => ({ vehicleId: c.car1.id, fromLocationId: c.pkr.id, toLocationId: c.ktm.id, availableFrom: inHours(24), availableUntil: inHours(36), pricePaisa: 600_000, ...patch });
    const post = (patch: object = {}) => t.http.post(`${ADMIN}/hot-deals`).set(ops.auth).send(deal(patch));

    it('creates a deal and lists every deal, past ones included', async () => {
      const made = await post().expect(201);
      expect(made.body).toMatchObject({ status: 'ACTIVE', pricePaisa: 600_000, vehicleId: c.car1.id });
      await t.prisma.hotDeal.create({
        data: { vehicleId: c.car2.id, fromLocationId: c.ktm.id, toLocationId: c.pkr.id, availableFrom: new Date(Date.now() - 72 * 3_600_000), availableUntil: new Date(Date.now() - 60 * 3_600_000), pricePaisa: 1 },
      });
      const list = await t.http.get(`${ADMIN}/hot-deals`).set(ops.auth).expect(200);
      expect(list.body.total).toBe(2);
      expect(list.body.items.map((d: { isPast: boolean }) => d.isPast)).toEqual([false, true]);
      expect(list.body.items[0]).toMatchObject({ from: 'Pokhara', to: 'Kathmandu', vehicle: { name: 'Atlas EV' } });
      expect((await t.http.get(`${ADMIN}/hot-deals`).query({ vehicleId: c.car2.id }).set(ops.auth).expect(200)).body.total).toBe(1);
      expect(await audited('hot_deal.created', made.body.id)).toBe(1);
      // Customers see only the open one.
      expect((await t.http.get(`${API}/hot-deals`).expect(200)).body.total).toBe(1);
    });

    it('validates the vehicle, the places, the window and the price', async () => {
      await post({ vehicleId: c.draft.id }).expect(400);
      await post({ vehicleId: 'missing' }).expect(400);
      await post({ toLocationId: c.pkr.id }).expect(400);
      await post({ toLocationId: 'missing' }).expect(400);
      await post({ availableFrom: inHours(-1) }).expect(400);
      await post({ availableFrom: inHours(-30), availableUntil: inHours(-20) }).expect(400);
      await post({ availableUntil: inHours(24) }).expect(400);
      await post({ availableUntil: inHours(12) }).expect(400);
      await post({ availableUntil: inHours(48.1) }).expect(400);
      await post({ availableFrom: 'tomorrow' }).expect(400);
      await post({ pricePaisa: 0 }).expect(400);
      await post({ pricePaisa: -5 }).expect(400);
      await post({ pricePaisa: 99.9 }).expect(400);
      await post({ status: 'BOOKED' }).expect(400);
      await post({ id: 'chosen' }).expect(400);
      await t.prisma.location.update({ where: { id: c.pkr.id }, data: { isActive: false } });
      await post().expect(400);
      expect(await t.prisma.hotDeal.count()).toBe(0);
      // Exactly 24 hours is allowed.
      await t.prisma.location.update({ where: { id: c.pkr.id }, data: { isActive: true } });
      const from = new Date(Date.now() + 3_600_000);
      await post({ availableFrom: from.toISOString(), availableUntil: new Date(from.getTime() + 86_400_000).toISOString() }).expect(201);
    });

    it('cancels an open deal, but never one that is booked or being checked out', async () => {
      const open = await post().expect(201);
      const cancelled = await t.http.post(`${ADMIN}/hot-deals/${open.body.id}/cancel`).set(ops.auth).expect(200);
      expect(cancelled.body.status).toBe('CANCELLED');
      // Asking again is harmless and is not logged twice.
      await t.http.post(`${ADMIN}/hot-deals/${open.body.id}/cancel`).set(ops.auth).expect(200);
      expect(await audited('hot_deal.cancelled', open.body.id)).toBe(1);

      const booked = await post({ vehicleId: c.car2.id }).expect(201);
      await t.prisma.hotDeal.update({ where: { id: booked.body.id }, data: { status: 'BOOKED' } });
      const res = await t.http.post(`${ADMIN}/hot-deals/${booked.body.id}/cancel`).set(ops.auth).expect(409);
      expect(res.body.code).toBe('DEAL_BOOKED');

      const held = await post({ vehicleId: c.selfDrive.id }).expect(201);
      const customer = await signUpCustomer(t);
      await makeBooking(t, { userId: customer.id, vehicleId: c.selfDrive.id, pickupLocationId: c.pkr.id, serviceType: 'HOT_DEAL', status: 'HELD', hotDealId: held.body.id });
      await t.http.post(`${ADMIN}/hot-deals/${held.body.id}/cancel`).set(ops.auth).expect(409);
      expect((await t.prisma.hotDeal.findUniqueOrThrow({ where: { id: held.body.id } })).status).toBe('ACTIVE');
      await t.http.post(`${ADMIN}/hot-deals/nope/cancel`).set(ops.auth).expect(404);
    });
  });
});
