import type { ChecklistType, ComplianceLevel, Shift, TaskStatus, WorkerStanding } from '@/types/domain';

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';

export const TASK_STATUS: Record<TaskStatus, { label: string; tone: Tone }> = {
  NOT_STARTED: { label: 'Not started', tone: 'neutral' },
  OVERDUE: { label: 'Overdue', tone: 'danger' },
  AWAITING_SYNC: { label: 'Waiting for sync', tone: 'info' },
  PENDING_REVIEW: { label: 'Pending review', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected – redo', tone: 'danger' },
};

export const COMPLIANCE_LEVEL: Record<ComplianceLevel, { label: string; tone: Tone }> = {
  ON_TRACK: { label: 'On track', tone: 'success' },
  NEEDS_ATTENTION: { label: 'Needs attention', tone: 'warning' },
  CRITICAL: { label: 'Critical', tone: 'danger' },
  NO_DATA: { label: 'No tasks due', tone: 'neutral' },
};

export const WORKER_STANDING: Record<WorkerStanding, { label: string; tone: Tone }> = {
  ON_TRACK: { label: 'On track', tone: 'success' },
  BEHIND: { label: 'Overdue tasks', tone: 'warning' },
  HAS_REJECTIONS: { label: 'Has rejections', tone: 'danger' },
};

export const SHIFT_LABEL: Record<Shift, string> = {
  MORNING: 'Morning · 7 am – 3 pm',
  EVENING: 'Evening · 3 pm – 12 am',
  FULL_DAY: 'Full day · 9 am – 11 pm',
};

export const SHIFT_SHORT: Record<Shift, string> = { MORNING: 'Morning', EVENING: 'Evening', FULL_DAY: 'Full day' };

export const CHECKLIST_LABEL: Record<ChecklistType, string> = {
  START_OF_DAY: 'Start of Day',
  END_OF_DAY: 'End of Day',
};

export function complianceTone(value: number | null): Tone {
  if (value === null) return 'neutral';
  if (value >= 85) return 'success';
  if (value >= 65) return 'warning';
  return 'danger';
}
