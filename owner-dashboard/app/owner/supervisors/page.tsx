import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { OwnerSupervisorsScreen } from '@/features/owner/OwnerSupervisorsScreen';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OwnerSupervisorsScreen />
    </Suspense>
  );
}
