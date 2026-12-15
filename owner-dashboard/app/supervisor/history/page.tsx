import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { SupervisorHistoryScreen } from '@/features/supervisor/SupervisorScreens';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SupervisorHistoryScreen />
    </Suspense>
  );
}
