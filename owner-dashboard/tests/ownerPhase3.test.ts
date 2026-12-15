import { describe, expect, it } from 'vitest';
import { adminPerformance, outletSummaries, ownershipPeriods, supervisorPerformance } from '@/services/internal/orgViews';
import { createAdmin, updateAdmin } from '@/services/rules/admins';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/services/rules/errors';
import { decisionsIn, evaluateTasks, openReviewAssignments, pendingCounts, reviewStatsOf, tasksFor } from '@/services/rules/metrics';
import { assignOutletsToAdmin, currentOwnership } from '@/services/rules/outletOwnership';
import { decideReview, reassignReviews } from '@/services/rules/reviewRotation';
import type { OrgState } from '@/services/rules/state';
import { recordSubmission } from '@/services/rules/submissions';
import { removeSupervisorFromOutlet } from '@/services/rules/supervisors';
import { applyCommand } from '@/services/server/commands';
import type { Submission, WorkerUser } from '@/types/model';
import { addTask, smallOrg, T, u } from './fixtures';

/** Phase 3: Owner read models and Admin management rules. */

let n = 0;
const WORKER_AT: Record<string, string> = { o1: 'w1', o2: 'w2', o3: 'w3' };
const DAY = { from: '2026-12-15', to: '2026-12-15' };

function upload(s: OrgState, outletId: string, at: string): Submission {
  const task = addTask(s, outletId, WORKER_AT[outletId]);
  return recordSubmission(s, { actor: u<WorkerUser>(s, WORKER_AT[outletId]), taskId: task.id, clientSubmissionId: `p3-${++n}`, capturedAt: at, uploadedAt: at });
}

describe('pending reviews are counted once', () => {
  it('splits pending between Supervisors and the pool without double counting', () => {
    const s = smallOrg();
    [5, 6, 7].forEach((h) => upload(s, 'o1', T(h))); // s1, s2, s1
    // o2's only Supervisor (s3) is removed from o2 (s3 also works at admB's o3) → new o2 uploads go to the pool.
    removeSupervisorFromOutlet(s, { actor: u(s, 'admA'), supervisorId: 's3', outletId: 'o2', at: T(4) });
    upload(s, 'o2', T(5));

    const open = openReviewAssignments(s);
    expect(open).toHaveLength(4);
    const perSup = supervisorPerformance(s, ['s1', 's2', 's3', 's4'], DAY, T(8), null);
    const assignedSum = perSup.reduce((x, p) => x + p.pending.assigned, 0);
    const { pool } = pendingCounts(open, T(8));
    expect(perSup.map((p) => p.pending.assigned)).toEqual([2, 1, 0, 0]);
    expect(pool).toBe(1);
    expect(assignedSum + pool).toBe(open.length);
  });

  it('flags a review overdue after 2 h with the current Supervisor; reassignment restarts the clock', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5)); // → s1
    expect(pendingCounts(openReviewAssignments(s), T(7, 1)).overdue).toBe(1);
    reassignReviews(s, { actor: u(s, 'admA'), items: [{ submissionId: sub.id, expectedSupervisorId: 's1' }], toSupervisorId: 's2', at: T(7, 30) });
    expect(pendingCounts(openReviewAssignments(s), T(8)).overdue).toBe(0);
  });
});

describe('review performance', () => {
  it('times a review from when it reached the Supervisor who decided it', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5)); // → s1 at 05:00
    reassignReviews(s, { actor: u(s, 'admA'), items: [{ submissionId: sub.id, expectedSupervisorId: 's1' }], toSupervisorId: 's2', at: T(6) });
    decideReview(s, { actor: u(s, 's2'), submissionId: sub.id, decision: 'APPROVED', at: T(6, 30) });

    const [row] = decisionsIn(s, DAY);
    expect(row.reviewMinutes).toBe(30); // from 06:00, not 05:00
    expect(row.turnaroundMinutes).toBe(90); // upload → decision
    const stats = supervisorPerformance(s, ['s1', 's2'], DAY, T(7), null);
    expect(stats.map((p) => p.review.reviewed)).toEqual([0, 1]); // credited to the actual reviewer
    expect(reviewStatsOf([row])).toMatchObject({ reviewed: 1, approved: 1, rejected: 0, avgReviewMinutes: 30 });
  });

  it('limits Supervisor numbers to the outlets in scope', () => {
    const s = smallOrg();
    const a = upload(s, 'o2', T(5)); // s3
    const b = upload(s, 'o3', T(5)); // s3 (first in o3 rotation)
    decideReview(s, { actor: u(s, 's3'), submissionId: a.id, decision: 'APPROVED', at: T(6) });
    decideReview(s, { actor: u(s, 's3'), submissionId: b.id, decision: 'REJECTED', reason: 'Blurry', at: T(6) });
    const [all] = supervisorPerformance(s, ['s3'], DAY, T(7), null);
    const [onlyO2] = supervisorPerformance(s, ['s3'], DAY, T(7), new Set(['o2']));
    expect(all.review.reviewed).toBe(2);
    expect(onlyO2.review).toMatchObject({ reviewed: 1, approved: 1, rejected: 0 });
    expect(onlyO2.outlets.map((o) => o.id)).toEqual(['o2']);
  });
});

describe('outlet and Admin summaries', () => {
  it('rolls outlet results up to the Admin who owns them now', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(3)); // task deadline T(4)
    decideReview(s, { actor: u(s, 's1'), submissionId: sub.id, decision: 'APPROVED', at: T(5) });
    addTask(s, 'o2', 'w2'); // never submitted
    const ids = ['o1', 'o2', 'o3'];
    const rows = evaluateTasks(s, tasksFor(s, ids, DAY), T(9));
    const outlets = outletSummaries(s, ids, rows, openReviewAssignments(s), T(9));
    const [admA, admB, admC] = adminPerformance(s, ['admA', 'admB', 'admC'], outlets);
    expect(admA.outlets.map((o) => o.id)).toEqual(['o1', 'o2']);
    expect(admA.stats).toMatchObject({ due: 2, approvedOnTime: 1, notSubmitted: 1, compliance: 50 });
    expect(admA.supervisors).toBe(3); // s1, s2, s3 — distinct
    expect(admB.stats.compliance).toBeNull(); // nothing due → N/A
    expect(admC.outlets).toEqual([]);
  });

  it('records who an outlet moved from and to', () => {
    const s = smallOrg();
    assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admC', outletIds: ['o1'], at: T(10) });
    const periods = ownershipPeriods(s, (o) => o === 'o1');
    expect(periods[0]).toMatchObject({ admin: { id: 'admC' }, previousAdmin: { id: 'admA' }, endedAt: null });
    expect(periods[1]).toMatchObject({ admin: { id: 'admA' }, nextAdmin: { id: 'admC' }, endReason: 'REASSIGNED' });
  });
});

describe('outlet moves are confirmed against current ownership', () => {
  it('refuses the move and changes nothing when the outlet changed hands since the Owner looked', () => {
    const s = smallOrg();
    // Owner's dialog showed o3 held by admB, but meanwhile it was moved to admC.
    assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admC', outletIds: ['o3'], at: T(9) });
    expect(() =>
      assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admA', outletIds: ['o3'], expectedHolders: { o3: 'admB' }, at: T(10) }),
    ).toThrow(ConflictError);
    expect(currentOwnership(s, 'o3')?.adminId).toBe('admC');
    assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admA', outletIds: ['o3'], expectedHolders: { o3: 'admC' }, at: T(11) });
    expect(currentOwnership(s, 'o3')?.adminId).toBe('admA');
  });
});

describe('Admin accounts (Owner only)', () => {
  const input = { name: '  Kavya   Iyer ', email: 'Kavya.Iyer@Example.com', phone: '+91 98200 11223' };

  it('creates an active Admin with no outlets and normalised details', () => {
    const s = smallOrg();
    const a = createAdmin(s, { actor: u(s, 'owner'), adminId: 'adm-new', input, at: T(9) });
    expect(a).toMatchObject({ role: 'ADMIN', status: 'ACTIVE', name: 'Kavya Iyer', email: 'kavya.iyer@example.com' });
    expect(s.outletAdminAssignments.filter((x) => x.adminId === 'adm-new')).toEqual([]);
    expect(s.activity.at(-1)).toMatchObject({ action: 'ADMIN_CREATED', actorId: 'owner' });
  });

  it('validates input and refuses duplicate emails', () => {
    const s = smallOrg();
    expect(() => createAdmin(s, { actor: u(s, 'owner'), adminId: 'adm-x', input: { ...input, email: 'nope' }, at: T(9) })).toThrow(ValidationError);
    expect(() => createAdmin(s, { actor: u(s, 'owner'), adminId: 'adm-x', input: { ...input, phone: '123' }, at: T(9) })).toThrow(ValidationError);
    expect(() => createAdmin(s, { actor: u(s, 'owner'), adminId: 'adm-x', input: { ...input, email: 'S1@test.local' }, at: T(9) })).toThrow(ConflictError);
    expect(s.users.has('adm-x')).toBe(false);
  });

  it('edits an Admin, keeping their own email allowed', () => {
    const s = smallOrg();
    updateAdmin(s, { actor: u(s, 'owner'), adminId: 'admA', input: { name: 'Admin Alpha', email: 'admA@test.local', phone: '9820011223' }, at: T(9) });
    expect(u(s, 'admA')).toMatchObject({ name: 'Admin Alpha', phone: '9820011223' });
    expect(() => updateAdmin(s, { actor: u(s, 'owner'), adminId: 's1', input, at: T(9) })).toThrow(NotFoundError);
  });

  it('refuses Admins and Supervisors through the command gate', () => {
    const s = smallOrg();
    expect(() => applyCommand(s, 'admA', { type: 'CREATE_ADMIN', adminId: 'adm-y', input }, T(9))).toThrow(ForbiddenError);
    expect(() => applyCommand(s, 's1', { type: 'UPDATE_ADMIN', adminId: 'admA', input }, T(9))).toThrow(ForbiddenError);
    expect(() => createAdmin(s, { actor: u(s, 'admA'), adminId: 'adm-y', input, at: T(9) })).toThrow(ForbiddenError);
    applyCommand(s, 'owner', { type: 'CREATE_ADMIN', adminId: 'adm-y', input }, T(9));
    expect(s.users.get('adm-y')?.role).toBe('ADMIN');
  });
});
