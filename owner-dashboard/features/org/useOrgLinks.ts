'use client';

import { useReadyAccess } from '@/features/auth/AccessProvider';
import type { ManagementRole } from '@/types/roles';

/**
 * Where an org entity opens for the signed-in role. Screens shared by Owner and Admin use these so
 * nobody is linked into another role's pages. `null` = no page for that role (render plain text).
 * The pages themselves still re-check access; this only avoids dead links.
 */
export interface OrgLinks {
  role: ManagementRole;
  home: string;
  outlets: string;
  outlet(id: string): string;
  supervisors: string | null;
  supervisor(id: string): string | null;
  worker(id: string): string | null;
  admin(id: string): string | null;
}

export function orgLinks(role: ManagementRole): OrgLinks {
  switch (role) {
    case 'OWNER':
      return {
        role,
        home: '/owner',
        outlets: '/owner/outlets',
        outlet: (id) => `/owner/outlets/${id}`,
        supervisors: '/owner/supervisors',
        supervisor: (id) => `/owner/supervisors/${id}`,
        worker: () => null,
        admin: (id) => `/owner/admins/${id}`,
      };
    case 'ADMIN':
      return {
        role,
        home: '/admin',
        outlets: '/admin/outlets',
        outlet: (id) => `/admin/outlets/${id}`,
        supervisors: '/admin/users?tab=supervisors',
        supervisor: (id) => `/admin/users/supervisors/${id}`,
        worker: (id) => `/admin/users/workers/${id}`,
        admin: () => null,
      };
    case 'SUPERVISOR':
      return {
        role,
        home: '/supervisor',
        outlets: '/supervisor',
        outlet: () => '/supervisor',
        supervisors: null,
        supervisor: () => null,
        worker: () => null,
        admin: () => null,
      };
  }
}

export function useOrgLinks(): OrgLinks {
  return orgLinks(useReadyAccess().user.role);
}
