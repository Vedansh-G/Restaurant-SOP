'use client';

import { ChevronRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Panel, PageHeader } from '@/components/layout/PageHeader';
import { StandingBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { SearchInput, Select } from '@/components/ui/FilterControls';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { EmptyState, ErrorState, PageSkeleton, TableSkeleton } from '@/components/ui/States';
import { useOutlet, useOutletWorkers } from '@/hooks/useData';
import { useSelectedDate } from '@/hooks/useSelectedDate';
import type { WorkerStanding, WorkerSummary } from '@/types/domain';
import { formatLongDate } from '@/utils/date';
import { SHIFT_SHORT, WORKER_STANDING } from '@/utils/labels';
import { DateSelect } from './DateSelect';
import { Avatar } from './Avatar';

type Filter = 'ALL' | WorkerStanding | 'OFF_TODAY';

const Num = ({ v, tone }: { v: number; tone?: string }) => <span className={`tabular-nums ${v === 0 ? 'text-ink-muted' : (tone ?? '')}`}>{v}</span>;

const COLUMNS: Column<WorkerSummary>[] = [
  {
    key: 'name',
    header: 'Worker',
    cell: ({ worker }) => (
      <div className="flex items-center gap-3">
        <Avatar name={worker.name} />
        <div>
          <p className="whitespace-nowrap font-medium">{worker.name}</p>
          <p className="text-xs text-ink-muted">{worker.role}</p>
        </div>
      </div>
    ),
  },
  { key: 'id', header: 'Employee ID', cell: ({ worker }) => <span className="font-mono text-xs">{worker.employeeId}</span> },
  { key: 'shift', header: 'Shift', cell: ({ worker }) => SHIFT_SHORT[worker.shift] },
  { key: 'total', header: 'Assigned', align: 'right', cell: ({ stats }) => <Num v={stats.total} /> },
  { key: 'approved', header: 'Approved', align: 'right', cell: ({ stats }) => <Num v={stats.approved} tone="text-success" /> },
  { key: 'pending', header: 'Pending', align: 'right', cell: ({ stats }) => <Num v={stats.pending} tone="text-warning" /> },
  { key: 'rejected', header: 'Rejected', align: 'right', cell: ({ stats }) => <Num v={stats.rejected} tone="font-medium text-danger" /> },
  {
    key: 'progress',
    header: 'Progress',
    className: 'w-44',
    cell: ({ stats }) => (stats.total === 0 ? <span className="text-xs text-ink-muted">Off today</span> : <ProgressBar tone="primary" value={stats.progress} showLabel />),
  },
  { key: 'standing', header: 'Status', cell: (r) => (r.stats.total === 0 ? null : <StandingBadge standing={r.standing} />) },
  { key: 'go', header: <span className="sr-only">Open</span>, className: 'w-8', cell: () => <ChevronRight className="h-4 w-4 text-ink-muted" /> },
];

function MobileCard({ r }: { r: WorkerSummary }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar name={r.worker.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate font-medium">{r.worker.name}</p>
          {r.stats.total > 0 && <StandingBadge standing={r.standing} />}
        </div>
        <p className="text-xs text-ink-muted">
          {r.worker.employeeId} Â· {SHIFT_SHORT[r.worker.shift]}
        </p>
        {r.stats.total > 0 ? (
          <>
            <div className="mt-2">
              <ProgressBar tone="primary" value={r.stats.progress} showLabel />
            </div>
            <p className="mt-1 text-xs text-ink-soft">
              {r.stats.approved} approved Â· {r.stats.pending} pending Â· {r.stats.rejected} rejected
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs text-ink-muted">Off today</p>
        )}
      </div>
    </div>
  );
}

export function WorkersScreen({ outletId }: { outletId: string }) {
  const router = useRouter();
  const { date, withDate } = useSelectedDate();
  const outlet = useOutlet(outletId, date);
  const workers = useOutletWorkers(outletId, date);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (workers.data ?? [])
      .filter((r) => !q || r.worker.name.toLowerCase().includes(q) || r.worker.employeeId.toLowerCase().includes(q))
      .filter((r) => {
        if (filter === 'ALL') return true;
        if (filter === 'OFF_TODAY') return r.stats.total === 0;
        return r.stats.total > 0 && r.standing === filter;
      });
  }, [workers.data, query, filter]);

  const error = outlet.error ?? workers.error;
  if (error) return <ErrorState error={error} onRetry={() => (outlet.reload(), workers.reload())} />;
  if (outlet.loading || !outlet.data) return <PageSkeleton />;
  const o = outlet.data.outlet;

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Overview', href: withDate('/') },
          { label: `${o.name} â€“ ${o.area}`, href: withDate(`/outlets/${o.id}`) },
          { label: 'Workers' },
        ]}
        title="Workers"
        subtitle={`${o.name} â€“ ${o.area} Â· ${outlet.data.workerCount} workers Â· ${formatLongDate(date)}`}
        actions={<DateSelect />}
      />

      <Panel
        title="Team progress"
        description={workers.data && `${rows.length} of ${workers.data.length} shown`}
        actions={
          <>
            <SearchInput value={query} onChange={setQuery} placeholder="Name or employee ID" label="Search workers" />
            <Select
              label="Status"
              value={filter}
              onChange={setFilter}
              className="w-full sm:w-44"
              options={[
                { value: 'ALL', label: 'All workers' },
                ...(['ON_TRACK', 'BEHIND', 'HAS_REJECTIONS'] as const).map((s) => ({ value: s, label: WORKER_STANDING[s].label })),
                { value: 'OFF_TODAY', label: 'Off today' },
              ]}
            />
          </>
        }
      >
        {workers.loading || !workers.data ? (
          <TableSkeleton />
        ) : (
          <DataTable
            caption="Workers"
            rows={rows}
            columns={COLUMNS}
            rowKey={(r) => r.worker.id}
            onRowClick={(r) => router.push(withDate(`/outlets/${o.id}/workers/${r.worker.id}`))}
            mobileCard={(r) => <MobileCard r={r} />}
            empty={
              <EmptyState
                title="No workers match"
                message="Try another name or status."
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setQuery('');
                      setFilter('ALL');
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            }
          />
        )}
      </Panel>
    </>
  );
}
