import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ResetPassword } from '@/components/auth/reset-password';
import { PageLoading } from '@/components/ui/misc';

// The token is in the address; keep it out of any Referer header sent from this page.
export const metadata: Metadata = { title: 'Choose a new password', referrer: 'no-referrer' };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ResetPassword />
    </Suspense>
  );
}
