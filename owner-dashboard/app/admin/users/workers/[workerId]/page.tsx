import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { AdminWorkerDetailScreen } from '@/features/admin/AdminPeopleDetailScreens';

/** The service re-checks access on every load; ids outside the caller's scope come back as not found. */
export default async function Page({ params }: { params: Promise<{ workerId: string }> }) {
  const { workerId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminWorkerDetailScreen workerId={workerId} />
    </Suspense>
  );
}