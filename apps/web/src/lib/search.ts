import { isHalfHour, parseIso } from './time';
import type { EngineType, ServiceType, SortKey } from './types';

/** The five searchable services and how they appear in URLs and on the search card. */
export const SERVICES = {
  'one-way': { api: 'ONE_WAY', label: 'One Way', group: 'trips' },
  'round-trip': { api: 'ROUND_TRIP', label: 'Round Trip', group: 'trips' },
  'self-drive': { api: 'SELF_DRIVE', label: 'Self Drive', group: 'trips' },
  package: { api: 'TOUR_PACKAGE', label: 'Packages', group: 'tours' },
  hourly: { api: 'HOURLY', label: 'By The Hour', group: 'tours' },
} as const satisfies Record<string, { api: ServiceType; label: string; group: 'trips' | 'tours' }>;

export type ServiceSlug = keyof typeof SERVICES;

export const SERVICE_LABEL: Record<ServiceType, string> = {
  ONE_WAY: 'One way',
  ROUND_TRIP: 'Round trip',
  SELF_DRIVE: 'Self drive',
  TOUR_PACKAGE: 'Tour package',
  HOURLY: 'By the hour',
  HOT_DEAL: 'Hot deal',
};

export const slugOf = (service: ServiceType): ServiceSlug | null =>
  (Object.keys(SERVICES) as ServiceSlug[]).find((s) => SERVICES[s].api === service) ?? null;

export const ENGINES: { value: EngineType; label: string }[] = [
  { value: 'PETROL', label: 'Petrol' },
  { value: 'DIESEL', label: 'Diesel' },
  { value: 'ELECTRIC', label: 'Electric' },
];
export const ENGINE_LABEL: Record<EngineType, string> = { PETROL: 'Petrol', DIESEL: 'Diesel', ELECTRIC: 'Electric' };

/** The API takes exactly one `sort`, so these are four choices of one setting, not two settings. */
export const SORTS: { value: SortKey; label: string }[] = [
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'year_desc', label: 'Year: newest first' },
  { value: 'year_asc', label: 'Year: oldest first' },
];

/** Everything a search needs. It lives in the URL, so a results page can be shared or reloaded. */
export interface SearchState {
  service: ServiceSlug;
  from: string;
  to?: string;
  pickupAt: string;
  returnAt?: string;
  packageId?: string;
  planId?: string;
  vehicleTypeId?: string;
  engine: EngineType[];
  sort: SortKey;
  page: number;
}

const isEngine = (v: string): v is EngineType => v === 'PETROL' || v === 'DIESEL' || v === 'ELECTRIC';
const isSort = (v: string | null): v is SortKey => v === 'price_asc' || v === 'price_desc' || v === 'year_desc' || v === 'year_asc';
const idLike = (v: string | null): string | undefined => (v && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : undefined);

export function parseSearch(q: URLSearchParams): { state: SearchState | null; problem: string | null } {
  const service = q.get('service') as ServiceSlug | null;
  if (!service || !(service in SERVICES)) return { state: null, problem: 'Choose a service to search.' };
  const from = idLike(q.get('from'));
  if (!from) return { state: null, problem: service === 'package' || service === 'hourly' ? 'Choose a city to search.' : 'Choose a pickup location to search.' };
  const pickup = parseIso(q.get('pickupAt'));
  if (!pickup || !isHalfHour(pickup)) return { state: null, problem: 'Choose a pickup date and time to search.' };
  const ret = parseIso(q.get('returnAt'));
  const needsReturn = service === 'round-trip' || service === 'self-drive';
  if (needsReturn && (!ret || !isHalfHour(ret))) return { state: null, problem: 'Choose a return date and time to search.' };
  const to = idLike(q.get('to'));
  if ((service === 'one-way' || service === 'round-trip') && !to) return { state: null, problem: 'Choose a destination to search.' };
  const packageId = idLike(q.get('package'));
  if (service === 'package' && !packageId) return { state: null, problem: 'Choose a package to search.' };
  const planId = idLike(q.get('plan'));
  if (service === 'hourly' && !planId) return { state: null, problem: 'Choose an hourly plan to search.' };
  const sort = q.get('sort');
  const page = Number(q.get('page') ?? '1');
  return {
    problem: null,
    state: {
      service,
      from,
      to: service === 'one-way' || service === 'round-trip' ? to : undefined,
      pickupAt: pickup.toISOString(),
      returnAt: needsReturn && ret ? ret.toISOString() : undefined,
      packageId: service === 'package' ? packageId : undefined,
      planId: service === 'hourly' ? planId : undefined,
      vehicleTypeId: idLike(q.get('type')),
      engine: (q.get('engine') ?? '').split(',').filter(isEngine),
      sort: isSort(sort) ? sort : 'price_asc',
      page: Number.isInteger(page) && page >= 1 ? page : 1,
    },
  };
}

/**
 * Whatever a search link does say, when it is not a complete search (typically: no date yet).
 * Used to pre-fill the form instead of starting the customer from nothing.
 */
export interface PartialSearch {
  service?: ServiceSlug;
  from?: string;
  to?: string;
  packageId?: string;
  planId?: string;
  vehicleTypeId?: string;
}

export function partialSearch(q: URLSearchParams): PartialSearch {
  const raw = q.get('service');
  const service = raw && raw in SERVICES ? (raw as ServiceSlug) : undefined;
  return {
    service,
    from: idLike(q.get('from')),
    to: service === 'one-way' || service === 'round-trip' ? idLike(q.get('to')) : undefined,
    packageId: service === 'package' ? idLike(q.get('package')) : undefined,
    planId: service === 'hourly' ? idLike(q.get('plan')) : undefined,
    vehicleTypeId: idLike(q.get('type')),
  };
}

/** A link to the search page with the trip filled in but no date: the form opens asking for one. */
export function searchFormHref(p: PartialSearch): string {
  const q = new URLSearchParams();
  if (p.service) q.set('service', p.service);
  if (p.from) q.set('from', p.from);
  if (p.to) q.set('to', p.to);
  if (p.packageId) q.set('package', p.packageId);
  if (p.planId) q.set('plan', p.planId);
  if (p.vehicleTypeId) q.set('type', p.vehicleTypeId);
  return `/search?${q.toString()}`;
}

export function searchHref(s: SearchState): string {
  const q = new URLSearchParams();
  q.set('service', s.service);
  q.set('from', s.from);
  if (s.to) q.set('to', s.to);
  q.set('pickupAt', s.pickupAt);
  if (s.returnAt) q.set('returnAt', s.returnAt);
  if (s.packageId) q.set('package', s.packageId);
  if (s.planId) q.set('plan', s.planId);
  if (s.vehicleTypeId) q.set('type', s.vehicleTypeId);
  if (s.engine.length) q.set('engine', s.engine.join(','));
  if (s.sort !== 'price_asc') q.set('sort', s.sort);
  if (s.page > 1) q.set('page', String(s.page));
  return `/search?${q.toString()}`;
}

/** The trip itself, as the search and hold endpoints expect it. */
export function tripFields(s: SearchState) {
  return {
    service: SERVICES[s.service].api,
    pickupLocationId: s.from,
    destinationLocationId: s.to,
    pickupAt: s.pickupAt,
    returnAt: s.returnAt,
    tourPackageId: s.packageId,
    hourlyPlanId: s.planId,
  };
}

/** Plain-language versions of the API's refusal codes for search and holds. */
export function tripErrorMessage(code: string | null, fallback: string): string {
  switch (code) {
    case 'ROUTE_NOT_SERVED':
      return 'We do not run this route yet. Try a nearby city, or call us and we will arrange it.';
    case 'TOO_SOON':
      return 'That pickup time is too close. Please choose a later time.';
    case 'TOO_FAR':
      return 'That date is further ahead than we take bookings for. Please choose an earlier date.';
    case 'OUTSIDE_DEAL_WINDOW':
      return 'That time is outside the hours this deal is offered. Choose a time inside the deal window.';
    case 'UNAVAILABLE':
      return 'Someone has just taken this vehicle for that time. Please pick another one.';
    case 'TOO_MANY_HOLDS':
      return 'You already have reservations open in checkout. Finish or let them expire before starting another.';
    case 'TOO_MANY_UNPAID':
      return 'You have several bookings that are not paid yet. Complete or cancel one in My bookings before booking another.';
    default:
      return fallback;
  }
}
