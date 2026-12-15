import { describe, expect, it } from 'vitest';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/services/rules/errors';
import { assertReviewInvariants, assignmentHistory, decideReview, openAssignment } from '@/services/rules/reviewRotation';
import { markUploaded, recordSubmission, submissionsForTask } from '@/services/rules/submissions';
import type { WorkerUser } from '@/types/model';
import { addTask, smallOrg, T, u } from './fixtures';

describe('submissions (append-only)', () => {
  it('only the assigned Worker can submit; other roles cannot', () => {
    const s = smallOrg();
    const task = addTask(s, 'o1', 'w1');
    const base = { taskId: task.id, clientSubmissionId: 'c', capturedAt: T(5) };
    for (const actor of ['owner', 'admA', 's1']) expect(() => recordSubmission(s, { ...base, actor: u(s, actor) })).toThrow(ForbiddenError);
    expect(() => recordSubmission(s, { ...base, actor: u(s, 'w2') })).toThrow(NotFoundError);
  });

  it('requires a photo where the task requires one', () => {
    const s = smallOrg();
    const task = addTask(s, 'o1', 'w1', true);
    expect(() => recordSubmission(s, { actor: u<WorkerUser>(s, 'w1'), taskId: task.id, clientSubmissionId: 'c', capturedAt: T(5) })).toThrow(ValidationError);
  });

  it('is not routed for review until it is uploaded', () => {
    const s = smallOrg();
    const task = addTask(s, 'o1', 'w1');
    const sub = recordSubmission(s, { actor: u<WorkerUser>(s, 'w1'), taskId: task.id, clientSubmissionId: 'c', capturedAt: T(5) });
    expect(sub.uploadedAt).toBeNull();
    expect(assignmentHistory(s, sub.id)).toEqual([]);
    markUploaded(s, sub.id, T(6));
    markUploaded(s, sub.id, T(7)); // retry: no second assignment, time not overwritten
    expect(sub.uploadedAt).toBe(T(6));
    expect(assignmentHistory(s, sub.id)).toHaveLength(1);
    expect(sub.capturedAt).toBe(T(5));
  });

  it('blocks a second submission while one is pending or approved', () => {
    const s = smallOrg();
    const task = addTask(s, 'o1', 'w1');
    const w1 = u<WorkerUser>(s, 'w1');
    const first = recordSubmission(s, { actor: w1, taskId: task.id, clientSubmissionId: 'a', capturedAt: T(5), uploadedAt: T(5) });
    expect(() => recordSubmission(s, { actor: w1, taskId: task.id, clientSubmissionId: 'b', capturedAt: T(6), uploadedAt: T(6) })).toThrow(ConflictError);
    decideReview(s, { actor: u(s, 's1'), submissionId: first.id, decision: 'APPROVED', at: T(6) });
    expect(() => recordSubmission(s, { actor: w1, taskId: task.id, clientSubmissionId: 'b', capturedAt: T(7), uploadedAt: T(7) })).toThrow(ConflictError);
  });

  it('a resubmission is a new linked record that goes through the rotation again', () => {
    const s = smallOrg();
    const task = addTask(s, 'o1', 'w1');
    const w1 = u<WorkerUser>(s, 'w1');
    const first = recordSubmission(s, { actor: w1, taskId: task.id, clientSubmissionId: 'a', capturedAt: T(5), uploadedAt: T(5), photoUri: 'p1' });
    expect(openAssignment(s, first.id)!.supervisorId).toBe('s1');
    decideReview(s, { actor: u(s, 's1'), submissionId: first.id, decision: 'REJECTED', reason: 'Blurry', at: T(6) });
    const snapshot = JSON.stringify(first);

    const redo = recordSubmission(s, { actor: w1, taskId: task.id, clientSubmissionId: 'b', capturedAt: T(7), uploadedAt: T(7), photoUri: 'p2' });
    expect(redo.id).not.toBe(first.id);
    expect(redo).toMatchObject({ attempt: 2, previousSubmissionId: first.id });
    // Next in rotation (s2), not automatically back to the rejecting Supervisor.
    expect(openAssignment(s, redo.id)).toMatchObject({ supervisorId: 's2', reason: 'ROUND_ROBIN' });
    // The earlier attempt, its decision and reason are untouched.
    expect(JSON.stringify(s.submissions.get(first.id))).toBe(snapshot);
    expect(s.reviewDecisions.get(first.id)).toMatchObject({ decision: 'REJECTED', reason: 'Blurry', reviewerId: 's1' });
    expect(submissionsForTask(s, task.id).map((x) => x.id)).toEqual([first.id, redo.id]);
    assertReviewInvariants(s);
  });
});
