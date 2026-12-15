import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { AdminSopLibraryScreen } from '@/features/admin/AdminSopScreens';

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminSopLibraryScreen />
    </Suspense>
  );
}