import { AppHeader } from '../components/layout/AppHeader';
import { EmptyState } from '../components/ui/StateMessage';

/** PHASE 2 FOUNDATION ONLY — route and navigation exist; the screen is built in Phase 6. */
export function PlaceholderPage({ title }: { title: string }) {
  return (
    <div className="min-h-dvh">
      <AppHeader title={title} />
      <main className="mx-auto max-w-xl px-4 py-4">
        <EmptyState title="Coming soon" message="This screen is being built. Use Home for today’s tasks." />
      </main>
    </div>
  );
}
