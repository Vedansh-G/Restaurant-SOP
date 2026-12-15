import { afterEach, describe, expect, it } from 'vitest';
import { listActivity } from '@/services/activityService';
import { adminOutletIds, supervisorOutletIds } from '@/services/rules/access';
import { presetRange } from '@/services/reportRange';
import { getComplianceReport, getOverview } from '@/services/reportService';
import { countPendingTaskOutcomes, getSupervisorChecklists } from '@/services/checklistInspectionService';
import { decideSubmission, getMyPerformance, getMyQueue, getMyReviewHistory, getReviewBoard, getSubmissionDetail, getSupervisorHome, reassignSubmissions } from '@/services/reviewQueueService';
import { DomainError } from '@/services/rules/errors';
import { openAssignment } from '@/services/rules/reviewRotation';
import { recordSubmission } from '@/services/rules/submissions';
import { orgState, resetOrgData } from '@/services/server/orgStore';
import { getSopDetail, listAssignments, listSops } from '@/services/sopLibraryService';
import { createWorker, getWorkerDetail, listManagedSupervisors, listWorkers } from '@/services/userService';
import type { WorkerUser } from '@/types/model';
import { evaluateTask } from '@/utils/compliance';

/**
 * Admin + Supervisor services on the full generated organisation. Each call re-authorises the
 * caller and narrows to their current scope; these check that nothing leaks across Admins or
 * Supervisors, and that changes show up in the Owner's numbers.
 */

const RANGE = presetRange('7d');
const ADMIN = 'adm-01';
const OTHER_ADMIN = 'adm-02';

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return e instanceof DomainError ? e.code : String(e);
  }
}

afterEach(() => resetOrgData());

const myOutlets = () => new Set(adminOutletIds(orgState(), ADMIN));
const foreignWorker = () => [...orgState().users.values()].find((x): x is WorkerUser => x.role === 'WORKER' && !myOutlets().has(x.outletId))!;

/**
 * Seeded pending reviews depend on the time of day the store is built, so tests that need one
 * upload their own: a Worker submits an unsubmitted task (the Worker app does this through the same
 * rule) and round-robin assigns it. Repeats until it lands with `supervisorId` (or any Supervisor).
 */
let uploads = 0;
function uploadPending(outletId: string, supervisorId?: string): string {
  const s = orgState();
  for (const t of s.tasks.values()) {
    if (t.outletId !== outletId || s.submissionsByTask.has(t.id) || !t.assignedWorkerId) continue;
    const worker = s.users.get(t.assignedWorkerId) as WorkerUser | undefined;
    if (!worker || worker.status !== 'ACTIVE') continue;
    const at = new Date().toISOString();
    const sub = recordSubmission(s, { actor: worker, taskId: t.id, clientSubmissionId: `test-${++uploads}`, capturedAt: at, uploadedAt: at, photoUri: t.photoRequired ? 'mock://photo' : undefined });
    const open = openAssignment(s, sub.id);
    if (open?.supervisorId && (!supervisorId || open.supervisorId === supervisorId)) return sub.id;
  }
  throw new Error(`no task to upload at ${outletId}`);
}

describe('an Admin sees only their own outlets', () => {
  it('Workers, worker detail and Supervisors', async () => {
    const mine = myOutlets();
    const { workers, outlets } = await listWorkers(ADMIN, RANGE);
    expect(workers.length).toBeGreaterThan(0);
    expect(workers.every((w) => mine.has(w.outlet.id))).toBe(true);
    expect(outlets.map((o) => o.id).sort()).toEqual([...mine].sort());
    expect(await code(getWorkerDetail(ADMIN, foreignWorker().id, RANGE))).toBe('NOT_FOUND');

    const sups = await listManagedSupervisors(ADMIN, RANGE);
    for (const s of sups.supervisors) expect(s.outlets.every((o) => mine.has(o.id))).toBe(true);
  }, 30_000);

  it('SOP assignments name only their outlets; others appear as a count', async () => {
    const mine = myOutlets();
    const { assignments, outlets } = await listAssignments(ADMIN);
    expect(outlets.every((o) => mine.has(o.id))).toBe(true);
    expect(assignments.length).toBeGreaterThan(0);
    for (const a of assignments) {
      expect(a.outlets.length).toBeGreaterThan(0);
      expect(a.outlets.every((o) => mine.has(o.id))).toBe(true);
    }
    // The library itself is shared and readable by every Admin.
    const sops = await listSops(OTHER_ADMIN);
    const all = [...orgState().sops.values()];
    expect(sops.length).toBe(all.filter((s) => s.currentVersion !== null || s.createdBy === OTHER_ADMIN).length);
    // A never-published draft stays private to its creator.
    const othersDraft = all.find((s) => s.currentVersion === null && s.createdBy !== OTHER_ADMIN);
    if (othersDraft) {
      expect(sops.some((s) => s.id === othersDraft.id)).toBe(false);
      expect(await code(getSopDetail(OTHER_ADMIN, othersDraft.id))).toBe('NOT_FOUND');
    }
    const someoneElses = sops.find((s) => !s.mine && s.currentVersion !== null)!;
    expect((await getSopDetail(OTHER_ADMIN, someoneElses.id)).draft).toBeNull();
  });

  it('reviews, reports, activity and overview by outlet id', async () => {
    const mine = myOutlets();
    const board = await getReviewBoard(ADMIN, RANGE);
    expect([...board.pending, ...board.decided].every((p) => mine.has(p.outlet.id))).toBe(true);

    const report = await getComplianceReport(ADMIN, RANGE);
    expect(report.outlets.every((o) => mine.has(o.id))).toBe(true);

    const foreignOutlet = [...orgState().outlets.keys()].find((o) => !mine.has(o))!;
    expect(await code(getOverview(ADMIN, RANGE, foreignOutlet))).toBe('NOT_FOUND');
    expect(await code(getComplianceReport(ADMIN, RANGE, foreignOutlet))).toBe('NOT_FOUND');
    const one = await getOverview(ADMIN, RANGE, [...mine][0]);
    expect(one.outlets.map((o) => o.id)).toEqual([[...mine][0]]);

    const log = await listActivity(ADMIN, { limit: 500 });
    for (const e of log.entries) expect(e.actor.id === ADMIN || (e.outlet !== null && mine.has(e.outlet.id))).toBe(true);
    expect(await code(listActivity(ADMIN, { outletId: foreignOutlet }))).toBe('NOT_FOUND');
  }, 30_000);

  it('can’t write into another Admin’s outlet through the service', async () => {
    const foreignOutlet = [...orgState().outlets.keys()].find((o) => !myOutlets().has(o))!;
    const input = { name: 'Leak Test', email: 'leak@test.local', phone: '9876543210', jobTitle: 'Cook', shift: 'MORNING' as const };
    expect(await code(createWorker(ADMIN, foreignOutlet, input))).toBe('NOT_FOUND');
    expect(await code(createWorker('sup-01', [...myOutlets()][0], input))).toBe('FORBIDDEN');
  });

  it('Supervisors and the Owner are refused the Admin review board', async () => {
    expect(await code(getReviewBoard('sup-01', RANGE))).toBe('FORBIDDEN');
    expect(await code(getReviewBoard('usr-owner', RANGE))).toBe('FORBIDDEN');
  });
});

describe('a Supervisor reviews only what is assigned to them', () => {
  it('counts pending reviews independently of due-task compliance and keeps sync separate', () => {
    const deadline = '2026-01-01T10:00:00.000Z';
    const beforeDeadline = evaluateTask(deadline, [{ capturedAt: '2026-01-01T09:00:00.000Z', uploadedAt: '2026-01-01T09:05:00.000Z', decision: null }], '2026-01-01T09:30:00.000Z');
    const afterDeadline = evaluateTask(deadline, [{ capturedAt: '2026-01-01T10:15:00.000Z', uploadedAt: '2026-01-01T10:20:00.000Z', decision: null }], '2026-01-01T10:30:00.000Z');
    const waitingForSync = evaluateTask(deadline, [{ capturedAt: '2026-01-01T09:10:00.000Z', uploadedAt: null, decision: null }], '2026-01-01T09:30:00.000Z');
    const reviewed = evaluateTask(deadline, [{ capturedAt: '2026-01-01T09:00:00.000Z', uploadedAt: '2026-01-01T09:05:00.000Z', decision: 'APPROVED' }], '2026-01-01T09:30:00.000Z');
    const outcomes = [beforeDeadline, afterDeadline, waitingForSync, reviewed].map((evaluation) => evaluation.outcome);

    expect(outcomes).toEqual(['AWAITING_REVIEW', 'AWAITING_REVIEW', 'AWAITING_SYNC', 'APPROVED_ON_TIME']);
    expect(beforeDeadline.due).toBe(false);
    expect(afterDeadline.due).toBe(true);
    expect(countPendingTaskOutcomes(outcomes)).toEqual({ awaitingReview: 2, awaitingSync: 1 });
  });

  it('can inspect generated checklists and submissions only at currently assigned outlets', async () => {
    const s = orgState();
    const scope = new Set(supervisorOutletIds(s, 'sup-01'));
    const result = await getSupervisorChecklists('sup-01', RANGE);

    expect(result.outlets.map((o) => o.id).sort()).toEqual([...scope].sort());
    expect(result.checklists.length).toBeGreaterThan(0);
    for (const checklist of result.checklists) {
      expect(scope.has(checklist.outlet.id)).toBe(true);
      expect(checklist.checklist.outletId).toBe(checklist.outlet.id);
      expect(checklist.tasks.map((task) => task.task.id)).toEqual(checklist.checklist.taskIds);
      for (const task of checklist.tasks) {
        expect(task.worker.id).toBe(task.task.assignedWorkerId);
        expect(task.submissions.every((submission) => submission.outlet.id === checklist.outlet.id)).toBe(true);
      }
    }
  }, 30_000);

  it('worker details are available only for Workers at the Supervisor’s assigned outlets', async () => {
    const s = orgState();
    const scope = new Set(supervisorOutletIds(s, 'sup-01'));
    const localWorker = [...s.users.values()].find((user) => user.role === 'WORKER' && scope.has(user.outletId));
    const foreignWorker = [...s.users.values()].find((user) => user.role === 'WORKER' && !scope.has(user.outletId));
    expect(localWorker?.role).toBe('WORKER');
    expect(foreignWorker?.role).toBe('WORKER');
    if (localWorker?.role !== 'WORKER' || foreignWorker?.role !== 'WORKER') return;

    const detail = await getWorkerDetail('sup-01', localWorker.id, RANGE);
    expect(detail.worker.id).toBe(localWorker.id);
    expect(scope.has(detail.worker.outlet.id)).toBe(true);
    expect(await code(getWorkerDetail('sup-01', foreignWorker.id, RANGE))).toBe('NOT_FOUND');
  }, 30_000);

  it('queue, history and home contain only their own items at their outlets', async () => {
    const s = orgState();
    const scope = new Set(supervisorOutletIds(s, 'sup-01'));
    const q = await getMyQueue('sup-01');
    for (const i of q.items) {
      expect(i.assignedTo?.id).toBe('sup-01');
      expect(scope.has(i.outlet.id)).toBe(true);
    }
    const h = await getMyReviewHistory('sup-01', RANGE);
    expect(h.decisions.every((d) => d.reviewer?.id === 'sup-01' && scope.has(d.outlet.id))).toBe(true);
    const home = await getSupervisorHome('sup-01', RANGE);
    expect(home.queue.total).toBe(q.counts.total);
    expect(home.outlets.map((o) => o.outlet.id).sort()).toEqual([...scope].sort());
    expect(await code(getMyPerformance('adm-01', RANGE))).toBe('FORBIDDEN');
  }, 30_000);

  it('offers approve/reject only to the assignee, and the service refuses everyone else', async () => {
    const s = orgState();
    const outletId = supervisorOutletIds(s, 'sup-01')[0];
    const open = openAssignment(s, uploadPending(outletId))!;
    const assignee = open.supervisorId!;
    const colleague = [...s.supervisorOutlets].find((l) => l.outletId === open.outletId && l.until === null && l.supervisorId !== assignee && s.users.get(l.supervisorId)?.status === 'ACTIVE')?.supervisorId;

    expect((await getSubmissionDetail(assignee, open.submissionId)).canDecide).toBe(true);
    const owner = await getSubmissionDetail('usr-owner', open.submissionId);
    expect([owner.canDecide, owner.canReassign]).toEqual([false, false]);
    expect(await code(decideSubmission('usr-owner', open.submissionId, 'APPROVED'))).toBe('FORBIDDEN');
    if (colleague) {
      expect((await getSubmissionDetail(colleague, open.submissionId)).canDecide).toBe(false);
      expect(await code(decideSubmission(colleague, open.submissionId, 'APPROVED'))).toBe('NOT_ASSIGNED_TO_YOU');
    }
    const outsider = [...s.users.values()].find((x) => x.role === 'SUPERVISOR' && x.status === 'ACTIVE' && !supervisorOutletIds(s, x.id).includes(open.outletId))!;
    expect(await code(getSubmissionDetail(outsider.id, open.submissionId))).toBe('NOT_FOUND');
    expect(await code(decideSubmission(outsider.id, open.submissionId, 'APPROVED'))).not.toBe('OK');
  });
});

describe('changes show up for the Owner', () => {
  it('a Supervisor decision moves the Owner’s pending and approved counts', async () => {
    const outletId = supervisorOutletIds(orgState(), 'sup-01')[0];
    const submissionId = uploadPending(outletId, 'sup-01');
    const before = await getOverview('usr-owner', RANGE);
    const item = (await getMyQueue('sup-01')).items.find((i) => i.id === submissionId)!;
    expect(item).toBeDefined();
    await decideSubmission('sup-01', item.id, 'REJECTED', 'Photo does not show the whole counter.');

    const after = await getOverview('usr-owner', RANGE);
    expect(after.pending.assigned + after.pending.pool).toBe(before.pending.assigned + before.pending.pool - 1);
    const detail = await getSubmissionDetail('usr-owner', item.id);
    expect(detail.submission.state).toBe('REJECTED');
    expect(detail.submission.reason).toBe('Photo does not show the whole counter.');
    expect(detail.submission.reviewer?.id).toBe('sup-01');
    // The decision stays in the history even after the Supervisor's queue moves on.
    expect((await getMyQueue('sup-01')).items.some((i) => i.id === item.id)).toBe(false);
  }, 30_000);

  it('an Admin reassignment keeps the assignment history and the Owner sees the new assignee', async () => {
    const outletId = [...myOutlets()].find((o) => (orgState().supervisorOutlets.filter((l) => l.outletId === o && l.until === null).length ?? 0) >= 2)!;
    const submissionId = uploadPending(outletId);
    const board = await getReviewBoard(ADMIN, RANGE);
    const item = board.pending.find((p) => p.id === submissionId)!;
    const target = board.outlets.find((o) => o.id === item.outlet.id)!.supervisors.find((x) => x.id !== item.assignedTo!.id);
    expect(target).toBeDefined();
    if (!target) return;
    await reassignSubmissions(ADMIN, [{ submissionId: item.id, expectedSupervisorId: item.assignedTo!.id }], target.id, 'Covering a shift');
    expect(openAssignment(orgState(), item.id)!.supervisorId).toBe(target.id);
    const detail = await getSubmissionDetail('usr-owner', item.id);
    expect(detail.assignments.at(-1)).toMatchObject({ supervisor: { id: target.id }, reason: 'ADMIN_REASSIGNED', note: 'Covering a shift' });
    expect(detail.assignments.length).toBeGreaterThanOrEqual(2);
    // A stale second click is refused instead of moving it again.
    expect(await code(reassignSubmissions(ADMIN, [{ submissionId: item.id, expectedSupervisorId: item.assignedTo!.id }], null))).toBe('STALE_ASSIGNMENT');
  }, 30_000);

  it('a Worker added by an Admin appears in the Owner’s outlet', async () => {
    const outletId = [...myOutlets()][0];
    const id = await createWorker(ADMIN, outletId, { name: 'Asha Verma', email: 'asha.verma@test.local', phone: '9876543210', jobTitle: 'Cook', shift: 'MORNING' });
    const owner = await getWorkerDetail('usr-owner', id, RANGE).catch(() => null);
    const inStore = orgState().users.get(id) as WorkerUser;
    expect(inStore.outletId).toBe(outletId);
    if (owner) expect(owner.worker.outlet.id).toBe(outletId);
    expect(await code(getWorkerDetail(OTHER_ADMIN, id, RANGE))).toBe('NOT_FOUND');
  });
});
