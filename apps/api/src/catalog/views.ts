import { ServiceType } from '@prisma/client';
import type { QuoteVehicle } from '../search/quote.service';

export const fileUrl = (fileId: string | null | undefined): string | null => (fileId ? `/api/v1/files/${fileId}` : null);

/** What the public may see of a vehicle. The plate number and supplier contact details stay private. */
export const publicVehicle = (v: QuoteVehicle) => ({
  id: v.id,
  name: v.name,
  vehicleType: { id: v.vehicleType.id, name: v.vehicleType.name },
  engine: v.engine,
  gear: v.gear,
  seats: v.seats,
  year: v.year,
  color: v.color,
  features: v.features,
  images: v.images.map((i) => fileUrl(i.fileId)),
  supplier: { name: v.supplier.name, logo: fileUrl(v.supplier.logoFileId) },
});

const BAGGAGE = 'Baggage per passenger: one checked bag up to 74 × 53 × 28 cm and one cabin bag up to 56 × 36 × 23 cm';

const DRIVEN = {
  badges: ['Fuel', 'Driver'],
  inclusions: [
    'The selected vehicle with a professional, trained driver',
    'Air conditioning',
    'Fuel, base fare and parking fees',
    'Comprehensive vehicle insurance',
    BAGGAGE,
  ],
  exclusions: [
    'Road tolls and government taxes, payable at actual cost',
    'Airport entry charges, where they apply',
    'Additional pickups or drop-offs',
    'Night allowance for driving between 9:00 PM and 6:00 AM, payable to the driver',
    'Use beyond the booked service, charged separately by agreement and payable to the driver',
  ],
};

const SELF_DRIVE = {
  badges: ['Self Drive'],
  inclusions: [
    'The selected vehicle for the rental period',
    'Comprehensive vehicle insurance',
    'A full tank or full charge at pickup',
    'Roadside assistance contact',
  ],
  exclusions: [
    'Fuel or charging during the rental; return the vehicle full',
    'Road tolls, parking fees and traffic fines',
    'Damage caused by prohibited use or not covered by insurance',
    'Late return charges',
    'Travel outside Nepal',
  ],
};

export const serviceTerms = (service: ServiceType) => (service === 'SELF_DRIVE' ? SELF_DRIVE : DRIVEN);
