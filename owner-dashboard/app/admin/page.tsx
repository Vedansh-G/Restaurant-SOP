import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { AdminDashboardScreen } from '@/features/admin/AdminScreens';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminDashboardScreen />
    </Suspense>
  );
}