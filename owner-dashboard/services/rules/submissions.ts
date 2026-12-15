import type { CaptureLocation, Submission, User } from '@/types/model';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from './errors';
import { assignOnUpload, decisionFor } from './reviewRotation';
import { getSubmission, nextId, type OrgState } from './state';

/**
 * Worker submissions (ARCHITECTURE.md §6, decision D12). Append-only: a resubmission adds a new
 * record linked to the previous attempt; stored evidence is never changed or removed.
 */

export function submissionsForTask(state: OrgState, taskId: string): Submission[] {
  return (state.submissionsByTask.get(taskId) ?? []).map((id) => state.submissions.get(id)!);
}

export interface SubmitArgs {
  actor: User;
  taskId: string;
  clientSubmissionId: string;
  capturedAt: string;
  photoUri?: string;
  location?: CaptureLocation;
  /** Server receipt time; omit while the photo is still queued on the phone. */
  uploadedAt?: string;
}

export function recordSubmission(state: OrgState, args: SubmitArgs): Submission {
  const { actor } = args;
  if (actor.role !== 'WORKER') throw new ForbiddenError('WORKER_ONLY', 'Only Workers submit tasks.');

  // Idempotency: the phone may retry the same upload.
  const existingId = state.submissionsByClientId.get(args.clientSubmissionId);
  if (existingId) {
    const existing = getSubmission(state, existingId);
    if (existing.workerId !== actor.id) throw new ConflictError('DUPLICATE_ID', 'Duplicate submission id.');
    return existing;
  }

  const task = state.tasks.get(args.taskId);
  if (!task || task.assignedWorkerId !== actor.id) throw new NotFoundError('Task');
  if (task.photoRequired && !args.photoUri) throw new ValidationError('PHOTO_REQUIRED', 'A photo is required for this task.');

  const previous = submissionsForTask(state, task.id).at(-1);
  if (previous && decisionFor(state, previous.id)?.decision !== 'REJECTED') {
    throw new ConflictError('ALREADY_SUBMITTED', 'This task has already been submitted.');
  }

  const sub: Submission = {
    id: `${task.id}:a${(previous?.attempt ?? 0) + 1}`,
    taskInstanceId: task.id,
    outletId: task.outletId,
    workerId: actor.id,
    attempt: (previous?.attempt ?? 0) + 1,
    clientSubmissionId: args.clientSubmissionId,
    previousSubmissionId: previous?.id ?? null,
    photoUri: args.photoUri,
    capturedAt: args.capturedAt,
    uploadedAt: null,
    location: args.location,
  };
  if (state.submissions.has(sub.id)) sub.id = nextId(state, 'sub');
  state.submissions.set(sub.id, sub);
  const list = state.submissionsByTask.get(task.id);
  if (list) list.push(sub.id);
  else state.submissionsByTask.set(task.id, [sub.id]);
  state.submissionsByClientId.set(sub.clientSubmissionId, sub.id);

  if (args.uploadedAt) markUploaded(state, sub.id, args.uploadedAt);
  return sub;
}

/** The photo reached the server: stamp the receipt time (once) and route it for review. */
export function markUploaded(state: OrgState, submissionId: string, at: string): Submission {
  const sub = getSubmission(state, submissionId);
  if (sub.uploadedAt !== null) return sub; // idempotent retry
  sub.uploadedAt = at;
  assignOnUpload(state, sub.id, at);
  return sub;
}
