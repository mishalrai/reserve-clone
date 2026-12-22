import type { Metadata } from 'next';
import { Security } from '@/components/account/security';

export const metadata: Metadata = { title: 'Password & security' };

export default function Page() {
  return <Security />;
}
