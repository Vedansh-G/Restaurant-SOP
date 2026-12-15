import type { ChecklistTask, DailyChecklist, TaskStatus } from '../../types/domain';
import { deriveTaskStatus } from '../../utils/status';

export interface ProgressSummary {
  total: number;
  approved: number;
  /** Sent or saved, waiting on sync or the supervisor. */
  awaiting: number;
  rejected: number;
  notStarted: number;
}

export function summarize(checklists: DailyChecklist[]): ProgressSummary {
  const statuses = checklists.flatMap((c) => c.tasks.map(deriveTaskStatus));
  const count = (pred: (s: TaskStatus) => boolean) => statuses.filter(pred).length;
  return {
    total: statuses.length,
    approved: count((s) => s === 'APPROVED'),
    awaiting: count((s) => s === 'PHOTO_CAPTURED' || s === 'WAITING_FOR_SYNC' || s === 'PENDING_REVIEW'),
    rejected: count((s) => s === 'REJECTED'),
    notStarted: count((s) => s === 'NOT_STARTED'),
  };
}

export interface TaskRow {
  task: ChecklistTask;
  checklist: DailyChecklist;
  status: TaskStatus;
}

export function toRows(checklists: DailyChecklist[]): TaskRow[] {
  return checklists.flatMap((checklist) =>
    checklist.tasks.map((task) => ({ task, checklist, status: deriveTaskStatus(task) })),
  );
}
