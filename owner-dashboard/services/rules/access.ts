import type { Role } from '@/types/roles';
import type { User } from '@/types/model';
import { ForbiddenError, NotFoundError, UnauthenticatedError } from './errors';
import { coversTime, isActiveAt, type OrgState } from './state';

/**
 * Simulated authorisation (ARCHITECTURE.md §8). Every mock-server call goes through
 * `authorize()`. A real backend must run the same checks on every request.
 */

export type Capability =
  | 'outlets.view'
  | 'outlets.assignAdmin'
  | 'admins.view'
  | 'admins.manage'
  | 'supervisors.view'
  | 'supervisors.manage'
  | 'workers.view'
  | 'workers.manage'
  | 'sops.view'
  | 'sops.manage'
  | 'sops.assign'
  | 'checklists.view'
  | 'submissions.view'
  | 'reviews.decide'
  | 'reviews.reassign'
  | 'reviews.viewPool'
  | 'reports.view'
  | 'activity.view'
  | 'tasks.submit'
  | 'profile.view'
  | 'profile.edit';

export const CAPABILITIES: Record<Role, readonly Capability[]> = {
  OWNER: [
    'outlets.view',
    'outlets.assignAdmin',
    'admins.view',
    'admins.manage',
    'supervisors.view',
    'workers.view',
    'sops.view',
    'checklists.view',
    'submissions.view',
    'reviews.viewPool',
    'reports.view',
    'activity.view',
    'profile.view',
    'profile.edit',
  ],
  ADMIN: [
    'outlets.view',
    'supervisors.view',
    'supervisors.manage',
    'workers.view',
    'workers.manage',
    'sops.view',
    'sops.manage',
    'sops.assign',
    'checklists.view',
    'submissions.view',
    'reviews.reassign',
    'reviews.viewPool',
    'reports.view',
    'activity.view',
    'profile.view',
    'profile.edit',
  ],
  SUPERVISOR: [
    'outlets.view',
    'workers.view',
    'checklists.view',
    'submissions.view',
    'reviews.decide',
    'reports.view',
    'profile.view',
  ],
  WORKER: ['outlets.view', 'submissions.view', 'tasks.submit', 'profile.view'],
};

export function hasCapability(role: Role, cap: Capability): boolean {
  return CAPABILITIES[role].includes(cap);
}

// ---------- scope ----------

/** Outlets an Admin owns at `at` (default: now = open records). */
export function adminOutletIds(state: OrgState, adminId: string, at?: string): string[] {
  return state.outletAdminAssignments
    .filter((a) => a.adminId === adminId && (at ? coversTime(a.startedAt, a.endedAt, at) : a.endedAt === null))
    .map((a) => a.outletId);
}

/** Outlets a Supervisor is assigned to at `at` (default: current). */
export function supervisorOutletIds(state: OrgState, supervisorId: string, at?: string): string[] {
  return state.supervisorOutlets
    .filter((s) => s.supervisorId === supervisorId && (at ? coversTime(s.since, s.until, at) : s.until === null))
    .map((s) => s.outletId);
}

export type OutletScope = { kind: 'ALL' } | { kind: 'SOME'; outletIds: Set<string> };

/** Always computed from current relationship records — never cached on the user. */
export function outletScope(state: OrgState, actor: User): OutletScope {
  switch (actor.role) {
    case 'OWNER':
      return { kind: 'ALL' };
    case 'ADMIN':
      return { kind: 'SOME', outletIds: new Set(adminOutletIds(state, actor.id)) };
    case 'SUPERVISOR':
      return { kind: 'SOME', outletIds: new Set(supervisorOutletIds(state, actor.id)) };
    case 'WORKER':
      return { kind: 'SOME', outletIds: new Set([actor.outletId]) };
  }
}

export function inScope(scope: OutletScope, outletId: string): boolean {
  return scope.kind === 'ALL' || scope.outletIds.has(outletId);
}

export function scopedOutletIds(state: OrgState, actor: User): string[] {
  const scope = outletScope(state, actor);
  return [...state.outlets.keys()].filter((id) => inScope(scope, id));
}

// ---------- authentication ----------

/** Resolves the caller and refuses unknown or inactive accounts (checked on every call). */
export function authenticate(state: OrgState, actorId: string | null | undefined, at: string): User {
  if (!actorId) throw new UnauthenticatedError();
  const user = state.users.get(actorId);
  if (!user) throw new UnauthenticatedError();
  if (!isActiveAt(user, at)) throw new ForbiddenError('ACCOUNT_INACTIVE', 'This account is inactive.');
  return user;
}

// ---------- authorisation ----------

export type Resource =
  | { outletId: string }
  | { outletIds: string[] }
  | { userId: string }
  | { submissionId: string }
  | { taskId: string }
  | Record<string, never>;

function assertOutlet(state: OrgState, actor: User, outletId: string) {
  if (!state.outlets.has(outletId) || !inScope(outletScope(state, actor), outletId)) throw new NotFoundError('Outlet');
}

function assertUserVisible(state: OrgState, actor: User, userId: string) {
  const target = state.users.get(userId);
  const notFound = new NotFoundError('User');
  if (!target) throw notFound;
  if (target.id === actor.id) return;
  const scope = outletScope(state, actor);
  switch (actor.role) {
    case 'OWNER':
      return;
    case 'ADMIN':
      if (target.role === 'WORKER' && inScope(scope, target.outletId)) return;
      if (target.role === 'SUPERVISOR' && supervisorOutletIds(state, target.id).some((o) => inScope(scope, o))) return;
      throw notFound;
    case 'SUPERVISOR':
      if (target.role === 'WORKER' && inScope(scope, target.outletId)) return;
      throw notFound;
    case 'WORKER':
      throw notFound;
  }
}

function assertSubmissionVisible(state: OrgState, actor: User, submissionId: string) {
  const s = state.submissions.get(submissionId);
  if (!s || !inScope(outletScope(state, actor), s.outletId)) throw new NotFoundError('Submission');
  if (actor.role === 'WORKER' && s.workerId !== actor.id) throw new NotFoundError('Submission');
}

function assertTaskVisible(state: OrgState, actor: User, taskId: string) {
  const t = state.tasks.get(taskId);
  if (!t || !inScope(outletScope(state, actor), t.outletId)) throw new NotFoundError('Task');
  if (actor.role === 'WORKER' && t.assignedWorkerId !== actor.id) throw new NotFoundError('Task');
}

/**
 * The single gate: authenticated, active, has the capability, and the resource is in scope.
 * Out-of-scope records raise NotFound (not Forbidden) so IDs can't be probed.
 */
export function authorize(state: OrgState, actorId: string | null | undefined, cap: Capability, resource: Resource, at: string): User {
  const actor = authenticate(state, actorId, at);
  if (!hasCapability(actor.role, cap)) throw new ForbiddenError();
  if ('outletId' in resource) assertOutlet(state, actor, resource.outletId);
  if ('outletIds' in resource) resource.outletIds.forEach((id) => assertOutlet(state, actor, id));
  if ('userId' in resource) assertUserVisible(state, actor, resource.userId);
  if ('submissionId' in resource) assertSubmissionVisible(state, actor, resource.submissionId);
  if ('taskId' in resource) assertTaskVisible(state, actor, resource.taskId);
  return actor;
}
