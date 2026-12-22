import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PaymentReturn } from '@/components/payment/payment-return';
import { PageLoading } from '@/components/ui/misc';

export const metadata: Metadata = { title: 'Payment result' };

/**
 * The bank sends the browser here. Which of the two return addresses was used proves nothing,
 * so the page only reads the transaction id and asks the API what really happened.
 */
export default function Page() {
  return (
    <Suspense fallback={<PageLoading label="Checking your payment…" />}>
      <PaymentReturn />
    </Suspense>
  );
}
