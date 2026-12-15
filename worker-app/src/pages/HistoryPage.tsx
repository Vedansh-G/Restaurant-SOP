import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { AppHeader } from '../components/layout/AppHeader';
import { FullScreenLoader } from '../components/ui/FullScreenLoader';
import { EmptyState, ErrorState } from '../components/ui/StateMessage';
import { useChecklists } from '../features/checklist/ChecklistContext';
import { HistoryTaskRow } from '../features/history/HistoryTaskRow';
import { summarize, toRows } from '../features/history/summary';
import { todayKey } from '../utils/date';

function Stat({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3 text-center">
      <p className={`text-2xl font-bold ${tone}`}>{value}</p>
      <p className="text-sm text-ink-soft">{label}</p>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-base font-bold text-ink-soft">{title}</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">{children}</ul>
    </section>
  );
}

function dayLabel(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00`);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (dateKey === todayKey(yesterday)) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
}

export function HistoryPage() {
  const { checklists, today, ready, error, reload } = useChecklists();
  const summary = summarize(today);
  const todayRows = toRows(today);
  const rejected = todayRows.filter((r) => r.status === 'REJECTED');
  const awaiting = todayRows.filter((r) => ['PHOTO_CAPTURED', 'WAITING_FOR_SYNC', 'PENDING_REVIEW'].includes(r.status));
  const approved = todayRows.filter((r) => r.status === 'APPROVED');

  const pastDates = [...new Set(checklists.map((c) => c.date))].filter((d) => d !== todayKey());

  return (
    <div className="min-h-dvh">
      <AppHeader title="My Progress" />
      <main className="mx-auto max-w-xl space-y-6 px-4 py-4 pb-10">
        {error ? (
          <ErrorState title="Could not load your history" message={error} action={{ label: 'Try Again', onClick: reload }} />
        ) : !ready ? (
          <FullScreenLoader />
        ) : (
          <>
            <section>
              <h2 className="mb-2 px-1 text-base font-bold text-ink-soft">Today</h2>
              <div className="grid grid-cols-3 gap-2">
                <Stat value={summary.approved} label="Approved" tone="text-success" />
                <Stat value={summary.awaiting} label="Waiting" tone="text-warning" />
                <Stat value={summary.rejected} label="Redo" tone="text-danger" />
              </div>
              <p className="mt-2 px-1 text-sm text-ink-muted">
                {summary.notStarted === 0 ? 'All tasks sent for today.' : `${summary.notStarted} of ${summary.total} tasks not started yet.`}
              </p>
            </section>

            {rejected.length > 0 && (
              <Group title="Needs redo">
                {rejected.map((r) => (
                  <HistoryTaskRow key={r.task.id} row={r} showReason />
                ))}
                <li className="px-4 py-3">
                  <Link to="/" className="text-base font-semibold text-primary">
                    Go to checklist to retake →
                  </Link>
                </li>
              </Group>
            )}

            {awaiting.length > 0 && (
              <Group title="Waiting for approval">
                {awaiting.map((r) => (
                  <HistoryTaskRow key={r.task.id} row={r} />
                ))}
              </Group>
            )}

            {approved.length > 0 && (
              <Group title="Approved today">
                {approved.map((r) => (
                  <HistoryTaskRow key={r.task.id} row={r} />
                ))}
              </Group>
            )}

            {pastDates.length === 0 ? (
              <EmptyState title="No earlier days yet" message="Your past checklists will show here." />
            ) : (
              pastDates.map((date) => (
                <Group key={date} title={dayLabel(date)}>
                  {toRows(checklists.filter((c) => c.date === date)).map((r) => (
                    <HistoryTaskRow key={r.task.id} row={r} />
                  ))}
                </Group>
              ))
            )}
          </>
        )}
      </main>
    </div>
  );
}
