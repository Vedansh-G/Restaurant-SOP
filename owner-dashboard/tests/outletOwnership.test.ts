import { describe, expect, it } from 'vitest';
import { adminOutletIds } from '@/services/rules/access';
import { ConflictError, ForbiddenError, ValidationError } from '@/services/rules/errors';
import {
  assertOwnershipInvariant,
  assignOutletsToAdmin,
  currentOwnership,
  ownershipHistory,
  planAssignment,
  releaseOutlet,
  setAdminStatus,
} from '@/services/rules/outletOwnership';
import { smallOrg, T, u } from './fixtures';

describe('exclusive Admin outlet ownership', () => {
  it('only the Owner can assign, move or release outlets', () => {
    const s = smallOrg();
    for (const actor of ['admA', 's1', 'w1']) {
      expect(() => assignOutletsToAdmin(s, { actor: u(s, actor), adminId: 'admC', outletIds: ['o1'], at: T(5) })).toThrow(ForbiddenError);
      expect(() => releaseOutlet(s, { actor: u(s, actor), outletId: 'o1', at: T(5) })).toThrow(ForbiddenError);
      expect(() => setAdminStatus(s, { actor: u(s, actor), adminId: 'admC', active: false, at: T(5) })).toThrow(ForbiddenError);
    }
    expect(currentOwnership(s, 'o1')!.adminId).toBe('admA');
  });

  it('moving an outlet closes the old record and opens one new record in the same step', () => {
    const s = smallOrg();
    const changes = assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admB', outletIds: ['o1'], at: T(6) });
    expect(changes).toEqual([{ outletId: 'o1', fromAdminId: 'admA', toAdminId: 'admB' }]);
    const history = ownershipHistory(s, 'o1');
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ adminId: 'admA', endedAt: T(6), endReason: 'REASSIGNED' });
    expect(history[1]).toMatchObject({ adminId: 'admB', startedAt: T(6), endedAt: null, assignedBy: 'owner' });
    expect(adminOutletIds(s, 'admA')).toEqual(['o2']);
    expect(adminOutletIds(s, 'admB').sort()).toEqual(['o1', 'o3']);
    assertOwnershipInvariant(s);
  });

  it('never creates a duplicate record when the outlet is already with that Admin', () => {
    const s = smallOrg();
    expect(planAssignment(s, 'admA', ['o1', 'o1', 'o2'])).toEqual([]);
    assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admA', outletIds: ['o1', 'o1'], at: T(6) });
    expect(ownershipHistory(s, 'o1')).toHaveLength(1);
  });

  it('keeps at most one open record per outlet through many moves', () => {
    const s = smallOrg();
    const admins = ['admB', 'admC', 'admA', 'admC'];
    admins.forEach((adminId, i) => assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId, outletIds: ['o1', 'o2', 'o3'], at: T(6 + i) }));
    assertOwnershipInvariant(s);
    expect(['o1', 'o2', 'o3'].map((o) => currentOwnership(s, o)!.adminId)).toEqual(['admC', 'admC', 'admC']);
    expect(ownershipHistory(s, 'o1').map((h) => h.adminId)).toEqual(['admA', 'admB', 'admC', 'admA', 'admC']);
  });

  it('refuses inactive Admins as new owners and leaves state unchanged', () => {
    const s = smallOrg();
    setAdminStatus(s, { actor: u(s, 'owner'), adminId: 'admC', active: false, at: T(5) });
    const before = JSON.stringify(s.outletAdminAssignments);
    expect(() => assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admC', outletIds: ['o1'], at: T(6) })).toThrow(ValidationError);
    expect(JSON.stringify(s.outletAdminAssignments)).toBe(before);
  });

  it('releasing leaves the outlet unassigned with history kept', () => {
    const s = smallOrg();
    releaseOutlet(s, { actor: u(s, 'owner'), outletId: 'o3', at: T(6) });
    expect(currentOwnership(s, 'o3')).toBeUndefined();
    expect(ownershipHistory(s, 'o3')[0]).toMatchObject({ endReason: 'RELEASED', endedAt: T(6) });
    expect(() => releaseOutlet(s, { actor: u(s, 'owner'), outletId: 'o3', at: T(7) })).toThrow(ConflictError);
  });

  it('blocks deactivating an Admin who still owns outlets', () => {
    const s = smallOrg();
    expect(() => setAdminStatus(s, { actor: u(s, 'owner'), adminId: 'admB', active: false, at: T(6) })).toThrow(
      expect.objectContaining({ code: 'ADMIN_OWNS_OUTLETS' }),
    );
    expect(s.users.get('admB')!.status).toBe('ACTIVE');
    releaseOutlet(s, { actor: u(s, 'owner'), outletId: 'o3', at: T(7) });
    setAdminStatus(s, { actor: u(s, 'owner'), adminId: 'admB', active: false, at: T(8) });
    expect(s.users.get('admB')).toMatchObject({ status: 'INACTIVE', deactivatedAt: T(8) });
  });

  it('logs every ownership change to the activity log', () => {
    const s = smallOrg();
    assignOutletsToAdmin(s, { actor: u(s, 'owner'), adminId: 'admB', outletIds: ['o1'], at: T(6) });
    releaseOutlet(s, { actor: u(s, 'owner'), outletId: 'o2', at: T(7) });
    expect(s.activity.map((a) => [a.action, a.actorId, a.outletId])).toEqual([
      ['OUTLET_MOVED', 'owner', 'o1'],
      ['OUTLET_RELEASED', 'owner', 'o2'],
    ]);
  });
});
