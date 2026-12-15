import { ChevronRight, History } from 'lucide-react';
import { Link } from 'react-router';
import { AppHeader } from '../components/layout/AppHeader';
import { FullScreenLoader } from '../components/ui/FullScreenLoader';
import { EmptyState, ErrorState } from '../components/ui/StateMessage';
import { useSession } from '../features/auth/AuthContext';
import { ChecklistSection } from '../features/checklist/ChecklistSection';
import { useChecklists } from '../features/checklist/ChecklistContext';
import { summarize } from '../features/history/summary';
import { formatLongDate, greetingFor } from '../utils/date';

export function DashboardPage() {
  const { worker, outlet } = useSession();
  const { today, ready, error, reload } = useChecklists();
  const firstName = worker.name.split(' ')[0];
  const summary = summarize(today);

  return (
    <div className="min-h-dvh">
      <AppHeader>
        <p className="text-sm text-ink-muted">{formatLongDate()}</p>
        <h1 className="text-2xl font-bold leading-tight">
          {greetingFor()}, {firstName}!
        </h1>
      </AppHeader>

      <main className="mx-auto max-w-xl space-y-4 px-4 py-4 pb-10">
        {error ? (
          <ErrorState title="Could not load your tasks" message={error} action={{ label: 'Try Again', onClick: reload }} />
        ) : !ready ? (
          <FullScreenLoader label="Loading today’s tasks…" />
        ) : today.length === 0 ? (
          <EmptyState title="No checklist today" message="You have no tasks assigned for today. Check with your manager." />
        ) : (
          <>
            {today.map((c) => (
              <ChecklistSection
                key={c.id}
                checklist={c}
                outlet={outlet}
                defaultOpen={today.length === 1 || c.type === (new Date().getHours() < 15 ? 'START_OF_DAY' : 'END_OF_DAY')}
              />
            ))}

            <Link
              to="/submissions"
              className="flex items-center gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-4 active:bg-canvas"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <History className="h-6 w-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xl font-bold">My Progress</span>
                <span className="mt-0.5 block text-base text-ink-soft">
                  {summary.approved} approved · {summary.awaiting} waiting
                  {summary.rejected > 0 && <span className="font-semibold text-danger"> · {summary.rejected} redo</span>}
                </span>
              </span>
              <ChevronRight className="h-6 w-6 text-ink-muted" />
            </Link>
          </>
        )}
      </main>
    </div>
  );
}
