/**
 * The four roles. Kept identical to worker-app/src/types/roles.ts — the apps don't share
 * code yet, so change both together.
 */
export type Role = 'OWNER' | 'ADMIN' | 'SUPERVISOR' | 'WORKER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE';

export const ROLES: readonly Role[] = ['OWNER', 'ADMIN', 'SUPERVISOR', 'WORKER'];

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  SUPERVISOR: 'Supervisor',
  WORKER: 'Worker',
};

/** Roles that sign in to this (management) app. Workers use the worker app. */
export type ManagementRole = Exclude<Role, 'WORKER'>;
export const MANAGEMENT_ROLES: readonly ManagementRole[] = ['OWNER', 'ADMIN', 'SUPERVISOR'];
// Role home paths live in config/navigation.ts (ROLE_ROOT).
