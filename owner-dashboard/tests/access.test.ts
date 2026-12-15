import { describe, expect, it } from 'vitest';
import { authorize, CAPABILITIES, hasCapability, outletScope, scopedOutletIds, type Capability } from '@/services/rules/access';
import { ForbiddenError, NotFoundError, UnauthenticatedError } from '@/services/rules/errors';
import { assignOutletsToAdmin } from '@/services/rules/outletOwnership';
import { recordSubmission } from '@/services/rules/submissions';
import type { WorkerUser } from '@/types/model';
import { ROLES, type Role } from '@/types/roles';
import { addTask, smallOrg, T, u } from './fixtures';

/** Permission matrix (ARCHITECTURE.md §2), one row per capability, all four roles. */
const MATRIX: Record<Capability, Role[]> = {
  'outlets.view': ['OWNER', 'ADMIN', 'SUPERVISOR', 'WORKER'],
  'outlets.assignAdmin': ['OWNER'],
  'admins.view': ['OWNER'],
  'admins.manage': ['OWNER'],
  'supervisors.view': ['OWNER', 'ADMIN'],
  'supervisors.manage': ['ADMIN'],
  'workers.view': ['OWNER', 'ADMIN', 'SUPERVISOR'],
  'workers.manage': ['ADMIN'],
  'sops.view': ['OWNER', 'ADMIN'],
  'sops.manage': ['ADMIN'],
  'sops.assign': ['ADMIN'],
  'checklists.view': ['OWNER', 'ADMIN', 'SUPERVISOR'],
  'submissions.view': ['OWNER', 'ADMIN', 'SUPERVISOR', 'WORKER'],
  'reviews.decide': ['SUPERVISOR'],
  'reviews.reassign': ['ADMIN'],
  'reviews.viewPool': ['OWNER', 'ADMIN'],
  'reports.view': ['OWNER', 'ADMIN', 'SUPERVISOR'],
  'activity.view': ['OWNER', 'ADMIN'],
  'tasks.submit': ['WORKER'],
  'profile.view': ['OWNER', 'ADMIN', 'SUPERVISOR', 'WORKER'],
  'profile.edit': ['OWNER', 'ADMIN'],
};

describe('permission matrix', () => {
  for (const [cap, allowed] of Object.entries(MATRIX) as [Capability, Role[]][]) {
    it(`${cap}: only ${allowed.join(', ')}`, () => {
      for (const role of ROLES) expect(hasCapability(role, cap), `${role} ${cap}`).toBe(allowed.includes(role));
    });
  }

  it('covers every capability any role has', () => {
    const granted = new Set(Object.values(CAPABILITIES).flat());
    expect([...granted].sort()).toEqual(Object.keys(MATRIX).sort());
  });

  it('never lets Owners or Admins approve or reject', () => {
    expect(hasCapability('OWNER', 'reviews.decide')).toBe(false);
    expect(hasCapability('ADMIN', 'reviews.decide')).toBe(false);
  });
});

describe('outlet scope per role', () => {
  it('Owner sees every outlet', () => {
    const s = smallOrg();
    expect(outletScope(s, u(s, 'owner'))).toEqual({ kind: 'ALL' });
    expect(scopedOutletIds(s, u(s, 'owner'))).toEqual(['o1', 'o2', 'o3']);
  });

  it('Admin sees only outlets they currently own', () => {
    const s = smallOrg();
    expect(scopedOutletIds(s, u(s, 'admA'))).toEqual(['o1', 'o2']);
    expect(scopedOutletIds(s, u(s, 'admB'))).toEqual(['o3']);
    expect(scopedOutletIds(s, u(s, 'admC'))).toEqual([]);
  });

  it('Supervisor sees only outlets they are assigned to', () => {
    const s = smallOrg();
    expect(scopedOutletIds(s, u(s, 's1'))).toEqual(['o1']);
    expect(scopedOutletIds(s, u(s, 's3'))).toEqual(['o2', 'o3']);
  });

  it('Worker sees only their own outlet', () => {
    const s = smallOrg();
    expect(scopedOutletIds(s, u(s, 'w2'))).toEqual(['o2']);
  });
});

describe('authorize()', () => {
  it('refuses missing, unknown and inactive accounts of every role', () => {
    const s = smallOrg();
    expect(() => authorize(s, null, 'profile.view', {}, T(5))).toThrow(UnauthenticatedError);
    expect(() => authorize(s, 'ghost', 'profile.view', {}, T(5))).toThrow(UnauthenticatedError);
    for (const id of ['owner', 'admA', 's1', 'w1']) {
      const user = s.users.get(id)!;
      user.status = 'INACTIVE';
      user.deactivatedAt = T(3);
      expect(() => authorize(s, id, 'profile.view', {}, T(5)), id).toThrow(expect.objectContaining({ code: 'ACCOUNT_INACTIVE' }));
    }
  });

  it('refuses a capability the role lacks with Forbidden', () => {
    const s = smallOrg();
    expect(() => authorize(s, 'admA', 'outlets.assignAdmin', {}, T(5))).toThrow(ForbiddenError);
    expect(() => authorize(s, 'owner', 'reviews.decide', {}, T(5))).toThrow(ForbiddenError);
    expect(() => authorize(s, 's1', 'reviews.reassign', {}, T(5))).toThrow(ForbiddenError);
    expect(() => authorize(s, 'w1', 'checklists.view', {}, T(5))).toThrow(ForbiddenError);
  });

  it('hides out-of-scope outlets as NotFound (Admin and Supervisor)', () => {
    const s = smallOrg();
    expect(authorize(s, 'admA', 'outlets.view', { outletId: 'o1' }, T(5)).id).toBe('admA');
    expect(() => authorize(s, 'admA', 'outlets.view', { outletId: 'o3' }, T(5))).toThrow(NotFoundError);
    expect(() => authorize(s, 's1', 'outlets.view', { outletId: 'o2' }, T(5))).toThrow(NotFoundError);
    expect(() => authorize(s, 'admA', 'sops.assign', { outletIds: ['o1', 'o3'] }, T(5))).toThrow(NotFoundError);
  });

  it('former Admin loses access the moment an outlet is moved', () => {
    const s = smallOrg();
    expect(() => authorize(s, 'admA', 'outlets.view', { outletId: 'o2' }, T(5))).not.toThrow();
    assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admB', outletIds: ['o2'], at: T(6) });
    expect(() => authorize(s, 'admA', 'outlets.view', { outletId: 'o2' }, T(7))).toThrow(NotFoundError);
    expect(() => authorize(s, 'admB', 'outlets.view', { outletId: 'o2' }, T(7))).not.toThrow();
  });

  it('limits which users each role can see', () => {
    const s = smallOrg();
    expect(() => authorize(s, 'owner', 'admins.view', { userId: 'admB' }, T(5))).not.toThrow();
    expect(() => authorize(s, 'admA', 'workers.view', { userId: 'w1' }, T(5))).not.toThrow();
    expect(() => authorize(s, 'admA', 'workers.view', { userId: 'w3' }, T(5))).toThrow(NotFoundError);
    expect(() => authorize(s, 'admA', 'supervisors.view', { userId: 's3' }, T(5))).not.toThrow(); // works at o2
    expect(() => authorize(s, 'admA', 'supervisors.view', { userId: 's4' }, T(5))).toThrow(NotFoundError);
    expect(() => authorize(s, 's1', 'workers.view', { userId: 'w1' }, T(5))).not.toThrow();
    expect(() => authorize(s, 's1', 'workers.view', { userId: 'w2' }, T(5))).toThrow(NotFoundError);
  });

  it('Workers see only their own tasks and submissions', () => {
    const s = smallOrg();
    const mine = addTask(s, 'o1', 'w1');
    const sub = recordSubmission(s, { actor: u<WorkerUser>(s, 'w1'), taskId: mine.id, clientSubmissionId: 'c1', capturedAt: T(3), uploadedAt: T(3) });
    expect(() => authorize(s, 'w1', 'submissions.view', { submissionId: sub.id }, T(5))).not.toThrow();
    expect(() => authorize(s, 'w1', 'profile.view', { taskId: mine.id }, T(5))).not.toThrow();
    // Another worker at the same outlet:
    const other: WorkerUser = { ...u<WorkerUser>(s, 'w1'), id: 'w9', email: 'w9@test.local' };
    s.users.set(other.id, other);
    expect(() => authorize(s, 'w9', 'submissions.view', { submissionId: sub.id }, T(5))).toThrow(NotFoundError);
    expect(() => authorize(s, 'w9', 'profile.view', { taskId: mine.id }, T(5))).toThrow(NotFoundError);
  });
});
