import { describe, expect, it } from 'vitest';
import { ForbiddenError, NotFoundError } from '@/services/rules/errors';
import { recordSubmission } from '@/services/rules/submissions';
import { applyCommand, type Command } from '@/services/server/commands';
import type { WorkerUser } from '@/types/model';
import { addTask, smallOrg, T, u } from './fixtures';

/**
 * Every mutating mock endpoint, called by every role. Mirrors what the backend must enforce:
 * the UI hiding a button is never the only protection.
 */
function orgWithPending() {
  const s = smallOrg();
  const task = addTask(s, 'o1', 'w1');
  const sub = recordSubmission(s, { actor: u<WorkerUser>(s, 'w1'), taskId: task.id, clientSubmissionId: 'c', capturedAt: T(5), uploadedAt: T(5) });
  s.sops.set('sop', {
    id: 'sop', name: 'SOP', description: '', category: '', checklistType: 'START_OF_DAY', status: 'DRAFT', currentVersion: null,
    draftTasks: [{ id: 't', order: 1, title: 'Task', description: '', instructions: [], photoRequired: false, mandatory: true, deadline: '09:00' }],
    createdBy: 'admA', createdAt: T(0), updatedAt: T(0),
  });
  return { s, subId: sub.id };
}

type Case = { name: string; cmd: (subId: string) => Command; allowed: string };

const CASES: Case[] = [
  { name: 'assign outlet to Admin', cmd: () => ({ type: 'ASSIGN_OUTLETS', adminId: 'admC', outletIds: ['o1'] }), allowed: 'owner' },
  { name: 'release outlet', cmd: () => ({ type: 'RELEASE_OUTLET', outletId: 'o3' }), allowed: 'owner' },
  { name: 'deactivate Admin', cmd: () => ({ type: 'SET_ADMIN_STATUS', adminId: 'admC', active: false }), allowed: 'owner' },
  { name: 'deactivate Supervisor', cmd: () => ({ type: 'SET_SUPERVISOR_STATUS', supervisorId: 's2', active: false }), allowed: 'admA' },
  { name: 'add Supervisor to outlet', cmd: () => ({ type: 'ADD_SUPERVISOR_TO_OUTLET', supervisorId: 's4', outletId: 'o1' }), allowed: 'admA' },
  { name: 'reassign review', cmd: (id) => ({ type: 'REASSIGN_REVIEWS', items: [{ submissionId: id, expectedSupervisorId: 's1' }], toSupervisorId: 's2' }), allowed: 'admA' },
  { name: 'approve review', cmd: (id) => ({ type: 'DECIDE_REVIEW', submissionId: id, decision: 'APPROVED' }), allowed: 's1' },
  { name: 'publish SOP', cmd: () => ({ type: 'PUBLISH_SOP', sopId: 'sop' }), allowed: 'admA' },
];

const ACTORS = ['owner', 'admA', 's1', 'w1'];

describe('mock endpoint authorisation by role', () => {
  for (const c of CASES) {
    it(`${c.name}: only ${c.allowed}`, () => {
      for (const actor of ACTORS) {
        const { s, subId } = orgWithPending();
        const run = () => applyCommand(s, actor, c.cmd(subId), T(6));
        if (actor === c.allowed) expect(run, actor).not.toThrow();
        else expect(run, actor).toThrow(ForbiddenError);
      }
    });
  }

  it('an Admin cannot act on another Admin’s outlet', () => {
    const { s, subId } = orgWithPending();
    expect(() => applyCommand(s, 'admB', { type: 'ADD_SUPERVISOR_TO_OUTLET', supervisorId: 's4', outletId: 'o1' }, T(6))).toThrow(NotFoundError);
    expect(() =>
      applyCommand(s, 'admB', { type: 'REASSIGN_REVIEWS', items: [{ submissionId: subId, expectedSupervisorId: 's1' }], toSupervisorId: 's2' }, T(6)),
    ).toThrow(NotFoundError);
    expect(() => applyCommand(s, 'admB', { type: 'ASSIGN_SOP', sopId: 'sop', outletIds: ['o1'], effectiveFrom: '2026-12-16' }, T(6))).toThrow(NotFoundError);
  });

  it('a Supervisor cannot review at an outlet they are not assigned to', () => {
    const { s, subId } = orgWithPending();
    expect(() => applyCommand(s, 's3', { type: 'DECIDE_REVIEW', submissionId: subId, decision: 'APPROVED' }, T(6))).toThrow(NotFoundError);
  });

  it('inactive accounts are refused for every command', () => {
    const { s, subId } = orgWithPending();
    for (const id of ['owner', 'admA', 's1']) {
      s.users.get(id)!.status = 'INACTIVE';
      s.users.get(id)!.deactivatedAt = T(5, 30);
    }
    for (const c of CASES) expect(() => applyCommand(s, c.allowed, c.cmd(subId), T(6))).toThrow(expect.objectContaining({ code: 'ACCOUNT_INACTIVE' }));
  });
});
