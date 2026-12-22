'use client';

import { SupportLine } from '@/components/layout/support-contact';
import { Button, LinkButton } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16" role="alert">
      <EmptyState
        icon="alert"
        title="Something went wrong on this page"
        action={
          <div className="flex gap-2">
            <Button onClick={reset}>Try again</Button>
            <LinkButton href="/" variant="outline">
              Back to home
            </LinkButton>
          </div>
        }
      >
        If you were in the middle of a booking, check My bookings before starting again. If it keeps happening, <SupportLine />.
      </EmptyState>
    </div>
  );
}
