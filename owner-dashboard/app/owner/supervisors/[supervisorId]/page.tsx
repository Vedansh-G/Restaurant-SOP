import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { OwnerSupervisorDetailScreen } from '@/features/owner/OwnerSupervisorDetailScreen';

/** The service refuses ids that aren't Supervisors (NotFound). */
export default async function Page({ params }: { params: Promise<{ supervisorId: string }> }) {
  const { supervisorId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OwnerSupervisorDetailScreen supervisorId={supervisorId} />
    </Suspense>
  );
}
