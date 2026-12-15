import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { AdminUsersScreen } from '@/features/admin/AdminUsersScreen';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminUsersScreen />
    </Suspense>
  );
}