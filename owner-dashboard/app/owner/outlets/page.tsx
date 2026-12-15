import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { OwnerOutletsScreen } from '@/features/owner/OwnerOutletsScreen';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OwnerOutletsScreen />
    </Suspense>
  );
}
