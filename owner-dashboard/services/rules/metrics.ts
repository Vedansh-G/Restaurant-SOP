import { REVIEW_OVERDUE_THRESHOLD_MINUTES } from '@/config/reviewPolicy';
import type { ChecklistType, ReviewAssignment, ReviewDecision, Submission, TaskInstance } from '@/types/model';
import {
  addEvaluation,
  emptyComplianceStats,
  evaluateTask,
  finishCompliance,
  meanMinutes,
  minutesBetween,
  type AttemptFacts,
  type ComplianceStats,
  type TaskEvaluation,
} from '@/utils/compliance';
import { dateKey } from '@/utils/date';
import { assignmentHistory, isReviewOverdue } from './reviewRotation';
import type { OrgState } from './state';

/**
 * Read-side queries behind every dashboard number (ARCHITECTURE.md §7). The formulas live in
 * utils/compliance.ts; this module only gathers the facts from the store. A backend would run the
 * same queries in SQL. No authorisation here — services call authorize() first and pass the
 * outlets the caller may see.
 */

/** Inclusive range of outlet-local dates (YYYY-MM-DD). */
export interface DateRange {
  from: string;
  to: string;
}

export function inRange(range: DateRange, key: string): boolean {
  return key >= range.from && key <= range.to;
}

/** Every date from `from` to `to`, oldest first. */
export function datesIn(range: DateRange): string[] {
  const out: string[] = [];
  const d = new Date(`${range.from}T12:00:00`);
  for (let key = dateKey(d); key <= range.to; d.setDate(d.getDate() + 1), key = dateKey(d)) out.push(key);
  return out;
}

// ---------- task index (tasks never change after generation, so the index is cached) ----------

type TaskIndex = Map<string, Map<string, TaskInstance[]>>;
const taskIndexCache = new WeakMap<OrgState, { size: number; index: TaskIndex }>();

function taskIndex(state: OrgState): TaskIndex {
  const cached = taskIndexCache.get(state);
  if (cached && cached.size === state.tasks.size) return cached.index;
  const index: TaskIndex = new Map();
  for (const t of state.tasks.values()) {
    let byDate = index.get(t.outletId);
    if (!byDate) index.set(t.outletId, (byDate = new Map()));
    const list = byDate.get(t.date);
    if (list) list.push(t);
    else byDate.set(t.date, [t]);
  }
  taskIndexCache.set(state, { size: state.tasks.size, index });
  return index;
}

export function tasksFor(state: OrgState, outletIds: Iterable<string>, range: DateRange): TaskInstance[] {
  const index = taskIndex(state);
  const out: TaskInstance[] = [];
  for (const outletId of outletIds) {
    const byDate = index.get(outletId);
    if (!byDate) continue;
    for (const [date, list] of byDate) if (inRange(range, date)) out.push(...list);
  }
  return out;
}

// ---------- task evaluation ----------

export function submissionsOf(state: OrgState, taskId: string): Submission[] {
  return (state.submissionsByTask.get(taskId) ?? []).map((id) => state.submissions.get(id)!);
}

export function attemptFacts(state: OrgState, taskId: string): AttemptFacts[] {
  return submissionsOf(state, taskId).map((s) => ({
    capturedAt: s.capturedAt,
    uploadedAt: s.uploadedAt,
    decision: state.reviewDecisions.get(s.id)?.decision ?? null,
  }));
}

export interface TaskRow {
  task: TaskInstance;
  ev: TaskEvaluation;
}

export function evaluateTasks(state: OrgState, tasks: TaskInstance[], now: string): TaskRow[] {
  return tasks.map((task) => ({ task, ev: evaluateTask(task.deadline, attemptFacts(state, task.id), now) }));
}

export function complianceOf(rows: Iterable<TaskRow>, keep?: (row: TaskRow) => boolean): ComplianceStats {
  const s = emptyComplianceStats();
  for (const r of rows) if (!keep || keep(r)) addEvaluation(s, r.ev);
  return finishCompliance(s);
}

/** Group rows by a key and compute compliance for each group. */
export function complianceBy(rows: TaskRow[], key: (row: TaskRow) => string): Map<string, ComplianceStats> {
  const groups = new Map<string, ComplianceStats>();
  for (const r of rows) {
    const k = key(r);
    let s = groups.get(k);
    if (!s) groups.set(k, (s = emptyComplianceStats()));
    addEvaluation(s, r.ev);
  }
  groups.forEach(finishCompliance);
  return groups;
}

export interface DailyPoint {
  date: string;
  all: ComplianceStats;
  byType: Record<ChecklistType, ComplianceStats>;
}

/** One point per date in the range, including days with nothing due (compliance null). */
export function dailyCompliance(rows: TaskRow[], range: DateRange): DailyPoint[] {
  const byDate = new Map<string, TaskRow[]>();
  for (const r of rows) {
    const list = byDate.get(r.task.date);
    if (list) list.push(r);
    else byDate.set(r.task.date, [r]);
  }
  return datesIn(range).map((date) => {
    const list = byDate.get(date) ?? [];
    return {
      date,
      all: complianceOf(list),
      byType: {
        START_OF_DAY: complianceOf(list, (r) => r.task.checklistType === 'START_OF_DAY'),
        END_OF_DAY: complianceOf(list, (r) => r.task.checklistType === 'END_OF_DAY'),
      },
    };
  });
}

// ---------- reviews ----------

/** A completed review with the timings §7 defines. */
export interface DecisionRow {
  decision: ReviewDecision;
  submission: Submission;
  /** The assignment open when the decision was made (its Supervisor is the reviewer). */
  assignment: ReviewAssignment | undefined;
  /** decidedAt − startedAt of that assignment: the Supervisor's own review time. */
  reviewMinutes: number | null;
  /** decidedAt − uploadedAt: outlet turnaround. */
  turnaroundMinutes: number | null;
}

export function decisionRow(state: OrgState, decision: ReviewDecision): DecisionRow {
  const submission = state.submissions.get(decision.submissionId)!;
  const history = assignmentHistory(state, decision.submissionId);
  const assignment = [...history].reverse().find((a) => a.endedAt === decision.decidedAt && a.supervisorId === decision.reviewerId) ?? history[history.length - 1];
  return {
    decision,
    submission,
    assignment,
    reviewMinutes: assignment ? minutesBetween(assignment.startedAt, decision.decidedAt) : null,
    turnaroundMinutes: submission.uploadedAt ? minutesBetween(submission.uploadedAt, decision.decidedAt) : null,
  };
}

/** Decisions made in the range (by outlet-local decision date), optionally filtered. */
export function decisionsIn(state: OrgState, range: DateRange, keep?: (d: ReviewDecision, s: Submission) => boolean): DecisionRow[] {
  const out: DecisionRow[] = [];
  for (const d of state.reviewDecisions.values()) {
    if (!inRange(range, dateKey(new Date(d.decidedAt)))) continue;
    const s = state.submissions.get(d.submissionId);
    if (!s || (keep && !keep(d, s))) continue;
    out.push(decisionRow(state, d));
  }
  return out;
}

export interface ReviewStats {
  /** Approved + rejected. */
  reviewed: number;
  approved: number;
  rejected: number;
  avgReviewMinutes: number | null;
  avgTurnaroundMinutes: number | null;
}

export function reviewStatsOf(rows: DecisionRow[]): ReviewStats {
  const approved = rows.filter((r) => r.decision.decision === 'APPROVED').length;
  return {
    reviewed: rows.length,
    approved,
    rejected: rows.length - approved,
    avgReviewMinutes: meanMinutes(rows.flatMap((r) => (r.reviewMinutes === null ? [] : [r.reviewMinutes]))),
    avgTurnaroundMinutes: meanMinutes(rows.flatMap((r) => (r.turnaroundMinutes === null ? [] : [r.turnaroundMinutes]))),
  };
}

/** Open review assignments = pending submissions. Each pending submission appears exactly once. */
export function openReviewAssignments(state: OrgState, keep?: (a: ReviewAssignment) => boolean): ReviewAssignment[] {
  const out: ReviewAssignment[] = [];
  for (const a of state.reviewAssignments.values()) if (a.endedAt === null && (!keep || keep(a))) out.push(a);
  return out;
}

export interface PendingCounts {
  /** With a Supervisor. */
  assigned: number;
  /** Assigned and older than the overdue threshold (current assignment's start). */
  overdue: number;
  /** In the outlet's unassigned pool. */
  pool: number;
}

export function pendingCounts(open: ReviewAssignment[], now: string, threshold = REVIEW_OVERDUE_THRESHOLD_MINUTES): PendingCounts {
  const c: PendingCounts = { assigned: 0, overdue: 0, pool: 0 };
  for (const a of open) {
    if (a.supervisorId === null) c.pool++;
    else {
      c.assigned++;
      if (isReviewOverdue(a, now, threshold)) c.overdue++;
    }
  }
  return c;
}

export function groupBy<T>(items: Iterable<T>, key: (item: T) => string | null): Map<string | null, T[]> {
  const m = new Map<string | null, T[]>();
  for (const it of items) {
    const k = key(it);
    const list = m.get(k);
    if (list) list.push(it);
    else m.set(k, [it]);
  }
  return m;
}

// ---------- people per outlet ----------

/** Active Supervisors currently assigned to the outlet. */
export function activeSupervisorIdsAt(state: OrgState, outletId: string): string[] {
  const ids = state.supervisorOutlets.filter((l) => l.outletId === outletId && l.until === null).map((l) => l.supervisorId);
  return [...new Set(ids)].filter((id) => state.users.get(id)?.status === 'ACTIVE');
}

export function activeWorkerIdsAt(state: OrgState, outletId: string): string[] {
  const out: string[] = [];
  for (const u of state.users.values()) if (u.role === 'WORKER' && u.outletId === outletId && u.status === 'ACTIVE') out.push(u.id);
  return out;
}

/** Published SOPs with an active assignment covering `today` at this outlet. */
export function activeSopIdsAt(state: OrgState, outletId: string, today: string): string[] {
  const ids = state.sopAssignments
    .filter((a) => a.active && a.outletIds.includes(outletId) && a.effectiveFrom <= today && (a.effectiveTo === null || a.effectiveTo >= today))
    .map((a) => a.sopId)
    .filter((id) => state.sops.get(id)?.status === 'PUBLISHED');
  return [...new Set(ids)];
}
