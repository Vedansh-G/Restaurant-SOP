import { describe, expect, it } from 'vitest';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/services/rules/errors';
import {
  assertReviewInvariants,
  assignmentHistory,
  decideReview,
  eligibleSupervisors,
  isReviewOverdue,
  nextReviewer,
  openAssignment,
  reassignReviews,
} from '@/services/rules/reviewRotation';
import type { OrgState } from '@/services/rules/state';
import { recordSubmission } from '@/services/rules/submissions';
import { removeSupervisorFromOutlet, setSupervisorStatus } from '@/services/rules/supervisors';
import type { Submission, WorkerUser } from '@/types/model';
import { addTask, smallOrg, T, u } from './fixtures';

let n = 0;
const WORKER_AT: Record<string, string> = { o1: 'w1', o2: 'w2', o3: 'w3' };

/** A Worker uploads a new submission at an outlet. */
function upload(s: OrgState, outletId: string, at: string): Submission {
  const worker = WORKER_AT[outletId];
  const task = addTask(s, outletId, worker);
  return recordSubmission(s, { actor: u<WorkerUser>(s, worker), taskId: task.id, clientSubmissionId: `c${++n}`, capturedAt: at, uploadedAt: at });
}

const assignee = (s: OrgState, sub: Submission) => openAssignment(s, sub.id)?.supervisorId;

describe('round-robin assignment', () => {
  it('rotates through the outlet’s active Supervisors in a fixed order', () => {
    const s = smallOrg();
    const subs = [5, 6, 7, 8, 9].map((h) => upload(s, 'o1', T(h)));
    expect(subs.map((x) => assignee(s, x))).toEqual(['s1', 's2', 's1', 's2', 's1']);
    expect(assignmentHistory(s, subs[0].id)[0]).toMatchObject({ reason: 'ROUND_ROBIN', assignedBy: 'SYSTEM', startedAt: T(5) });
  });

  it('keeps a separate pointer per outlet (a Supervisor at two outlets is rotated independently)', () => {
    const s = smallOrg();
    expect([5, 6, 7].map((h) => assignee(s, upload(s, 'o3', T(h))))).toEqual(['s3', 's4', 's3']);
    expect([5, 6].map((h) => assignee(s, upload(s, 'o2', T(h))))).toEqual(['s3', 's3']);
  });

  it('only counts Supervisors assigned at the upload moment', () => {
    const s = smallOrg();
    // s2 joins o1 at T(1).
    expect(eligibleSupervisors(s, 'o1', T(0, 30))).toEqual(['s1']);
    expect(eligibleSupervisors(s, 'o1', T(2))).toEqual(['s1', 's2']);
  });

  it('skips inactive Supervisors and wraps the pointer when its holder leaves', () => {
    const s = smallOrg();
    upload(s, 'o1', T(5)); // s1
    upload(s, 'o1', T(6)); // s2 (pointer = s2)
    setSupervisorStatus(s, { actor: u(s, 'admA'), supervisorId: 's2', active: false, at: T(7) });
    expect(nextReviewer(s, 'o1', T(8))).toBe('s1');
    expect([8, 9].map((h) => assignee(s, upload(s, 'o1', T(h))))).toEqual(['s1', 's1']);
  });

  it('falls back to the outlet pool when no active Supervisor is assigned', () => {
    const s = smallOrg();
    removeSupervisorFromOutlet(s, { actor: u(s, 'admA'), supervisorId: 's3', outletId: 'o2', at: T(5) });
    const sub = upload(s, 'o2', T(6));
    expect(openAssignment(s, sub.id)).toMatchObject({ supervisorId: null, reason: 'NO_ACTIVE_SUPERVISOR' });
  });

  it('assigns exactly once per upload, even if the upload is retried', () => {
    const s = smallOrg();
    const task = addTask(s, 'o1', 'w1');
    const args = { actor: u<WorkerUser>(s, 'w1'), taskId: task.id, clientSubmissionId: 'same', capturedAt: T(5), uploadedAt: T(5) };
    const a = recordSubmission(s, args);
    const b = recordSubmission(s, { ...args, uploadedAt: T(6) });
    expect(b).toBe(a);
    expect(assignmentHistory(s, a.id)).toHaveLength(1);
  });
});

describe('Admin reassignment', () => {
  it('moves a pending review to another eligible Supervisor and restarts the review clock', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5)); // s1
    reassignReviews(s, { actor: u(s, 'admA'), items: [{ submissionId: sub.id, expectedSupervisorId: 's1' }], toSupervisorId: 's2', note: 'Shift change', at: T(6) });
    const [first, second] = assignmentHistory(s, sub.id);
    expect(first).toMatchObject({ supervisorId: 's1', endedAt: T(6) });
    expect(second).toMatchObject({ supervisorId: 's2', reason: 'ADMIN_REASSIGNED', assignedBy: 'admA', note: 'Shift change', startedAt: T(6) });
    expect(s.submissions.get(sub.id)!.uploadedAt).toBe(T(5));
  });

  it('rejects a stale (concurrent) reassignment and changes nothing', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5)); // s1
    const item = { submissionId: sub.id, expectedSupervisorId: 's1' };
    reassignReviews(s, { actor: u(s, 'admA'), items: [item], toSupervisorId: 's2', at: T(6) });
    // A second Admin screen still showing "s1" tries to move it to the pool.
    expect(() => reassignReviews(s, { actor: u(s, 'admA'), items: [item], toSupervisorId: null, at: T(6, 1) })).toThrow(
      expect.objectContaining({ code: 'STALE_ASSIGNMENT' }),
    );
    expect(assignee(s, sub)).toBe('s2');
    expect(assignmentHistory(s, sub.id)).toHaveLength(2);
  });

  it('is all-or-nothing for a batch', () => {
    const s = smallOrg();
    const a = upload(s, 'o1', T(5)); // s1
    const b = upload(s, 'o1', T(6)); // s2
    expect(() =>
      reassignReviews(s, {
        actor: u(s, 'admA'),
        items: [
          { submissionId: a.id, expectedSupervisorId: 's1' },
          { submissionId: b.id, expectedSupervisorId: 's1' }, // wrong
        ],
        toSupervisorId: null,
        at: T(7),
      }),
    ).toThrow(ConflictError);
    expect([assignee(s, a), assignee(s, b)]).toEqual(['s1', 's2']);
  });

  it('only allows Admins, for their own outlets, to eligible Supervisors', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5));
    const items = [{ submissionId: sub.id, expectedSupervisorId: 's1' }];
    for (const actor of ['owner', 's1', 'w1']) {
      expect(() => reassignReviews(s, { actor: u(s, actor), items, toSupervisorId: 's2', at: T(6) })).toThrow(ForbiddenError);
    }
    expect(() => reassignReviews(s, { actor: u(s, 'admB'), items, toSupervisorId: 's2', at: T(6) })).toThrow(NotFoundError);
    expect(() => reassignReviews(s, { actor: u(s, 'admA'), items, toSupervisorId: 's3', at: T(6) })).toThrow(ValidationError);
    expect(() => reassignReviews(s, { actor: u(s, 'admA'), items, toSupervisorId: 's1', at: T(6) })).toThrow(ValidationError);
  });
});

describe('decisions and attribution', () => {
  it('only the current assignee can decide, and the decision is credited to them', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5)); // s1
    reassignReviews(s, { actor: u(s, 'admA'), items: [{ submissionId: sub.id, expectedSupervisorId: 's1' }], toSupervisorId: 's2', at: T(6) });
    expect(() => decideReview(s, { actor: u(s, 's1'), submissionId: sub.id, decision: 'APPROVED', at: T(7) })).toThrow(
      expect.objectContaining({ code: 'NOT_ASSIGNED_TO_YOU' }),
    );
    const d = decideReview(s, { actor: u(s, 's2'), submissionId: sub.id, decision: 'APPROVED', at: T(7) });
    expect(d.reviewerId).toBe('s2');
    expect(openAssignment(s, sub.id)).toBeUndefined();
    expect(() => decideReview(s, { actor: u(s, 's2'), submissionId: sub.id, decision: 'REJECTED', reason: 'x', at: T(8) })).toThrow(ConflictError);
  });

  it('Owners, Admins and Workers can never decide; pool items cannot be decided', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5));
    for (const actor of ['owner', 'admA', 'w1']) {
      expect(() => decideReview(s, { actor: u(s, actor), submissionId: sub.id, decision: 'APPROVED', at: T(6) })).toThrow(ForbiddenError);
    }
    removeSupervisorFromOutlet(s, { actor: u(s, 'admA'), supervisorId: 's3', outletId: 'o2', at: T(5) });
    const pooled = upload(s, 'o2', T(6));
    expect(() => decideReview(s, { actor: u(s, 's3'), submissionId: pooled.id, decision: 'APPROVED', at: T(7) })).toThrow(ForbiddenError);
  });

  it('requires a reason to reject', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5));
    expect(() => decideReview(s, { actor: u(s, 's1'), submissionId: sub.id, decision: 'REJECTED', reason: '  ', at: T(6) })).toThrow(ValidationError);
  });
});

describe('Supervisor deactivation and removal', () => {
  it('returns only open assignments to the pool; completed reviews keep their reviewer', () => {
    const s = smallOrg();
    const done = upload(s, 'o1', T(5)); // s1
    upload(s, 'o1', T(5, 10)); // s2
    const pending = upload(s, 'o1', T(5, 20)); // s1
    decideReview(s, { actor: u(s, 's1'), submissionId: done.id, decision: 'APPROVED', at: T(6) });
    const returned = setSupervisorStatus(s, { actor: u(s, 'admA'), supervisorId: 's1', active: false, at: T(7) });
    expect(returned).toBe(1);
    expect(openAssignment(s, pending.id)).toMatchObject({ supervisorId: null, reason: 'SUPERVISOR_DEACTIVATED', startedAt: T(7) });
    expect(s.reviewDecisions.get(done.id)!.reviewerId).toBe('s1');
    expect(assignmentHistory(s, done.id)).toHaveLength(1);
    assertReviewInvariants(s);
  });

  it('removal from one outlet only affects that outlet’s pending items', () => {
    const s = smallOrg();
    const atO2 = upload(s, 'o2', T(5)); // s3
    const atO3 = upload(s, 'o3', T(5)); // s3
    removeSupervisorFromOutlet(s, { actor: u(s, 'admA'), supervisorId: 's3', outletId: 'o2', at: T(6) });
    expect(openAssignment(s, atO2.id)).toMatchObject({ supervisorId: null, reason: 'SUPERVISOR_REMOVED_FROM_OUTLET' });
    expect(assignee(s, atO3)).toBe('s3');
  });
});

describe('overdue reviews', () => {
  it('uses the central threshold from the current assignment start', () => {
    const s = smallOrg();
    const sub = upload(s, 'o1', T(5)); // s1
    expect(isReviewOverdue(openAssignment(s, sub.id)!, T(6, 59))).toBe(false);
    expect(isReviewOverdue(openAssignment(s, sub.id)!, T(7, 1))).toBe(true);
    reassignReviews(s, { actor: u(s, 'admA'), items: [{ submissionId: sub.id, expectedSupervisorId: 's1' }], toSupervisorId: 's2', at: T(7, 30) });
    expect(isReviewOverdue(openAssignment(s, sub.id)!, T(8))).toBe(false); // clock restarted
    expect(isReviewOverdue(openAssignment(s, sub.id)!, T(8), 20)).toBe(true); // threshold is configurable
  });
});
