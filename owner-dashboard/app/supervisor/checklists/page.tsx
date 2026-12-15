import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { SupervisorChecklistsScreen } from '@/features/supervisor/SupervisorChecklistsScreen';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SupervisorChecklistsScreen />
    </Suspense>
  );
}
