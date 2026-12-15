import { CircleAlert, Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';

interface Props {
  title: string;
  message?: string;
  action?: { label: string; onClick(): void };
}

function Shell({ icon, title, message, action, tone }: Props & { icon: ReactNode; tone: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[var(--radius-card)] border border-dashed border-line bg-surface px-6 py-10 text-center">
      <div className={`flex h-12 w-12 items-center justify-center rounded-full ${tone}`}>{icon}</div>
      <p className="text-lg font-semibold">{title}</p>
      {message && <p className="max-w-xs text-base text-ink-soft">{message}</p>}
      {action && (
        <Button variant="secondary" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

export function EmptyState(props: Props) {
  return <Shell {...props} tone="bg-canvas text-ink-muted" icon={<Inbox className="h-6 w-6" />} />;
}

export function ErrorState(props: Props) {
  return <Shell {...props} tone="bg-danger-soft text-danger" icon={<CircleAlert className="h-6 w-6" />} />;
}
