/**
 * The four roles. Kept identical to owner-dashboard/types/roles.ts — the apps don't share
 * code yet, so change both together. Only WORKER accounts may use this app.
 */
export type Role = 'OWNER' | 'ADMIN' | 'SUPERVISOR' | 'WORKER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE';

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  SUPERVISOR: 'Supervisor',
  WORKER: 'Worker',
};
