import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { AdminSupervisorDetailScreen } from '@/features/admin/AdminPeopleDetailScreens';

/** The service re-checks access on every load; ids outside the caller's scope come back as not found. */
export default async function Page({ params }: { params: Promise<{ supervisorId: string }> }) {
  const { supervisorId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminSupervisorDetailScreen supervisorId={supervisorId} />
    </Suspense>
  );
}