import { Camera, ChevronDown, CircleCheck, Clock, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/StatusBadge';
import type { ChecklistTask, Outlet } from '../../types/domain';
import { formatDeadline, isPastDeadline } from '../../utils/date';
import { canSubmit, deriveTaskStatus } from '../../utils/status';
import { CameraCapture } from '../camera/CameraCapture';
import { useChecklists } from './ChecklistContext';
import { CurrentSubmission, PreviousAttempts } from './SubmissionViews';

interface Props {
  task: ChecklistTask;
  index: number;
  outlet: Outlet;
  defaultOpen?: boolean;
  linkToTaskDetails?: boolean;
}

export function TaskItem({ task, index, outlet, defaultOpen = false, linkToTaskDetails = false }: Props) {
  const { submitPhoto, markDone } = useChecklists();
  const [open, setOpen] = useState(defaultOpen);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const status = deriveTaskStatus(task);
  const rejected = status === 'REJECTED';
  const latest = task.submissions[task.submissions.length - 1];
  // A rejected submission is history, not the current one — keeps old and new photos apart.
  const current = rejected ? undefined : latest;
  const previous = current ? task.submissions.slice(0, -1) : task.submissions;
  const late = status === 'NOT_STARTED' && isPastDeadline(task.deadline);

  async function handleMarkDone() {
    setMarking(true);
    setError(null);
    try {
      await markDone(task.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setMarking(false);
    }
  }

  return (
    <li className={`rounded-xl border bg-surface ${rejected ? 'border-danger/40' : 'border-line'}`}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start gap-3 p-4 text-left"
        aria-expanded={open}
      >
        <span
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
            status === 'APPROVED' ? 'bg-success text-white' : 'bg-canvas text-ink-soft'
          }`}
        >
          {status === 'APPROVED' ? <CircleCheck className="h-5 w-5" /> : index + 1}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold leading-snug">{task.title}</span>
          <span className="mt-0.5 line-clamp-1 text-sm text-ink-soft">{task.description}</span>
          <span className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={status} compact />
            {task.photoRequired && status === 'NOT_STARTED' && (
              <span className="inline-flex items-center gap-1 text-sm text-ink-muted">
                <Camera className="h-4 w-4" /> Photo
              </span>
            )}
          </span>
        </span>
        <ChevronDown className={`mt-1 h-5 w-5 shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-4 border-t border-line px-4 pt-4 pb-4">
          {rejected && latest?.review.reason && (
            <div className="flex gap-3 rounded-lg border border-danger/30 bg-danger-soft p-3 text-danger" role="alert">
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">Rejected – please redo</p>
                <p className="mt-0.5 text-base text-ink">{latest.review.reason}</p>
              </div>
            </div>
          )}

          <div>
            <p className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">How to do it</p>
            {task.instructions.length > 0 ? (
              <ol className="list-decimal space-y-1.5 pl-5 text-base text-ink">
                {task.instructions.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            ) : (
              <p className="text-base text-ink-soft">No additional steps provided.</p>
            )}
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <span className={`inline-flex items-center gap-1.5 ${task.photoRequired ? 'font-medium text-ink' : 'text-ink-soft'}`}>
              <Camera className="h-4 w-4" />
              {task.photoRequired ? 'Photo proof required' : 'Photo optional'}
            </span>
            <span className={`inline-flex items-center gap-1.5 ${late ? 'font-medium text-danger' : 'text-ink-soft'}`}>
              <Clock className="h-4 w-4" />
              {late ? 'Late — was due by ' : 'Due by '}
              {formatDeadline(task.deadline)}
            </span>
          </div>

          {current && <CurrentSubmission submission={current} status={status} outlet={outlet} />}

          {canSubmit(status) && (
            <div className="space-y-2">
              <Button size="lg" fullWidth icon={<Camera className="h-5 w-5" />} onClick={() => setCameraOpen(true)}>
                {rejected ? 'Retake Photo' : 'Take Photo'}
              </Button>
              {!task.photoRequired && (
                <Button variant="secondary" size="lg" fullWidth loading={marking} onClick={handleMarkDone}>
                  Mark as Done without Photo
                </Button>
              )}
              {error && <p className="text-sm text-danger">{error}</p>}
            </div>
          )}

          {previous.length > 0 && <PreviousAttempts submissions={previous} />}
          {linkToTaskDetails && (
            <Link to={`/tasks/${encodeURIComponent(task.id)}`} className="inline-flex min-h-10 items-center font-semibold text-primary">
              Open dedicated task page
            </Link>
          )}
        </div>
      )}

      {cameraOpen &&
        createPortal(
          <CameraCapture
            taskTitle={task.title}
            outlet={outlet}
            onSubmit={(result) => submitPhoto(task.id, result)}
            onClose={() => setCameraOpen(false)}
          />,
          document.body,
        )}
    </li>
  );
}
