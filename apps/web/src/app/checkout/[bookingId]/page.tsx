import type { Metadata } from 'next';
import { Checkout } from '@/components/checkout/checkout';

export const metadata: Metadata = { title: 'Checkout' };

export default async function CheckoutPage({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  return <Checkout bookingId={bookingId} />;
}
