import { ChevronDown, CloudOff, ImageOff } from 'lucide-react';
import { StatusBadge } from '../../components/ui/StatusBadge';
import type { Outlet, Submission, TaskStatus } from '../../types/domain';
import { formatDateTime, formatTime } from '../../utils/date';
import { useSync } from '../sync/SyncContext';
import { SubmissionMeta } from './SubmissionMeta';

const STATUS_HINT: Partial<Record<TaskStatus, string>> = {
  PHOTO_CAPTURED: 'Saved on this device. The demo uploader is processing it; nothing is sent to a server.',
  WAITING_FOR_SYNC: 'Saved on this device. The demo uploader will retry when internet is back; nothing is sent to a server.',
  PENDING_REVIEW: 'Mock upload complete only. This submission was not sent to a real server or Supervisor.',
  APPROVED: 'Approved by your supervisor. Nothing more to do.',
};

function Thumb({ uri, faded = false }: { uri?: string; faded?: boolean }) {
  if (!uri) {
    return (
      <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-canvas text-ink-muted">
        <ImageOff className="h-6 w-6" aria-label="No photo" />
      </div>
    );
  }
  return (
    <img
      src={uri}
      alt="Submitted photo"
      className={`h-20 w-20 shrink-0 rounded-lg border border-line object-cover ${faded ? 'opacity-60 grayscale' : ''}`}
    />
  );
}

export function CurrentSubmission({
  submission,
  status,
  outlet,
}: {
  submission: Submission;
  status: TaskStatus;
  outlet: Outlet;
}) {
  const { isOnline, syncError } = useSync();

  return (
    <div className="rounded-lg border border-line p-3">
      <p className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">Your submission</p>
      <div className="flex gap-3">
        <Thumb uri={submission.photoUri} />
        <div className="min-w-0 space-y-1.5">
          <StatusBadge status={status} />
          <p className="text-sm text-ink-soft">{STATUS_HINT[status]}</p>
          <p className="text-sm text-ink-muted">
            {submission.photoUri ? 'Photo taken' : 'Marked done'} at {formatTime(submission.capturedAt)}
            {submission.attempt > 1 ? ` · Attempt ${submission.attempt}` : ''}
          </p>
        </div>
      </div>
      {status === 'WAITING_FOR_SYNC' && (
        <p className="mt-3 flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          <CloudOff className="h-4 w-4 shrink-0" />
          {!isOnline
            ? 'No internet. Your submission is saved on this device and will be retried when internet returns.'
            : syncError
              ? `Mock upload failed: ${syncError}. Your submission is saved and will be retried automatically.`
              : 'Waiting for the next automatic mock retry. Nothing has been sent to a server.'}
        </p>
      )}
      <div className="mt-2">
        <SubmissionMeta submission={submission} outlet={outlet} />
      </div>
    </div>
  );
}

/** Older attempts, folded away and visually muted so they're never mistaken for the current one. */
export function PreviousAttempts({ submissions }: { submissions: Submission[] }) {
  return (
    <details className="group">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-ink-soft">
        Earlier attempts ({submissions.length})
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <ul className="mt-2 space-y-2">
        {[...submissions].reverse().map((s) => (
          <li key={s.id} className="flex gap-3 rounded-lg bg-canvas p-2.5">
            <Thumb uri={s.photoUri} faded />
            <div className="min-w-0 text-sm">
              <p className="font-medium text-ink-soft">
                Attempt {s.attempt} · {s.review.status === 'REJECTED' ? 'Rejected' : s.review.status === 'APPROVED' ? 'Approved' : 'Mock upload only'}
              </p>
              <p className="text-ink-muted">{formatDateTime(s.capturedAt)}</p>
              {s.review.reason && <p className="mt-1 text-ink-soft">“{s.review.reason}”</p>}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
