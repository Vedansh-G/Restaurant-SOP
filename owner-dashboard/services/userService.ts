import type { ComplianceLevel } from '@/types/domain';
import type { Shift } from '@/types/model';
import { complianceLevel, type ComplianceStats } from '@/utils/compliance';
import { latency } from './api';
import { begin } from './internal/serviceContext';
import {
  complianceTrend,
  outletRef,
  recentActivity,
  submissionView,
  workerPerformance,
  type ActivityView,
  type OutletRef,
  type SubmissionView,
  type TrendPoint,
  type WorkerPerformance,
} from './internal/orgViews';
import { trendRange } from './reportRange';
import { supervisorOutletIds } from './rules/access';
import { NotFoundError } from './rules/errors';
import { complianceOf, evaluateTasks, inRange, submissionsOf, tasksFor, type DateRange } from './rules/metrics';
import type { SupervisorInput } from './rules/supervisors';
import type { WorkerInput } from './rules/workers';
import { execute } from './server/orgStore';
import { listSupervisors, type SupervisorDirectory } from './supervisorService';

/**
 * People in the caller's outlets (ARCHITECTURE.md §2). Admins manage Workers and Supervisors of
 * the outlets they own; Supervisors may read Workers of their outlets. Every call re-checks scope.
 * Future endpoints: GET/POST /workers, PATCH /workers/:id, POST /workers/:id/status,
 * POST /workers/:id/transfer, POST /supervisors, PATCH /supervisors/:id, PUT /supervisors/:id/outlets.
 * MOCK: all data lives in the browser's mock store; new accounts sign in with the demo password.
 */

export type { SupervisorInput } from './rules/supervisors';
export type { WorkerInput } from './rules/workers';

export interface WorkerRow extends WorkerPerformance {
  outlet: OutletRef;
  band: ComplianceLevel;
}

export async function listWorkers(actorId: string, range: DateRange): Promise<{ workers: WorkerRow[]; outlets: OutletRef[] }> {
  await latency(100, 220);
  const { state, now, scope } = begin(actorId, 'workers.view');
  const rows = evaluateTasks(state, tasksFor(state, scope, range), now);
  const byOutlet = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byOutlet.get(r.task.outletId);
    if (list) list.push(r);
    else byOutlet.set(r.task.outletId, [r]);
  }
  const workers = scope.flatMap((o) => {
    const ref = outletRef(state, o);
    return workerPerformance(state, o, byOutlet.get(o) ?? []).map((w) => ({ ...w, outlet: ref, band: complianceLevel(w.stats.compliance) }));
  });
  return { workers, outlets: scope.map((o) => outletRef(state, o)) };
}

export interface WorkerDetail {
  worker: WorkerRow & { joinedAt: string; deactivatedAt: string | null };
  range: DateRange;
  trendRange: DateRange;
  stats: ComplianceStats;
  trend: TrendPoint[];
  /** Latest first, in the range (at most 40). */
  submissions: SubmissionView[];
  submissionTotal: number;
  activity: ActivityView[];
  /** Outlets the caller could move this worker to (Admins only). */
  transferTargets: OutletRef[];
}

export async function getWorkerDetail(actorId: string, workerId: string, range: DateRange): Promise<WorkerDetail> {
  await latency(100, 220);
  const { state, now, actor, scope } = begin(actorId, 'workers.view', { userId: workerId });
  const w = state.users.get(workerId);
  if (!w || w.role !== 'WORKER') throw new NotFoundError('Worker');
  const scopeSet = new Set(scope);
  const tRange = trendRange(range);
  const from = tRange.from < range.from ? tRange.from : range.from;
  // Only tasks at outlets the caller can see: a transferred worker's old outlet may belong to someone else.
  const all = evaluateTasks(state, tasksFor(state, scope, { from, to: range.to }).filter((t) => t.assignedWorkerId === w.id), now);
  const rows = all.filter((r) => inRange(range, r.task.date));
  const subs = rows.flatMap((r) => submissionsOf(state, r.task.id)).filter((s) => scopeSet.has(s.outletId)).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  const stats = complianceOf(rows);
  const [perf] = workerPerformance(state, w.outletId, rows).filter((p) => p.id === w.id);
  return {
    worker: { ...perf, outlet: outletRef(state, w.outletId), band: complianceLevel(stats.compliance), joinedAt: w.joinedAt, deactivatedAt: w.deactivatedAt },
    range,
    trendRange: tRange,
    stats,
    trend: complianceTrend(all.filter((r) => inRange(tRange, r.task.date)), tRange),
    submissions: subs.slice(0, 40).map((s) => submissionView(state, s)),
    submissionTotal: subs.length,
    activity: recentActivity(state, (e) => e.targetId === w.id && (!e.outletId || scopeSet.has(e.outletId)), 15),
    transferTargets: actor.role === 'ADMIN' ? scope.filter((o) => o !== w.outletId).map((o) => outletRef(state, o)) : [],
  };
}

// ---------- Supervisors, as an Admin manages them ----------

export interface ManagedSupervisorDirectory extends SupervisorDirectory {
  /** Supervisor ids who also work at outlets of another Admin (account-wide changes are refused). */
  shared: string[];
  outlets: OutletRef[];
}

export async function listManagedSupervisors(actorId: string, range: DateRange): Promise<ManagedSupervisorDirectory> {
  const dir = await listSupervisors(actorId, range);
  const { state, scope } = begin(actorId, 'supervisors.manage');
  const mine = new Set(scope);
  return {
    ...dir,
    shared: dir.supervisors.filter((s) => supervisorOutletIds(state, s.id).some((o) => !mine.has(o))).map((s) => s.id),
    outlets: scope.map((o) => outletRef(state, o)),
  };
}

export interface SupervisorManagement {
  /** Outlets of the caller this Supervisor works at now. */
  myOutlets: OutletRef[];
  /** Caller's outlets the Supervisor could be added to. */
  addable: OutletRef[];
  /** Also works at another Admin's outlet: activate/deactivate is refused. */
  shared: boolean;
}

export async function getSupervisorManagement(actorId: string, supervisorId: string): Promise<SupervisorManagement> {
  await latency(60, 120);
  const { state, scope } = begin(actorId, 'supervisors.manage', { userId: supervisorId });
  const theirs = new Set(supervisorOutletIds(state, supervisorId));
  return {
    myOutlets: scope.filter((o) => theirs.has(o)).map((o) => outletRef(state, o)),
    addable: scope.filter((o) => !theirs.has(o)).map((o) => outletRef(state, o)),
    shared: [...theirs].some((o) => !scope.includes(o)),
  };
}

// ---------- commands (all re-authorised by the mock server) ----------

const write = async () => latency(150, 300);
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function createWorker(actorId: string, outletId: string, input: WorkerInput): Promise<string> {
  await write();
  const workerId = newId('wrk');
  execute(actorId, { type: 'CREATE_WORKER', workerId, outletId, input });
  return workerId;
}

export async function updateWorker(actorId: string, workerId: string, input: WorkerInput): Promise<void> {
  await write();
  execute(actorId, { type: 'UPDATE_WORKER', workerId, input });
}

export async function transferWorker(actorId: string, workerId: string, toOutletId: string): Promise<void> {
  await write();
  execute(actorId, { type: 'TRANSFER_WORKER', workerId, toOutletId });
}

export async function setWorkerStatus(actorId: string, workerId: string, active: boolean): Promise<void> {
  await write();
  execute(actorId, { type: 'SET_WORKER_STATUS', workerId, active });
}

export async function createSupervisor(actorId: string, outletIds: string[], input: SupervisorInput): Promise<string> {
  await write();
  const supervisorId = newId('sup');
  execute(actorId, { type: 'CREATE_SUPERVISOR', supervisorId, outletIds, input });
  return supervisorId;
}

export async function updateSupervisor(actorId: string, supervisorId: string, input: SupervisorInput): Promise<void> {
  await write();
  execute(actorId, { type: 'UPDATE_SUPERVISOR', supervisorId, input });
}

/** Returns nothing; pending reviews of a deactivated Supervisor go back to their outlet's pool. */
export async function setSupervisorStatus(actorId: string, supervisorId: string, active: boolean): Promise<void> {
  await write();
  execute(actorId, { type: 'SET_SUPERVISOR_STATUS', supervisorId, active });
}

export async function addSupervisorToOutlet(actorId: string, supervisorId: string, outletId: string): Promise<void> {
  await write();
  execute(actorId, { type: 'ADD_SUPERVISOR_TO_OUTLET', supervisorId, outletId });
}

export async function removeSupervisorFromOutlet(actorId: string, supervisorId: string, outletId: string): Promise<void> {
  await write();
  execute(actorId, { type: 'REMOVE_SUPERVISOR_FROM_OUTLET', supervisorId, outletId });
}

export type { Shift };
