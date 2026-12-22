/** Shapes returned by the Sawari API (apps/api controllers are the source of truth). */

export type ServiceType = 'ONE_WAY' | 'ROUND_TRIP' | 'SELF_DRIVE' | 'TOUR_PACKAGE' | 'HOURLY' | 'HOT_DEAL';
export type EngineType = 'PETROL' | 'DIESEL' | 'ELECTRIC';
export type SortKey = 'price_asc' | 'price_desc' | 'year_desc' | 'year_asc';
export type PaymentMethod = 'CASH' | 'CONNECT_IPS' | 'CARD';
export type PaymentPlan = 'FULL' | 'ADVANCE';
export type BookingStatus =
  | 'HELD'
  | 'PENDING_PAYMENT'
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REJECTED'
  | 'NO_SHOW';
export type PaymentStatus = 'INITIATED' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'EXPIRED';

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LocationRef {
  id: string;
  name: string;
  district: string;
  type: 'CITY' | 'AIRPORT' | 'HOTEL' | 'LANDMARK';
  cityId: string | null;
}

export interface VehicleType {
  id: string;
  name: string;
  slug: string;
  seatMin: number;
  seatMax: number;
}

export interface Vehicle {
  id: string;
  name: string;
  vehicleType: { id: string; name: string };
  engine: EngineType;
  gear: 'MANUAL' | 'AUTOMATIC';
  seats: number;
  year: number;
  color: string | null;
  features: string[];
  images: (string | null)[];
  supplier: { name: string; logo: string | null };
}

export interface Price {
  transportPaisa: number;
  pickupDropPaisa: number;
  discountPaisa: number;
  promoDiscountPaisa: number;
  totalPaisa: number;
  basis?: string;
  days?: number;
}

export interface ServiceTerms {
  badges: string[];
  inclusions: string[];
  exclusions: string[];
}

export interface SearchSummary {
  service: ServiceType;
  pickup: { id: string; name: string };
  destination: { id: string; name: string } | null;
  pickupAt: string;
  returnAt: string | null;
  etaAt: string | null;
  distanceKm: number | null;
  tourPackage: { id: string; title: string } | null;
  hourlyPlan: { id: string; name: string } | null;
}

export interface SearchResult extends Paged<{ vehicle: Vehicle; price: Price }> {
  summary: SearchSummary;
  terms: ServiceTerms;
}

export interface TourPackage {
  id: string;
  cityId: string;
  title: string;
  slug: string;
  nights: number;
  days: number;
  summary: string;
  image: string | null;
  fromPaisa: number | null;
}

export interface HourlyPlan {
  id: string;
  cityId: string;
  name: string;
  hours: number;
  km: number;
}

export interface HourlyClass {
  vehicleType: { id: string; name: string; seatMin: number; seatMax: number };
  sample: { name: string; engine: EngineType; year: number; image: string | null };
  fromPaisa: number | null;
}

export interface HotDeal {
  id: string;
  from?: LocationRef;
  to?: LocationRef;
  availableFrom: string;
  availableUntil: string;
  pricePaisa: number;
  vehicle: Vehicle;
}

export interface HotDealsResult extends Paged<HotDeal> {
  routes: { from?: LocationRef; to?: LocationRef; count: number }[];
}

export interface Booking {
  id: string;
  reference: string;
  status: BookingStatus;
  serviceType: ServiceType;
  pickup: { id: string; name: string };
  destination: { id: string; name: string } | null;
  pickupAt: string;
  returnAt: string | null;
  etaAt: string | null;
  tourPackageId: string | null;
  packageTitle: string | null;
  hourlyPlanId: string | null;
  hourlyPlanName: string | null;
  hotDealId: string | null;
  passengers: number | null;
  contact: { name: string | null; phone: string | null; email: string | null };
  pickupPoint: string | null;
  dropoffPoint: string | null;
  flightNumber: string | null;
  notes: string | null;
  vehicle: Vehicle;
  terms: ServiceTerms;
  price: Price;
  /** The promo code applied to this booking, as typed; null when there is none. */
  promoCode: string | null;
  payment: {
    method: PaymentMethod | null;
    plan: PaymentPlan | null;
    duePaisa: number;
    paidPaisa: number;
    refundedPaisa: number;
    balancePaisa: number;
  };
  holdExpiresAt: string | null;
  driver: { name: string; phone: string } | null;
  refunds: { id: string; amountPaisa: number; status: string; createdAt: string }[];
  timeline: { status: BookingStatus; at: string }[];
  cancelReason: string | null;
  createdAt: string;
}

export interface CancellationQuote {
  refundPaisa: number;
  refundPercent: number;
  hoursBeforePickup: number;
  rule: string;
  allowed: boolean;
}

export interface PaymentRedirect {
  paymentId: string;
  txnId: string;
  amountPaisa: number;
  redirect: { url: string; method: 'POST'; fields: Record<string, string> };
}

export interface PaymentRow {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amountPaisa: number;
  createdAt: string;
  verifiedAt: string | null;
}

export interface VerifyResult {
  paymentId: string;
  status: PaymentStatus;
  bookingId: string;
  amountPaisa: number;
}

export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  fullName: string;
  role: string;
  hasPassword: boolean;
  marketingOptIn: boolean;
  mfaEnrolled: boolean;
  mfaVerified: boolean;
}

export interface SessionTokens {
  accessToken: string;
  expiresIn: number;
  mfaRequired?: boolean;
  mfaEnrolled?: boolean;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  data: { bookingId?: string } | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationList extends Paged<NotificationItem> {
  unread: number;
}

export interface UserDocument {
  id: string;
  type: 'DRIVING_LICENSE' | 'NATIONAL_ID' | 'PASSPORT';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  number: string | null;
  expiresOn: string | null;
  reviewNote: string | null;
  createdAt: string;
  file: string;
}

export interface SessionRow {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  current: boolean;
}
