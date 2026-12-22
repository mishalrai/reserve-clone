import type { Metadata } from 'next';
import { BookingsList } from '@/components/account/bookings-list';

export const metadata: Metadata = { title: 'My bookings' };

export default function Page() {
  return <BookingsList />;
}
