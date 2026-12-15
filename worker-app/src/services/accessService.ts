import { MOCK_ACCOUNTS } from '../data/mockWorkers';
import { MOCK_OUTLETS } from '../data/mockOutlets';
import type { DailyChecklist, Outlet, Session, Worker } from '../types/domain';

/**
 * MOCK ACCESS CHECKS for the Worker role (ARCHITECTURE.md §8). A Worker may only use this app
 * while their account is active, and may only see and submit their own outlet's tasks that are
 * assigned to them. The real backend repeats every check; these keep the client honest and
 * give the UI clear messages.
 */

export type AccessCode = 'ACCOUNT_INACTIVE' | 'UNKNOWN_ACCOUNT' | 'WRONG_ROLE' | 'OUTLET_MISSING' | 'NOT_YOURS';

export class AccessError extends Error {
  constructor(
    public readonly code: AccessCode,
    message: string,
  ) {
    super(message);
    this.name = 'AccessError';
  }
}

export const ACCESS_MESSAGES: Record<AccessCode, string> = {
  ACCOUNT_INACTIVE: 'Your account has been deactivated. Please contact your manager.',
  UNKNOWN_ACCOUNT: 'Your account could not be found. Please log in again.',
  WRONG_ROLE: 'This app is for outlet staff. Managers use the management dashboard.',
  OUTLET_MISSING: 'Your outlet is not set up yet. Please contact your manager.',
  NOT_YOURS: 'This task is not assigned to you.',
};

const fail = (code: AccessCode): never => {
  throw new AccessError(code, ACCESS_MESSAGES[code]);
};

/** The account's *current* record (later: GET /me). Status and outlet may have changed since sign-in. */
export function currentWorker(workerId: string): Worker | undefined {
  return MOCK_ACCOUNTS.find((a) => a.worker.id === workerId)?.worker;
}

/** Throws unless this is an active Worker account whose outlet exists. */
export function assertWorkerAccess(worker: Pick<Worker, 'id'>): { worker: Worker; outlet: Outlet } {
  const fresh = currentWorker(worker.id) ?? fail('UNKNOWN_ACCOUNT');
  if (fresh.role !== 'WORKER') fail('WRONG_ROLE');
  if (fresh.status !== 'ACTIVE') fail('ACCOUNT_INACTIVE');
  const outlet = MOCK_OUTLETS.find((o) => o.id === fresh.outletId) ?? fail('OUTLET_MISSING');
  return { worker: fresh, outlet };
}

/** Re-validate a stored session against the current account record. */
export function revalidateSession(session: Session): Session {
  const { worker, outlet } = assertWorkerAccess(session.worker);
  return { ...session, worker, outlet };
}

/** A checklist is visible only to the Worker it belongs to, at their own outlet. */
export function ownsChecklist(worker: Worker, checklist: DailyChecklist): boolean {
  return checklist.workerId === worker.id && checklist.outletId === worker.outletId;
}

/** Throws unless the task is in one of this Worker's own checklists. */
export function assertOwnsTask(worker: Worker, checklists: DailyChecklist[], taskId: string): void {
  const owned = checklists.some((c) => ownsChecklist(worker, c) && c.tasks.some((t) => t.id === taskId));
  if (!owned) fail('NOT_YOURS');
}
