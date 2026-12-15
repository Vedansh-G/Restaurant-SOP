import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { SupervisorWorkerDetailScreen } from '@/features/supervisor/SupervisorWorkerDetailScreen';

export default async function Page({ params }: { params: Promise<{ workerId: string }> }) {
  const { workerId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SupervisorWorkerDetailScreen workerId={workerId} />
    </Suspense>
  );
}
