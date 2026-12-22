import { LinkButton } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <EmptyState icon="route" title="This page took a wrong turn" action={<LinkButton href="/">Back to home</LinkButton>}>
        The address may be mistyped, or the page may have moved.
      </EmptyState>
    </div>
  );
}
