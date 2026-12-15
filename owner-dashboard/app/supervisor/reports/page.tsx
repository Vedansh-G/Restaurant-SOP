import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { SupervisorPerformanceScreen } from '@/features/supervisor/SupervisorScreens';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SupervisorPerformanceScreen />
    </Suspense>
  );
}
