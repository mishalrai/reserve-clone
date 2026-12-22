import type { Booking, BookingStatus, PaymentMethod, PaymentStatus } from '@/lib/types';

/** Shapes of the admin API's answers (apps/api/src/admin services are the source of truth). */

export type RefundStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'SETTLED';

export interface AdminBooking extends Omit<Booking, 'driver' | 'refunds' | 'timeline'> {
  userId: string;
  plateNumber: string;
  supplierId: string;
  driver: { id: string; name: string; phone: string } | null;
  payments: { id: string; method: PaymentMethod; status: PaymentStatus; amountPaisa: number; txnId: string | null; createdAt: string; verifiedAt: string | null; reconciledAt: string | null }[];
  refunds: { id: string; amountPaisa: number; status: RefundStatus; surplus: boolean; reason: string; createdAt: string }[];
  timeline: { status: BookingStatus; at: string; actorId: string | null; note: string | null }[];
  customer?: { id: string; email: string; fullName: string; phone: string | null } | null;
}

/** A row of the driver picker on a booking (`GET /admin/assignable-drivers`). */
export interface AssignableDriver {
  id: string;
  name: string;
  phone: string;
  status: 'ACTIVE' | 'INACTIVE';
  licenseExpiresOn: string | null;
}

export type VehicleDocumentType = 'BLUEBOOK' | 'INSURANCE' | 'PERMIT' | 'OTHER';

/** Paperwork kept for a vehicle (`GET /admin/vehicles/:id/documents`). */
export interface VehicleDocument {
  id: string;
  vehicleId: string;
  type: VehicleDocumentType;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  expiresOn: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  file: string;
}

/** A row of the review queue (`GET /admin/vehicle-documents`). */
export interface QueuedVehicleDocument extends VehicleDocument {
  vehicle: { id: string; name: string; plateNumber: string; supplier: Named };
}

export interface Named {
  id: string;
  name: string;
}

export interface Supplier {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  logo: string | null;
  _count?: { vehicles: number; drivers: number };
}

export interface Driver {
  id: string;
  fullName: string;
  phone: string;
  licenseNumber: string;
  licenseExpiresOn: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  supplierId: string | null;
  supplier: Named | null;
}

export interface Fare {
  oneWayPaisa: number;
  roundTripPaisa: number;
  extraDayPaisa: number;
}

export type VehicleStatus = 'DRAFT' | 'PENDING_REVIEW' | 'ACTIVE' | 'INACTIVE' | 'REJECTED';

export interface AdminVehicle {
  id: string;
  supplierId: string;
  vehicleTypeId: string;
  name: string;
  plateNumber: string;
  engine: 'PETROL' | 'DIESEL' | 'ELECTRIC';
  gear: 'MANUAL' | 'AUTOMATIC';
  seats: number;
  year: number;
  color: string | null;
  baseCityId: string;
  withDriver: boolean;
  selfDrive: boolean;
  selfDriveDailyPaisa: number | null;
  discountBps: number;
  features: string[];
  status: VehicleStatus;
  supplier: Named;
  vehicleType: Named;
  images: { id: string; url: string | null; sortOrder: number }[];
  routeFares: ({ routeId: string; from: string; to: string } & Fare)[];
}

export interface Allocation {
  id: string;
  kind: 'BOOKING' | 'BLOCK';
  startsAt: string;
  endsAt: string;
  reason: string | null;
  booking: { id: string; reference: string; status: BookingStatus } | null;
}

export interface AdminLocation {
  id: string;
  name: string;
  district: string;
  type: 'CITY' | 'AIRPORT' | 'HOTEL' | 'LANDMARK';
  cityId: string | null;
  city: Named | null;
  lat: number | null;
  lng: number | null;
  pickupChargePaisa: number;
  isPopular: boolean;
  isActive: boolean;
}

export interface AdminRoute {
  id: string;
  fromCityId: string;
  toCityId: string;
  fromCity: Named;
  toCity: Named;
  distanceKm: number;
  durationMin: number;
  isActive: boolean;
  fares: ({ vehicleTypeId: string; vehicleType: Named } & Fare)[];
}

export interface AdminVehicleType {
  id: string;
  name: string;
  slug: string;
  seatMin: number;
  seatMax: number;
  dailyWithDriverPaisa: number;
  sortOrder: number;
  isActive: boolean;
  _count?: { vehicles: number };
}

export interface TypePrice {
  vehicleTypeId: string;
  pricePaisa: number;
  vehicleType: Named;
}

export interface AdminHourlyPlan {
  id: string;
  cityId: string;
  name: string;
  hours: number;
  km: number;
  isActive: boolean;
  prices: TypePrice[];
}

export interface ItineraryItem {
  day: number;
  title: string;
  detail: string;
}

export interface AdminTourPackage {
  id: string;
  cityId: string;
  title: string;
  slug: string;
  nights: number;
  days: number;
  summary: string;
  itinerary: ItineraryItem[] | null;
  isPopular: boolean;
  isActive: boolean;
  image: string | null;
  prices: TypePrice[];
}

export interface AdminHotDeal {
  id: string;
  vehicleId: string;
  vehicle: { id: string; name: string; plateNumber: string };
  fromLocationId: string;
  toLocationId: string;
  from: string | null;
  to: string | null;
  availableFrom: string;
  availableUntil: string;
  pricePaisa: number;
  status: 'ACTIVE' | 'BOOKED' | 'CANCELLED';
  isPast: boolean;
}

export interface AdminPayment {
  id: string;
  bookingId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amountPaisa: number;
  currency: string;
  txnId: string | null;
  providerRef: string | null;
  failureReason: string | null;
  verifiedAt: string | null;
  recordedById: string | null;
  reconciledAt: string | null;
  reconciledById: string | null;
  createdAt: string;
  booking: { reference: string };
}

export interface AdminRefund {
  id: string;
  bookingId: string;
  amountPaisa: number;
  reason: string;
  surplus: boolean;
  status: RefundStatus;
  requestedById: string;
  decidedById: string | null;
  decisionNote: string | null;
  settledRef: string | null;
  settledAt: string | null;
  createdAt: string;
  booking: { reference: string; paidPaisa: number; refundedPaisa: number };
  payment: { method: PaymentMethod; txnId: string | null } | null;
}

export interface AdminDocument {
  id: string;
  userId: string;
  type: 'DRIVING_LICENSE' | 'NATIONAL_ID' | 'PASSPORT';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  number: string | null;
  expiresOn: string | null;
  reviewNote: string | null;
  createdAt: string;
  file: string;
  user: { id: string; fullName: string; email: string };
}

export interface Promo {
  id: string;
  code: string;
  description: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  maxDiscountPaisa: number | null;
  minAmountPaisa: number;
  startsAt: string;
  endsAt: string;
  usageLimit: number | null;
  perUserLimit: number;
  usedCount: number;
  serviceTypes: string[];
  isActive: boolean;
  redemptionCount: number;
}

export interface AdminUser {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  role: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  emailVerifiedAt: string | null;
  phoneVerifiedAt: string | null;
  mfaEnabled: boolean;
  lockedUntil: string | null;
  marketingOptIn: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserDetail extends AdminUser {
  bookings: { total: number; byStatus: Record<string, number> };
  verification: {
    emailVerified: boolean;
    phoneVerified: boolean;
    documents: { id: string; type: string; status: string; expiresOn: string | null; createdAt: string }[];
    documentsApproved: number;
    documentsPending: number;
  };
  activeSessions: number;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  meta: unknown;
  createdAt: string;
}
