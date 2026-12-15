import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { AdminReportsScreen } from '@/features/admin/AdminScreens';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminReportsScreen />
    </Suspense>
  );
}