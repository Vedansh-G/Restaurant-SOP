import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { OwnerAdminsScreen } from '@/features/owner/OwnerAdminsScreen';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OwnerAdminsScreen />
    </Suspense>
  );
}
