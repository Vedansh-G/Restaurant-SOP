'use client';

import type { ReactNode } from 'react';
import { RoleShell } from '@/components/layout/RoleShell';
import { RoleGuard } from '@/features/auth/RoleGuard';
import type { ManagementRole } from '@/types/roles';

/** Layout body for /owner, /admin and /supervisor: guard first, then the shared shell. */
export function RoleArea({ role, children }: { role: ManagementRole; children: ReactNode }) {
  return (
    <RoleGuard role={role}>
      <RoleShell role={role}>{children}</RoleShell>
    </RoleGuard>
  );
}
