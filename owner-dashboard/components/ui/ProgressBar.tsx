import { complianceTone, type Tone } from '@/utils/labels';

const FILL: Record<Tone, string> = {
  neutral: 'bg-ink-muted',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  primary: 'bg-primary',
};

interface Props {
  /** 0–100, or null for "nothing to measure". */
  value: number | null;
  tone?: Tone;
  showLabel?: boolean;
  size?: 'sm' | 'md';
  label?: string;
}

/** Tone defaults to the compliance thresholds (green ≥ 85, amber ≥ 65, red below). */
export function ProgressBar({ value, tone, showLabel = false, size = 'sm', label }: Props) {
  const t = tone ?? complianceTone(value);
  const pct = value ?? 0;
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`w-full overflow-hidden rounded-full bg-line-soft ${size === 'sm' ? 'h-1.5' : 'h-2.5'}`}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div className={`h-full rounded-full ${FILL[t]}`} style={{ width: `${pct}%` }} />
      </div>
      {showLabel && <span className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums">{value === null ? '—' : `${value}%`}</span>}
    </div>
  );
}
