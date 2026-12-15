import { dateKey } from '@/utils/date';
import { latency } from './api';
import { begin, type CallContext } from './internal/serviceContext';
import {
  activityView,
  decisionView,
  outletRef,
  submissionView,
  supervisorPerformance,
  userName,
  type ActivityView,
  type DecisionView,
  type OutletRef,
  type PendingView,
  type Ref,
  type SupervisorPerformance,
} from './internal/orgViews';
import { NotFoundError } from './rules/errors';
import { datesIn, decisionsIn, groupBy, openReviewAssignments, pendingCounts, reviewStatsOf, type DateRange, type PendingCounts, type ReviewStats } from './rules/metrics';
import { isReviewOverdue } from './rules/reviewRotation';

/**
 * Supervisor visibility. Owner: read-only, organisation-wide (ARCHITECTURE.md §2). Admins reuse
 * these calls in Phase 4 for the outlets they own — results are limited to the caller's scope.
 * Future endpoints: GET /supervisors?from=&to=, GET /supervisors/:id?from=&to=.
 * MOCK: computed in the browser from the generated history.
 */

/** null = organisation-wide (Owner); otherwise the outlets the caller owns. */
function outletFilter(ctx: CallContext): Set<string> | null {
  return ctx.actor.role === 'OWNER' ? null : new Set(ctx.scope);
}

export interface SupervisorDirectory {
  kpis: { total: number; active: number; inactive: number; pendingAssigned: number; overduePending: number; pool: number; reviewed: number };
  supervisors: SupervisorPerformance[];
}

export async function listSupervisors(actorId: string, range: DateRange): Promise<SupervisorDirectory> {
  await latency(100, 220);
  const ctx = begin(actorId, 'supervisors.view');
  const { state, now } = ctx;
  const filter = outletFilter(ctx);
  const ids = [...state.users.values()]
    .filter((u) => u.role === 'SUPERVISOR')
    .filter((u) => !filter || state.supervisorOutlets.some((l) => l.supervisorId === u.id && l.until === null && filter.has(l.outletId)))
    .map((u) => u.id);
  const supervisors = supervisorPerformance(state, ids, range, now, filter).sort((a, b) =>
    a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'ACTIVE' ? -1 : 1,
  );
  const pool = pendingCounts(openReviewAssignments(state, (a) => a.supervisorId === null && (!filter || filter.has(a.outletId))), now).pool;
  return {
    kpis: {
      total: supervisors.length,
      active: supervisors.filter((s) => s.status === 'ACTIVE').length,
      inactive: supervisors.filter((s) => s.status !== 'ACTIVE').length,
      pendingAssigned: supervisors.reduce((n, s) => n + s.pending.assigned, 0),
      overduePending: supervisors.reduce((n, s) => n + s.pending.overdue, 0),
      pool,
      reviewed: supervisors.reduce((n, s) => n + s.review.reviewed, 0),
    },
    supervisors,
  };
}

export interface SupervisorOutletPerformance {
  outlet: OutletRef;
  admin: Ref | null;
  current: boolean;
  review: ReviewStats;
  pending: PendingCounts;
}

export interface SupervisorDetail {
  supervisor: SupervisorPerformance & { deactivatedAt: string | null };
  range: DateRange;
  /** Every outlet link, current first. */
  links: { outlet: OutletRef; since: string; until: string | null }[];
  byOutlet: SupervisorOutletPerformance[];
  /** Reviews completed per day in the range. */
  trend: { date: string; approved: number; rejected: number }[];
  /** Latest first, in the range. */
  recent: DecisionView[];
  /** Items with this Supervisor right now, oldest first. */
  queue: PendingView[];
  activity: ActivityView[];
}

const RECENT_LIMIT = 25;

export async function getSupervisorDetail(actorId: string, supervisorId: string, range: DateRange): Promise<SupervisorDetail> {
  await latency(120, 240);
  return buildSupervisorDetail(begin(actorId, 'supervisors.view', { userId: supervisorId }), supervisorId, range);
}

/**
 * Shared by the Owner/Admin detail page and the Supervisor's own performance page. The caller must
 * already be authorised for `supervisorId`; results are limited to the caller's outlet scope.
 */
export function buildSupervisorDetail(ctx: CallContext, supervisorId: string, range: DateRange): SupervisorDetail {
  const { state, now } = ctx;
  const user = state.users.get(supervisorId);
  if (!user || user.role !== 'SUPERVISOR') throw new NotFoundError('Supervisor');
  const filter = outletFilter(ctx);
  const visible = (outletId: string) => !filter || filter.has(outletId);

  const [perf] = supervisorPerformance(state, [supervisorId], range, now, filter);
  const decisions = decisionsIn(state, range, (d, s) => d.reviewerId === supervisorId && visible(s.outletId)).sort((a, b) =>
    b.decision.decidedAt.localeCompare(a.decision.decidedAt),
  );
  const open = openReviewAssignments(state, (a) => a.supervisorId === supervisorId && visible(a.outletId)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  const links = state.supervisorOutlets
    .filter((l) => l.supervisorId === supervisorId && visible(l.outletId))
    .map((l) => ({ outlet: outletRef(state, l.outletId), since: l.since, until: l.until }))
    .sort((a, b) => (a.until === null) === (b.until === null) ? b.since.localeCompare(a.since) : a.until === null ? -1 : 1);

  const decByOutlet = groupBy(decisions, (r) => r.submission.outletId);
  const openByOutlet = groupBy(open, (a) => a.outletId);
  const outletIds = [...new Set([...links.map((l) => l.outlet.id), ...decByOutlet.keys(), ...openByOutlet.keys()])].filter((o): o is string => !!o);
  const byOutlet = outletIds
    .map((id) => {
      const own = state.outletAdminAssignments.find((a) => a.outletId === id && a.endedAt === null);
      return {
        outlet: outletRef(state, id),
        admin: own ? { id: own.adminId, name: userName(state, own.adminId) } : null,
        current: links.some((l) => l.outlet.id === id && l.until === null),
        review: reviewStatsOf(decByOutlet.get(id) ?? []),
        pending: pendingCounts(openByOutlet.get(id) ?? [], now),
      };
    })
    .sort((a, b) => Number(b.current) - Number(a.current) || b.review.reviewed - a.review.reviewed);

  const perDay = groupBy(decisions, (r) => dateKey(new Date(r.decision.decidedAt)));
  const trend = datesIn(range).map((date) => {
    const list = perDay.get(date) ?? [];
    const approved = list.filter((r) => r.decision.decision === 'APPROVED').length;
    return { date, approved, rejected: list.length - approved };
  });

  const activity = state.activity
    .filter((e) => (e.targetId === supervisorId || (e.actorId === supervisorId && !e.action.startsWith('SUBMISSION_'))) && (!e.outletId || visible(e.outletId)))
    .slice(-15)
    .reverse()
    .map((e) => activityView(state, e));

  return {
    supervisor: { ...perf, deactivatedAt: user.deactivatedAt },
    range,
    links,
    byOutlet,
    trend,
    recent: decisions.slice(0, RECENT_LIMIT).map((r) => decisionView(state, r)),
    queue: open.map((a) => ({ ...submissionView(state, state.submissions.get(a.submissionId)!), assignedAt: a.startedAt, overdue: isReviewOverdue(a, now) })),
    activity,
  };
}
