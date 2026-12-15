import type { ChecklistTask, Submission, TaskStatus } from '../types/domain';

export function latestSubmission(task: ChecklistTask): Submission | undefined {
  return task.submissions[task.submissions.length - 1];
}

/** Single source of truth for a task's status. */
export function deriveTaskStatus(task: ChecklistTask): TaskStatus {
  const latest = latestSubmission(task);
  if (!latest) return 'NOT_STARTED';
  switch (latest.syncState) {
    case 'LOCAL':
    case 'UPLOADING':
      return 'PHOTO_CAPTURED';
    case 'QUEUED':
      return 'WAITING_FOR_SYNC';
    case 'SYNCED':
      if (latest.review.status === 'APPROVED') return 'APPROVED';
      if (latest.review.status === 'REJECTED') return 'REJECTED';
      return 'PENDING_REVIEW';
  }
}

/** Whether the worker can (re)submit this task right now. */
export function canSubmit(status: TaskStatus): boolean {
  return status === 'NOT_STARTED' || status === 'REJECTED';
}

/** Counts a task as "done by the worker" once it has left their hands. */
export function isSubmitted(status: TaskStatus): boolean {
  return status !== 'NOT_STARTED' && status !== 'REJECTED';
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  NOT_STARTED: 'Not Started',
  PHOTO_CAPTURED: 'Photo Captured',
  WAITING_FOR_SYNC: 'Waiting for Sync',
  PENDING_REVIEW: 'Pending Supervisor Review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected – Redo Required',
};
