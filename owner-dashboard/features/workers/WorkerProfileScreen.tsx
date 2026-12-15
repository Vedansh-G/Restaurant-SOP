'use client';

import { Mail, Phone } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { StandingBadge } from '@/components/ui/Badge';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/States';
import { useWorker } from '@/hooks/useData';
import { useSelectedDate } from '@/hooks/useSelectedDate';
import { NotFoundError } from '@/services/api';
import { computeStats, workerStanding } from '@/utils/compliance';
import { formatLongDate } from '@/utils/date';
import { CHECKLIST_LABEL, SHIFT_LABEL } from '@/utils/labels';
import { DateSelect } from './DateSelect';
import { Avatar } from './Avatar';
import { SubmissionInspector } from './SubmissionInspector';
import { WorkerTaskList } from './WorkerTaskList';

export function WorkerProfileScreen({ outletId, workerId }: { outletId: string; workerId: string }) {
  const { date, withDate } = useSelectedDate();
  const { data, loading, error, reload } = useWorker(workerId, date);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) return <PageSkeleton cards={3} />;
  if (data.worker.outletId !== outletId) return <ErrorState error={new NotFoundError('Worker')} />;

  const { worker, outlet, checklists, stats, byType } = data;
  const openTask = checklists.flatMap((c) => c.tasks.map((t) => ({ t, c }))).find(({ t }) => t.id === openTaskId);

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Overview', href: withDate('/') },
          { label: `${outlet.name} â€“ ${outlet.area}`, href: withDate(`/outlets/${outlet.id}`) },
          { label: 'Workers', href: withDate(`/outlets/${outlet.id}/workers`) },
          { label: worker.name },
        ]}
        title={
          <span className="flex items-center gap-4">
            <Avatar name={worker.name} size="lg" />
            <span>
              {worker.name}
              <span className="mt-0.5 block text-sm font-normal text-ink-soft">
                {worker.employeeId} Â· {worker.role}
              </span>
            </span>
          </span>
        }
        actions={<DateSelect />}
      />

      <div className="space-y-6">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-xl border border-line bg-surface p-4 text-sm">
            <h2 className="mb-3 font-semibold">Details</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-ink-muted">Outlet</dt>
              <dd>
                {outlet.name} â€“ {outlet.area}, {outlet.city}
              </dd>
              <dt className="text-ink-muted">Shift</dt>
              <dd>{SHIFT_LABEL[worker.shift]}</dd>
              <dt className="text-ink-muted">Phone</dt>
              <dd className="flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-ink-muted" /> {worker.phone}
              </dd>
              <dt className="text-ink-muted">Email</dt>
              <dd className="flex min-w-0 items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 shrink-0 text-ink-muted" /> <span className="truncate">{worker.email}</span>
              </dd>
            </dl>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4 lg:col-span-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Progress Â· {formatLongDate(date)}</h2>
                <p className="mt-0.5 text-sm text-ink-soft">
                  {stats.total === 0
                    ? 'No checklist assigned (off duty).'
                    : `${stats.approved} approved Â· ${stats.pending} pending Â· ${stats.rejected} rejected Â· ${stats.overdue} overdue`}
                </p>
              </div>
              {stats.total > 0 && <StandingBadge standing={workerStanding(stats)} />}
            </div>
            {stats.total > 0 && (
              <div className="mt-4 space-y-3">
                <div>
                  <p className="mb-1 text-xs font-medium text-ink-muted uppercase">Overall</p>
                  <ProgressBar tone="primary" value={stats.progress} showLabel size="md" label="Overall progress" />
                </div>
                {(['START_OF_DAY', 'END_OF_DAY'] as const).map((type) =>
                  byType[type] ? (
                    <div key={type}>
                      <p className="mb-1 text-xs font-medium text-ink-muted uppercase">{CHECKLIST_LABEL[type]}</p>
                      <ProgressBar tone="primary" value={byType[type]!.progress} showLabel size="md" label={`${CHECKLIST_LABEL[type]} progress`} />
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </div>
        </div>

        {checklists.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface">
            <EmptyState title="No tasks on this day" message={`${worker.name.split(' ')[0]} was not on the roster for ${formatLongDate(date)}.`} />
          </div>
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            {checklists.map((c) => (
              <WorkerTaskList key={c.id} checklist={c} stats={computeStats([c])} onOpen={(t) => setOpenTaskId(t.id)} />
            ))}
          </div>
        )}
      </div>

      {openTask && (
        <SubmissionInspector
          key={openTask.t.id}
          task={openTask.t}
          date={openTask.c.date}
          outlet={outlet}
          onClose={() => setOpenTaskId(null)}
          onReviewed={() => reload(true)}
        />
      )}
    </>
  );
}
