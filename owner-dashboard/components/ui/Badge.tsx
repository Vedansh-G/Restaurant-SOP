import type { ReactNode } from 'react';
import type { ComplianceLevel, TaskStatus, WorkerStanding } from '@/types/domain';
import { COMPLIANCE_LEVEL, TASK_STATUS, WORKER_STANDING, type Tone } from '@/utils/labels';

export const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-line-soft text-ink-soft ring-line',
  success: 'bg-success-soft text-success ring-success/20',
  warning: 'bg-warning-soft text-warning ring-warning/25',
  danger: 'bg-danger-soft text-danger ring-danger/20',
  info: 'bg-info-soft text-info ring-info/20',
  primary: 'bg-primary-soft text-primary ring-primary/20',
};

const DOT: Record<Tone, string> = {
  neutral: 'bg-ink-muted',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  primary: 'bg-primary',
};

export function Badge({ tone, children, dot = true }: { tone: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE_CLASSES[tone]}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  const s = TASK_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function ComplianceBadge({ level }: { level: ComplianceLevel }) {
  const s = COMPLIANCE_LEVEL[level];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function StandingBadge({ standing }: { standing: WorkerStanding }) {
  const s = WORKER_STANDING[standing];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
