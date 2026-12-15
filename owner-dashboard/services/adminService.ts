import type { ComplianceLevel } from '@/types/domain';
import { complianceLevel, mergeComplianceStats, type ComplianceStats } from '@/utils/compliance';
import { dateKey } from '@/utils/date';
import { latency } from './api';
import { begin } from './internal/serviceContext';
import {
  activityView,
  adminPerformance,
  outletRef,
  outletSummaries,
  ownershipPeriods,
  supervisorPerformance,
  userName,
  type ActivityView,
  type AdminPerformance,
  type OutletRef,
  type OutletSummary,
  type OwnershipPeriod,
  type Ref,
  type SupervisorPerformance,
} from './internal/orgViews';
import { adminOutletIds } from './rules/access';
import type { AdminProfileInput } from './rules/admins';
import { NotFoundError } from './rules/errors';
import { evaluateTasks, inRange, openReviewAssignments, tasksFor, type DateRange, type PendingCounts } from './rules/metrics';
import { planAssignment } from './rules/outletOwnership';
import type { OrgState } from './rules/state';
import { execute } from './server/orgStore';

/**
 * Admin accounts and outlet ownership — Owner only (ARCHITECTURE.md §2, §5).
 * Future endpoints: GET /admins, GET /admins/:id, POST /admins, PATCH /admins/:id,
 * POST /admins/:id/outlets, DELETE /outlets/:id/admin, POST /admins/:id/status.
 * MOCK: reads and writes the in-browser store; writes are journalled in localStorage.
 */

export type { AdminProfileInput };

function adminIds(state: OrgState): string[] {
  return [...state.users.values()].filter((u) => u.role === 'ADMIN').map((u) => u.id);
}

function allOutletSummaries(state: OrgState, now: string, range: DateRange): OutletSummary[] {
  const ids = [...state.outlets.keys()];
  const rows = evaluateTasks(state, tasksFor(state, ids, range), now);
  return outletSummaries(state, ids, rows, openReviewAssignments(state), now);
}

// ---------- reads ----------

export interface AdminDirectory {
  kpis: { total: number; active: number; inactive: number; assignedOutlets: number; unassignedOutlets: number; totalOutlets: number };
  admins: AdminPerformance[];
}

export async function listAdmins(actorId: string, range: DateRange): Promise<AdminDirectory> {
  await latency(100, 220);
  const { state, now } = begin(actorId, 'admins.view');
  const summaries = allOutletSummaries(state, now, range);
  const admins = adminPerformance(state, adminIds(state), summaries).sort(
    (a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'ACTIVE' ? -1 : 1),
  );
  const assigned = summaries.filter((s) => s.admin).length;
  return {
    kpis: {
      total: admins.length,
      active: admins.filter((a) => a.status === 'ACTIVE').length,
      inactive: admins.filter((a) => a.status !== 'ACTIVE').length,
      assignedOutlets: assigned,
      unassignedOutlets: summaries.length - assigned,
      totalOutlets: summaries.length,
    },
    admins,
  };
}

export interface AdminSopSummary {
  id: string;
  name: string;
  status: string;
  currentVersion: number | null;
  checklistType: string;
}

export interface AdminDetail {
  admin: AdminPerformance & { deactivatedAt: string | null };
  range: DateRange;
  /** Operational results of the outlets owned now. */
  outlets: OutletSummary[];
  stats: ComplianceStats;
  band: ComplianceLevel;
  pending: PendingCounts;
  sops: { created: AdminSopSummary[]; activeAssignments: number };
  /** Things the Admin did personally (activity log), kept apart from outlet results. */
  actions: { sopsPublished: number; sopAssignments: number; reassignments: number; userChanges: number; recent: ActivityView[] };
  supervisors: SupervisorPerformance[];
  timeline: OwnershipPeriod[];
}

const USER_ACTIONS = new Set(['SUPERVISOR_ACTIVATED', 'SUPERVISOR_DEACTIVATED', 'SUPERVISOR_ADDED_TO_OUTLET', 'SUPERVISOR_REMOVED_FROM_OUTLET']);

export async function getAdminDetail(actorId: string, adminId: string, range: DateRange): Promise<AdminDetail> {
  await latency(120, 240);
  const { state, now } = begin(actorId, 'admins.view', { userId: adminId });
  const user = state.users.get(adminId);
  if (!user || user.role !== 'ADMIN') throw new NotFoundError('Admin');

  const owned = adminOutletIds(state, adminId);
  const ownedSet = new Set(owned);
  const rows = evaluateTasks(state, tasksFor(state, owned, range), now);
  const outlets = outletSummaries(state, owned, rows, openReviewAssignments(state, (a) => ownedSet.has(a.outletId)), now).sort((a, b) => a.name.localeCompare(b.name));
  const [perf] = adminPerformance(state, [adminId], outlets);
  const stats = mergeComplianceStats(outlets.map((o) => o.stats));
  const today = dateKey(new Date(now));

  const mine = state.activity.filter((e) => e.actorId === adminId);
  const inPeriod = mine.filter((e) => inRange(range, dateKey(new Date(e.at))));
  const supervisorIds = [...new Set(state.supervisorOutlets.filter((l) => l.until === null && ownedSet.has(l.outletId)).map((l) => l.supervisorId))];

  return {
    admin: { ...perf, deactivatedAt: user.deactivatedAt },
    range,
    outlets,
    stats,
    band: complianceLevel(stats.compliance),
    pending: perf.pending,
    sops: {
      created: [...state.sops.values()]
        .filter((s) => s.createdBy === adminId)
        .map((s) => ({ id: s.id, name: s.name, status: s.status, currentVersion: s.currentVersion, checklistType: s.checklistType }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      activeAssignments: state.sopAssignments.filter(
        (a) => a.active && a.effectiveFrom <= today && (a.effectiveTo === null || a.effectiveTo >= today) && a.outletIds.some((o) => ownedSet.has(o)),
      ).length,
    },
    actions: {
      sopsPublished: inPeriod.filter((e) => e.action === 'SOP_PUBLISHED').length,
      sopAssignments: inPeriod.filter((e) => e.action === 'SOP_ASSIGNED').length,
      reassignments: inPeriod.filter((e) => e.action === 'REVIEWS_REASSIGNED').length,
      userChanges: inPeriod.filter((e) => USER_ACTIONS.has(e.action)).length,
      recent: mine.slice(-12).reverse().map((e) => activityView(state, e)),
    },
    supervisors: supervisorPerformance(state, supervisorIds, range, now, ownedSet).sort((a, b) => a.name.localeCompare(b.name)),
    timeline: ownershipPeriods(state, (_o, a) => a === adminId),
  };
}

// ---------- outlet assignment ----------

export interface AssignmentPreviewItem {
  outlet: OutletRef;
  from: Ref | null;
}

/** What assigning these outlets would do, for the confirmation dialog. */
export async function previewOutletAssignment(actorId: string, adminId: string, outletIds: string[]): Promise<{ admin: Ref; changes: AssignmentPreviewItem[] }> {
  await latency(40, 100);
  const { state } = begin(actorId, 'outlets.assignAdmin', { userId: adminId });
  const changes = planAssignment(state, adminId, outletIds).map((c) => ({
    outlet: outletRef(state, c.outletId),
    from: c.fromAdminId ? { id: c.fromAdminId, name: userName(state, c.fromAdminId) } : null,
  }));
  return { admin: { id: adminId, name: userName(state, adminId) }, changes };
}

/**
 * Assign or move outlets to an Admin. `expectedHolders` is what the Owner confirmed; if an outlet
 * changed hands since, the call fails with STALE_OWNERSHIP and nothing changes.
 */
export async function assignOutlets(actorId: string, adminId: string, outletIds: string[], expectedHolders: Record<string, string | null>): Promise<void> {
  await latency(150, 300);
  execute(actorId, { type: 'ASSIGN_OUTLETS', adminId, outletIds, expectedHolders });
}

export async function releaseOutlet(actorId: string, outletId: string): Promise<void> {
  await latency(150, 300);
  execute(actorId, { type: 'RELEASE_OUTLET', outletId });
}

// ---------- account ----------

export async function setAdminStatus(actorId: string, adminId: string, active: boolean): Promise<void> {
  await latency(150, 300);
  execute(actorId, { type: 'SET_ADMIN_STATUS', adminId, active });
}

/** Returns the new Admin's id. MOCK: the account signs in with the demo password. */
export async function createAdmin(actorId: string, input: AdminProfileInput): Promise<string> {
  await latency(150, 300);
  const adminId = `adm-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  execute(actorId, { type: 'CREATE_ADMIN', adminId, input });
  return adminId;
}

export async function updateAdmin(actorId: string, adminId: string, input: AdminProfileInput): Promise<void> {
  await latency(150, 300);
  execute(actorId, { type: 'UPDATE_ADMIN', adminId, input });
}
