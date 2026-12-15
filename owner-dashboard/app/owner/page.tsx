import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { OwnerOverviewScreen } from '@/features/owner/OwnerOverviewScreen';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OwnerOverviewScreen />
    </Suspense>
  );
}
