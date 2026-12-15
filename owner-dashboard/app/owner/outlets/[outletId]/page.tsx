import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { OwnerOutletDetailScreen } from '@/features/owner/OwnerOutletDetailScreen';

/** Access is checked by RequireOutletAccess and again by the service on every load. */
export default async function Page({ params }: { params: Promise<{ outletId: string }> }) {
  const { outletId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OwnerOutletDetailScreen outletId={outletId} />
    </Suspense>
  );
}
