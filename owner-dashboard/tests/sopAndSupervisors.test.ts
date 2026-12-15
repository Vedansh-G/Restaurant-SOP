import { describe, expect, it } from 'vitest';
import { supervisorOutletIds } from '@/services/rules/access';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/services/rules/errors';
import { assignmentAppliesOn, assignSop, publishSop, versionsOf } from '@/services/rules/sopVersioning';
import { addSupervisorToOutlet, removeSupervisorFromOutlet, setSupervisorStatus } from '@/services/rules/supervisors';
import type { SopTaskDefinition } from '@/types/model';
import { smallOrg, T, u } from './fixtures';

const task = (title: string, deadline = '09:00'): SopTaskDefinition => ({
  id: title, order: 1, title, description: '', instructions: [], photoRequired: true, mandatory: true, deadline,
});

function withDraft() {
  const s = smallOrg();
  s.sops.set('sop', {
    id: 'sop', name: 'Opening', description: '', category: 'Kitchen', checklistType: 'START_OF_DAY', status: 'DRAFT',
    currentVersion: null, draftTasks: [task('Gas'), task('Fridge')], createdBy: 'admA', createdAt: T(0), updatedAt: T(0),
  });
  return s;
}

describe('SOP versioning', () => {
  it('publishing creates immutable, numbered versions', () => {
    const s = withDraft();
    const v1 = publishSop(s, { actor: u(s, 'admA'), sopId: 'sop', at: T(5) });
    const v1Copy = JSON.stringify(v1);
    s.sops.get('sop')!.draftTasks = [task('Gas'), task('Fridge'), task('Floor')];
    const v2 = publishSop(s, { actor: u(s, 'admA'), sopId: 'sop', at: T(6) });
    expect([v1.version, v2.version]).toEqual([1, 2]);
    expect(JSON.stringify(versionsOf(s, 'sop')[0])).toBe(v1Copy);
    expect(s.sops.get('sop')).toMatchObject({ currentVersion: 2, draftTasks: null, status: 'PUBLISHED' });
  });

  it('validates drafts and only lets Admins publish', () => {
    const s = withDraft();
    for (const actor of ['owner', 's1', 'w1']) expect(() => publishSop(s, { actor: u(s, actor), sopId: 'sop', at: T(5) })).toThrow(ForbiddenError);
    s.sops.get('sop')!.draftTasks = [task('Bad', '25:00')];
    expect(() => publishSop(s, { actor: u(s, 'admA'), sopId: 'sop', at: T(5) })).toThrow(ValidationError);
  });

  it('assignments pin the published version and stay within the Admin’s outlets', () => {
    const s = withDraft();
    expect(() => assignSop(s, { actor: u(s, 'admA'), sopId: 'sop', outletIds: ['o1'], effectiveFrom: '2026-12-16', at: T(5) })).toThrow(ValidationError);
    publishSop(s, { actor: u(s, 'admA'), sopId: 'sop', at: T(5) });
    const a = assignSop(s, { actor: u(s, 'admA'), sopId: 'sop', outletIds: ['o1', 'o2'], effectiveFrom: '2026-12-16', applicableDays: [1, 3], at: T(6) });
    expect(a.sopVersion).toBe(1);
    expect(assignmentAppliesOn(a, 'o1', '2026-12-16', 3)).toBe(true);
    expect(assignmentAppliesOn(a, 'o1', '2026-12-16', 2)).toBe(false);
    expect(assignmentAppliesOn(a, 'o3', '2026-12-16', 3)).toBe(false);
    expect(() => assignSop(s, { actor: u(s, 'admA'), sopId: 'sop', outletIds: ['o3'], effectiveFrom: '2026-12-16', at: T(6) })).toThrow(NotFoundError);
  });
});

describe('Supervisor management (Admin)', () => {
  it('Admins manage Supervisors only in their own outlets', () => {
    const s = smallOrg();
    addSupervisorToOutlet(s, { actor: u(s, 'admA'), supervisorId: 's4', outletId: 'o1', at: T(5) });
    expect(supervisorOutletIds(s, 's4').sort()).toEqual(['o1', 'o3']);
    expect(() => addSupervisorToOutlet(s, { actor: u(s, 'admA'), supervisorId: 's4', outletId: 'o1', at: T(6) })).toThrow(ConflictError);
    expect(() => addSupervisorToOutlet(s, { actor: u(s, 'admA'), supervisorId: 's1', outletId: 'o3', at: T(6) })).toThrow(NotFoundError);
    expect(() => setSupervisorStatus(s, { actor: u(s, 'admB'), supervisorId: 's1', active: false, at: T(6) })).toThrow(NotFoundError);
    expect(() => setSupervisorStatus(s, { actor: u(s, 'owner'), supervisorId: 's1', active: false, at: T(6) })).toThrow(ForbiddenError);
  });

  it('removal closes the link but keeps it as history', () => {
    const s = smallOrg();
    removeSupervisorFromOutlet(s, { actor: u(s, 'admA'), supervisorId: 's2', outletId: 'o1', at: T(5) });
    expect(supervisorOutletIds(s, 's2')).toEqual([]);
    expect(supervisorOutletIds(s, 's2', T(3))).toEqual(['o1']);
    expect(() => removeSupervisorFromOutlet(s, { actor: u(s, 'admA'), supervisorId: 's2', outletId: 'o1', at: T(6) })).toThrow(ConflictError);
  });

  it('reactivation restores the Supervisor to the rotation', () => {
    const s = smallOrg();
    setSupervisorStatus(s, { actor: u(s, 'admA'), supervisorId: 's2', active: false, at: T(5) });
    expect(s.users.get('s2')).toMatchObject({ status: 'INACTIVE', deactivatedAt: T(5) });
    setSupervisorStatus(s, { actor: u(s, 'admA'), supervisorId: 's2', active: true, at: T(6) });
    expect(s.users.get('s2')).toMatchObject({ status: 'ACTIVE', deactivatedAt: null });
  });
});
