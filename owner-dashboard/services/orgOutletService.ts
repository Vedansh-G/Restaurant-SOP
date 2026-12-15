import type { ChecklistType } from '@/types/model';
import type { ComplianceLevel } from '@/types/domain';
import { complianceLevel, type ComplianceStats } from '@/utils/compliance';
import { dateKey } from '@/utils/date';
import { latency } from './api';
import { begin } from './internal/serviceContext';
import {
  byChecklistType,
  complianceTrend,
  outletRef,
  outletSummaries,
  ownershipPeriods,
  submissionView,
  supervisorPerformance,
  userName,
  workerPerformance,
  type OutletRef,
  type OutletSummary,
  type OwnershipPeriod,
  type Ref,
  type SubmissionView,
  type SupervisorPerformance,
  type TrendPoint,
  type WorkerPerformance,
} from './internal/orgViews';
import { trendRange } from './reportRange';
import { complianceOf, evaluateTasks, inRange, openReviewAssignments, pendingCounts, tasksFor, type DateRange, type PendingCounts } from './rules/metrics';
import { currentOwnership } from './rules/outletOwnership';
import { versionsOf } from './rules/sopVersioning';

/**
 * v2 outlet read models. Future endpoints: GET /outlets?from=&to=, GET /outlets/:id?from=&to=.
 * (services/outletService.ts is the v1 service still used by the first-release worker screens.)
 * MOCK: computed in the browser from the generated history.
 */

export async function listOutlets(actorId: string, range: DateRange): Promise<OutletSummary[]> {
  await latency(100, 220);
  const { state, now, scope } = begin(actorId, 'outlets.view');
  const rows = evaluateTasks(state, tasksFor(state, scope, range), now);
  const scopeSet = new Set(scope);
  const open = openReviewAssignments(state, (a) => scopeSet.has(a.outletId));
  return outletSummaries(state, scope, rows, open, now).sort((a, b) => a.name.localeCompare(b.name) || a.area.localeCompare(b.area));
}

export interface OutletSopView {
  assignmentId: string;
  sopId: string;
  name: string;
  category: string;
  checklistType: ChecklistType;
  version: number;
  /** A newer published version exists than the one assigned. */
  newerVersion: number | null;
  taskCount: number;
  frequency: 'DAILY' | 'WEEKLY';
  applicableDays: number[];
  effectiveFrom: string;
  assignedBy: Ref;
}

export interface OutletDetail {
  outlet: OutletRef & { address: string; geofenceRadiusM: number };
  admin: Ref | null;
  ownership: OwnershipPeriod[];
  range: DateRange;
  trendRange: DateRange;
  stats: ComplianceStats;
  band: ComplianceLevel;
  byType: Record<ChecklistType, ComplianceStats>;
  pending: PendingCounts;
  trend: TrendPoint[];
  supervisors: SupervisorPerformance[];
  workers: WorkerPerformance[];
  sops: OutletSopView[];
  /** Latest first, within the range. */
  submissions: SubmissionView[];
  submissionTotal: number;
}

const SUBMISSION_LIMIT = 60;

export async function getOutletDetail(actorId: string, outletId: string, range: DateRange): Promise<OutletDetail> {
  await latency(120, 240);
  // Refused (NotFound) when the outlet is outside the caller's scope — including right after a move.
  const { state, now } = begin(actorId, 'outlets.view', { outletId });
  const o = state.outlets.get(outletId)!;
  const tRange = trendRange(range);
  const from = tRange.from < range.from ? tRange.from : range.from;
  const allRows = evaluateTasks(state, tasksFor(state, [outletId], { from, to: range.to }), now);
  const rows = allRows.filter((r) => inRange(range, r.task.date));
  const stats = complianceOf(rows);
  const owner = currentOwnership(state, outletId);
  const today = dateKey(new Date(now));

  const supervisorIds = [...new Set(state.supervisorOutlets.filter((l) => l.outletId === outletId && l.until === null).map((l) => l.supervisorId))];

  const sops: OutletSopView[] = state.sopAssignments
    .filter((a) => a.active && a.outletIds.includes(outletId) && a.effectiveFrom <= today && (a.effectiveTo === null || a.effectiveTo >= today))
    .flatMap((a) => {
      const sop = state.sops.get(a.sopId);
      if (!sop || sop.status !== 'PUBLISHED') return [];
      const versions = versionsOf(state, a.sopId);
      const v = versions.find((x) => x.version === a.sopVersion);
      const latest = versions[versions.length - 1]?.version ?? a.sopVersion;
      return [
        {
          assignmentId: a.id,
          sopId: sop.id,
          name: sop.name,
          category: sop.category,
          checklistType: sop.checklistType,
          version: a.sopVersion,
          newerVersion: latest > a.sopVersion ? latest : null,
          taskCount: v?.tasks.length ?? 0,
          frequency: a.frequency,
          applicableDays: a.applicableDays,
          effectiveFrom: a.effectiveFrom,
          assignedBy: { id: a.createdBy, name: userName(state, a.createdBy) },
        },
      ];
    })
    .sort((a, b) => a.checklistType.localeCompare(b.checklistType) || a.name.localeCompare(b.name));

  const taskIds = new Set(rows.map((r) => r.task.id));
  const subs = [...state.submissions.values()].filter((s) => s.outletId === outletId && taskIds.has(s.taskInstanceId)).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));

  return {
    outlet: { ...outletRef(state, outletId), address: o.address, geofenceRadiusM: o.geofenceRadiusM },
    admin: owner ? { id: owner.adminId, name: userName(state, owner.adminId) } : null,
    // History stays with the outlet (§5 rule 5): whoever may see the outlet sees its full history.
    ownership: ownershipPeriods(state, (oid) => oid === outletId),
    range,
    trendRange: tRange,
    stats,
    band: complianceLevel(stats.compliance),
    byType: byChecklistType(rows),
    pending: pendingCounts(openReviewAssignments(state, (a) => a.outletId === outletId), now),
    trend: complianceTrend(allRows.filter((r) => inRange(tRange, r.task.date)), tRange),
    supervisors: supervisorPerformance(state, supervisorIds, range, now, new Set([outletId])),
    workers: workerPerformance(state, outletId, rows),
    sops,
    submissions: subs.slice(0, SUBMISSION_LIMIT).map((s) => submissionView(state, s)),
    submissionTotal: subs.length,
  };
}

/** Every outlet with its current Admin — for the Owner's outlet picker. Future: GET /outlets/ownership. */
export interface OutletHolder extends OutletRef {
  holder: Ref | null;
}

export async function listOutletHolders(actorId: string): Promise<OutletHolder[]> {
  await latency(60, 140);
  const { state } = begin(actorId, 'outlets.assignAdmin');
  return [...state.outlets.keys()]
    .map((id) => {
      const own = currentOwnership(state, id);
      return { ...outletRef(state, id), holder: own ? { id: own.adminId, name: userName(state, own.adminId) } : null };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.area.localeCompare(b.area));
}
