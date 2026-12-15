import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { AdminSopDetailScreen } from '@/features/admin/AdminSopScreens';

/** The service re-checks access on every load; ids outside the caller's scope come back as not found. */
export default async function Page({ params }: { params: Promise<{ sopId: string }> }) {
  const { sopId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminSopDetailScreen sopId={sopId} />
    </Suspense>
  );
}