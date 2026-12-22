import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthPage } from '@/components/auth/auth-page';
import { PageLoading } from '@/components/ui/misc';

export const metadata: Metadata = { title: 'Create an account' };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <AuthPage mode="register" />
    </Suspense>
  );
}
