import type {
  ActivityLogEntry,
  DailyChecklist,
  Outlet,
  OutletAdminAssignment,
  ReviewAssignment,
  ReviewDecision,
  SopAssignment,
  SopTemplate,
  SopVersion,
  Submission,
  SupervisorOutlet,
  TaskInstance,
  User,
} from '@/types/model';
import { NotFoundError } from './errors';

/**
 * The mock "server database". Rule functions read and write it.
 *
 * Rule functions validate everything *before* their first write, so a call that throws
 * leaves the state unchanged (the mock equivalent of a database transaction).
 * Writes happen in place because the 60-day history has tens of thousands of records.
 */
export interface OrgState {
  users: Map<string, User>;
  outlets: Map<string, Outlet>;
  outletAdminAssignments: OutletAdminAssignment[];
  supervisorOutlets: SupervisorOutlet[];
  sops: Map<string, SopTemplate>;
  sopVersions: SopVersion[];
  sopAssignments: SopAssignment[];
  checklists: Map<string, DailyChecklist>;
  tasks: Map<string, TaskInstance>;
  submissions: Map<string, Submission>;
  /** taskInstanceId → submission ids in attempt order. */
  submissionsByTask: Map<string, string[]>;
  submissionsByClientId: Map<string, string>;
  reviewAssignments: Map<string, ReviewAssignment>;
  /** submissionId → assignment ids in time order. */
  assignmentsBySubmission: Map<string, string[]>;
  /** submissionId → decision. At most one decision per submission. */
  reviewDecisions: Map<string, ReviewDecision>;
  /** outletId → last Supervisor who received a submission (round-robin pointer). */
  rotations: Map<string, string | null>;
  activity: ActivityLogEntry[];
  seq: number;
}

export function createEmptyState(): OrgState {
  return {
    users: new Map(),
    outlets: new Map(),
    outletAdminAssignments: [],
    supervisorOutlets: [],
    sops: new Map(),
    sopVersions: [],
    sopAssignments: [],
    checklists: new Map(),
    tasks: new Map(),
    submissions: new Map(),
    submissionsByTask: new Map(),
    submissionsByClientId: new Map(),
    reviewAssignments: new Map(),
    assignmentsBySubmission: new Map(),
    reviewDecisions: new Map(),
    rotations: new Map(),
    activity: [],
    seq: 0,
  };
}

export function nextId(state: OrgState, prefix: string): string {
  state.seq += 1;
  return `${prefix}-${state.seq.toString(36)}`;
}

export function getUser(state: OrgState, id: string): User {
  const u = state.users.get(id);
  if (!u) throw new NotFoundError('User');
  return u;
}

export function getOutlet(state: OrgState, id: string): Outlet {
  const o = state.outlets.get(id);
  if (!o) throw new NotFoundError('Outlet');
  return o;
}

export function getSubmission(state: OrgState, id: string): Submission {
  const s = state.submissions.get(id);
  if (!s) throw new NotFoundError('Submission');
  return s;
}

/** Was the account active at a given moment? (Status history is: active until deactivatedAt.) */
export function isActiveAt(user: User, at: string): boolean {
  if (user.status === 'ACTIVE') return true;
  return user.deactivatedAt !== null && at < user.deactivatedAt;
}

/** Open period check for records with a start and an optional end. */
export function coversTime(start: string, end: string | null, at: string): boolean {
  return start <= at && (end === null || at < end);
}
