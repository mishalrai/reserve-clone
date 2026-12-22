/**
 * Synthetic catalogue for development and staging.
 *
 *   pnpm --filter @sawari/api db:seed
 *
 * - Idempotent: every record is matched on a natural key and created or refreshed, so running
 *   it twice leaves the same row counts.
 * - Everything here is invented. Place names are real geography; suppliers, hotels, vehicles,
 *   drivers, prices and wording are made up for this project.
 * - Money is integer paisa (Rs 1 = 100 paisa).
 * - Settings are left untouched, so the application defaults apply.
 * - Refuses to run when NODE_ENV=production.
 *
 * Optional environment:
 *   SEED_ADMIN_EMAIL + SEED_ADMIN_PASSWORD   create one SUPER_ADMIN (never overwritten once it exists)
 *   SEED_ADMIN_NAME                          display name for that account
 *   SEED_LOAD_USERS + SEED_LOAD_PASSWORD     create N verified customers load-0001@example.test …
 *                                            for the load scripts in /load (never on production)
 *   SEED_OVERWRITE_CONTENT=true              replace content pages and FAQ answers that staff may have edited
 */
import { hash } from '@node-rs/argon2';
import { EngineType, GearType, LocationType, Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Same parameters as src/auth/password.ts (Argon2id, 19 MiB, 2 iterations, 1 lane).
const ARGON2 = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

const rs = (rupees: number): number => Math.round(rupees * 100);
/** Round a rupee amount to the nearest hundred and return paisa. */
const rsRound = (rupees: number): number => rs(Math.round(rupees / 100) * 100);

const KTM_OFFSET_MIN = 345;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Start of the Kathmandu calendar day containing the instant, as a UTC instant. */
function ktmStartOfDay(d: Date): Date {
  const shifted = new Date(d.getTime() + KTM_OFFSET_MIN * MINUTE);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - KTM_OFFSET_MIN * MINUTE);
}

// ───────────────────────── Locations ─────────────────────────

interface ChildSpec {
  name: string;
  type: Exclude<LocationType, 'CITY'>;
  lat?: number;
  lng?: number;
  /** Rupees added to a trip that starts or ends here. */
  pickupCharge?: number;
  popular?: boolean;
}
interface CitySpec {
  key: string;
  name: string;
  district: string;
  lat: number;
  lng: number;
  popular?: boolean;
  children: ChildSpec[];
}

const CITIES: CitySpec[] = [
  {
    key: 'ktm', name: 'Kathmandu', district: 'Kathmandu', lat: 27.7172, lng: 85.324, popular: true,
    children: [
      { name: 'Tribhuvan International Airport', type: 'AIRPORT', lat: 27.6966, lng: 85.3591, pickupCharge: 500, popular: true },
      { name: 'Juniper Court Hotel, Thamel', type: 'HOTEL', lat: 27.7149, lng: 85.3123 },
      { name: 'Saffron Terrace Inn, Lazimpat', type: 'HOTEL', lat: 27.7226, lng: 85.3207 },
      { name: 'Marigold House, Boudha', type: 'HOTEL', lat: 27.7212, lng: 85.3605 },
      { name: 'Boudhanath Stupa', type: 'LANDMARK', lat: 27.7215, lng: 85.362 },
      { name: 'Kathmandu Durbar Square', type: 'LANDMARK', lat: 27.7045, lng: 85.3076 },
      { name: 'Swayambhunath', type: 'LANDMARK', lat: 27.7149, lng: 85.2904 },
    ],
  },
  {
    key: 'pkr', name: 'Pokhara', district: 'Kaski', lat: 28.2096, lng: 83.9856, popular: true,
    children: [
      { name: 'Pokhara International Airport', type: 'AIRPORT', lat: 28.1996, lng: 84.0147, pickupCharge: 400, popular: true },
      { name: 'Blue Heron Lodge, Lakeside', type: 'HOTEL', lat: 28.2109, lng: 83.9575 },
      { name: 'Machhapuchhre View Retreat', type: 'HOTEL', lat: 28.2227, lng: 83.9512 },
      { name: 'Phewa Lakeside', type: 'LANDMARK', lat: 28.2089, lng: 83.9566 },
      { name: 'Sarangkot Viewpoint', type: 'LANDMARK', lat: 28.2439, lng: 83.9486 },
    ],
  },
  {
    key: 'sau', name: 'Sauraha', district: 'Chitwan', lat: 27.5749, lng: 84.4935, popular: true,
    children: [
      { name: 'Sal Forest Jungle Camp', type: 'HOTEL', lat: 27.5772, lng: 84.4961 },
      { name: 'Rapti Riverside Cottages', type: 'HOTEL', lat: 27.5731, lng: 84.4919 },
      { name: 'Chitwan National Park Gate, Sauraha', type: 'LANDMARK', lat: 27.5724, lng: 84.4947 },
    ],
  },
  {
    key: 'nar', name: 'Narayanghat', district: 'Chitwan', lat: 27.7006, lng: 84.4304,
    children: [
      { name: 'Bharatpur Airport', type: 'AIRPORT', lat: 27.6781, lng: 84.4294, pickupCharge: 300 },
      { name: 'Narayani Bridge Guest House', type: 'HOTEL', lat: 27.7001, lng: 84.4226 },
    ],
  },
  {
    key: 'lum', name: 'Lumbini', district: 'Rupandehi', lat: 27.4833, lng: 83.2767, popular: true,
    children: [
      { name: 'Gautam Buddha International Airport', type: 'AIRPORT', lat: 27.5057, lng: 83.4163, pickupCharge: 400 },
      { name: 'Bodhi Garden Guest House', type: 'HOTEL', lat: 27.4802, lng: 83.2791 },
      { name: 'Maya Devi Temple', type: 'LANDMARK', lat: 27.4695, lng: 83.2758 },
    ],
  },
  {
    key: 'but', name: 'Butwal', district: 'Rupandehi', lat: 27.7006, lng: 83.4484,
    children: [
      { name: 'Tinau Crossing Hotel', type: 'HOTEL', lat: 27.6979, lng: 83.4621 },
      { name: 'Butwal Traffic Chowk', type: 'LANDMARK', lat: 27.7003, lng: 83.4658 },
    ],
  },
  {
    key: 'nag', name: 'Nagarkot', district: 'Bhaktapur', lat: 27.7172, lng: 85.5201,
    children: [
      { name: 'Sunrise Ridge Lodge', type: 'HOTEL', lat: 27.7159, lng: 85.5218 },
      { name: 'Nagarkot View Tower', type: 'LANDMARK', lat: 27.6938, lng: 85.5223 },
    ],
  },
  {
    key: 'bkt', name: 'Bhaktapur', district: 'Bhaktapur', lat: 27.671, lng: 85.4298,
    children: [{ name: 'Bhaktapur Durbar Square', type: 'LANDMARK', lat: 27.6722, lng: 85.4281 }],
  },
  {
    key: 'ban', name: 'Bandipur', district: 'Tanahun', lat: 27.9381, lng: 84.4072,
    children: [{ name: 'Old Bazaar Heritage Inn', type: 'HOTEL', lat: 27.9372, lng: 84.4089 }],
  },
  {
    key: 'dhu', name: 'Dhulikhel', district: 'Kavrepalanchok', lat: 27.6253, lng: 85.5561,
    children: [{ name: 'Terrace Fields Resort', type: 'HOTEL', lat: 27.6221, lng: 85.5527 }],
  },
];

// ───────────────────────── Routes ─────────────────────────

/** [from, to, distance km, driving minutes] — each pair is created in both directions. */
const ROUTE_PAIRS: [string, string, number, number][] = [
  ['ktm', 'pkr', 200, 360],
  ['ktm', 'sau', 165, 300],
  ['ktm', 'nar', 146, 270],
  ['ktm', 'lum', 265, 480],
  ['ktm', 'but', 260, 450],
  ['ktm', 'nag', 32, 90],
  ['ktm', 'bkt', 15, 60],
  ['ktm', 'ban', 145, 270],
  ['ktm', 'dhu', 30, 90],
  ['pkr', 'sau', 150, 270],
  ['pkr', 'nar', 125, 240],
  ['pkr', 'lum', 205, 390],
  ['pkr', 'but', 160, 330],
  ['pkr', 'ban', 75, 150],
  ['sau', 'lum', 160, 270],
  ['sau', 'nar', 17, 30],
  ['nar', 'but', 115, 180],
  ['but', 'lum', 40, 60],
];

// ───────────────────────── Vehicle types and fares ─────────────────────────

interface TypeSpec {
  slug: string;
  name: string;
  seatMin: number;
  seatMax: number;
  /** Rupees per day with a driver. */
  daily: number;
  /** Rupees per km used to derive route fares. */
  perKm: number;
  /** Smallest one-way fare, in rupees. */
  minFare: number;
  sortOrder: number;
}

const TYPES: TypeSpec[] = [
  { slug: 'car-suv', name: 'Car/SUV', seatMin: 3, seatMax: 4, daily: 9_000, perKm: 60, minFare: 2_500, sortOrder: 1 },
  { slug: 'scorpio', name: 'Scorpio', seatMin: 6, seatMax: 7, daily: 12_000, perKm: 80, minFare: 3_500, sortOrder: 2 },
  { slug: 'hiace', name: 'Hiace', seatMin: 10, seatMax: 15, daily: 15_000, perKm: 110, minFare: 5_000, sortOrder: 3 },
  { slug: 'mini-bus', name: 'Mini-Bus', seatMin: 16, seatMax: 25, daily: 22_000, perKm: 150, minFare: 8_000, sortOrder: 4 },
  { slug: 'bus', name: 'Bus', seatMin: 26, seatMax: 40, daily: 32_000, perKm: 210, minFare: 12_000, sortOrder: 5 },
];

function routeFare(t: TypeSpec, distanceKm: number) {
  const oneWay = Math.max(t.minFare, Math.round((distanceKm * t.perKm) / 100) * 100);
  return {
    oneWayPaisa: rs(oneWay),
    // A return within the included days costs less than two single journeys.
    roundTripPaisa: rsRound(oneWay * 1.7),
    extraDayPaisa: rsRound(t.daily * 0.45),
  };
}

// ───────────────────────── Suppliers, vehicles, drivers ─────────────────────────

const SUPPLIERS = [
  { slug: 'tarebhir-motors', name: 'Tarebhir Motors', phone: '+9779800000101', email: 'fleet@tarebhir.example.test' },
  { slug: 'phewa-ridge-rentals', name: 'Phewa Ridge Rentals', phone: '+9779800000102', email: 'desk@phewaridge.example.test' },
  { slug: 'narayani-trail-transport', name: 'Narayani Trail Transport', phone: '+9779800000103', email: 'ops@narayanitrail.example.test' },
];

interface VehicleSpec {
  plate: string;
  name: string;
  supplier: string;
  type: string;
  city: string;
  engine: EngineType;
  gear: GearType;
  seats: number;
  year: number;
  color: string;
  withDriver?: boolean;
  /** Rupees per day; makes the vehicle available for self-drive. */
  selfDrive?: number;
  discountBps?: number;
  features?: string[];
}

const AC = 'Air conditioning';
const USB = 'USB charging';
const CARRIER = 'Roof carrier';
const WIFI = 'Onboard Wi-Fi';
const RECLINE = 'Reclining seats';
const FOURWD = 'Four-wheel drive';
const PA = 'Microphone and speakers';

const VEHICLES: VehicleSpec[] = [
  // Kathmandu
  { plate: 'SW-T-0001', name: 'Atlas EV', supplier: 'tarebhir-motors', type: 'car-suv', city: 'ktm', engine: 'ELECTRIC', gear: 'AUTOMATIC', seats: 4, year: 2025, color: 'Pearl white', discountBps: 1500, features: [AC, USB] },
  { plate: 'SW-T-0002', name: 'Kora Compact', supplier: 'tarebhir-motors', type: 'car-suv', city: 'ktm', engine: 'PETROL', gear: 'MANUAL', seats: 4, year: 2022, color: 'Silver', features: [AC] },
  { plate: 'SW-T-0003', name: 'Sagar Sedan', supplier: 'tarebhir-motors', type: 'car-suv', city: 'ktm', engine: 'PETROL', gear: 'AUTOMATIC', seats: 4, year: 2023, color: 'Graphite', features: [AC, USB] },
  { plate: 'SW-T-0004', name: 'Ridge Crossover', supplier: 'narayani-trail-transport', type: 'car-suv', city: 'ktm', engine: 'DIESEL', gear: 'MANUAL', seats: 4, year: 2021, color: 'Deep blue', features: [AC, CARRIER] },
  { plate: 'SW-T-0005', name: 'Pika City Hatch', supplier: 'tarebhir-motors', type: 'car-suv', city: 'ktm', engine: 'PETROL', gear: 'AUTOMATIC', seats: 4, year: 2024, color: 'Red', withDriver: false, selfDrive: 6_500, features: [AC, USB] },
  { plate: 'SW-T-0006', name: 'Volt Runabout', supplier: 'tarebhir-motors', type: 'car-suv', city: 'ktm', engine: 'ELECTRIC', gear: 'AUTOMATIC', seats: 4, year: 2025, color: 'Sky blue', selfDrive: 8_500, features: [AC, USB] },
  { plate: 'SW-T-0007', name: 'Trailmaster Scorpio', supplier: 'narayani-trail-transport', type: 'scorpio', city: 'ktm', engine: 'DIESEL', gear: 'MANUAL', seats: 7, year: 2023, color: 'Black', features: [AC, FOURWD, CARRIER] },
  { plate: 'SW-T-0008', name: 'Highland Scorpio', supplier: 'tarebhir-motors', type: 'scorpio', city: 'ktm', engine: 'DIESEL', gear: 'MANUAL', seats: 7, year: 2020, color: 'White', discountBps: 1000, features: [AC, CARRIER] },
  { plate: 'SW-T-0009', name: 'Voyager Hiace', supplier: 'tarebhir-motors', type: 'hiace', city: 'ktm', engine: 'DIESEL', gear: 'MANUAL', seats: 14, year: 2022, color: 'White', features: [AC, RECLINE, USB] },
  { plate: 'SW-T-0010', name: 'Current Hiace EV', supplier: 'narayani-trail-transport', type: 'hiace', city: 'ktm', engine: 'ELECTRIC', gear: 'AUTOMATIC', seats: 12, year: 2025, color: 'Mint green', features: [AC, USB, WIFI] },
  { plate: 'SW-T-0011', name: 'Summit Mini-Bus', supplier: 'tarebhir-motors', type: 'mini-bus', city: 'ktm', engine: 'DIESEL', gear: 'MANUAL', seats: 22, year: 2021, color: 'Cream', features: [AC, RECLINE, PA] },
  { plate: 'SW-T-0012', name: 'Valley Coach', supplier: 'narayani-trail-transport', type: 'bus', city: 'ktm', engine: 'DIESEL', gear: 'MANUAL', seats: 35, year: 2019, color: 'Blue and white', features: [AC, RECLINE, PA] },
  // Pokhara
  { plate: 'SW-T-0013', name: 'Lakeshore Sedan', supplier: 'phewa-ridge-rentals', type: 'car-suv', city: 'pkr', engine: 'PETROL', gear: 'MANUAL', seats: 4, year: 2022, color: 'White', features: [AC] },
  { plate: 'SW-T-0014', name: 'Annapurna EV', supplier: 'phewa-ridge-rentals', type: 'car-suv', city: 'pkr', engine: 'ELECTRIC', gear: 'AUTOMATIC', seats: 4, year: 2024, color: 'Teal', discountBps: 2000, features: [AC, USB] },
  { plate: 'SW-T-0015', name: 'Lakeside Hatch', supplier: 'phewa-ridge-rentals', type: 'car-suv', city: 'pkr', engine: 'PETROL', gear: 'MANUAL', seats: 4, year: 2023, color: 'Orange', withDriver: false, selfDrive: 6_000, features: [AC] },
  { plate: 'SW-T-0016', name: 'Seti Crossover', supplier: 'phewa-ridge-rentals', type: 'car-suv', city: 'pkr', engine: 'DIESEL', gear: 'AUTOMATIC', seats: 4, year: 2024, color: 'Grey', selfDrive: 9_000, features: [AC, USB, CARRIER] },
  { plate: 'SW-T-0017', name: 'Ridgeline Scorpio', supplier: 'phewa-ridge-rentals', type: 'scorpio', city: 'pkr', engine: 'DIESEL', gear: 'MANUAL', seats: 7, year: 2022, color: 'Silver', features: [AC, FOURWD] },
  { plate: 'SW-T-0018', name: 'Fishtail Hiace', supplier: 'phewa-ridge-rentals', type: 'hiace', city: 'pkr', engine: 'DIESEL', gear: 'MANUAL', seats: 14, year: 2021, color: 'White', features: [AC, RECLINE] },
  { plate: 'SW-T-0019', name: 'Begnas Mini-Bus', supplier: 'phewa-ridge-rentals', type: 'mini-bus', city: 'pkr', engine: 'DIESEL', gear: 'MANUAL', seats: 20, year: 2020, color: 'Cream', discountBps: 500, features: [AC, PA] },
  // Sauraha
  { plate: 'SW-T-0020', name: 'Rapti Sedan', supplier: 'narayani-trail-transport', type: 'car-suv', city: 'sau', engine: 'PETROL', gear: 'MANUAL', seats: 4, year: 2021, color: 'White', features: [AC] },
  { plate: 'SW-T-0021', name: 'Jungle Line Scorpio', supplier: 'narayani-trail-transport', type: 'scorpio', city: 'sau', engine: 'DIESEL', gear: 'MANUAL', seats: 7, year: 2023, color: 'Olive', features: [AC, FOURWD, CARRIER] },
  // Narayanghat
  { plate: 'SW-T-0022', name: 'Terai Hiace', supplier: 'narayani-trail-transport', type: 'hiace', city: 'nar', engine: 'DIESEL', gear: 'MANUAL', seats: 14, year: 2022, color: 'White', features: [AC, RECLINE] },
  { plate: 'SW-T-0023', name: 'Narayani Coach', supplier: 'narayani-trail-transport', type: 'bus', city: 'nar', engine: 'DIESEL', gear: 'MANUAL', seats: 38, year: 2020, color: 'Green and white', features: [AC, PA] },
  // Lumbini and Butwal
  { plate: 'SW-T-0024', name: 'Peace Garden EV', supplier: 'narayani-trail-transport', type: 'car-suv', city: 'lum', engine: 'ELECTRIC', gear: 'AUTOMATIC', seats: 4, year: 2024, color: 'White', features: [AC, USB] },
  { plate: 'SW-T-0025', name: 'Tinau Sedan', supplier: 'narayani-trail-transport', type: 'car-suv', city: 'but', engine: 'PETROL', gear: 'MANUAL', seats: 4, year: 2022, color: 'Silver', features: [AC] },
  { plate: 'SW-T-0026', name: 'Siddhartha Hiace', supplier: 'narayani-trail-transport', type: 'hiace', city: 'but', engine: 'DIESEL', gear: 'MANUAL', seats: 13, year: 2021, color: 'White', features: [AC, RECLINE] },
];

const DRIVERS = [
  { license: 'SEED-LIC-0001', name: 'Bikash Tamang', phone: '+9779800000201', supplier: 'tarebhir-motors' },
  { license: 'SEED-LIC-0002', name: 'Sunita Gurung', phone: '+9779800000202', supplier: 'tarebhir-motors' },
  { license: 'SEED-LIC-0003', name: 'Ramesh Adhikari', phone: '+9779800000203', supplier: 'tarebhir-motors' },
  { license: 'SEED-LIC-0004', name: 'Dipak Pun', phone: '+9779800000204', supplier: 'phewa-ridge-rentals' },
  { license: 'SEED-LIC-0005', name: 'Kamala Thapa', phone: '+9779800000205', supplier: 'phewa-ridge-rentals' },
  { license: 'SEED-LIC-0006', name: 'Santosh Chaudhary', phone: '+9779800000206', supplier: 'narayani-trail-transport' },
  { license: 'SEED-LIC-0007', name: 'Prakash Mahato', phone: '+9779800000207', supplier: 'narayani-trail-transport' },
  { license: 'SEED-LIC-0008', name: 'Nabin Shrestha', phone: '+9779800000208', supplier: null },
];

// ───────────────────────── Hourly plans ─────────────────────────

/** Rupees per vehicle type for [4 h / 40 km, 8 h / 80 km]. */
const HOURLY: Record<string, Record<string, [number, number]>> = {
  ktm: { 'car-suv': [3_500, 6_000], scorpio: [4_500, 8_000], hiace: [6_000, 11_000], 'mini-bus': [9_000, 16_000], bus: [13_000, 23_000] },
  pkr: { 'car-suv': [3_200, 5_500], scorpio: [4_200, 7_500], hiace: [5_500, 10_000], 'mini-bus': [8_500, 15_000] },
};

// ───────────────────────── Tour packages ─────────────────────────

interface PackageSpec {
  slug: string;
  city: string;
  title: string;
  nights: number;
  days: number;
  summary: string;
  popular?: boolean;
  itinerary: { day: number; title: string; detail: string }[];
  /** Rupees per vehicle type for the whole package (vehicle and driver only). */
  prices: Record<string, number>;
}

const PACKAGES: PackageSpec[] = [
  {
    slug: 'kathmandu-valley-heritage-day', city: 'ktm', title: 'Kathmandu Valley Heritage Day', nights: 0, days: 1, popular: true,
    summary: 'A full day with a vehicle and driver between the old royal squares and the great stupas of the valley.',
    itinerary: [
      { day: 1, title: 'Squares and stupas', detail: 'Morning at Kathmandu Durbar Square and Swayambhunath, lunch stop in Patan, afternoon at Boudhanath before the drive back to your hotel.' },
    ],
    prices: { 'car-suv': 6_500, scorpio: 8_500, hiace: 12_000, 'mini-bus': 17_000 },
  },
  {
    slug: 'nagarkot-sunrise-overnight', city: 'ktm', title: 'Nagarkot Sunrise Overnight', nights: 1, days: 2, popular: true,
    summary: 'Drive up to the ridge in the afternoon, wake to the Himalayan sunrise, and return through Bhaktapur.',
    itinerary: [
      { day: 1, title: 'Kathmandu to Nagarkot', detail: 'Afternoon pickup and a slow climb to Nagarkot in time for sunset from the ridge.' },
      { day: 2, title: 'Sunrise and Bhaktapur', detail: 'Early start for the view tower, then down to Bhaktapur Durbar Square before returning to Kathmandu.' },
    ],
    prices: { 'car-suv': 11_500, scorpio: 15_000, hiace: 21_000 },
  },
  {
    slug: 'chitwan-jungle-escape', city: 'ktm', title: 'Chitwan Jungle Escape', nights: 2, days: 3, popular: true,
    summary: 'Three days to Sauraha and back with the vehicle on hand for the park gate, river bank and village visits.',
    itinerary: [
      { day: 1, title: 'Kathmandu to Sauraha', detail: 'Morning departure along the Trishuli valley, arriving in Sauraha by mid-afternoon.' },
      { day: 2, title: 'A day by the park', detail: 'Local transfers to the park gate and the Rapti river; park entry and activities are arranged separately.' },
      { day: 3, title: 'Return to Kathmandu', detail: 'Unhurried breakfast and the drive back, with a lunch stop on the highway.' },
    ],
    prices: { 'car-suv': 26_000, scorpio: 33_000, hiace: 44_000, 'mini-bus': 62_000 },
  },
  {
    slug: 'kathmandu-pokhara-lakeside-break', city: 'ktm', title: 'Kathmandu to Pokhara Lakeside Break', nights: 2, days: 3,
    summary: 'A long weekend by Phewa Lake with the same vehicle and driver throughout.',
    itinerary: [
      { day: 1, title: 'Kathmandu to Pokhara', detail: 'Drive west along the Prithvi Highway with a stop at Bandipur junction, reaching Lakeside in the evening.' },
      { day: 2, title: 'Pokhara at leisure', detail: 'Sunrise at Sarangkot, then the lake shore, caves and viewpoints at your own pace.' },
      { day: 3, title: 'Return to Kathmandu', detail: 'Morning departure and arrival in Kathmandu by late afternoon.' },
    ],
    prices: { 'car-suv': 29_000, scorpio: 37_000, hiace: 49_000, 'mini-bus': 68_000, bus: 95_000 },
  },
  {
    slug: 'lumbini-pilgrimage-circuit', city: 'ktm', title: 'Lumbini Pilgrimage Circuit', nights: 3, days: 4,
    summary: 'Kathmandu to the birthplace of the Buddha and back, with a full day among the monasteries.',
    itinerary: [
      { day: 1, title: 'Kathmandu to Lumbini', detail: 'A long day on the road through Narayanghat and Butwal.' },
      { day: 2, title: 'The sacred garden', detail: 'Maya Devi Temple, the Ashoka pillar and the monastic zone.' },
      { day: 3, title: 'Lumbini to Sauraha', detail: 'Drive east to Sauraha for an evening by the river.' },
      { day: 4, title: 'Return to Kathmandu', detail: 'Back along the Trishuli valley to Kathmandu.' },
    ],
    prices: { 'car-suv': 41_000, scorpio: 52_000, hiace: 69_000, 'mini-bus': 96_000 },
  },
  {
    slug: 'dhulikhel-himalaya-day-trip', city: 'ktm', title: 'Dhulikhel Himalaya Day Trip', nights: 0, days: 1,
    summary: 'A relaxed day out of the valley to the terraces and mountain views of Dhulikhel.',
    itinerary: [
      { day: 1, title: 'Kathmandu, Dhulikhel and back', detail: 'Morning drive via Bhaktapur, a walk to the viewpoint, lunch in Dhulikhel and return before dark.' },
    ],
    prices: { 'car-suv': 5_500, scorpio: 7_500, hiace: 10_500 },
  },
  {
    slug: 'pokhara-sunrise-and-lakes-day', city: 'pkr', title: 'Pokhara Sunrise and Lakes Day', nights: 0, days: 1, popular: true,
    summary: 'Sarangkot at dawn, then Phewa and Begnas lakes with a vehicle waiting at each stop.',
    itinerary: [
      { day: 1, title: 'Sunrise to sunset', detail: 'Pre-dawn pickup for Sarangkot, breakfast back in Lakeside, then the lake circuit and viewpoints through the afternoon.' },
    ],
    prices: { 'car-suv': 5_800, scorpio: 7_800, hiace: 11_000 },
  },
  {
    slug: 'pokhara-bandipur-hill-town-overnight', city: 'pkr', title: 'Pokhara to Bandipur Hill Town Overnight', nights: 1, days: 2,
    summary: 'One night in the old Newari bazaar town on the ridge between Pokhara and Kathmandu.',
    itinerary: [
      { day: 1, title: 'Pokhara to Bandipur', detail: 'Late-morning drive and an afternoon wandering the traffic-free bazaar.' },
      { day: 2, title: 'Return to Pokhara', detail: 'Sunrise from the hilltop and a short drive back to Lakeside.' },
    ],
    prices: { 'car-suv': 12_500, scorpio: 16_000, hiace: 22_500 },
  },
];

// ───────────────────────── Hot deals ─────────────────────────

/** Empty return legs at a fixed price. Windows are computed from the run time (Kathmandu days from today). */
const HOT_DEALS: { plate: string; from: string; to: string; dayOffset: number; fromHour: number; hours: number; price: number }[] = [
  { plate: 'SW-T-0003', from: 'pkr', to: 'ktm', dayOffset: 1, fromHour: 7, hours: 10, price: 6_500 },
  { plate: 'SW-T-0013', from: 'ktm', to: 'pkr', dayOffset: 2, fromHour: 6, hours: 12, price: 6_000 },
  { plate: 'SW-T-0009', from: 'sau', to: 'ktm', dayOffset: 2, fromHour: 8, hours: 8, price: 9_500 },
  { plate: 'SW-T-0021', from: 'ktm', to: 'sau', dayOffset: 3, fromHour: 7, hours: 9, price: 7_000 },
  { plate: 'SW-T-0017', from: 'lum', to: 'pkr', dayOffset: 4, fromHour: 6, hours: 10, price: 8_500 },
];

// ───────────────────────── Content ─────────────────────────

const PAGES: { slug: string; title: string; bodyMd: string }[] = [
  {
    slug: 'how-it-works',
    title: 'How it works',
    bodyMd: `## 1. Tell us about the trip

Choose a service — one way, round trip, self-drive, a tour package, hourly hire or a hot deal — then your pickup place, destination and time. Pickup times are on the hour or the half hour.

## 2. Pick a vehicle

You only see vehicles that are actually free for your dates, each with its full price. Vehicles with a standing discount show both the usual and the reduced price.

## 3. We hold it for you

When you choose a vehicle we reserve it for about six minutes while you fill in your contact and pickup details. Nobody else can take it during that time. If the timer runs out the vehicle goes back on sale and you can simply search again.

## 4. Confirm and pay

Pay online, in full or with an advance, or choose cash where it is offered. Cash bookings are checked by our team before they are confirmed. You will get a confirmation by email and in your account.

## 5. Travel

Your driver's details arrive before the trip. For self-drive rentals, bring the driving licence you uploaded to your account.

## Changing your mind

You can cancel from your account. What comes back to you depends on how far ahead you cancel — see the terms and the questions page for the exact rules.`,
  },
  {
    slug: 'terms',
    title: 'Terms of service',
    bodyMd: `These terms apply to every booking made through Sawari. This staging site runs on sample data and no real journeys are sold on it.

## Bookings

- A vehicle is reserved for about six minutes after you select it. A booking exists only once you have confirmed it within that time.
- Pickup and return times are on the hour or the half hour, Nepal time.
- Prices are shown in Nepalese rupees and include the vehicle, and for driven services the driver and fuel. Tolls, taxes at actual cost, airport entry charges and the driver's night allowance are not included.
- Pickups from an airport carry a small pickup charge, shown before you confirm.
- Cash bookings need confirmation from our team before they are final.

## Payment

You may pay the full amount or an advance when you book. Any balance is due before the journey starts.

## Cancellation and refunds

If you paid in full:

- cancelled 48 hours or more before pickup — 90% of what you paid is refunded;
- cancelled at least 12 hours but less than 48 hours before pickup — 50% is refunded;
- cancelled less than 12 hours before pickup — no refund.

If you paid an advance: the advance is refunded when you cancel 48 hours or more before pickup, and not after that.

Refunds are reviewed by our finance team and returned to the original payment method. A payment that was taken twice or arrived after a booking had lapsed is always returned in full.

## Self-drive

The hirer must hold a valid driving licence, verified in their account before pickup, and is responsible for fuel, tolls, fines and for returning the vehicle on time.

## Our responsibilities

If a confirmed vehicle becomes unavailable we will offer an equivalent or better vehicle, or a full refund.

## Contact

Questions about these terms can be sent through the contact page.`,
  },
  {
    slug: 'privacy',
    title: 'Privacy policy',
    bodyMd: `## What we collect

- Account details: your name, email address, phone number and password (stored only as a one-way hash).
- Booking details: places, times, passengers, contact person and notes you give us.
- Documents you upload for self-drive rentals, such as a driving licence. These are stored privately and are visible only to you and the staff who verify them.
- Payment records: amounts, references and status. We do not store card or bank credentials; online payments are completed on the bank's own page.
- Technical records such as sign-in history and the device used, to keep accounts secure.

## How we use it

To provide the bookings you ask for, to contact you about them, to prevent fraud and misuse, and to meet legal and accounting duties. Marketing messages are sent only if you opt in, and you can opt out at any time.

## Who sees it

The supplier and driver assigned to your booking receive the details they need to carry it out. We do not sell personal information.

## Your choices

You can view and correct your details in your account, remove uploaded documents, sign out other devices and ask us to close your account.

## This staging site

This environment contains sample data only. Please do not enter real personal or payment information here.`,
  },
  {
    slug: 'about',
    title: 'About Sawari',
    bodyMd: `Sawari is a vehicle-booking service for travel in Nepal: city-to-city transfers, round trips, self-drive rentals, vehicle-and-driver tour packages, hourly hire inside a city and discounted empty-leg "hot deals".

Every vehicle belongs to a vetted supplier, every price is shown in full before you commit, and a vehicle you have selected cannot be sold to anyone else while you complete your booking.

This is a staging build populated with invented suppliers, vehicles and prices.`,
  },
  {
    slug: 'contact',
    title: 'Contact us',
    bodyMd: `We are happy to help with a booking, a change of plans or a question about a vehicle.

- **Email:** support@example.test
- **Phone:** +977-0000000000
- **Hours:** every day, 7:00 AM to 9:00 PM Nepal time

If your question is about an existing booking, please include the booking reference so we can find it quickly.

These contact details are placeholders for the staging site.`,
  },
];

const FAQS: { question: string; answer: string }[] = [
  {
    question: 'How long is a vehicle held for me?',
    answer: 'About six minutes from the moment you select it. A countdown is shown on the booking page. If it runs out before you confirm, the vehicle is released and you can search again.',
  },
  {
    question: 'What time can I be picked up?',
    answer: 'Pickup and return times are on the hour or the half hour, Nepal time — for example 6:00 AM or 6:30 AM. Bookings need to be made at least an hour ahead.',
  },
  {
    question: 'What do I get back if I cancel a booking I paid in full?',
    answer: 'Cancel 48 hours or more before pickup and 90% is refunded. Cancel at least 12 hours but less than 48 hours before and 50% is refunded. Inside 12 hours there is no refund.',
  },
  {
    question: 'I only paid an advance. Is it refundable?',
    answer: 'Yes, if you cancel 48 hours or more before pickup. After that the advance is not refunded.',
  },
  {
    question: 'What is included in the price of a trip with a driver?',
    answer: 'The vehicle, a professional driver, fuel, parking and insurance. Road tolls and taxes at actual cost, airport entry charges, extra stops and the driver\'s night allowance for driving between 9:00 PM and 6:00 AM are not included.',
  },
  {
    question: 'Is there an extra charge for airport pickups?',
    answer: 'Yes, a small pickup charge applies when a trip starts or ends at an airport. It is shown as its own line in the price before you confirm.',
  },
  {
    question: 'How does a round trip get priced?',
    answer: 'A round trip has a single fare that covers the journey there and back within two days. Extra days are added at a daily rate, and longer hires are charged by the day.',
  },
  {
    question: 'What do I need for a self-drive rental?',
    answer: 'A valid driving licence uploaded to your account and approved by our team before pickup. Self-drive vehicles are charged per day; fuel, tolls and fines are the hirer\'s responsibility.',
  },
  {
    question: 'Can I pay in cash?',
    answer: 'Where cash is offered, yes. Cash bookings are reviewed by our team and become final once they are confirmed. You can only keep a small number of unpaid bookings open at one time.',
  },
  {
    question: 'What is a hot deal?',
    answer: 'A vehicle that would otherwise travel empty on a fixed route, offered at a fixed reduced price within a set time window. A deal can be booked once, and your pickup time must fall inside its window.',
  },
];

// ───────────────────────── Seeding ─────────────────────────

async function seedLocations(): Promise<Map<string, string>> {
  const cityIds = new Map<string, string>();
  for (const c of CITIES) {
    const base = { type: 'CITY' as const, lat: c.lat, lng: c.lng, isPopular: !!c.popular, isActive: true, cityId: null };
    const city = await prisma.location.upsert({
      where: { name_district: { name: c.name, district: c.district } },
      create: { name: c.name, district: c.district, ...base },
      update: base,
    });
    cityIds.set(c.key, city.id);
    for (const ch of c.children) {
      const data = {
        type: ch.type,
        cityId: city.id,
        lat: ch.lat ?? null,
        lng: ch.lng ?? null,
        pickupChargePaisa: rs(ch.pickupCharge ?? 0),
        isPopular: !!ch.popular,
        isActive: true,
      };
      await prisma.location.upsert({
        where: { name_district: { name: ch.name, district: c.district } },
        create: { name: ch.name, district: c.district, ...data },
        update: data,
      });
    }
  }
  return cityIds;
}

async function seedTypes(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const t of TYPES) {
    const data = { name: t.name, seatMin: t.seatMin, seatMax: t.seatMax, dailyWithDriverPaisa: rs(t.daily), sortOrder: t.sortOrder, isActive: true };
    const row = await prisma.vehicleType.upsert({ where: { slug: t.slug }, create: { slug: t.slug, ...data }, update: data });
    ids.set(t.slug, row.id);
  }
  return ids;
}

async function seedRoutes(cityIds: Map<string, string>, typeIds: Map<string, string>): Promise<void> {
  for (const [a, b, distanceKm, durationMin] of ROUTE_PAIRS) {
    for (const [from, to] of [[a, b], [b, a]]) {
      const fromCityId = cityIds.get(from)!;
      const toCityId = cityIds.get(to)!;
      const route = await prisma.route.upsert({
        where: { fromCityId_toCityId: { fromCityId, toCityId } },
        create: { fromCityId, toCityId, distanceKm, durationMin },
        update: { distanceKm, durationMin, isActive: true },
      });
      for (const t of TYPES) {
        const fare = routeFare(t, distanceKm);
        const vehicleTypeId = typeIds.get(t.slug)!;
        await prisma.routeFare.upsert({
          where: { routeId_vehicleTypeId: { routeId: route.id, vehicleTypeId } },
          create: { routeId: route.id, vehicleTypeId, ...fare },
          update: fare,
        });
      }
    }
  }
}

async function seedSuppliers(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const s of SUPPLIERS) {
    const data = { name: s.name, phone: s.phone, email: s.email, isActive: true };
    const row = await prisma.supplier.upsert({ where: { slug: s.slug }, create: { slug: s.slug, ...data }, update: data });
    ids.set(s.slug, row.id);
  }
  return ids;
}

async function seedVehicles(cityIds: Map<string, string>, typeIds: Map<string, string>, supplierIds: Map<string, string>): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const v of VEHICLES) {
    const data = {
      supplierId: supplierIds.get(v.supplier)!,
      vehicleTypeId: typeIds.get(v.type)!,
      name: v.name,
      engine: v.engine,
      gear: v.gear,
      seats: v.seats,
      year: v.year,
      color: v.color,
      baseCityId: cityIds.get(v.city)!,
      status: 'ACTIVE' as const,
      withDriver: v.withDriver ?? true,
      selfDrive: v.selfDrive != null,
      selfDriveDailyPaisa: v.selfDrive != null ? rs(v.selfDrive) : null,
      discountBps: v.discountBps ?? 0,
      features: v.features ?? [],
    };
    const row = await prisma.vehicle.upsert({ where: { plateNumber: v.plate }, create: { plateNumber: v.plate, ...data }, update: data });
    ids.set(v.plate, row.id);
  }
  return ids;
}

async function seedDrivers(supplierIds: Map<string, string>): Promise<void> {
  const licenseExpiresOn = new Date(Date.UTC(new Date().getUTCFullYear() + 3, 0, 1));
  for (const d of DRIVERS) {
    const data = { fullName: d.name, phone: d.phone, supplierId: d.supplier ? supplierIds.get(d.supplier)! : null, status: 'ACTIVE' as const };
    await prisma.driver.upsert({
      where: { licenseNumber: d.license },
      create: { licenseNumber: d.license, licenseExpiresOn, ...data },
      update: data,
    });
  }
}

async function seedHourly(cityIds: Map<string, string>, typeIds: Map<string, string>): Promise<void> {
  const plans = [
    { hours: 4, km: 40, name: '4 Hours / 40 Km', index: 0 },
    { hours: 8, km: 80, name: '8 Hours / 80 Km', index: 1 },
  ] as const;
  for (const [cityKey, prices] of Object.entries(HOURLY)) {
    const cityId = cityIds.get(cityKey)!;
    for (const p of plans) {
      const plan = await prisma.hourlyPlan.upsert({
        where: { cityId_hours_km: { cityId, hours: p.hours, km: p.km } },
        create: { cityId, hours: p.hours, km: p.km, name: p.name },
        update: { name: p.name, isActive: true },
      });
      for (const [typeSlug, pair] of Object.entries(prices)) {
        const vehicleTypeId = typeIds.get(typeSlug)!;
        const pricePaisa = rs(pair[p.index]);
        await prisma.hourlyPlanPrice.upsert({
          where: { planId_vehicleTypeId: { planId: plan.id, vehicleTypeId } },
          create: { planId: plan.id, vehicleTypeId, pricePaisa },
          update: { pricePaisa },
        });
      }
    }
  }
}

async function seedPackages(cityIds: Map<string, string>, typeIds: Map<string, string>): Promise<void> {
  for (const p of PACKAGES) {
    const data = {
      cityId: cityIds.get(p.city)!,
      title: p.title,
      nights: p.nights,
      days: p.days,
      summary: p.summary,
      itinerary: p.itinerary as unknown as Prisma.InputJsonValue,
      isPopular: !!p.popular,
      isActive: true,
    };
    const pkg = await prisma.tourPackage.upsert({ where: { slug: p.slug }, create: { slug: p.slug, ...data }, update: data });
    for (const [typeSlug, rupees] of Object.entries(p.prices)) {
      const vehicleTypeId = typeIds.get(typeSlug)!;
      const pricePaisa = rs(rupees);
      await prisma.tourPackagePrice.upsert({
        where: { packageId_vehicleTypeId: { packageId: pkg.id, vehicleTypeId } },
        create: { packageId: pkg.id, vehicleTypeId, pricePaisa },
        update: { pricePaisa },
      });
    }
  }
}

/**
 * One open deal per (vehicle, from, to). An open deal has its window moved forward on every
 * run; a deal that has been booked or cancelled is left alone and, once its window has
 * passed, a fresh one is offered.
 */
async function seedHotDeals(cityIds: Map<string, string>, vehicleIds: Map<string, string>, now: Date): Promise<void> {
  const today = ktmStartOfDay(now);
  for (const d of HOT_DEALS) {
    const vehicleId = vehicleIds.get(d.plate)!;
    const fromLocationId = cityIds.get(d.from)!;
    const toLocationId = cityIds.get(d.to)!;
    const availableFrom = new Date(today.getTime() + d.dayOffset * DAY + d.fromHour * HOUR);
    const availableUntil = new Date(availableFrom.getTime() + d.hours * HOUR);
    const data = { availableFrom, availableUntil, pricePaisa: rs(d.price) };

    const same = { vehicleId, fromLocationId, toLocationId };
    const open = await prisma.hotDeal.findFirst({ where: { ...same, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
    if (open) {
      await prisma.hotDeal.update({ where: { id: open.id }, data });
      continue;
    }
    const stillRunning = await prisma.hotDeal.findFirst({ where: { ...same, availableUntil: { gt: now } } });
    if (!stillRunning) await prisma.hotDeal.create({ data: { ...same, ...data } });
  }
}

async function seedPromo(now: Date): Promise<void> {
  const data = {
    description: '10% off your first booking, up to Rs 1,500',
    type: 'PERCENT' as const,
    value: 10,
    maxDiscountPaisa: rs(1_500),
    minAmountPaisa: rs(3_000),
    usageLimit: null,
    perUserLimit: 1,
    serviceTypes: [],
    isActive: true,
    endsAt: new Date(now.getTime() + 365 * DAY),
  };
  // The start date and the usage counter belong to the existing record and are not reset.
  await prisma.promoCode.upsert({ where: { code: 'WELCOME10' }, create: { code: 'WELCOME10', startsAt: now, ...data }, update: data });
}

async function seedContent(overwrite: boolean): Promise<void> {
  for (const p of PAGES) {
    await prisma.contentPage.upsert({
      where: { slug: p.slug },
      create: { slug: p.slug, title: p.title, bodyMd: p.bodyMd, published: true },
      update: overwrite ? { title: p.title, bodyMd: p.bodyMd } : {},
    });
  }
  for (const [i, f] of FAQS.entries()) {
    const existing = await prisma.faq.findFirst({ where: { question: f.question } });
    if (!existing) await prisma.faq.create({ data: { question: f.question, answer: f.answer, sortOrder: i + 1 } });
    else if (overwrite) await prisma.faq.update({ where: { id: existing.id }, data: { answer: f.answer, sortOrder: i + 1 } });
  }
}

/** Creates the first SUPER_ADMIN from the environment. An existing account is never modified. */
async function seedAdmin(): Promise<string> {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email && !password) return 'skipped (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set)';
  if (!email || !password) throw new Error('Set both SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD, or neither');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('SEED_ADMIN_EMAIL is not an email address');
  if (password.length < 12 || password.length > 128) throw new Error('SEED_ADMIN_PASSWORD must be 12 to 128 characters');

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role !== 'SUPER_ADMIN') throw new Error(`${email} already exists with role ${existing.role}; refusing to change it`);
    return 'already exists (left unchanged)';
  }
  await prisma.user.create({
    data: {
      email,
      fullName: process.env.SEED_ADMIN_NAME?.trim() || 'Staging Administrator',
      role: 'SUPER_ADMIN',
      passwordHash: await hash(password, ARGON2),
      emailVerifiedAt: new Date(),
    },
  });
  // No second factor is set here: the account has to enrol one at first sign-in before it can do anything.
  return 'created (must enrol MFA at first sign-in)';
}

/** Verified customers for the load scripts. Existing ones are left alone. */
async function seedLoadUsers(): Promise<string> {
  const raw = process.env.SEED_LOAD_USERS;
  const password = process.env.SEED_LOAD_PASSWORD;
  if (!raw) return 'skipped (SEED_LOAD_USERS not set)';
  const count = Number(raw);
  if (!Number.isInteger(count) || count < 1 || count > 500) throw new Error('SEED_LOAD_USERS must be a whole number from 1 to 500');
  if (!password || password.length < 12) throw new Error('SEED_LOAD_PASSWORD (12+ characters) is required with SEED_LOAD_USERS');

  const emails = Array.from({ length: count }, (_, i) => `load-${String(i + 1).padStart(4, '0')}@example.test`);
  const existing = new Set((await prisma.user.findMany({ where: { email: { in: emails } }, select: { email: true } })).map((u) => u.email));
  const missing = emails.filter((e) => !existing.has(e));
  if (missing.length) {
    // One hash for all of them: these are throwaway accounts sharing a throwaway password.
    const passwordHash = await hash(password, ARGON2);
    const emailVerifiedAt = new Date();
    await prisma.user.createMany({
      data: missing.map((email) => ({ email, fullName: `Load Tester ${email.slice(5, 9)}`, role: 'CUSTOMER' as const, passwordHash, emailVerifiedAt })),
    });
  }
  return `${missing.length} created, ${existing.size} already present`;
}

async function counts(): Promise<Record<string, number>> {
  const [cities, places, routes, routeFares, vehicleTypes, suppliers, vehicles, drivers, hourlyPlans, hourlyPlanPrices, tourPackages, tourPackagePrices, hotDeals, promoCodes, contentPages, faqs, settings, staff] =
    await Promise.all([
      prisma.location.count({ where: { type: 'CITY' } }),
      prisma.location.count({ where: { type: { not: 'CITY' } } }),
      prisma.route.count(),
      prisma.routeFare.count(),
      prisma.vehicleType.count(),
      prisma.supplier.count(),
      prisma.vehicle.count(),
      prisma.driver.count(),
      prisma.hourlyPlan.count(),
      prisma.hourlyPlanPrice.count(),
      prisma.tourPackage.count(),
      prisma.tourPackagePrice.count(),
      prisma.hotDeal.count(),
      prisma.promoCode.count(),
      prisma.contentPage.count(),
      prisma.faq.count(),
      prisma.setting.count(),
      prisma.user.count({ where: { role: { not: 'CUSTOMER' } } }),
    ]);
  return { cities, places, routes, routeFares, vehicleTypes, suppliers, vehicles, drivers, hourlyPlans, hourlyPlanPrices, tourPackages, tourPackagePrices, hotDeals, promoCodes, contentPages, faqs, settings, staff };
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The seed creates synthetic data and must never run with NODE_ENV=production');
  }
  const now = new Date();
  const cityIds = await seedLocations();
  const typeIds = await seedTypes();
  await seedRoutes(cityIds, typeIds);
  const supplierIds = await seedSuppliers();
  const vehicleIds = await seedVehicles(cityIds, typeIds, supplierIds);
  await seedDrivers(supplierIds);
  await seedHourly(cityIds, typeIds);
  await seedPackages(cityIds, typeIds);
  await seedHotDeals(cityIds, vehicleIds, now);
  await seedPromo(now);
  await seedContent(process.env.SEED_OVERWRITE_CONTENT === 'true');
  const admin = await seedAdmin();
  const loadUsers = await seedLoadUsers();

  process.stdout.write(`${JSON.stringify({ seeded: await counts(), superAdmin: admin, loadUsers }, null, 2)}\n`);
}

main()
  .catch((e) => {
    process.stderr.write(`Seed failed: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
