import { StatusBadge } from '../../components/ui/StatusBadge';
import { formatDateTime } from '../../utils/date';
import type { TaskRow } from './summary';

const TYPE_LABEL = { START_OF_DAY: 'Start of Day', END_OF_DAY: 'End of Day' } as const;

export function HistoryTaskRow({ row, showReason = false }: { row: TaskRow; showReason?: boolean }) {
  const { task, checklist, status } = row;
  const latest = task.submissions[task.submissions.length - 1];
  return (
    <li className="flex gap-3 px-4 py-3">
      {latest?.photoUri && (
        <img src={latest.photoUri} alt="" className="h-14 w-14 shrink-0 rounded-lg border border-line object-cover" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold leading-snug">{task.title}</p>
        <p className="text-sm text-ink-muted">
          {TYPE_LABEL[checklist.type]}
          {latest && ` · Captured ${formatDateTime(latest.capturedAt)}`}
          {task.submissions.length > 1 && ` · ${task.submissions.length} attempts`}
        </p>
        <div className="mt-1.5">
          <StatusBadge status={status} compact />
        </div>
        {showReason && latest?.review.reason && <p className="mt-1.5 text-sm text-danger">{latest.review.reason}</p>}
      </div>
    </li>
  );
}
