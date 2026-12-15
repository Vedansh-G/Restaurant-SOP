interface Props {
  value: number;
  max: number;
  tone?: 'primary' | 'success';
  label?: string;
}

export function ProgressBar({ value, max, tone = 'primary', label }: Props) {
  const pct = max === 0 ? 0 : Math.round((value / max) * 100);
  return (
    <div
      className="h-2.5 w-full overflow-hidden rounded-full bg-line"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={label}
    >
      <div
        className={`h-full rounded-full ${tone === 'success' ? 'bg-success' : 'bg-primary'}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
