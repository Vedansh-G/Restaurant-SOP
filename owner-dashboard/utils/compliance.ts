import type {
  ChecklistTask,
  ComplianceLevel,
  DailyChecklist,
  TaskStats,
  TaskStatus,
  WorkerStanding,
} from '@/types/domain';
import { COMPLIANCE_BANDS } from '@/config/reviewPolicy';
import type { Decision } from '@/types/model';
import { atTime } from './date';

/* =====================================================================================
 * v2 METRICS (ARCHITECTURE.md §7) — the only place compliance is defined.
 * Pure functions: callers supply a task's deadline and its attempts; nothing here reads
 * the store, so the same code can run on the server later.
 * ===================================================================================== */

/** What the dashboard needs to know about one submission attempt. */
export interface AttemptFacts {
  capturedAt: string;
  /** Null while the photo is still on the phone. */
  uploadedAt: string | null;
  decision: Decision | null;
}

/** Status of a task from its latest attempt. Overdue is a separate flag, not a status. */
export type TaskOutcome =
  | 'NOT_SUBMITTED'
  | 'AWAITING_SYNC'
  | 'AWAITING_REVIEW'
  | 'APPROVED_ON_TIME'
  | 'APPROVED_LATE'
  | 'REJECTED';

export interface TaskEvaluation {
  outcome: TaskOutcome;
  /** Deadline passed, or already approved on time before it. Tasks not yet due are excluded from every rate. */
  due: boolean;
  approvedOnTime: boolean;
  /** Deadline passed and no attempt captured by the deadline is approved or still awaiting a decision. */
  overdue: boolean;
}

/**
 * Evaluate one task. `attempts` must be in attempt order. "On time" depends only on the Worker's
 * capture time — when the Supervisor approved never matters.
 */
export function evaluateTask(deadline: string, attempts: AttemptFacts[], now: string): TaskEvaluation {
  const deadlinePassed = deadline <= now;
  const approvedOnTime = attempts.some((a) => a.decision === 'APPROVED' && a.capturedAt <= deadline);
  const latest = attempts[attempts.length - 1];

  let outcome: TaskOutcome;
  if (!latest) outcome = 'NOT_SUBMITTED';
  else if (latest.decision === 'APPROVED') outcome = latest.capturedAt <= deadline ? 'APPROVED_ON_TIME' : 'APPROVED_LATE';
  else if (latest.decision === 'REJECTED') outcome = 'REJECTED';
  else if (latest.uploadedAt === null) outcome = 'AWAITING_SYNC';
  else outcome = 'AWAITING_REVIEW';

  const coveredByDeadline = attempts.some((a) => a.capturedAt <= deadline && a.decision !== 'REJECTED');
  return {
    outcome,
    due: deadlinePassed || approvedOnTime,
    approvedOnTime,
    overdue: deadlinePassed && !coveredByDeadline,
  };
}

/** Counts over *due* tasks. The outcome counts add up to `due`. */
export interface ComplianceStats {
  /** Every task in the period, due or not. */
  scheduled: number;
  due: number;
  approvedOnTime: number;
  approvedLate: number;
  /** Awaiting a Supervisor decision, including photos not yet synced. */
  awaitingReview: number;
  awaitingSync: number;
  rejected: number;
  notSubmitted: number;
  /** Flag, overlaps with the outcomes above. */
  overdue: number;
  /** approvedOnTime ÷ due × 100, rounded; null (N/A) when nothing is due. */
  compliance: number | null;
}

export function emptyComplianceStats(): ComplianceStats {
  return { scheduled: 0, due: 0, approvedOnTime: 0, approvedLate: 0, awaitingReview: 0, awaitingSync: 0, rejected: 0, notSubmitted: 0, overdue: 0, compliance: null };
}

/** Add one evaluated task to a running total (call `finishCompliance` at the end). */
export function addEvaluation(s: ComplianceStats, e: TaskEvaluation): void {
  s.scheduled++;
  if (!e.due) return;
  s.due++;
  if (e.overdue) s.overdue++;
  switch (e.outcome) {
    case 'APPROVED_ON_TIME':
      s.approvedOnTime++;
      break;
    case 'APPROVED_LATE':
      s.approvedLate++;
      break;
    case 'REJECTED':
      s.rejected++;
      break;
    case 'NOT_SUBMITTED':
      s.notSubmitted++;
      break;
    case 'AWAITING_SYNC':
      s.awaitingSync++;
      s.awaitingReview++;
      break;
    case 'AWAITING_REVIEW':
      s.awaitingReview++;
      break;
  }
}

export function finishCompliance(s: ComplianceStats): ComplianceStats {
  s.compliance = complianceRate(s.approvedOnTime, s.due);
  return s;
}

export function mergeComplianceStats(list: ComplianceStats[]): ComplianceStats {
  const s = emptyComplianceStats();
  for (const x of list) {
    s.scheduled += x.scheduled;
    s.due += x.due;
    s.approvedOnTime += x.approvedOnTime;
    s.approvedLate += x.approvedLate;
    s.awaitingReview += x.awaitingReview;
    s.awaitingSync += x.awaitingSync;
    s.rejected += x.rejected;
    s.notSubmitted += x.notSubmitted;
    s.overdue += x.overdue;
  }
  return finishCompliance(s);
}

export function complianceRate(approvedOnTime: number, due: number): number | null {
  return due > 0 ? Math.round((approvedOnTime / due) * 100) : null;
}

/** Mean of a list of minutes, rounded; null when empty. */
export function meanMinutes(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

export function minutesBetween(fromIso: string, toIso: string): number {
  return (Date.parse(toIso) - Date.parse(fromIso)) / 60_000;
}

/** "45 min", "2 h 10 min", "—" */
export function formatMinutes(m: number | null): string {
  if (m === null) return '—';
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const rest = Math.round(m % 60);
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/* =====================================================================================
 * v1 METRICS — used by the first-release worker screens until they are migrated.
 * ===================================================================================== */

/**
 * Single source of truth for task status and every number on the dashboard.
 * The server will eventually compute these; keeping them in one module makes that swap trivial.
 *
 * Definitions
 *  - due         = tasks whose deadline has passed, plus any already submitted early
 *  - done        = submitted and not rejected (approved, awaiting review, or waiting for sync)
 *  - compliance  = done ÷ due      — rejected and overdue tasks are the non-compliance
 *  - progress    = done ÷ total    — "how much of my list have I done"
 */

export function latestSubmission(task: ChecklistTask) {
  return task.submissions[task.submissions.length - 1];
}

export function deriveTaskStatus(task: ChecklistTask, date: string, now = new Date()): TaskStatus {
  const latest = latestSubmission(task);
  if (!latest) return atTime(date, task.deadline) < now ? 'OVERDUE' : 'NOT_STARTED';
  if (latest.awaitingSync) return 'AWAITING_SYNC';
  if (latest.review.status === 'APPROVED') return 'APPROVED';
  if (latest.review.status === 'REJECTED') return 'REJECTED';
  return 'PENDING_REVIEW';
}

export const EMPTY_STATS: TaskStats = {
  total: 0,
  due: 0,
  approved: 0,
  pending: 0,
  pendingReview: 0,
  awaitingSync: 0,
  rejected: 0,
  overdue: 0,
  compliance: null,
  progress: 0,
};

function finalize(s: TaskStats): TaskStats {
  const done = s.due - s.overdue - s.rejected;
  return {
    ...s,
    compliance: s.due > 0 ? Math.round((done / s.due) * 100) : null,
    progress: s.total > 0 ? Math.round((done / s.total) * 100) : 0,
  };
}

export function computeStats(checklists: DailyChecklist[], now = new Date()): TaskStats {
  const s = { ...EMPTY_STATS };
  for (const c of checklists) {
    for (const t of c.tasks) {
      s.total++;
      const status = deriveTaskStatus(t, c.date, now);
      if (status !== 'NOT_STARTED') s.due++;
      if (status === 'APPROVED') s.approved++;
      else if (status === 'REJECTED') s.rejected++;
      else if (status === 'OVERDUE') s.overdue++;
      else {
        s.pending++;
        if (status === 'PENDING_REVIEW') s.pendingReview++;
        if (status === 'AWAITING_SYNC') s.awaitingSync++;
      }
    }
  }
  return finalize(s);
}

export function mergeStats(list: TaskStats[]): TaskStats {
  const s = { ...EMPTY_STATS };
  for (const x of list) {
    s.total += x.total;
    s.due += x.due;
    s.approved += x.approved;
    s.pending += x.pending;
    s.pendingReview += x.pendingReview;
    s.awaitingSync += x.awaitingSync;
    s.rejected += x.rejected;
    s.overdue += x.overdue;
  }
  return finalize(s);
}

export const COMPLIANCE_THRESHOLDS = { onTrack: COMPLIANCE_BANDS.onTrack, attention: COMPLIANCE_BANDS.needsAttention };

/** Risk band (ARCHITECTURE.md §7): On track ≥ 85, Needs attention ≥ 65, otherwise Critical; N/A when nothing is due. */
export function complianceLevel(compliance: number | null): ComplianceLevel {
  if (compliance === null) return 'NO_DATA';
  if (compliance >= COMPLIANCE_BANDS.onTrack) return 'ON_TRACK';
  if (compliance >= COMPLIANCE_BANDS.needsAttention) return 'NEEDS_ATTENTION';
  return 'CRITICAL';
}

export function workerStanding(stats: TaskStats): WorkerStanding {
  if (stats.rejected > 0) return 'HAS_REJECTIONS';
  if (stats.overdue > 0) return 'BEHIND';
  return 'ON_TRACK';
}
