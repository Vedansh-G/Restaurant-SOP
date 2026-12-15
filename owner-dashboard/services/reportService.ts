import { complianceLevel, type ComplianceStats } from '@/utils/compliance';
import { latency } from './api';
import { begin } from './internal/serviceContext';
import {
  adminPerformance,
  byChecklistType,
  complianceTrend,
  outletSummaries,
  supervisorPerformance,
  type AdminPerformance,
  type OutletSummary,
  type SupervisorPerformance,
  type TrendPoint,
} from './internal/orgViews';
import { trendRange } from './reportRange';
import { hasCapability } from './rules/access';
import { complianceOf, evaluateTasks, inRange, openReviewAssignments, pendingCounts, tasksFor, type DateRange, type PendingCounts } from './rules/metrics';
import type { ChecklistType } from '@/types/model';
import type { ComplianceLevel } from '@/types/domain';

/**
 * Organisation overview (ARCHITECTURE.md §7). Future endpoint: GET /reports/overview?from=&to=.
 * Computed over the caller's outlet scope, so the same call serves the Admin overview later.
 * MOCK: computed in the browser from the generated history.
 */

export interface OverviewData {
  range: DateRange;
  /** The trend covers at least 7 days, ending on range.to. */
  trendRange: DateRange;
  counts: { outlets: number; unassignedOutlets: number; admins: number; supervisors: number; workers: number };
  stats: ComplianceStats;
  band: ComplianceLevel;
  byType: Record<ChecklistType, ComplianceStats>;
  /** Pending reviews right now (not limited to the date range). */
  pending: PendingCounts;
  trend: TrendPoint[];
  outlets: OutletSummary[];
  /** Owner only (empty for roles without admins.view). */
  admins: AdminPerformance[];
  supervisors: SupervisorPerformance[];
}

/** `outletId` narrows the overview to one outlet in the caller's scope (Admin outlet dashboard). */
export async function getOverview(actorId: string, range: DateRange, outletId?: string): Promise<OverviewData> {
  await latency(120, 260);
  const ctx = begin(actorId, 'reports.view', outletId ? { outletId } : {});
  const { state, now, actor } = ctx;
  const scope = outletId ? [outletId] : ctx.scope;
  const tRange = trendRange(range);
  const from = tRange.from < range.from ? tRange.from : range.from;
  const allRows = evaluateTasks(state, tasksFor(state, scope, { from, to: range.to }), now);
  const rows = allRows.filter((r) => inRange(range, r.task.date));
  const scopeSet = new Set(scope);
  const open = openReviewAssignments(state, (a) => scopeSet.has(a.outletId));
  const outlets = outletSummaries(state, scope, rows, open, now);
  const stats = complianceOf(rows);

  const people = [...state.users.values()];
  const admins = people.filter((u) => u.role === 'ADMIN').map((u) => u.id);
  const scopedAdmins = outletId ? admins.filter((id) => outlets.some((outlet) => outlet.admin?.id === id)) : admins;
  const supervisorIds = people
    .filter((u) => u.role === 'SUPERVISOR' && state.supervisorOutlets.some((l) => l.supervisorId === u.id && l.until === null && scopeSet.has(l.outletId)))
    .map((u) => u.id);

  return {
    range,
    trendRange: tRange,
    counts: {
      outlets: scope.length,
      unassignedOutlets: outlets.filter((o) => !o.admin).length,
      admins: hasCapability(actor.role, 'admins.view')
        ? outletId
          ? scopedAdmins.filter((id) => state.users.get(id)?.status === 'ACTIVE').length
          : people.filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE').length
        : 0,
      supervisors: supervisorIds.filter((id) => state.users.get(id)!.status === 'ACTIVE').length,
      workers: people.filter((u) => u.role === 'WORKER' && u.status === 'ACTIVE' && scopeSet.has(u.outletId)).length,
    },
    stats,
    band: complianceLevel(stats.compliance),
    byType: byChecklistType(rows),
    pending: pendingCounts(open, now),
    trend: complianceTrend(allRows.filter((r) => inRange(tRange, r.task.date)), tRange),
    outlets,
    admins: hasCapability(actor.role, 'admins.view') ? adminPerformance(state, scopedAdmins, outlets) : [],
    supervisors: supervisorPerformance(state, supervisorIds, range, now, actor.role === 'OWNER' && !outletId ? null : scopeSet),
  };
}

export interface SopCompliance {
  sopName: string;
  checklistType: ChecklistType;
  stats: ComplianceStats;
  band: ComplianceLevel;
}

export interface ComplianceReport extends OverviewData {
  bySop: SopCompliance[];
  /** Lowest compliance first (workers with something due). */
  workers: { id: string; name: string; outlet: string; stats: ComplianceStats; band: ComplianceLevel }[];
}

/**
 * Outlet-level compliance report for the caller's scope (one outlet or all of them).
 * Future endpoint: GET /reports/compliance?from&to&outletIds. MOCK: computed in the browser.
 */
export async function getComplianceReport(actorId: string, range: DateRange, outletId?: string): Promise<ComplianceReport> {
  const overview = await getOverview(actorId, range, outletId);
  const ctx = begin(actorId, 'reports.view', outletId ? { outletId } : {});
  const scope = outletId ? [outletId] : ctx.scope;
  const rows = evaluateTasks(ctx.state, tasksFor(ctx.state, scope, range), ctx.now);
  const bySop = new Map<string, typeof rows>();
  const byWorker = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = `${r.task.sopName}|${r.task.checklistType}`;
    (bySop.get(k) ?? bySop.set(k, []).get(k)!).push(r);
    (byWorker.get(r.task.assignedWorkerId) ?? byWorker.set(r.task.assignedWorkerId, []).get(r.task.assignedWorkerId)!).push(r);
  }
  const sops = [...bySop.entries()]
    .map(([k, list]) => {
      const [sopName, checklistType] = k.split('|') as [string, ChecklistType];
      const stats = complianceOf(list);
      return { sopName, checklistType, stats, band: complianceLevel(stats.compliance) };
    })
    .sort((a, b) => (a.stats.compliance ?? 101) - (b.stats.compliance ?? 101));
  const workers = [...byWorker.entries()]
    .map(([id, list]) => {
      const stats = complianceOf(list);
      const u = ctx.state.users.get(id);
      const o = u?.role === 'WORKER' ? ctx.state.outlets.get(u.outletId) : undefined;
      return { id, name: u?.name ?? 'Unknown', outlet: o ? `${o.name} – ${o.area}` : '—', stats, band: complianceLevel(stats.compliance) };
    })
    .filter((w) => w.stats.due > 0)
    .sort((a, b) => (a.stats.compliance ?? 101) - (b.stats.compliance ?? 101));
  return { ...overview, bySop: sops, workers };
}
