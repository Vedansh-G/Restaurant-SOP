import { ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/States';

export default function NotFound() {
  // /login sends signed-in users on to their own workspace.
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-xl border border-line bg-surface">
      <EmptyState title="Page not found" message="This page doesn’t exist." action={<ButtonLink href="/login">Go to my workspace</ButtonLink>} />
    </div>
  );
}
