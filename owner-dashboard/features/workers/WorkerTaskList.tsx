'use client';

import { Camera, ChevronRight } from 'lucide-react';
import { Panel } from '@/components/layout/PageHeader';
import { StatusBadge } from '@/components/ui/Badge';
import { ProgressBar } from '@/components/ui/ProgressBar';
import type { ChecklistTask, DailyChecklist, TaskStats } from '@/types/domain';
import { deriveTaskStatus } from '@/utils/compliance';
import { formatDeadline, formatTime } from '@/utils/date';
import { CHECKLIST_LABEL } from '@/utils/labels';

function ReviewText({ task }: { task: ChecklistTask }) {
  const latest = task.submissions[task.submissions.length - 1];
  if (!latest) return <span className="text-ink-muted">—</span>;
  if (latest.awaitingSync) return <span className="text-ink-muted">Not uploaded yet</span>;
  if (latest.review.status === 'PENDING') return <span className="text-warning">Awaiting review</span>;
  return (
    <span className="text-ink-soft">
      {latest.review.status === 'APPROVED' ? 'Approved' : 'Rejected'} by {latest.review.reviewerName?.split(' ')[0]}
      {latest.review.reviewedAt && ` · ${formatTime(latest.review.reviewedAt)}`}
    </span>
  );
}

export function WorkerTaskList({
  checklist,
  stats,
  onOpen,
}: {
  checklist: DailyChecklist;
  stats: TaskStats;
  onOpen(task: ChecklistTask): void;
}) {
  return (
    <Panel
      title={CHECKLIST_LABEL[checklist.type]}
      description={`${stats.approved} of ${stats.total} approved · generated from template v${checklist.templateVersion}`}
      actions={
        <div className="w-40">
          <ProgressBar tone="primary" value={stats.progress} showLabel label={`${CHECKLIST_LABEL[checklist.type]} progress`} />
        </div>
      }
    >
      <ul className="divide-y divide-line-soft">
        {checklist.tasks.map((task) => {
          const status = deriveTaskStatus(task, checklist.date);
          const latest = task.submissions[task.submissions.length - 1];
          const rejectedReason = latest?.review.status === 'REJECTED' ? latest.review.reason : undefined;
          const clickable = task.submissions.length > 0;
          const body = (
            <>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm font-medium">{task.title}</p>
                  {task.photoRequired && <Camera className="h-3.5 w-3.5 text-ink-muted" aria-label="Photo required" />}
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  Due {formatDeadline(task.deadline)}
                  {latest && ` · Submitted ${formatTime(latest.capturedAt)}`}
                  {task.submissions.length > 1 && ` · ${task.submissions.length} attempts`}
                </p>
                <p className="mt-0.5 text-xs">
                  <ReviewText task={task} />
                </p>
                {rejectedReason && <p className="mt-1.5 rounded-md bg-danger-soft px-2 py-1 text-xs text-danger">“{rejectedReason}”</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <StatusBadge status={status} />
                {clickable && <ChevronRight className="h-4 w-4 text-ink-muted" />}
              </div>
            </>
          );
          return (
            <li key={task.id}>
              {clickable ? (
                <button onClick={() => onOpen(task)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-canvas">
                  {body}
                </button>
              ) : (
                <div className="flex items-start gap-3 px-4 py-3">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
