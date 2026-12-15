import type { ActivityLogEntry, ChecklistType, OwnershipEndReason, ReviewAssignment, Submission } from '@/types/model';
import type { AccountStatus, Role } from '@/types/roles';
import type { ComplianceLevel } from '@/types/domain';
import { complianceLevel, mergeComplianceStats, type ComplianceStats } from '@/utils/compliance';
import { dateKey } from '@/utils/date';
import { resolvePhotoUri } from '@/utils/mockPhoto';
import {
  activeSopIdsAt,
  activeSupervisorIdsAt,
  activeWorkerIdsAt,
  complianceBy,
  complianceOf,
  dailyCompliance,
  decisionsIn,
  groupBy,
  openReviewAssignments,
  pendingCounts,
  reviewStatsOf,
  type DateRange,
  type DecisionRow,
  type PendingCounts,
  type ReviewStats,
  type TaskRow,
} from '../rules/metrics';
import { currentOwnership } from '../rules/outletOwnership';
import { openAssignment } from '../rules/reviewRotation';
import type { OrgState } from '../rules/state';

/**
 * Builds the read models (DTOs) the management screens show. Shapes mirror future API responses.
 * INTERNAL to services/: callers must have authorised the actor and limited `outletIds` to their scope.
 */

export interface Ref {
  id: string;
  name: string;
}

export interface OutletRef extends Ref {
  area: string;
  city: string;
}

export function outletRef(state: OrgState, id: string): OutletRef {
  const o = state.outlets.get(id)!;
  return { id: o.id, name: o.name, area: o.area, city: o.city };
}

export function userName(state: OrgState, id: string | null | undefined): string {
  if (!id) return '—';
  if (id === 'SYSTEM') return 'System';
  return state.users.get(id)?.name ?? 'Unknown user';
}

// ---------- outlets ----------

export interface OutletSummary extends OutletRef {
  admin: Ref | null;
  supervisors: number;
  workers: number;
  activeSops: number;
  stats: ComplianceStats;
  band: ComplianceLevel;
  pending: PendingCounts;
}

export function outletSummaries(state: OrgState, outletIds: string[], rows: TaskRow[], open: ReviewAssignment[], now: string): OutletSummary[] {
  const statsByOutlet = complianceBy(rows, (r) => r.task.outletId);
  const openByOutlet = groupBy(open, (a) => a.outletId);
  const today = dateKey(new Date(now));
  return outletIds.map((id) => {
    const owner = currentOwnership(state, id);
    const stats = statsByOutlet.get(id) ?? complianceOf([]);
    return {
      ...outletRef(state, id),
      admin: owner ? { id: owner.adminId, name: userName(state, owner.adminId) } : null,
      supervisors: activeSupervisorIdsAt(state, id).length,
      workers: activeWorkerIdsAt(state, id).length,
      activeSops: activeSopIdsAt(state, id, today).length,
      stats,
      band: complianceLevel(stats.compliance),
      pending: pendingCounts(openByOutlet.get(id) ?? [], now),
    };
  });
}

// ---------- trends ----------

export interface TrendPoint {
  date: string;
  compliance: number | null;
  sod: number | null;
  eod: number | null;
  due: number;
}

export function complianceTrend(rows: TaskRow[], range: DateRange): TrendPoint[] {
  return dailyCompliance(rows, range).map((p) => ({
    date: p.date,
    compliance: p.all.compliance,
    sod: p.byType.START_OF_DAY.compliance,
    eod: p.byType.END_OF_DAY.compliance,
    due: p.all.due,
  }));
}

export function byChecklistType(rows: TaskRow[]): Record<ChecklistType, ComplianceStats> {
  return {
    START_OF_DAY: complianceOf(rows, (r) => r.task.checklistType === 'START_OF_DAY'),
    END_OF_DAY: complianceOf(rows, (r) => r.task.checklistType === 'END_OF_DAY'),
  };
}

// ---------- people ----------

export interface PersonBase extends Ref {
  email: string;
  phone: string;
  status: AccountStatus;
  createdAt: string;
  lastActiveAt: string | null;
}

function personBase(state: OrgState, id: string): PersonBase {
  const u = state.users.get(id)!;
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, status: u.status, createdAt: u.createdAt, lastActiveAt: u.lastActiveAt };
}

export interface AdminPerformance extends PersonBase {
  outlets: OutletRef[];
  supervisors: number;
  workers: number;
  stats: ComplianceStats;
  band: ComplianceLevel;
  pending: PendingCounts;
}

/** Operational results of the outlets each Admin owns *now* (ARCHITECTURE.md §7). */
export function adminPerformance(state: OrgState, adminIds: string[], summaries: OutletSummary[]): AdminPerformance[] {
  const byAdmin = groupBy(summaries, (s) => s.admin?.id ?? null);
  return adminIds.map((id) => {
    const owned = byAdmin.get(id) ?? [];
    const sup = new Set(owned.flatMap((o) => activeSupervisorIdsAt(state, o.id)));
    const merged = mergeComplianceStats(owned.map((o) => o.stats));
    return {
      ...personBase(state, id),
      outlets: owned.map(({ id: oid, name, area, city }) => ({ id: oid, name, area, city })),
      supervisors: sup.size,
      workers: owned.reduce((n, o) => n + o.workers, 0),
      stats: merged,
      band: complianceLevel(merged.compliance),
      pending: owned.reduce<PendingCounts>((p, o) => ({ assigned: p.assigned + o.pending.assigned, overdue: p.overdue + o.pending.overdue, pool: p.pool + o.pending.pool }), { assigned: 0, overdue: 0, pool: 0 }),
    };
  });
}

export interface SupervisorPerformance extends PersonBase {
  /** Current outlets (within the caller's scope). */
  outlets: OutletRef[];
  /** Admins who own those outlets now. */
  admins: Ref[];
  review: ReviewStats;
  /** Pending items assigned to this Supervisor — pool items are never counted here. */
  pending: { assigned: number; overdue: number };
}

/**
 * Review performance per Supervisor. `outletScope` limits decisions, pending items and outlets to
 * what the caller may see (null = all). Each pending submission counts against one Supervisor only.
 */
export function supervisorPerformance(
  state: OrgState,
  supervisorIds: string[],
  range: DateRange,
  now: string,
  outletScope: Set<string> | null,
): SupervisorPerformance[] {
  const ids = new Set(supervisorIds);
  const decisions = groupBy(
    decisionsIn(state, range, (d, s) => ids.has(d.reviewerId) && (!outletScope || outletScope.has(s.outletId))),
    (r) => r.decision.reviewerId,
  );
  const open = groupBy(
    openReviewAssignments(state, (a) => a.supervisorId !== null && ids.has(a.supervisorId) && (!outletScope || outletScope.has(a.outletId))),
    (a) => a.supervisorId,
  );
  return supervisorIds.map((id) => {
    const outletIds = [...new Set(state.supervisorOutlets.filter((l) => l.supervisorId === id && l.until === null).map((l) => l.outletId))].filter(
      (o) => !outletScope || outletScope.has(o),
    );
    const adminIds = [...new Set(outletIds.map((o) => currentOwnership(state, o)?.adminId).filter((a): a is string => !!a))];
    const p = pendingCounts(open.get(id) ?? [], now);
    return {
      ...personBase(state, id),
      outlets: outletIds.map((o) => outletRef(state, o)),
      admins: adminIds.map((a) => ({ id: a, name: userName(state, a) })),
      review: reviewStatsOf(decisions.get(id) ?? []),
      pending: { assigned: p.assigned, overdue: p.overdue },
    };
  });
}

export interface WorkerPerformance extends PersonBase {
  employeeId: string;
  jobTitle: string;
  shift: string;
  stats: ComplianceStats;
}

export function workerPerformance(state: OrgState, outletId: string, rows: TaskRow[]): WorkerPerformance[] {
  const byWorker = complianceBy(rows, (r) => r.task.assignedWorkerId);
  const out: WorkerPerformance[] = [];
  for (const u of state.users.values()) {
    if (u.role !== 'WORKER' || u.outletId !== outletId) continue;
    out.push({ ...personBase(state, u.id), employeeId: u.employeeId, jobTitle: u.jobTitle, shift: u.shift, stats: byWorker.get(u.id) ?? complianceOf([]) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- submissions & reviews ----------

export type SubmissionState = 'AWAITING_SYNC' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';

export interface SubmissionView {
  id: string;
  outlet: OutletRef;
  worker: Ref;
  taskTitle: string;
  sopName: string;
  checklistType: ChecklistType;
  attempt: number;
  deadline: string;
  capturedAt: string;
  uploadedAt: string | null;
  /** Captured after the task deadline. */
  late: boolean;
  photoUrl?: string;
  state: SubmissionState;
  /** Pending only: who it is with now. null = the outlet's unassigned pool. */
  assignedTo: Ref | null;
  reviewer: Ref | null;
  decidedAt: string | null;
  reason?: string;
}

export function submissionView(state: OrgState, s: Submission): SubmissionView {
  const task = state.tasks.get(s.taskInstanceId)!;
  const d = state.reviewDecisions.get(s.id);
  const open = d ? undefined : openAssignment(state, s.id);
  const st: SubmissionState = d ? d.decision : s.uploadedAt === null ? 'AWAITING_SYNC' : 'PENDING_REVIEW';
  return {
    id: s.id,
    outlet: outletRef(state, s.outletId),
    worker: { id: s.workerId, name: userName(state, s.workerId) },
    taskTitle: task.title,
    sopName: task.sopName,
    checklistType: task.checklistType,
    attempt: s.attempt,
    deadline: task.deadline,
    capturedAt: s.capturedAt,
    uploadedAt: s.uploadedAt,
    late: s.capturedAt > task.deadline,
    photoUrl: resolvePhotoUri(s.photoUri, task.title, s.capturedAt),
    state: st,
    assignedTo: open?.supervisorId ? { id: open.supervisorId, name: userName(state, open.supervisorId) } : null,
    reviewer: d ? { id: d.reviewerId, name: userName(state, d.reviewerId) } : null,
    decidedAt: d?.decidedAt ?? null,
    reason: d?.reason,
  };
}

export interface DecisionView extends SubmissionView {
  reviewMinutes: number | null;
  turnaroundMinutes: number | null;
}

export function decisionView(state: OrgState, r: DecisionRow): DecisionView {
  return { ...submissionView(state, r.submission), reviewMinutes: r.reviewMinutes, turnaroundMinutes: r.turnaroundMinutes };
}

export interface PendingView extends SubmissionView {
  /** When it reached the current assignee (or the pool). */
  assignedAt: string;
  overdue: boolean;
}

// ---------- activity & ownership history ----------

export interface ActivityView {
  id: string;
  at: string;
  actor: Ref;
  actorRole: Role | 'SYSTEM';
  action: ActivityLogEntry['action'];
  summary: string;
  outlet: OutletRef | null;
}

export function activityView(state: OrgState, e: ActivityLogEntry): ActivityView {
  return {
    id: e.id,
    at: e.at,
    actor: { id: e.actorId, name: userName(state, e.actorId) },
    actorRole: e.actorRole,
    action: e.action,
    summary: e.summary,
    outlet: e.outletId && state.outlets.has(e.outletId) ? outletRef(state, e.outletId) : null,
  };
}

/** Latest first. */
export function recentActivity(state: OrgState, keep: (e: ActivityLogEntry) => boolean, limit: number): ActivityView[] {
  const out: ActivityView[] = [];
  for (let i = state.activity.length - 1; i >= 0 && out.length < limit; i--) {
    const e = state.activity[i];
    if (keep(e)) out.push(activityView(state, e));
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export interface OwnershipPeriod {
  id: string;
  outlet: OutletRef;
  admin: Ref;
  startedAt: string;
  endedAt: string | null;
  endReason?: OwnershipEndReason;
  assignedBy: Ref;
  /** Admin who held the outlet just before this period (a move), if any. */
  previousAdmin: Ref | null;
  /** Admin it moved to when this period ended by reassignment. */
  nextAdmin: Ref | null;
}

export function ownershipPeriods(state: OrgState, keep: (outletId: string, adminId: string) => boolean): OwnershipPeriod[] {
  const all = state.outletAdminAssignments;
  return all
    .filter((a) => keep(a.outletId, a.adminId))
    .map((a) => {
      const prev = all.find((b) => b.outletId === a.outletId && b.endedAt === a.startedAt && b.endReason === 'REASSIGNED');
      const next = a.endReason === 'REASSIGNED' ? all.find((b) => b.outletId === a.outletId && b.startedAt === a.endedAt) : undefined;
      return {
        id: a.id,
        outlet: outletRef(state, a.outletId),
        admin: { id: a.adminId, name: userName(state, a.adminId) },
        startedAt: a.startedAt,
        endedAt: a.endedAt,
        endReason: a.endReason,
        assignedBy: { id: a.assignedBy, name: userName(state, a.assignedBy) },
        previousAdmin: prev ? { id: prev.adminId, name: userName(state, prev.adminId) } : null,
        nextAdmin: next ? { id: next.adminId, name: userName(state, next.adminId) } : null,
      };
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt) || a.outlet.name.localeCompare(b.outlet.name));
}
