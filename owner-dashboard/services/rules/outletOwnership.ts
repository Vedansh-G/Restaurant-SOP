import type { OutletAdminAssignment, User } from '@/types/model';
import { adminOutletIds } from './access';
import { logActivity } from './activity';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from './errors';
import { getOutlet, nextId, type OrgState } from './state';

/**
 * Exclusive Admin-to-outlet ownership (ARCHITECTURE.md §5, decision D1).
 * Invariant: at most one open OutletAdminAssignment per outlet.
 */

export function currentOwnership(state: OrgState, outletId: string): OutletAdminAssignment | undefined {
  return state.outletAdminAssignments.find((a) => a.outletId === outletId && a.endedAt === null);
}

export function ownershipHistory(state: OrgState, outletId: string): OutletAdminAssignment[] {
  return state.outletAdminAssignments.filter((a) => a.outletId === outletId).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

function assertOwner(actor: User) {
  if (actor.role !== 'OWNER') throw new ForbiddenError('OWNER_ONLY', 'Only the Owner can assign outlets to Admins.');
}

function getActiveAdmin(state: OrgState, adminId: string): User {
  const admin = state.users.get(adminId);
  if (!admin || admin.role !== 'ADMIN') throw new NotFoundError('Admin');
  if (admin.status !== 'ACTIVE') throw new ValidationError('ADMIN_INACTIVE', 'Activate this Admin before assigning outlets.');
  return admin;
}

export interface OwnershipChange {
  outletId: string;
  fromAdminId: string | null;
  toAdminId: string | null;
}

/** Preview what assigning these outlets would do — used by the confirmation dialog. */
export function planAssignment(state: OrgState, adminId: string, outletIds: string[]): OwnershipChange[] {
  return [...new Set(outletIds)]
    .map((outletId) => ({ outletId, fromAdminId: currentOwnership(state, outletId)?.adminId ?? null, toAdminId: adminId }))
    .filter((c) => c.fromAdminId !== adminId);
}

/**
 * Give outlets to an Admin. Outlets held by another Admin are *moved*: the old record is closed
 * and a new one opened in the same step, so two Admins never hold the same outlet.
 */
export function assignOutletsToAdmin(
  state: OrgState,
  args: {
    actor: User;
    adminId: string;
    outletIds: string[];
    at: string;
    /**
     * Current holder the Owner saw when confirming (outletId → adminId or null). If any outlet has
     * changed hands since, nothing is applied, so the confirmation never describes a different move.
     */
    expectedHolders?: Record<string, string | null>;
  },
): OwnershipChange[] {
  const { actor, adminId, at } = args;
  assertOwner(actor);
  const admin = getActiveAdmin(state, adminId);
  args.outletIds.forEach((id) => getOutlet(state, id));
  const changes = planAssignment(state, adminId, args.outletIds);
  if (args.expectedHolders) {
    for (const id of args.outletIds) {
      if (!(id in args.expectedHolders)) continue;
      const holder = currentOwnership(state, id)?.adminId ?? null;
      if (holder !== args.expectedHolders[id]) {
        throw new ConflictError('STALE_OWNERSHIP', `${getOutlet(state, id).name} changed hands while you were confirming. Review the changes again.`);
      }
    }
  }

  for (const change of changes) {
    const open = currentOwnership(state, change.outletId);
    if (open) {
      open.endedAt = at;
      open.endReason = 'REASSIGNED';
    }
    state.outletAdminAssignments.push({
      id: nextId(state, 'own'),
      outletId: change.outletId,
      adminId,
      startedAt: at,
      endedAt: null,
      assignedBy: actor.id,
    });
    const outlet = getOutlet(state, change.outletId);
    const from = change.fromAdminId ? state.users.get(change.fromAdminId)?.name : null;
    logActivity(state, actor, {
      at,
      action: from ? 'OUTLET_MOVED' : 'OUTLET_ASSIGNED',
      outletId: change.outletId,
      targetType: 'OUTLET',
      targetId: change.outletId,
      summary: from
        ? `Moved ${outlet.name} – ${outlet.area} from ${from} to ${admin.name}`
        : `Assigned ${outlet.name} – ${outlet.area} to ${admin.name}`,
    });
  }
  assertOwnershipInvariant(state);
  return changes;
}

/** Take an outlet away from its Admin, leaving it unassigned. */
export function releaseOutlet(state: OrgState, args: { actor: User; outletId: string; at: string }): void {
  assertOwner(args.actor);
  const outlet = getOutlet(state, args.outletId);
  const open = currentOwnership(state, args.outletId);
  if (!open) throw new ConflictError('ALREADY_UNASSIGNED', 'This outlet has no Admin.');
  open.endedAt = args.at;
  open.endReason = 'RELEASED';
  logActivity(state, args.actor, {
    at: args.at,
    action: 'OUTLET_RELEASED',
    outletId: outlet.id,
    targetType: 'OUTLET',
    targetId: outlet.id,
    summary: `Released ${outlet.name} – ${outlet.area} from ${state.users.get(open.adminId)?.name ?? 'Admin'}`,
  });
}

/** Deactivation is blocked while the Admin still owns outlets (decision D10). */
export function setAdminStatus(state: OrgState, args: { actor: User; adminId: string; active: boolean; at: string }): void {
  assertOwner(args.actor);
  const admin = state.users.get(args.adminId);
  if (!admin || admin.role !== 'ADMIN') throw new NotFoundError('Admin');
  if (!args.active) {
    const owned = adminOutletIds(state, admin.id);
    if (owned.length > 0) {
      throw new ConflictError(
        'ADMIN_OWNS_OUTLETS',
        `Move or release ${admin.name}'s ${owned.length} outlet${owned.length > 1 ? 's' : ''} before deactivating.`,
      );
    }
  }
  if ((admin.status === 'ACTIVE') === args.active) return;
  admin.status = args.active ? 'ACTIVE' : 'INACTIVE';
  admin.deactivatedAt = args.active ? null : args.at;
  logActivity(state, args.actor, {
    at: args.at,
    action: args.active ? 'ADMIN_ACTIVATED' : 'ADMIN_DEACTIVATED',
    targetType: 'ADMIN',
    targetId: admin.id,
    summary: `${args.active ? 'Activated' : 'Deactivated'} Admin ${admin.name}`,
  });
}

export function assertOwnershipInvariant(state: OrgState): void {
  const open = new Set<string>();
  for (const a of state.outletAdminAssignments) {
    if (a.endedAt !== null) continue;
    if (open.has(a.outletId)) throw new Error(`Invariant broken: outlet ${a.outletId} has two open Admin assignments`);
    open.add(a.outletId);
  }
}
