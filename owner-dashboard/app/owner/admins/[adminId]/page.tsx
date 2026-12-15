import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/States';
import { OwnerAdminDetailScreen } from '@/features/owner/OwnerAdminDetailScreen';

/** The service refuses ids that aren't Admins (NotFound), so a tampered URL shows "Admin not found". */
export default async function Page({ params }: { params: Promise<{ adminId: string }> }) {
  const { adminId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OwnerAdminDetailScreen adminId={adminId} />
    </Suspense>
  );
}
