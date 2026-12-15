import { describe, expect, it } from 'vitest';
import { adminOutletIds } from '@/services/rules/access';
import { DomainError } from '@/services/rules/errors';
import { assertReviewInvariants, decideReview, decisionFor, eligibleSupervisors, openAssignment } from '@/services/rules/reviewRotation';
import {
  archiveSop,
  createSop,
  deleteSop,
  discardSopDraft,
  endSopAssignment,
  restoreSop,
  saveSopDraft,
  updateSopDetails,
  upgradeSopAssignment,
  type SopDetailsInput,
} from '@/services/rules/sopLibrary';
import { assignmentAppliesOn, assignSop, publishSop, versionsOf } from '@/services/rules/sopVersioning';
import type { OrgState } from '@/services/rules/state';
import { recordSubmission } from '@/services/rules/submissions';
import { createSupervisor, setSupervisorStatus, updateSupervisor } from '@/services/rules/supervisors';
import { createWorker, setWorkerStatus, transferWorker, updateWorker, type WorkerInput } from '@/services/rules/workers';
import { applyCommand } from '@/services/server/commands';
import type { SopAssignment, SopTaskDefinition, WorkerUser } from '@/types/model';
import { dateKey } from '@/utils/date';
import { addTask, smallOrg, T, u } from './fixtures';

/**
 * Admin + Supervisor batch: SOP library, Worker and Supervisor management, review decisions and
 * the command gates. Org (fixtures.ts): admA owns o1, o2; admB owns o3; s3 works at o2 and o3.
 */

function code(fn: () => unknown): string {
  try {
    fn();
    return 'OK';
  } catch (e) {
    return e instanceof DomainError ? e.code : String(e);
  }
}

const TODAY = dateKey(new Date(T(5)));
const TOMORROW = (() => {
  const d = new Date(T(5));
  d.setDate(d.getDate() + 1);
  return dateKey(d);
})();
const YESTERDAY = (() => {
  const d = new Date(T(5));
  d.setDate(d.getDate() - 1);
  return dateKey(d);
})();

const details = (name: string): SopDetailsInput => ({ name, description: 'd', category: 'Kitchen', checklistType: 'START_OF_DAY' });
const task = (id: string, title = id, deadline = '09:00'): SopTaskDefinition => ({ id, order: 1, title, description: '', instructions: [], photoRequired: true, mandatory: true, deadline });

/** admA's published SOP (v1) with one task. */
function withPublished(s: OrgState = smallOrg()) {
  createSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', input: details('Opening'), at: T(1) });
  saveSopDraft(s, { actor: u(s, 'admA'), sopId: 'sop-a', tasks: [task('t1', 'Gas')], at: T(1) });
  publishSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(2) });
  return s;
}

/** An assignment record that spans both Admins' outlets (as in history from before an ownership change). */
function sharedAssignment(s: OrgState): SopAssignment {
  const a: SopAssignment = {
    id: 'sa-shared',
    sopId: 'sop-a',
    sopVersion: 1,
    outletIds: ['o1', 'o3'],
    effectiveFrom: YESTERDAY,
    effectiveTo: null,
    frequency: 'DAILY',
    applicableDays: [0, 1, 2, 3, 4, 5, 6],
    active: true,
    createdBy: 'admA',
    createdAt: T(0),
  };
  s.sopAssignments.push(a);
  return a;
}

const weekday = (day: string) => new Date(`${day}T12:00:00`).getDay();
const runsOn = (s: OrgState, outletId: string, day: string) =>
  s.sopAssignments.filter((a) => a.sopId === 'sop-a' && assignmentAppliesOn(a, outletId, day, weekday(day))).map((a) => a.sopVersion);

describe('SOP library: only the creator changes a template', () => {
  it('creates a draft owned by the Admin and refuses other roles and duplicate names', () => {
    const s = smallOrg();
    const sop = createSop(s, { actor: u(s, 'admA'), sopId: 'sop-new', input: details('Closing'), at: T(1) });
    expect(sop).toMatchObject({ status: 'DRAFT', currentVersion: null, createdBy: 'admA', draftTasks: [] });
    expect(code(() => createSop(s, { actor: u(s, 'admB'), sopId: 'sop-x', input: details('closing'), at: T(1) }))).toBe('NAME_TAKEN');
    expect(code(() => createSop(s, { actor: u(s, 's1'), sopId: 'sop-y', input: details('Other'), at: T(1) }))).toBe('ADMIN_ONLY');
    expect(code(() => createSop(s, { actor: u(s, 'owner'), sopId: 'sop-z', input: details('Other'), at: T(1) }))).toBe('ADMIN_ONLY');
    expect(s.activity.some((e) => e.action === 'SOP_CREATED' && e.targetId === 'sop-new')).toBe(true);
  });

  it('refuses edits, drafts, publishing and archiving by another Admin', () => {
    const s = withPublished();
    const other = u(s, 'admB');
    expect(code(() => updateSopDetails(s, { actor: other, sopId: 'sop-a', input: details('Renamed'), at: T(3) }))).toBe('NOT_SOP_OWNER');
    expect(code(() => saveSopDraft(s, { actor: other, sopId: 'sop-a', tasks: [task('t9')], at: T(3) }))).toBe('NOT_SOP_OWNER');
    expect(code(() => publishSop(s, { actor: other, sopId: 'sop-a', at: T(3) }))).toBe('NOT_SOP_OWNER');
    expect(code(() => archiveSop(s, { actor: other, sopId: 'sop-a', at: T(3) }))).toBe('NOT_SOP_OWNER');
    expect(code(() => deleteSop(s, { actor: other, sopId: 'sop-a', at: T(3) }))).toBe('NOT_SOP_OWNER');
  });

  it('validates draft tasks', () => {
    const s = withPublished();
    const a = u(s, 'admA');
    expect(code(() => saveSopDraft(s, { actor: a, sopId: 'sop-a', tasks: [task('t1'), task('t1', 'Other')], at: T(3) }))).not.toBe('OK');
    expect(code(() => saveSopDraft(s, { actor: a, sopId: 'sop-a', tasks: [task('t1', '  ')], at: T(3) }))).toBe('TITLE_REQUIRED');
    expect(code(() => saveSopDraft(s, { actor: a, sopId: 'sop-a', tasks: [task('t1', 'Gas', '25:00')], at: T(3) }))).toBe('BAD_DEADLINE');
  });

  it('locks the checklist type after the first publish', () => {
    const s = withPublished();
    expect(code(() => updateSopDetails(s, { actor: u(s, 'admA'), sopId: 'sop-a', input: { ...details('Opening'), checklistType: 'END_OF_DAY' }, at: T(3) }))).toBe('TYPE_LOCKED');
    expect(code(() => updateSopDetails(s, { actor: u(s, 'admA'), sopId: 'sop-a', input: { ...details('Opening v2'), description: 'new' }, at: T(3) }))).toBe('OK');
  });
});

describe('SOP versions stay immutable', () => {
  it('drafting and publishing v2 leaves v1 exactly as it was', () => {
    const s = withPublished();
    const v1 = JSON.stringify(versionsOf(s, 'sop-a')[0]);
    saveSopDraft(s, { actor: u(s, 'admA'), sopId: 'sop-a', tasks: [task('t1', 'Gas changed'), task('t2', 'Fridge')], at: T(3) });
    expect(JSON.stringify(versionsOf(s, 'sop-a')[0])).toBe(v1);
    publishSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(4) });
    expect(versionsOf(s, 'sop-a').map((v) => v.version)).toEqual([1, 2]);
    expect(JSON.stringify(versionsOf(s, 'sop-a')[0])).toBe(v1);
    expect(s.sops.get('sop-a')).toMatchObject({ currentVersion: 2, draftTasks: null });
  });

  it('discarding a draft returns to the published version; a never-published SOP has nothing to discard to', () => {
    const s = withPublished();
    saveSopDraft(s, { actor: u(s, 'admA'), sopId: 'sop-a', tasks: [task('t2')], at: T(3) });
    discardSopDraft(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(3) });
    expect(s.sops.get('sop-a')!.draftTasks).toBeNull();
    expect(code(() => discardSopDraft(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(3) }))).toBe('NO_DRAFT');
    createSop(s, { actor: u(s, 'admA'), sopId: 'sop-d', input: details('Draft only'), at: T(3) });
    expect(code(() => discardSopDraft(s, { actor: u(s, 'admA'), sopId: 'sop-d', at: T(3) }))).toBe('NEVER_PUBLISHED');
  });
});

describe('delete vs archive', () => {
  it('deletes only templates that were never published', () => {
    const s = withPublished();
    createSop(s, { actor: u(s, 'admA'), sopId: 'sop-d', input: details('Scratch'), at: T(3) });
    deleteSop(s, { actor: u(s, 'admA'), sopId: 'sop-d', at: T(3) });
    expect(s.sops.has('sop-d')).toBe(false);
    expect(code(() => deleteSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(3) }))).toBe('HAS_HISTORY');
    expect(versionsOf(s, 'sop-a')).toHaveLength(1);
  });

  it('archiving blocks new assignments and edits but keeps existing assignments running', () => {
    const s = withPublished();
    assignSop(s, { actor: u(s, 'admB'), sopId: 'sop-a', outletIds: ['o3'], effectiveFrom: TODAY, at: T(3) });
    archiveSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(4) });
    expect(s.sops.get('sop-a')!.status).toBe('INACTIVE');
    expect(code(() => assignSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', outletIds: ['o1'], effectiveFrom: TODAY, at: T(5) }))).toBe('NOT_PUBLISHED');
    expect(code(() => saveSopDraft(s, { actor: u(s, 'admA'), sopId: 'sop-a', tasks: [task('t2')], at: T(5) }))).toBe('ARCHIVED');
    expect(code(() => publishSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(5) }))).not.toBe('OK');
    // admB's outlet keeps following v1.
    expect(runsOn(s, 'o3', TOMORROW)).toEqual([1]);
    restoreSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(6) });
    expect(code(() => assignSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', outletIds: ['o1'], effectiveFrom: TODAY, at: T(6) }))).toBe('OK');
  });

  it('a draft can’t be archived; delete it instead', () => {
    const s = smallOrg();
    createSop(s, { actor: u(s, 'admA'), sopId: 'sop-d', input: details('Draft only'), at: T(1) });
    expect(code(() => archiveSop(s, { actor: u(s, 'admA'), sopId: 'sop-d', at: T(1) }))).toBe('NEVER_PUBLISHED');
  });
});

describe('SOP assignments', () => {
  it('any Admin can assign a published template to their own outlets only', () => {
    const s = withPublished();
    expect(code(() => assignSop(s, { actor: u(s, 'admB'), sopId: 'sop-a', outletIds: ['o3'], effectiveFrom: TODAY, at: T(3) }))).toBe('OK');
    expect(code(() => assignSop(s, { actor: u(s, 'admB'), sopId: 'sop-a', outletIds: ['o1'], effectiveFrom: TOMORROW, at: T(3) }))).toBe('NOT_FOUND');
  });

  it('refuses backdated starts, empty days and overlapping assignments of the same SOP', () => {
    const s = withPublished();
    const a = u(s, 'admA');
    expect(code(() => assignSop(s, { actor: a, sopId: 'sop-a', outletIds: ['o1'], effectiveFrom: YESTERDAY, at: T(3) }))).toBe('BAD_START');
    expect(code(() => assignSop(s, { actor: a, sopId: 'sop-a', outletIds: ['o1'], effectiveFrom: TODAY, applicableDays: [], at: T(3) }))).toBe('BAD_DAYS');
    assignSop(s, { actor: a, sopId: 'sop-a', outletIds: ['o1'], effectiveFrom: TODAY, at: T(3) });
    expect(code(() => assignSop(s, { actor: a, sopId: 'sop-a', outletIds: ['o1', 'o2'], effectiveFrom: TOMORROW, at: T(3) }))).toBe('ALREADY_ASSIGNED');
    expect(code(() => assignSop(s, { actor: a, sopId: 'sop-a', outletIds: ['o2'], effectiveFrom: TOMORROW, at: T(3) }))).toBe('OK');
  });

  it('ending a shared assignment stops only the actor’s outlets; the other Admin’s continue unchanged', () => {
    const s = withPublished();
    const shared = sharedAssignment(s);
    const before = s.sopAssignments.length;
    const { ended, continued } = endSopAssignment(s, { actor: u(s, 'admA'), assignmentId: shared.id, at: T(5) });
    expect(ended).toEqual(['o1']);
    expect(shared.effectiveTo).toBe(TODAY); // history up to today stays exact
    expect(shared.outletIds).toEqual(['o1', 'o3']);
    expect(continued).toMatchObject({ outletIds: ['o3'], sopVersion: 1, effectiveFrom: TOMORROW, effectiveTo: null });
    expect(s.sopAssignments).toHaveLength(before + 1);
    expect(runsOn(s, 'o1', TODAY)).toEqual([1]);
    expect(runsOn(s, 'o1', TOMORROW)).toEqual([]);
    expect(runsOn(s, 'o3', TODAY)).toEqual([1]);
    expect(runsOn(s, 'o3', TOMORROW)).toEqual([1]);
    expect(s.activity.some((e) => e.action === 'SOP_UNASSIGNED' && e.actorId === 'admA')).toBe(true);
  });

  it('an Admin can’t end an assignment that only covers another Admin’s outlets, or name their outlets', () => {
    const b = withPublished();
    const onlyB = assignSop(b, { actor: u(b, 'admB'), sopId: 'sop-a', outletIds: ['o3'], effectiveFrom: TOMORROW, at: T(3) });
    expect(code(() => endSopAssignment(b, { actor: u(b, 'admA'), assignmentId: onlyB.id, at: T(5) }))).toBe('NOT_FOUND');
    const s = withPublished();
    const shared = sharedAssignment(s);
    // o3 already runs this SOP through the shared record, so admB can't add a second one.
    expect(code(() => assignSop(s, { actor: u(s, 'admB'), sopId: 'sop-a', outletIds: ['o3'], effectiveFrom: TOMORROW, at: T(3) }))).toBe('ALREADY_ASSIGNED');
    expect(code(() => endSopAssignment(s, { actor: u(s, 'admA'), assignmentId: shared.id, outletIds: ['o3'], at: T(5) }))).toBe('NOT_FOUND');
    expect(code(() => endSopAssignment(s, { actor: u(s, 's1'), assignmentId: shared.id, at: T(5) }))).toBe('ADMIN_ONLY');
  });

  it('a not-yet-started assignment is cancelled, not given an end date', () => {
    const s = withPublished();
    const a = assignSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', outletIds: ['o1'], effectiveFrom: TOMORROW, at: T(3) });
    endSopAssignment(s, { actor: u(s, 'admA'), assignmentId: a.id, at: T(4) });
    expect(a.active).toBe(false);
    expect(runsOn(s, 'o1', TOMORROW)).toEqual([]);
    expect(code(() => endSopAssignment(s, { actor: u(s, 'admA'), assignmentId: a.id, at: T(4) }))).toBe('ALREADY_ENDED');
  });

  it('moving to the latest version switches the actor’s outlets from tomorrow and leaves others on their version', () => {
    const s = withPublished();
    const shared = sharedAssignment(s);
    expect(code(() => upgradeSopAssignment(s, { actor: u(s, 'admA'), assignmentId: shared.id, at: T(5) }))).toBe('UP_TO_DATE');
    saveSopDraft(s, { actor: u(s, 'admA'), sopId: 'sop-a', tasks: [task('t1', 'Gas'), task('t2', 'Fridge')], at: T(5) });
    publishSop(s, { actor: u(s, 'admA'), sopId: 'sop-a', at: T(5) });
    const v1 = JSON.stringify(versionsOf(s, 'sop-a')[0]);

    const next = upgradeSopAssignment(s, { actor: u(s, 'admA'), assignmentId: shared.id, at: T(6) });
    expect(next).toMatchObject({ sopVersion: 2, outletIds: ['o1'], effectiveFrom: TOMORROW });
    expect(runsOn(s, 'o1', TODAY)).toEqual([1]); // today's checklist keeps the version it was made from
    expect(runsOn(s, 'o1', TOMORROW)).toEqual([2]);
    expect(runsOn(s, 'o3', TOMORROW)).toEqual([1]); // admB decides for o3
    expect(JSON.stringify(versionsOf(s, 'sop-a')[0])).toBe(v1);
    expect(code(() => upgradeSopAssignment(s, { actor: u(s, 'admB'), assignmentId: next.id, at: T(6) }))).toBe('NOT_FOUND');
  });
});

const workerInput = (name: string, email: string): WorkerInput => ({ name, email, phone: '9876543210', jobTitle: 'Cook', shift: 'MORNING' });

describe('Worker management stays inside the Admin’s outlets', () => {
  it('creates Workers at owned outlets only, with the next employee id', () => {
    const s = smallOrg();
    const w = createWorker(s, { actor: u(s, 'admA'), workerId: 'wrk-new', outletId: 'o2', input: workerInput('New Cook', 'new@test.local'), at: T(3) });
    expect(w).toMatchObject({ role: 'WORKER', outletId: 'o2', status: 'ACTIVE' });
    expect(Number(w.employeeId.replace(/\D/g, ''))).toBeGreaterThan(3); // after EMP-1..3
    expect(createWorker(s, { actor: u(s, 'admA'), workerId: 'wrk-new2', outletId: 'o1', input: workerInput('Second', 'second@test.local'), at: T(3) }).employeeId).not.toBe(w.employeeId);
    expect(code(() => createWorker(s, { actor: u(s, 'admA'), workerId: 'wrk-x', outletId: 'o3', input: workerInput('X', 'x@test.local'), at: T(3) }))).toBe('NOT_FOUND');
    expect(code(() => createWorker(s, { actor: u(s, 'admB'), workerId: 'wrk-y', outletId: 'o3', input: workerInput('Y', 'new@test.local'), at: T(3) }))).not.toBe('OK'); // email taken
    expect(code(() => createWorker(s, { actor: u(s, 's1'), workerId: 'wrk-z', outletId: 'o1', input: workerInput('Z', 'z@test.local'), at: T(3) }))).toBe('ADMIN_ONLY');
  });

  it('can’t read, edit, transfer or deactivate another Admin’s Worker', () => {
    const s = smallOrg();
    const admA = u(s, 'admA');
    expect(code(() => updateWorker(s, { actor: admA, workerId: 'w3', input: workerInput('W3', 'w3@test.local'), at: T(3) }))).toBe('NOT_FOUND');
    expect(code(() => setWorkerStatus(s, { actor: admA, workerId: 'w3', active: false, at: T(3) }))).toBe('NOT_FOUND');
    expect(code(() => transferWorker(s, { actor: admA, workerId: 'w3', toOutletId: 'o1', at: T(3) }))).toBe('NOT_FOUND');
    expect(code(() => transferWorker(s, { actor: admA, workerId: 'w1', toOutletId: 'o3', at: T(3) }))).toBe('NOT_FOUND');
    expect(code(() => transferWorker(s, { actor: admA, workerId: 'w1', toOutletId: 'o1', at: T(3) }))).toBe('SAME_OUTLET');
  });

  it('transfers between owned outlets without moving past work', () => {
    const s = smallOrg();
    const t = addTask(s, 'o1', 'w1');
    transferWorker(s, { actor: u(s, 'admA'), workerId: 'w1', toOutletId: 'o2', at: T(3) });
    expect(u<WorkerUser>(s, 'w1').outletId).toBe('o2');
    expect(s.tasks.get(t.id)!.outletId).toBe('o1');
    expect(s.activity.some((e) => e.action === 'WORKER_TRANSFERRED' && e.targetId === 'w1')).toBe(true);
  });

  it('deactivates and reactivates, keeping the record', () => {
    const s = smallOrg();
    setWorkerStatus(s, { actor: u(s, 'admA'), workerId: 'w1', active: false, at: T(3) });
    expect(u<WorkerUser>(s, 'w1')).toMatchObject({ status: 'INACTIVE', deactivatedAt: T(3) });
    setWorkerStatus(s, { actor: u(s, 'admA'), workerId: 'w1', active: true, at: T(4) });
    expect(u<WorkerUser>(s, 'w1')).toMatchObject({ status: 'ACTIVE', deactivatedAt: null });
  });
});

describe('Supervisor management', () => {
  it('creates a Supervisor only for owned outlets, and they join the review rotation', () => {
    const s = smallOrg();
    expect(code(() => createSupervisor(s, { actor: u(s, 'admA'), supervisorId: 'sup-x', outletIds: ['o1', 'o3'], input: { name: 'X', email: 'x@test.local', phone: '9876543210' }, at: T(3) }))).toBe('NOT_FOUND');
    expect(code(() => createSupervisor(s, { actor: u(s, 'admA'), supervisorId: 'sup-y', outletIds: [], input: { name: 'Y', email: 'y@test.local', phone: '9876543210' }, at: T(3) }))).not.toBe('OK');
    createSupervisor(s, { actor: u(s, 'admA'), supervisorId: 'sup-new', outletIds: ['o1'], input: { name: 'New Sup', email: 'ns@test.local', phone: '9876543210' }, at: T(3) });
    expect(eligibleSupervisors(s, 'o1', T(4))).toContain('sup-new');
    expect(eligibleSupervisors(s, 'o3', T(4))).not.toContain('sup-new');
  });

  it('a shared Supervisor can’t be deactivated by either Admin; an exclusive one can', () => {
    const s = smallOrg();
    expect(code(() => setSupervisorStatus(s, { actor: u(s, 'admA'), supervisorId: 's3', active: false, at: T(3) }))).toBe('SHARED_SUPERVISOR');
    expect(code(() => setSupervisorStatus(s, { actor: u(s, 'admB'), supervisorId: 's3', active: false, at: T(3) }))).toBe('SHARED_SUPERVISOR');
    expect(code(() => setSupervisorStatus(s, { actor: u(s, 'admA'), supervisorId: 's1', active: false, at: T(3) }))).toBe('OK');
    expect(code(() => setSupervisorStatus(s, { actor: u(s, 'admB'), supervisorId: 's1', active: true, at: T(3) }))).toBe('NOT_FOUND');
    expect(code(() => setSupervisorStatus(s, { actor: u(s, 'owner'), supervisorId: 's4', active: false, at: T(3) }))).toBe('ADMIN_ONLY'); // the Owner is read-only here
  });

  it('only an Admin the Supervisor works for may edit their details', () => {
    const s = smallOrg();
    const input = { name: 'Sup One Renamed', email: 's1@test.local', phone: '9876543210' };
    expect(code(() => updateSupervisor(s, { actor: u(s, 'admB'), supervisorId: 's1', input, at: T(3) }))).toBe('NOT_FOUND');
    expect(code(() => updateSupervisor(s, { actor: u(s, 'admA'), supervisorId: 's1', input, at: T(3) }))).toBe('OK');
    expect(u(s, 's1').name).toBe('Sup One Renamed');
  });
});

describe('review decisions', () => {
  function pending(s: OrgState, outletId = 'o1', worker = 'w1') {
    const t = addTask(s, outletId, worker);
    return recordSubmission(s, { actor: u<WorkerUser>(s, worker), taskId: t.id, clientSubmissionId: `c-${t.id}`, capturedAt: T(5), uploadedAt: T(5) });
  }

  it('stores an optional remark on approval and requires a reason to reject', () => {
    const s = smallOrg();
    const a = pending(s);
    const b = pending(s);
    const supA = openAssignment(s, a.id)!.supervisorId!;
    const supB = openAssignment(s, b.id)!.supervisorId!;
    decideReview(s, { actor: u(s, supA), submissionId: a.id, decision: 'APPROVED', reason: 'Clean counter, good photo', at: T(6) });
    expect(decisionFor(s, a.id)?.decision).toBe('APPROVED');
    expect(decisionFor(s, a.id)?.reason).toBe('Clean counter, good photo');
    expect(code(() => decideReview(s, { actor: u(s, supB), submissionId: b.id, decision: 'REJECTED', reason: '  ', at: T(6) }))).toBe('REASON_REQUIRED');
    expect(code(() => decideReview(s, { actor: u(s, supB), submissionId: b.id, decision: 'APPROVED', reason: 'x'.repeat(501), at: T(6) }))).toBe('REMARK_TOO_LONG');
    expect(code(() => decideReview(s, { actor: u(s, supA), submissionId: a.id, decision: 'REJECTED', reason: 'Changed my mind', at: T(7) }))).not.toBe('OK');
    assertReviewInvariants(s);
  });

  it('only the Supervisor it is assigned to may decide; Admins and other Supervisors can’t', () => {
    const s = smallOrg();
    const sub = pending(s);
    const mine = openAssignment(s, sub.id)!.supervisorId!;
    const other = mine === 's1' ? 's2' : 's1';
    expect(code(() => decideReview(s, { actor: u(s, other), submissionId: sub.id, decision: 'APPROVED', at: T(6) }))).toBe('NOT_ASSIGNED_TO_YOU');
    expect(code(() => decideReview(s, { actor: u(s, 's4'), submissionId: sub.id, decision: 'APPROVED', at: T(6) }))).not.toBe('OK');
    expect(code(() => decideReview(s, { actor: u(s, 'admA'), submissionId: sub.id, decision: 'APPROVED', at: T(6) }))).not.toBe('OK');
    expect(decisionFor(s, sub.id)).toBeUndefined();
    expect(openAssignment(s, sub.id)!.supervisorId).toBe(mine);
  });

  it('rotation is preserved: a new Supervisor shares the next uploads in turn', () => {
    const s = smallOrg();
    createSupervisor(s, { actor: u(s, 'admA'), supervisorId: 'sup-new', outletIds: ['o1'], input: { name: 'New', email: 'n@test.local', phone: '9876543210' }, at: T(3) });
    const who = [1, 2, 3, 4, 5, 6].map(() => openAssignment(s, pending(s).id)!.supervisorId);
    expect(new Set(who)).toEqual(new Set(['s1', 's2', 'sup-new']));
    expect(who.slice(0, 3).sort()).toEqual(who.slice(3).sort()); // each once per round
  });
});

describe('command gates refuse by role and scope before any rule runs', () => {
  const input = workerInput('Gate', 'gate@test.local');
  it.each([
    ['Supervisor creating a Worker', 's1', { type: 'CREATE_WORKER', workerId: 'wrk-g1', outletId: 'o1', input }, 'FORBIDDEN'],
    ['Owner creating an SOP', 'owner', { type: 'CREATE_SOP', sopId: 'sop-g', input: details('Gate') }, 'FORBIDDEN'],
    ['Admin creating a Worker at another Admin’s outlet', 'admA', { type: 'CREATE_WORKER', workerId: 'wrk-g2', outletId: 'o3', input }, 'NOT_FOUND'],
    ['Admin transferring to another Admin’s outlet', 'admA', { type: 'TRANSFER_WORKER', workerId: 'w1', toOutletId: 'o3' }, 'NOT_FOUND'],
    ['Admin editing another Admin’s Worker', 'admB', { type: 'UPDATE_WORKER', workerId: 'w1', input }, 'NOT_FOUND'],
    ['Admin creating a Supervisor for another Admin’s outlet', 'admB', { type: 'CREATE_SUPERVISOR', supervisorId: 'sup-g', outletIds: ['o1'], input }, 'NOT_FOUND'],
    ['Supervisor ending an assignment', 's1', { type: 'END_SOP_ASSIGNMENT', assignmentId: 'sa-shared' }, 'FORBIDDEN'],
  ] as const)('%s', (_label, actor, cmd, expected) => {
    const s = withPublished();
    sharedAssignment(s);
    const before = JSON.stringify([...s.users.values()].length);
    expect(code(() => applyCommand(s, actor, cmd as never, T(5)))).toBe(expected);
    expect(JSON.stringify([...s.users.values()].length)).toBe(before);
  });

  it('an Admin with no outlets manages nobody', () => {
    const s = smallOrg();
    expect(adminOutletIds(s, 'admC')).toEqual([]);
    expect(code(() => applyCommand(s, 'admC', { type: 'SET_WORKER_STATUS', workerId: 'w1', active: false } as never, T(5)))).toBe('NOT_FOUND');
  });
});
