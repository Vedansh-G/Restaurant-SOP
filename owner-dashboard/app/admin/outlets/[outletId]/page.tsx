import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { OwnerOutletDetailScreen } from '@/features/owner/OwnerOutletDetailScreen';

/** The service re-checks access on every load; ids outside the caller's scope come back as not found. */
export default async function Page({ params }: { params: Promise<{ outletId: string }> }) {
  const { outletId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OwnerOutletDetailScreen outletId={outletId} />
    </Suspense>
  );
}