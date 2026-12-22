import type { Metadata } from 'next';
import { ContentPage } from '@/components/content/content-page';

export const metadata: Metadata = { title: 'How it works' };
// Rendered per request so edits in the content service show up without a rebuild.
export const dynamic = 'force-dynamic';

export default function Page() {
  return <ContentPage slug="how-it-works" />;
}
