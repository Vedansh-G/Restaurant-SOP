import { REVIEW_OVERDUE_THRESHOLD_MINUTES } from '@/config/reviewPolicy';
import type { Decision, ReviewAssignment, ReviewAssignmentReason, ReviewDecision, User } from '@/types/model';
import { adminOutletIds } from './access';
import { logActivity } from './activity';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from './errors';
import { coversTime, getSubmission, isActiveAt, nextId, type OrgState } from './state';

/**
 * Per-outlet round-robin review assignment (ARCHITECTURE.md §6, decisions D2–D4, D9, D10).
 *
 * Invariants:
 *  - a pending submission has exactly one open ReviewAssignment (supervisorId null = pool);
 *  - a decision's reviewerId equals the supervisorId of the assignment open at decision time;
 *  - closed assignments and decisions are never modified afterwards.
 */

// ---------- queries ----------

export function assignmentHistory(state: OrgState, submissionId: string): ReviewAssignment[] {
  return (state.assignmentsBySubmission.get(submissionId) ?? []).map((id) => state.reviewAssignments.get(id)!);
}

export function openAssignment(state: OrgState, submissionId: string): ReviewAssignment | undefined {
  const ids = state.assignmentsBySubmission.get(submissionId);
  if (!ids?.length) return undefined;
  const last = state.reviewAssignments.get(ids[ids.length - 1])!;
  return last.endedAt === null ? last : undefined;
}

export function decisionFor(state: OrgState, submissionId: string): ReviewDecision | undefined {
  return state.reviewDecisions.get(submissionId);
}

/** Active Supervisors assigned to the outlet at `at`, in fixed rotation order (since, then id). */
export function eligibleSupervisors(state: OrgState, outletId: string, at: string): string[] {
  return state.supervisorOutlets
    .filter((link) => link.outletId === outletId && coversTime(link.since, link.until, at))
    .filter((link) => {
      const u = state.users.get(link.supervisorId);
      return !!u && u.role === 'SUPERVISOR' && isActiveAt(u, at);
    })
    .sort((a, b) => a.since.localeCompare(b.since) || a.supervisorId.localeCompare(b.supervisorId))
    .map((link) => link.supervisorId)
    .filter((id, i, arr) => arr.indexOf(id) === i);
}

/** Who gets the next submission at this outlet. Null → unassigned pool. Does not move the pointer. */
export function nextReviewer(state: OrgState, outletId: string, at: string): string | null {
  const eligible = eligibleSupervisors(state, outletId, at);
  if (eligible.length === 0) return null;
  const last = state.rotations.get(outletId) ?? null;
  const idx = last === null ? -1 : eligible.indexOf(last);
  // If the last reviewer left the rotation, start again from the beginning.
  return eligible[(idx + 1) % eligible.length];
}

// ---------- internal write helper ----------

function openNew(
  state: OrgState,
  submissionId: string,
  outletId: string,
  supervisorId: string | null,
  at: string,
  reason: ReviewAssignmentReason,
  assignedBy: string,
  note?: string,
): ReviewAssignment {
  const a: ReviewAssignment = { id: nextId(state, 'ra'), submissionId, outletId, supervisorId, startedAt: at, endedAt: null, reason, assignedBy, note };
  state.reviewAssignments.set(a.id, a);
  const list = state.assignmentsBySubmission.get(submissionId);
  if (list) list.push(a.id);
  else state.assignmentsBySubmission.set(submissionId, [a.id]);
  return a;
}

// ---------- commands ----------

/**
 * Called when a submission reaches the server. Picks the next active Supervisor of that outlet,
 * or the outlet pool if there is none, and advances that outlet's pointer.
 */
export function assignOnUpload(state: OrgState, submissionId: string, at: string): ReviewAssignment {
  const sub = getSubmission(state, submissionId);
  if (sub.uploadedAt === null) throw new ValidationError('NOT_UPLOADED', 'Submission has not been uploaded yet.');
  if (openAssignment(state, submissionId)) throw new ConflictError('ALREADY_ASSIGNED', 'Submission is already assigned.');
  if (decisionFor(state, submissionId)) throw new ConflictError('ALREADY_DECIDED', 'Submission has already been reviewed.');

  const reviewer = nextReviewer(state, sub.outletId, at);
  if (reviewer === null) return openNew(state, submissionId, sub.outletId, null, at, 'NO_ACTIVE_SUPERVISOR', 'SYSTEM');
  state.rotations.set(sub.outletId, reviewer);
  return openNew(state, submissionId, sub.outletId, reviewer, at, 'ROUND_ROBIN', 'SYSTEM');
}

export interface ReassignItem {
  submissionId: string;
  /** Who the Admin saw it with. If it changed since, the whole request is refused. */
  expectedSupervisorId: string | null;
}

/**
 * Admin moves pending submissions to another active Supervisor of the same outlet, or to the pool.
 * All-or-nothing: every item is validated before anything changes.
 */
export function reassignReviews(
  state: OrgState,
  args: { actor: User; items: ReassignItem[]; toSupervisorId: string | null; note?: string; at: string },
): ReviewAssignment[] {
  const { actor, items, toSupervisorId, at } = args;
  if (actor.role !== 'ADMIN') throw new ForbiddenError('ADMIN_ONLY', 'Only Admins can reassign reviews.');
  if (items.length === 0) throw new ValidationError('NOTHING_SELECTED', 'Select at least one submission.');
  const owned = new Set(adminOutletIds(state, actor.id));

  const plan = items.map((item) => {
    const sub = state.submissions.get(item.submissionId);
    if (!sub || !owned.has(sub.outletId)) throw new NotFoundError('Submission');
    const open = openAssignment(state, sub.id);
    if (!open || decisionFor(state, sub.id)) throw new ConflictError('NOT_PENDING', 'This submission has already been reviewed.');
    if (open.supervisorId !== item.expectedSupervisorId) {
      throw new ConflictError('STALE_ASSIGNMENT', 'This submission was already reassigned. Refresh and try again.');
    }
    if (open.supervisorId === toSupervisorId) throw new ValidationError('SAME_ASSIGNEE', 'It is already assigned there.');
    if (toSupervisorId !== null && !eligibleSupervisors(state, sub.outletId, at).includes(toSupervisorId)) {
      throw new ValidationError('NOT_ELIGIBLE', 'Choose an active Supervisor assigned to this outlet.');
    }
    return { sub, open };
  });

  const created = plan.map(({ sub, open }) => {
    open.endedAt = at;
    return openNew(state, sub.id, sub.outletId, toSupervisorId, at, 'ADMIN_REASSIGNED', actor.id, args.note);
  });
  const target = toSupervisorId ? (state.users.get(toSupervisorId)?.name ?? 'Supervisor') : 'the unassigned pool';
  logActivity(state, actor, {
    at,
    action: 'REVIEWS_REASSIGNED',
    outletId: plan[0].sub.outletId,
    targetType: 'SUBMISSION',
    targetId: plan.map((p) => p.sub.id).join(','),
    summary: `Reassigned ${plan.length} pending review${plan.length > 1 ? 's' : ''} to ${target}`,
  });
  return created;
}

/**
 * Return a Supervisor's *open* assignments to the pool (on deactivation or removal from an outlet).
 * Closed assignments and decisions are untouched, so historical attribution is preserved.
 */
export function returnPendingToPool(
  state: OrgState,
  args: { supervisorId: string; outletId?: string; reason: 'SUPERVISOR_DEACTIVATED' | 'SUPERVISOR_REMOVED_FROM_OUTLET'; at: string },
): number {
  const toMove: ReviewAssignment[] = [];
  for (const a of state.reviewAssignments.values()) {
    if (a.endedAt === null && a.supervisorId === args.supervisorId && (!args.outletId || a.outletId === args.outletId)) toMove.push(a);
  }
  for (const a of toMove) {
    a.endedAt = args.at;
    openNew(state, a.submissionId, a.outletId, null, args.at, args.reason, 'SYSTEM');
  }
  return toMove.length;
}

/** Approve or reject. Only the Supervisor on the current open assignment may decide. */
export function decideReview(
  state: OrgState,
  args: { actor: User; submissionId: string; decision: Decision; reason?: string; at: string },
): ReviewDecision {
  const { actor, submissionId, decision, at } = args;
  if (actor.role !== 'SUPERVISOR') throw new ForbiddenError('SUPERVISOR_ONLY', 'Only the assigned Supervisor can review this.');
  const sub = getSubmission(state, submissionId);
  if (decisionFor(state, submissionId)) throw new ConflictError('ALREADY_DECIDED', 'This submission has already been reviewed.');
  const open = openAssignment(state, submissionId);
  if (!open || open.supervisorId !== actor.id) {
    throw new ForbiddenError('NOT_ASSIGNED_TO_YOU', 'This submission is no longer assigned to you.');
  }
  const reason = args.reason?.trim();
  if (decision === 'REJECTED' && !reason) throw new ValidationError('REASON_REQUIRED', 'A rejection reason is required.');

  if (reason && reason.length > 500) throw new ValidationError('REMARK_TOO_LONG', 'Keep remarks under 500 characters.');
  // `reason` holds the rejection reason, or the optional remark on an approval.
  const d: ReviewDecision = { id: nextId(state, 'rd'), submissionId, reviewerId: actor.id, decision, reason: reason || undefined, decidedAt: at };
  state.reviewDecisions.set(submissionId, d);
  open.endedAt = at;
  const reviewer = state.users.get(actor.id);
  if (reviewer && (!reviewer.lastActiveAt || reviewer.lastActiveAt < at)) reviewer.lastActiveAt = at;
  const task = state.tasks.get(sub.taskInstanceId);
  logActivity(state, actor, {
    at,
    action: decision === 'APPROVED' ? 'SUBMISSION_APPROVED' : 'SUBMISSION_REJECTED',
    outletId: sub.outletId,
    targetType: 'SUBMISSION',
    targetId: sub.id,
    summary: `${decision === 'APPROVED' ? 'Approved' : 'Rejected'} “${task?.title ?? 'task'}”${decision === 'REJECTED' ? `: ${reason}` : ''}`,
  });
  return d;
}

/**
 * Overdue review (decision D8): pending, with a Supervisor, and the *current* assignment is older
 * than the threshold. Reassignment restarts the clock; the original uploadedAt is untouched.
 * Pool items are reported separately (they have no Supervisor to be late).
 */
export function isReviewOverdue(assignment: ReviewAssignment, now: string, thresholdMinutes = REVIEW_OVERDUE_THRESHOLD_MINUTES): boolean {
  if (assignment.endedAt !== null || assignment.supervisorId === null) return false;
  return Date.parse(now) - Date.parse(assignment.startedAt) > thresholdMinutes * 60_000;
}

/** For tests and the generator: every pending submission has exactly one open assignment. */
export function assertReviewInvariants(state: OrgState): void {
  for (const sub of state.submissions.values()) {
    const history = assignmentHistory(state, sub.id);
    const open = history.filter((a) => a.endedAt === null);
    const decided = state.reviewDecisions.get(sub.id);
    if (sub.uploadedAt === null) {
      if (history.length) throw new Error(`Invariant broken: ${sub.id} assigned before upload`);
      continue;
    }
    if (decided && open.length) throw new Error(`Invariant broken: ${sub.id} decided but still has an open assignment`);
    if (!decided && open.length !== 1) throw new Error(`Invariant broken: ${sub.id} has ${open.length} open assignments`);
    if (decided) {
      const atDecision = history.find((a) => a.endedAt === decided.decidedAt && a.supervisorId === decided.reviewerId);
      if (!atDecision) throw new Error(`Invariant broken: ${sub.id} decision not made by its assignee`);
    }
  }
}
