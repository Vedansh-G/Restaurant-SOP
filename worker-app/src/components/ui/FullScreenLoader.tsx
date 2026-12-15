import { Spinner } from './Spinner';

export function FullScreenLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-ink-soft" role="status">
      <Spinner className="h-8 w-8 text-primary" />
      <p className="text-base">{label}</p>
    </div>
  );
}
