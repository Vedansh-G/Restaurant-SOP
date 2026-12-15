'use client';

import { CheckCircle2, ClipboardList, Clock, Hourglass, Inbox, MapPin, Percent, XCircle } from 'lucide-react';
import Link from 'next/link';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/States';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { Tabs } from '@/components/ui/Tabs';
import { ChartPanel } from '@/components/ui/charts/ChartPanel';
import { GroupedBarChart, TrendLineChart } from '@/components/ui/charts/Charts';
import { SERIES, pct, shortDate } from '@/components/ui/charts/chartTheme';
import { RequireOutletAccess } from '@/features/auth/RequireOutletAccess';
import { CompliancePct, KpiGrid, MockDataNote, QueryView, RiskBadge } from '@/features/org/OrgBits';
import { OwnershipTimeline, SubmissionTable, SupervisorTable, WorkerTable } from '@/features/org/OrgTables';
import { useOrgLinks } from '@/features/org/useOrgLinks';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { useTabParam } from '@/hooks/useTabParam';
import { getOutletDetail, type OutletDetail } from '@/services/orgOutletService';
import { rangeLabel } from '@/services/reportRange';
import { CHECKLIST_LABEL } from '@/utils/labels';

const TABS = ['overview', 'supervisors', 'workers', 'sops', 'submissions', 'ownership'] as const;
type Tab = (typeof TABS)[number];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function OwnerOutletDetailScreen({ outletId }: { outletId: string }) {
  return (
    <RequireOutletAccess outletId={outletId}>
      <Detail outletId={outletId} />
    </RequireOutletAccess>
  );
}

function Detail({ outletId }: { outletId: string }) {
  const { range, withRange } = useReportRange();
  const links = useOrgLinks();
  const q = useOrgQuery((actor) => getOutletDetail(actor, outletId, range), [outletId, range.from, range.to]);
  const [tab, setTab] = useTabParam(TABS, 'overview');
  const name = q.data ? `${q.data.outlet.name} – ${q.data.outlet.area}` : 'Outlet';

  return (
    <div className="space-y-6">
      <PageHeader
        title={name}
        subtitle={q.data ? `${q.data.outlet.city} · ${rangeLabel(range)}` : rangeLabel(range)}
        crumbs={[{ label: 'Outlets', href: withRange(links.outlets) }, { label: name }]}
        actions={<DateRangeFilter />}
      />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            <Tabs<Tab>
              label="Outlet sections"
              active={tab}
              onChange={setTab}
              tabs={[
                { key: 'overview', label: 'Performance' },
                { key: 'supervisors', label: 'Supervisors', count: d.supervisors.length },
                { key: 'workers', label: 'Workers', count: d.workers.length },
                { key: 'sops', label: 'SOPs', count: d.sops.length },
                { key: 'submissions', label: 'Submissions', count: d.submissionTotal },
                { key: 'ownership', label: 'Admin history' },
              ]}
            />
            {tab === 'overview' && <PerformanceTab d={d} withRange={withRange} adminHref={links.admin} />}
            {tab === 'supervisors' && (
              <Panel title="Supervisors at this outlet" description="Review numbers count only this outlet’s submissions. Pending items count once, against the Supervisor they are with.">
                <SupervisorTable rows={d.supervisors} showOutlets={false} hrefFor={(id) => withRange(links.supervisor(id) ?? links.outlets)} caption="Supervisors at this outlet" />
                {d.pending.pool > 0 && (
                  <p className="border-t border-line px-4 py-2.5 text-sm text-warning">
                    {d.pending.pool} submission{d.pending.pool > 1 ? 's are' : ' is'} in the unassigned pool (no active Supervisor when uploaded). The outlet’s Admin can reassign them.
                  </p>
                )}
              </Panel>
            )}
            {tab === 'workers' && (
              <Panel title="Workers" description="Task numbers cover the selected period.">
                <WorkerTable rows={d.workers} hrefFor={(id) => { const h = links.worker(id); return h ? withRange(h) : null; }} />
              </Panel>
            )}
            {tab === 'sops' && <SopsTab d={d} />}
            {tab === 'submissions' && (
              <Panel
                title="Submissions"
                description={d.submissionTotal > d.submissions.length ? `Latest ${d.submissions.length} of ${d.submissionTotal} in the period` : 'All submissions in the period, latest first'}
              >
                <SubmissionTable rows={d.submissions} caption="Submissions" />
              </Panel>
            )}
            {tab === 'ownership' && (
              <Panel title="Admin ownership history" description="One Admin at a time. Checklists, submissions and reviews stay with the outlet when it moves.">
                <OwnershipTimeline periods={d.ownership} perspective="outlet" adminHref={links.role === 'OWNER' ? (id) => links.admin(id)! : undefined} />
              </Panel>
            )}
            <MockDataNote />
          </div>
        )}
      </QueryView>
    </div>
  );
}

function PerformanceTab({ d, withRange, adminHref }: { d: OutletDetail; withRange(href: string): string; adminHref(id: string): string | null }) {
  const links = useOrgLinks();
  const s = d.stats;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Outlet">
          <dl className="space-y-3 px-4 py-4 text-sm">
            <div>
              <dt className="text-xs text-ink-muted">Admin</dt>
              <dd className="mt-0.5 font-medium">
                {d.admin ? (
                  adminHref(d.admin.id) ? (
                    <Link href={withRange(adminHref(d.admin.id)!)} className="hover:text-primary">
                      {d.admin.name}
                    </Link>
                  ) : (
                    d.admin.name
                  )
                ) : (
                  <span className="text-warning">Unassigned — assign one from Admins</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Address</dt>
              <dd className="mt-0.5 flex gap-1.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
                {d.outlet.address}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Photo geofence</dt>
              <dd className="mt-0.5">{d.outlet.geofenceRadiusM} m radius</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Compliance band</dt>
              <dd className="mt-1">
                <RiskBadge level={d.band} />
              </dd>
            </div>
          </dl>
        </Panel>
        <div className="lg:col-span-2">
          <KpiGrid cols={4}>
            <SummaryCard label="Compliance" value={pct(s.compliance)} icon={<Percent />} tone={s.compliance === null ? 'neutral' : s.compliance >= 85 ? 'success' : s.compliance >= 65 ? 'warning' : 'danger'} hint="Approved on time ÷ due" />
            <SummaryCard label="Tasks due" value={s.due} icon={<ClipboardList />} hint={`${s.scheduled} scheduled`} />
            <SummaryCard label="Approved" value={s.approvedOnTime + s.approvedLate} icon={<CheckCircle2 />} tone="success" hint={`${s.approvedLate} late`} />
            <SummaryCard label="Awaiting review" value={s.awaitingReview} icon={<Hourglass />} tone="info" />
            <SummaryCard label="Rejected" value={s.rejected} icon={<XCircle />} tone="danger" />
            <SummaryCard label="Overdue" value={s.overdue} icon={<Clock />} tone="warning" />
            <SummaryCard label="Pending reviews" value={d.pending.assigned} icon={<Hourglass />} tone="info" hint={`${d.pending.overdue} overdue · now`} />
            <SummaryCard label="Unassigned pool" value={d.pending.pool} icon={<Inbox />} tone={d.pending.pool ? 'warning' : 'neutral'} hint={links.role === 'ADMIN' ? 'Reassign from Reviews' : 'Waiting for the Admin to reassign'} />
          </KpiGrid>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartPanel
          title="Daily compliance"
          description={d.trendRange.from === d.range.from ? undefined : 'Last 7 days, so a short period still shows a trend'}
          table={{ columns: ['Date', 'Compliance', 'Due'], rows: d.trend.map((p) => [shortDate(p.date), pct(p.compliance), p.due]) }}
        >
          <TrendLineChart data={d.trend as never} series={[{ key: 'compliance', label: 'Compliance', color: SERIES[0] }]} unit="%" yMax={100} thresholds={[{ y: 85, label: '85%' }, { y: 65, label: '65%' }]} />
        </ChartPanel>
        <ChartPanel
          title="Start of Day vs End of Day"
          table={{ columns: ['Date', 'Start of Day', 'End of Day'], rows: d.trend.map((p) => [shortDate(p.date), pct(p.sod), pct(p.eod)]) }}
          footer={
            <span>
              Period: Start of Day <CompliancePct value={d.byType.START_OF_DAY.compliance} /> · End of Day <CompliancePct value={d.byType.END_OF_DAY.compliance} />
            </span>
          }
        >
          <GroupedBarChart
            data={d.trend as never}
            unit="%"
            yMax={100}
            series={[
              { key: 'sod', label: 'Start of Day', color: SERIES[0] },
              { key: 'eod', label: 'End of Day', color: SERIES[1] },
            ]}
          />
        </ChartPanel>
      </div>
    </div>
  );
}

function SopsTab({ d }: { d: OutletDetail }) {
  if (d.sops.length === 0) return <Panel title="Active SOPs"><EmptyState title="No active SOP assignments" message="The outlet’s Admin assigns SOPs." /></Panel>;
  return (
    <Panel title="Active SOPs" description="Assigned by the outlet’s Admin. Each day’s checklist keeps the version it was created with.">
      <ul className="divide-y divide-line-soft">
        {d.sops.map((s) => (
          <li key={s.assignmentId} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {s.name} <span className="font-normal text-ink-muted">v{s.version}</span>
                {s.newerVersion && (
                  <span className="ml-2">
                    <Badge tone="info" dot={false}>
                      v{s.newerVersion} published, not assigned here
                    </Badge>
                  </span>
                )}
              </p>
              <p className="text-xs text-ink-muted">
                {s.category} · {CHECKLIST_LABEL[s.checklistType]} · {s.taskCount} tasks · assigned by {s.assignedBy.name}
              </p>
            </div>
            <p className="text-xs text-ink-soft">{s.frequency === 'DAILY' && s.applicableDays.length === 7 ? 'Every day' : s.applicableDays.map((n) => WEEKDAYS[n]).join(', ')}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
