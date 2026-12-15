import { Camera, CircleCheck, CircleDashed, CloudUpload, Clock, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TaskStatus } from '../../types/domain';
import { STATUS_LABEL } from '../../utils/status';

const STYLE: Record<TaskStatus, { cls: string; icon: ReactNode; short: string }> = {
  NOT_STARTED: { cls: 'bg-canvas text-ink-soft border-line', icon: <CircleDashed />, short: 'Not Started' },
  PHOTO_CAPTURED: { cls: 'bg-info-soft text-info border-info/20', icon: <Camera />, short: 'Photo Captured' },
  WAITING_FOR_SYNC: { cls: 'bg-warning-soft text-warning border-warning/25', icon: <CloudUpload />, short: 'Waiting for Sync' },
  PENDING_REVIEW: { cls: 'bg-warning-soft text-warning border-warning/25', icon: <Clock />, short: 'Pending Review' },
  APPROVED: { cls: 'bg-success-soft text-success border-success/20', icon: <CircleCheck />, short: 'Approved' },
  REJECTED: { cls: 'bg-danger-soft text-danger border-danger/20', icon: <RotateCcw />, short: 'Redo Required' },
};

/** `compact` uses the short label; the full label is always available to screen readers. */
export function StatusBadge({ status, compact = false }: { status: TaskStatus; compact?: boolean }) {
  const s = STYLE[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-medium [&>svg]:h-4 [&>svg]:w-4 ${s.cls}`}
      aria-label={STATUS_LABEL[status]}
    >
      {s.icon}
      {compact ? s.short : STATUS_LABEL[status]}
    </span>
  );
}
