import type { Metadata } from 'next';
import { ContentPage } from '@/components/content/content-page';
import { ContactCards } from '@/components/layout/support-contact';

export const metadata: Metadata = { title: 'Contact us' };
export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <ContentPage slug="contact">
      <ContactCards />
    </ContentPage>
  );
}
