import type { Metadata } from 'next';
import { Profile } from '@/components/account/profile';

export const metadata: Metadata = { title: 'My profile' };

export default function Page() {
  return <Profile />;
}
