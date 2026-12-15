import type { CaptureLocation, ChecklistType, Decision, ReviewAssignmentReason } from '@/types/model';
import { complianceLevel, type ComplianceStats } from '@/utils/compliance';
import { dateKey } from '@/utils/date';
import type { ComplianceLevel } from '@/types/domain';
import { latency } from './api';
import { begin, type CallContext } from './internal/serviceContext';
import { decisionView, outletRef, submissionView, userName, type DecisionView, type OutletRef, type PendingView, type Ref, type SubmissionView } from './internal/orgViews';
import { NotFoundError } from './rules/errors';
import { complianceOf, decisionsIn, evaluateTasks, openReviewAssignments, pendingCounts, reviewStatsOf, submissionsOf, tasksFor, type DateRange, type ReviewStats } from './rules/metrics';
import { assignmentHistory, decisionFor, eligibleSupervisors, isReviewOverdue, openAssignment, type ReassignItem } from './rules/reviewRotation';
import { execute } from './server/orgStore';
import { buildSupervisorDetail, type SupervisorDetail } from './supervisorService';

/**
 * Review work (ARCHITECTURE.md §6). Supervisors see and decide only items currently assigned to
 * them; Admins see every pending item of their outlets (including the unassigned pool) and can
 * reassign, but never approve or reject (decision D9). Every call re-checks scope.
 *
 * Future endpoints: GET /me/review-queue, GET /submissions/:id, POST /submissions/:id/approve,
 * POST /submissions/:id/reject, GET /me/reviews?from&to, GET /outlets/:id/review-pool,
 * GET /review-board?from&to, POST /review-assignments/reassign.
 * MOCK: computed in the browser from the generated history.
 */

const pendingView = (ctx: CallContext, a: { submissionId: string; startedAt: string } & Parameters<typeof isReviewOverdue>[0]): PendingView => ({
  ...submissionView(ctx.state, ctx.state.submissions.get(a.submissionId)!),
  assignedAt: a.startedAt,
  overdue: isReviewOverdue(a, ctx.now),
});

// ---------- one submission, with its full context ----------

export interface AssignmentStep {
  supervisor: Ref | null;
  startedAt: string;
  endedAt: string | null;
  reason: ReviewAssignmentReason;
  assignedBy: Ref | null;
  note?: string;
}

export interface SubmissionDetail {
  submission: SubmissionView & { location?: CaptureLocation; deviceNote: string };
  task: {
    title: string;
    description: string;
    instructions: string[];
    photoRequired: boolean;
    mandatory: boolean;
    deadline: string;
    date: string;
    sopName: string;
    checklistType: ChecklistType;
  };
  /** Every attempt for the same task, oldest first, including this one. */
  attempts: SubmissionView[];
  /** Who held this submission, in order. */
  assignments: AssignmentStep[];
  /** True only for the Supervisor it is assigned to right now. */
  canDecide: boolean;
  /** True for the outlet's Admin while it is pending. */
  canReassign: boolean;
  /** Active Supervisors of the outlet (only when canReassign). */
  reassignTargets: Ref[];
}

export async function getSubmissionDetail(actorId: string, submissionId: string): Promise<SubmissionDetail> {
  await latency(80, 160);
  const ctx = begin(actorId, 'submissions.view', { submissionId });
  const { state, actor, now } = ctx;
  const sub = state.submissions.get(submissionId)!;
  const task = state.tasks.get(sub.taskInstanceId);
  if (!task) throw new NotFoundError('Submission');
  const open = decisionFor(state, sub.id) ? undefined : openAssignment(state, sub.id);
  const canReassign = actor.role === 'ADMIN' && !!open;
  return {
    submission: {
      ...submissionView(state, sub),
      location: sub.location,
      deviceNote: 'Capture time and location are reported by the worker’s phone.',
    },
    task: {
      title: task.title,
      description: task.description,
      instructions: task.instructions,
      photoRequired: task.photoRequired,
      mandatory: task.mandatory,
      deadline: task.deadline,
      date: task.date,
      sopName: task.sopName,
      checklistType: task.checklistType,
    },
    attempts: submissionsOf(state, task.id).map((s) => submissionView(state, s)),
    assignments: assignmentHistory(state, sub.id).map((a) => ({
      supervisor: a.supervisorId ? { id: a.supervisorId, name: userName(state, a.supervisorId) } : null,
      startedAt: a.startedAt,
      endedAt: a.endedAt,
      reason: a.reason,
      assignedBy: a.assignedBy === 'SYSTEM' ? null : { id: a.assignedBy, name: userName(state, a.assignedBy) },
      note: a.note,
    })),
    canDecide: actor.role === 'SUPERVISOR' && open?.supervisorId === actor.id,
    canReassign,
    reassignTargets: canReassign ? eligibleSupervisors(state, sub.outletId, now).map((id) => ({ id, name: userName(state, id) })) : [],
  };
}

// ---------- Supervisor ----------

export interface MyQueue {
  items: (PendingView & { previousAttempts: number })[];
  outlets: OutletRef[];
  counts: { total: number; overdue: number };
}

/** Items assigned to the caller right now, oldest first. Pool items are never included. */
export async function getMyQueue(actorId: string): Promise<MyQueue> {
  await latency(80, 160);
  const ctx = begin(actorId, 'reviews.decide');
  const scope = new Set(ctx.scope);
  const open = openReviewAssignments(ctx.state, (a) => a.supervisorId === ctx.actor.id && scope.has(a.outletId)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const items = open.map((a) => ({ ...pendingView(ctx, a), previousAttempts: ctx.state.submissions.get(a.submissionId)!.attempt - 1 }));
  return { items, outlets: ctx.scope.map((o) => outletRef(ctx.state, o)), counts: { total: items.length, overdue: items.filter((i) => i.overdue).length } };
}

/** Approve (optional remark) or reject (reason required). Refused unless it is assigned to the caller now. */
export async function decideSubmission(actorId: string, submissionId: string, decision: Decision, remark?: string): Promise<void> {
  await latency(150, 300);
  execute(actorId, { type: 'DECIDE_REVIEW', submissionId, decision, reason: remark });
}

export interface MyHistory {
  range: DateRange;
  stats: ReviewStats;
  /** Latest first. */
  decisions: DecisionView[];
  outlets: OutletRef[];
}

/** Decisions the caller made, at the outlets they are assigned to now. */
export async function getMyReviewHistory(actorId: string, range: DateRange): Promise<MyHistory> {
  await latency(100, 200);
  const ctx = begin(actorId, 'reviews.decide');
  const scope = new Set(ctx.scope);
  const rows = decisionsIn(ctx.state, range, (d, s) => d.reviewerId === ctx.actor.id && scope.has(s.outletId)).sort((a, b) =>
    b.decision.decidedAt.localeCompare(a.decision.decidedAt),
  );
  return { range, stats: reviewStatsOf(rows), decisions: rows.map((r) => decisionView(ctx.state, r)), outlets: ctx.scope.map((o) => outletRef(ctx.state, o)) };
}

/** The caller's own performance: the same numbers the Owner and their Admins see. */
export async function getMyPerformance(actorId: string, range: DateRange): Promise<SupervisorDetail> {
  await latency(100, 200);
  const ctx = begin(actorId, 'reviews.decide', { userId: actorId });
  return buildSupervisorDetail(ctx, ctx.actor.id, range);
}

export interface SupervisorOutletToday {
  outlet: OutletRef;
  admin: Ref | null;
  /** Today's checklist tasks at this outlet. */
  today: ComplianceStats;
  band: ComplianceLevel;
  /** Items with the caller right now at this outlet. */
  mine: { assigned: number; overdue: number };
  activeSupervisors: number;
}

export interface SupervisorHome {
  outlets: SupervisorOutletToday[];
  queue: MyQueue['counts'] & { oldestAssignedAt: string | null };
  /** Decisions made today. */
  today: ReviewStats;
  /** Last 7 days. */
  week: ReviewStats;
  next: PendingView[];
  recent: DecisionView[];
}

export async function getSupervisorHome(actorId: string, week: DateRange): Promise<SupervisorHome> {
  await latency(100, 200);
  const ctx = begin(actorId, 'reviews.decide');
  const { state, now, actor } = ctx;
  const scope = new Set(ctx.scope);
  const todayKey = dateKey(new Date(now));
  const rows = evaluateTasks(state, tasksFor(state, ctx.scope, { from: todayKey, to: todayKey }), now);
  const open = openReviewAssignments(state, (a) => a.supervisorId === actor.id && scope.has(a.outletId)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const mineDecisions = (range: DateRange) => decisionsIn(state, range, (d, s) => d.reviewerId === actor.id && scope.has(s.outletId));
  const weekRows = mineDecisions(week).sort((a, b) => b.decision.decidedAt.localeCompare(a.decision.decidedAt));
  return {
    outlets: ctx.scope.map((o) => {
      const today = complianceOf(rows, (r) => r.task.outletId === o);
      const own = state.outletAdminAssignments.find((x) => x.outletId === o && x.endedAt === null);
      const p = pendingCounts(open.filter((a) => a.outletId === o), now);
      return {
        outlet: outletRef(state, o),
        admin: own ? { id: own.adminId, name: userName(state, own.adminId) } : null,
        today,
        band: complianceLevel(today.compliance),
        mine: { assigned: p.assigned, overdue: p.overdue },
        activeSupervisors: eligibleSupervisors(state, o, now).length,
      };
    }),
    queue: { total: open.length, overdue: open.filter((a) => isReviewOverdue(a, now)).length, oldestAssignedAt: open[0]?.startedAt ?? null },
    today: reviewStatsOf(mineDecisions({ from: todayKey, to: todayKey })),
    week: reviewStatsOf(weekRows),
    next: open.slice(0, 5).map((a) => pendingView(ctx, a)),
    recent: weekRows.slice(0, 6).map((r) => decisionView(state, r)),
  };
}

// ---------- Admin ----------

export interface ReviewBoard {
  range: DateRange;
  outlets: (OutletRef & { supervisors: Ref[] })[];
  /** Every pending item in the caller's outlets, oldest first; assignedTo null = pool. */
  pending: PendingView[];
  counts: { assigned: number; overdue: number; pool: number };
  /** Decisions in the range, latest first (at most 300). */
  decided: DecisionView[];
  decidedTotals: ReviewStats;
}

export async function getReviewBoard(actorId: string, range: DateRange): Promise<ReviewBoard> {
  await latency(120, 240);
  const ctx = begin(actorId, 'reviews.reassign');
  const { state, now } = ctx;
  const scope = new Set(ctx.scope);
  const open = openReviewAssignments(state, (a) => scope.has(a.outletId)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const decided = decisionsIn(state, range, (_d, s) => scope.has(s.outletId)).sort((a, b) => b.decision.decidedAt.localeCompare(a.decision.decidedAt));
  return {
    range,
    outlets: ctx.scope.map((o) => ({ ...outletRef(state, o), supervisors: eligibleSupervisors(state, o, now).map((id) => ({ id, name: userName(state, id) })) })),
    pending: open.map((a) => pendingView(ctx, a)),
    counts: pendingCounts(open, now),
    decided: decided.slice(0, 300).map((r) => decisionView(state, r)),
    decidedTotals: reviewStatsOf(decided),
  };
}

/** Move pending items to an active Supervisor of the same outlet, or to the pool (null). */
export async function reassignSubmissions(actorId: string, items: ReassignItem[], toSupervisorId: string | null, note?: string): Promise<void> {
  await latency(150, 300);
  execute(actorId, { type: 'REASSIGN_REVIEWS', items, toSupervisorId, note: note?.trim() || undefined });
}
