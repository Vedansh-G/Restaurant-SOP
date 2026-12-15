import { beforeAll, describe, expect, it } from 'vitest';
import { buildOrgState } from '@/data/org/history';
import { adminOutletIds, supervisorOutletIds } from '@/services/rules/access';
import { assertOwnershipInvariant, currentOwnership, ownershipHistory } from '@/services/rules/outletOwnership';
import { assertReviewInvariants, assignmentHistory, eligibleSupervisors, openAssignment } from '@/services/rules/reviewRotation';
import type { OrgState } from '@/services/rules/state';
import { NOW } from './fixtures';

/** The seeded organisation must satisfy every rule invariant and contain the documented cases. */
let s: OrgState;
beforeAll(() => {
  s = buildOrgState(NOW);
});

const byRole = (role: string) => [...s.users.values()].filter((u) => u.role === role);

describe('seeded organisation', () => {
  it('has all four roles in the documented numbers', () => {
    expect(byRole('OWNER')).toHaveLength(1);
    expect(byRole('ADMIN')).toHaveLength(5);
    expect(byRole('SUPERVISOR')).toHaveLength(39);
    expect(byRole('WORKER')).toHaveLength(300);
    expect(s.outlets.size).toBe(20);
  });

  it('gives every account a unique email', () => {
    const emails = [...s.users.values()].map((u) => u.email);
    expect(new Set(emails).size).toBe(emails.length);
  });

  it('keeps Admin outlet ownership exclusive, with history', () => {
    assertOwnershipInvariant(s);
    expect(adminOutletIds(s, 'adm-03').sort()).toEqual(['out-08', 'out-11', 'out-12']);
    expect(adminOutletIds(s, 'adm-04')).not.toContain('out-08');
    const history = ownershipHistory(s, 'out-08');
    expect(history.map((h) => h.adminId)).toEqual(['adm-04', 'adm-03']);
    expect(history[0].endReason).toBe('REASSIGNED');
    expect(currentOwnership(s, 'out-20')).toBeUndefined();
    expect(ownershipHistory(s, 'out-20')[0].endReason).toBe('RELEASED');
    expect(s.users.get('adm-05')!.status).toBe('INACTIVE');
    expect(adminOutletIds(s, 'adm-05')).toEqual([]);
  });

  it('links Supervisors to outlets, including multi-outlet, moved and inactive cases', () => {
    expect(supervisorOutletIds(s, 'sup-01').sort()).toEqual(['out-01', 'out-02']);
    expect(supervisorOutletIds(s, 'sup-14')).toEqual(['out-07']);
    expect(s.users.get('sup-39')!.status).toBe('INACTIVE');
    expect(s.users.get('sup-22')!.status).toBe('INACTIVE');
    expect(eligibleSupervisors(s, 'out-12', NOW.toISOString())).toEqual([]);
  });

  it('links every Worker to exactly one outlet, with 15 per outlet', () => {
    for (const outletId of s.outlets.keys()) {
      expect(byRole('WORKER').filter((w) => w.role === 'WORKER' && w.outletId === outletId)).toHaveLength(15);
    }
    expect(s.users.get('wrk-out-01-01')!.name).toBe('Rahul Sharma');
    expect(s.users.get('wrk-out-04-15')!.status).toBe('INACTIVE');
  });

  it('satisfies every review invariant across the whole history', () => {
    expect(s.submissions.size).toBeGreaterThan(10_000);
    assertReviewInvariants(s);
  });

  it('fills the pool of the outlet with no active Supervisor', () => {
    const pooled = [...s.reviewAssignments.values()].filter((a) => a.endedAt === null && a.supervisorId === null);
    expect(pooled.length).toBeGreaterThan(0);
    expect(new Set(pooled.map((a) => a.outletId))).toEqual(new Set(['out-12']));
    expect(pooled.every((a) => a.reason === 'NO_ACTIVE_SUPERVISOR' || a.reason === 'SUPERVISOR_DEACTIVATED')).toBe(true);
  });

  it('records reassignments made by Admins and pending reviews', () => {
    const reassigned = [...s.reviewAssignments.values()].filter((a) => a.reason === 'ADMIN_REASSIGNED');
    expect(reassigned.length).toBeGreaterThan(0);
    expect(reassigned.every((a) => a.assignedBy.startsWith('adm-'))).toBe(true);
    const pending = [...s.submissions.values()].filter((x) => openAssignment(s, x.id)?.supervisorId);
    expect(pending.length).toBeGreaterThan(0);
  });

  it('keeps resubmissions as new linked records', () => {
    const redo = [...s.submissions.values()].find((x) => x.attempt === 2)!;
    expect(redo).toBeDefined();
    const prev = s.submissions.get(redo.previousSubmissionId!)!;
    expect(s.reviewDecisions.get(prev.id)!.decision).toBe('REJECTED');
    expect(assignmentHistory(s, redo.id)[0].startedAt).toBe(redo.uploadedAt);
  });

  it('is deterministic for the same anchor', () => {
    const again = buildOrgState(NOW);
    expect(again.submissions.size).toBe(s.submissions.size);
    expect(again.reviewDecisions.size).toBe(s.reviewDecisions.size);
  });
});
