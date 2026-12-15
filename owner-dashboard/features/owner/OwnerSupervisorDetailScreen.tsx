'use client';

import { CheckCircle2, Hourglass, Lock, Mail, Phone, Timer, TimerReset, XCircle } from 'lucide-react';
import Link from 'next/link';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/States';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { ChartPanel } from '@/components/ui/charts/ChartPanel';
import { GroupedBarChart } from '@/components/ui/charts/Charts';
import { OUTCOME_COLOR, shortDate } from '@/components/ui/charts/chartTheme';
import { REVIEW_OVERDUE_THRESHOLD_MINUTES } from '@/config/reviewPolicy';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { Avatar } from '@/features/workers/Avatar';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import type { DecisionView, PendingView } from '@/services/internal/orgViews';
import { rangeLabel } from '@/services/reportRange';
import { getSupervisorDetail, type SupervisorDetail, type SupervisorOutletPerformance } from '@/services/supervisorService';
import { formatMinutes } from '@/utils/compliance';
import { formatDateTime, relativeTime } from '@/utils/date';
import { AccountStatusBadge, formatDay, KpiGrid, LastActive, MockDataNote, QueryView } from '@/features/org/OrgBits';
import { ActivityList, SubmissionDrawer, SubmissionStateBadge } from '@/features/org/OrgTables';
import { useState, type ReactNode } from 'react';
import { useOrgLinks } from '@/features/org/useOrgLinks';
import { getMyPerformance } from '@/services/reviewQueueService';

/**
 * Supervisor page, shared by three roles. No approve/reject anywhere here by design.
 *  - owner: read-only, organisation-wide.
 *  - admin: the Admin's outlets only, with manage actions (the services re-check every action).
 *  - self: the Supervisor's own performance (scoped to the outlets they are assigned to).
 */
export function OwnerSupervisorDetailScreen({
  supervisorId,
  mode = 'owner',
  manage,
}: {
  supervisorId: string;
  mode?: 'owner' | 'admin' | 'self';
  manage?: (d: SupervisorDetail) => ReactNode;
}) {
  const { range, withRange } = useReportRange();
  const q = useOrgQuery((actor) => (mode === 'self' ? getMyPerformance(actor, range) : getSupervisorDetail(actor, supervisorId, range)), [mode, supervisorId, range.from, range.to]);
  const crumbs =
    mode === 'owner'
      ? [{ label: 'Supervisor Management', href: withRange('/owner/supervisors') }]
      : mode === 'admin'
        ? [{ label: 'User Management', href: withRange('/admin/users?tab=supervisors') }]
        : [{ label: 'Dashboard', href: '/supervisor' }];
  const name = q.data?.supervisor.name ?? 'Supervisor';
  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {q.data && <Avatar name={name} size="lg" />}
            <span>
              {name}
              {q.data && (
                <span className="ml-3 align-middle">
                  <AccountStatusBadge status={q.data.supervisor.status} />
                </span>
              )}
            </span>
          </span>
        }
        subtitle={`Supervisor · ${mode === 'owner' ? 'read-only · ' : mode === 'self' ? 'your performance · ' : ''}${rangeLabel(range)}`}
        crumbs={[...crumbs, { label: mode === 'self' ? 'My performance' : name }]}
        actions={<DateRangeFilter />}
      />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            {manage?.(d)}
            <Body d={d} withRange={withRange} mode={mode} />
          </div>
        )}
      </QueryView>
    </div>
  );
}

function Body({ d, withRange, mode }: { d: SupervisorDetail; withRange(href: string): string; mode: 'owner' | 'admin' | 'self' }) {
  const links = useOrgLinks();
  const s = d.supervisor;
  const [open, setOpen] = useState<DecisionView | PendingView | null>(null);
  const current = d.links.filter((l) => l.until === null);
  const past = d.links.filter((l) => l.until !== null);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Profile">
          <dl className="space-y-3 px-4 py-4 text-sm">
            <div className="flex gap-2">
              <Mail className="mt-0.5 h-4 w-4 text-ink-muted" />
              <div>
                <dt className="text-xs text-ink-muted">Email</dt>
                <dd>{s.email}</dd>
              </div>
            </div>
            <div className="flex gap-2">
              <Phone className="mt-0.5 h-4 w-4 text-ink-muted" />
              <div>
                <dt className="text-xs text-ink-muted">Contact number</dt>
                <dd>{s.phone || '—'}</dd>
              </div>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Assigned outlets</dt>
              <dd className="mt-1 space-y-1">
                {current.length === 0 && <span className="text-ink-muted">None right now</span>}
                {current.map((l) => (
                  <p key={l.outlet.id}>
                    {mode === 'self' ? (
                      <span className="font-medium">
                        {l.outlet.name} – {l.outlet.area}
                      </span>
                    ) : (
                      <Link href={withRange(links.outlet(l.outlet.id))} className="font-medium hover:text-primary">
                        {l.outlet.name} – {l.outlet.area}
                      </Link>
                    )}{' '}
                    <span className="text-xs text-ink-muted">since {formatDay(l.since)}</span>
                  </p>
                ))}
              </dd>
            </div>
            {past.length > 0 && (
              <div>
                <dt className="text-xs text-ink-muted">Previously</dt>
                <dd className="mt-1 space-y-1 text-ink-soft">
                  {past.map((l) => (
                    <p key={`${l.outlet.id}-${l.since}`}>
                      {l.outlet.name} – {l.outlet.area}{' '}
                      <span className="text-xs text-ink-muted">
                        {formatDay(l.since)} → {formatDay(l.until!)}
                      </span>
                    </p>
                  ))}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-ink-muted">Managed by</dt>
              <dd>{s.admins.length ? s.admins.map((a) => a.name).join(', ') : '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Last active</dt>
              <dd>
                <LastActive at={s.lastActiveAt} />
              </dd>
            </div>
            {d.supervisor.deactivatedAt && (
              <div>
                <dt className="text-xs text-ink-muted">Deactivated</dt>
                <dd>{formatDay(d.supervisor.deactivatedAt)}</dd>
              </div>
            )}
          </dl>
        </Panel>
        <div className="space-y-4 lg:col-span-2">
          <KpiGrid cols={3}>
            <SummaryCard label="Submissions reviewed" value={s.review.reviewed} icon={<CheckCircle2 />} tone="primary" hint="Approved + rejected, in the period" />
            <SummaryCard label="Approved" value={s.review.approved} icon={<CheckCircle2 />} tone="success" />
            <SummaryCard label="Rejected" value={s.review.rejected} icon={<XCircle />} tone="danger" hint={s.review.reviewed ? `${Math.round((s.review.rejected / s.review.reviewed) * 100)}% rejection rate` : undefined} />
            <SummaryCard label="Pending reviews" value={s.pending.assigned} icon={<Hourglass />} tone="info" hint="Assigned to them now" />
            <SummaryCard label="Overdue pending" value={s.pending.overdue} icon={<TimerReset />} tone={s.pending.overdue ? 'danger' : 'neutral'} hint={`Waiting over ${REVIEW_OVERDUE_THRESHOLD_MINUTES / 60} h`} />
            <SummaryCard label="Avg review time" value={formatMinutes(s.review.avgReviewMinutes)} icon={<Timer />} hint={`Upload → decision: ${formatMinutes(s.review.avgTurnaroundMinutes)}`} />
          </KpiGrid>
          <p className="flex items-start gap-2 text-xs text-ink-muted">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {mode === 'owner' ? 'Read-only. ' : ''}Review time starts when an item reaches this Supervisor (including after reassignment).{mode === 'owner' ? ' The Admin who owns the outlet manages this account.' : ''}
          </p>
        </div>
      </div>

      <ChartPanel
        title="Review activity"
        description="Decisions per day"
        table={{ columns: ['Date', 'Approved', 'Rejected'], rows: d.trend.map((p) => [shortDate(p.date), p.approved, p.rejected]) }}
      >
        <GroupedBarChart
          data={d.trend as never}
          series={[
            { key: 'approved', label: 'Approved', color: OUTCOME_COLOR.APPROVED_ON_TIME },
            { key: 'rejected', label: 'Rejected', color: OUTCOME_COLOR.REJECTED },
          ]}
        />
      </ChartPanel>

      <OutletPerformance rows={d.byOutlet} withRange={withRange} />

      <Panel title="Pending queue" description={`${d.queue.length} item${d.queue.length === 1 ? '' : 's'} with this Supervisor now, oldest first`}>
        {d.queue.length === 0 ? (
          <EmptyState title="Nothing waiting" message="No submissions are assigned to this Supervisor right now." />
        ) : (
          <ul className="divide-y divide-line-soft">
            {d.queue.map((p) => (
              <li key={p.id}>
                <button onClick={() => setOpen(p)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-canvas">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.taskTitle}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {p.worker.name} · {p.outlet.name} – {p.outlet.area}
                    </span>
                  </span>
                  <span className={`text-xs ${p.overdue ? 'font-medium text-danger' : 'text-ink-muted'}`}>waiting {relativeTime(p.assignedAt).replace(' ago', '')}</span>
                  {p.overdue && <Badge tone="danger">Overdue</Badge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <RecentDecisions rows={d.recent} onOpen={setOpen} />

      <Panel title="Account activity" description="Status and outlet changes">
        <ActivityList items={d.activity} empty="No account changes recorded" />
      </Panel>

      <MockDataNote />
      {open && <SubmissionDrawer sub={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function OutletPerformance({ rows, withRange }: { rows: SupervisorOutletPerformance[]; withRange(href: string): string }) {
  const links = useOrgLinks();
  const columns: Column<SupervisorOutletPerformance>[] = [
    {
      key: 'outlet',
      header: 'Outlet',
      cell: (r) => (
        <span>
          {links.role === 'SUPERVISOR' ? (
            <span className="font-medium">
              {r.outlet.name} – {r.outlet.area}
            </span>
          ) : (
            <Link href={withRange(links.outlet(r.outlet.id))} className="font-medium hover:text-primary">
              {r.outlet.name} – {r.outlet.area}
            </Link>
          )}
          {!r.current && <span className="ml-2 text-xs text-ink-muted">(no longer assigned)</span>}
        </span>
      ),
    },
    { key: 'admin', header: 'Admin', cell: (r) => r.admin?.name ?? <span className="text-warning">Unassigned</span> },
    { key: 'rev', header: 'Reviewed', align: 'right', cell: (r) => <span className="tabular-nums">{r.review.reviewed}</span> },
    { key: 'app', header: 'Approved', align: 'right', cell: (r) => <span className="tabular-nums">{r.review.approved}</span> },
    { key: 'rej', header: 'Rejected', align: 'right', cell: (r) => <span className="tabular-nums">{r.review.rejected}</span> },
    { key: 'pend', header: 'Pending', align: 'right', cell: (r) => <span className="tabular-nums">{r.pending.assigned}</span> },
    { key: 'avg', header: 'Avg review time', align: 'right', cell: (r) => <span className="tabular-nums">{formatMinutes(r.review.avgReviewMinutes)}</span> },
  ];
  return (
    <Panel title="Outlet-wise review performance">
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.outlet.id}
        caption="Outlet-wise review performance"
        empty={<EmptyState title="No reviews in this period" />}
        mobileCard={(r) => (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium">
              {r.outlet.name} – {r.outlet.area}
            </span>
            <span className="text-ink-soft">
              {r.review.reviewed} reviewed · {r.pending.assigned} pending
            </span>
          </div>
        )}
      />
    </Panel>
  );
}

function RecentDecisions({ rows, onOpen }: { rows: DecisionView[]; onOpen(r: DecisionView): void }) {
  const columns: Column<DecisionView>[] = [
    { key: 'worker', header: 'Worker', cell: (r) => r.worker.name },
    { key: 'outlet', header: 'Outlet', cell: (r) => `${r.outlet.name} – ${r.outlet.area}` },
    {
      key: 'task',
      header: 'SOP / Task',
      cell: (r) => (
        <span className="block max-w-56">
          <span className="block truncate">{r.taskTitle}</span>
          <span className="block truncate text-xs text-ink-muted">{r.sopName}</span>
        </span>
      ),
    },
    { key: 'sub', header: 'Submitted', cell: (r) => <span className="whitespace-nowrap">{formatDateTime(r.capturedAt)}</span> },
    { key: 'dec', header: 'Reviewed', cell: (r) => <span className="whitespace-nowrap">{r.decidedAt ? formatDateTime(r.decidedAt) : '—'}</span> },
    { key: 'took', header: 'Took', align: 'right', cell: (r) => <span className="whitespace-nowrap tabular-nums">{formatMinutes(r.reviewMinutes)}</span> },
    { key: 'state', header: 'Decision', cell: (r) => <SubmissionStateBadge state={r.state} /> },
    { key: 'reason', header: 'Rejection reason', cell: (r) => <span className="block max-w-56 truncate text-ink-soft">{r.reason ?? '—'}</span> },
  ];
  return (
    <Panel title="Recent review history" description={`Latest ${rows.length} decisions in the period`}>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        onRowClick={onOpen}
        caption="Recent review history"
        empty={<EmptyState title="No reviews in this period" />}
        mobileCard={(r) => (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{r.taskTitle}</p>
              <p className="text-xs text-ink-muted">
                {r.worker.name} · {r.decidedAt ? formatDateTime(r.decidedAt) : ''}
              </p>
            </div>
            <SubmissionStateBadge state={r.state} />
          </div>
        )}
      />
    </Panel>
  );
}
