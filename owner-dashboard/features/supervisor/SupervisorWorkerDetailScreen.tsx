'use client';

import { CheckCircle2, ClipboardList, Clock, Mail, Percent, Phone, Store, XCircle } from 'lucide-react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { ChartPanel } from '@/components/ui/charts/ChartPanel';
import { TrendLineChart } from '@/components/ui/charts/Charts';
import { SERIES, pct, shortDate } from '@/components/ui/charts/chartTheme';
import { AccountStatusBadge, KpiGrid, LastActive, MockDataNote, QueryView } from '@/features/org/OrgBits';
import { ActivityList, SubmissionTable } from '@/features/org/OrgTables';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { Avatar } from '@/features/workers/Avatar';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { getWorkerDetail } from '@/services/userService';
import { rangeLabel } from '@/services/reportRange';
import type { Shift } from '@/types/model';
import type { WorkerDetail } from '@/services/userService';
import { SHIFT_SHORT } from '@/utils/labels';

export function SupervisorWorkerDetailScreen({ workerId }: { workerId: string }) {
  const { range, withRange } = useReportRange();
  const q = useOrgQuery((actor) => getWorkerDetail(actor, workerId, range), [workerId, range.from, range.to]);
  const name = q.data?.worker.name ?? 'Worker';

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {q.data && <Avatar name={name} size="lg" />}
            <span>
              {name}
              {q.data && <span className="ml-3 align-middle"><AccountStatusBadge status={q.data.worker.status} /></span>}
            </span>
          </span>
        }
        subtitle={q.data ? `${q.data.worker.employeeId} · ${q.data.worker.outlet.name} – ${q.data.worker.outlet.area} · ${rangeLabel(range)}` : rangeLabel(range)}
        crumbs={[{ label: 'Workers', href: withRange('/supervisor/workers') }, { label: name }]}
        actions={<DateRangeFilter />}
      />
      <QueryView state={q}>{(data) => <WorkerDetailBody data={data} />}</QueryView>
    </div>
  );
}

function WorkerDetailBody({ data }: { data: WorkerDetail }) {
  const worker = data.worker;
  const stats = data.stats;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Worker details">
          <dl className="space-y-3 px-4 py-4 text-sm">
            <DetailRow icon={<Mail className="h-4 w-4" />} label="Email" value={worker.email} />
            <DetailRow icon={<Phone className="h-4 w-4" />} label="Contact number" value={worker.phone || '—'} />
            <DetailRow icon={<Store className="h-4 w-4" />} label="Outlet" value={`${worker.outlet.name} – ${worker.outlet.area}`} />
            <DetailRow label="Job title · shift" value={`${worker.jobTitle} · ${SHIFT_SHORT[worker.shift as Shift] ?? worker.shift}`} />
            <DetailRow label="Joined" value={new Date(worker.joinedAt).toLocaleDateString()} />
            <DetailRow label="Last active" value={<LastActive at={worker.lastActiveAt} />} />
            {worker.deactivatedAt && <DetailRow label="Deactivated" value={new Date(worker.deactivatedAt).toLocaleDateString()} />}
          </dl>
        </Panel>
        <div className="lg:col-span-2">
          <KpiGrid cols={3}>
            <SummaryCard label="Compliance" value={pct(stats.compliance)} icon={<Percent />} tone={stats.compliance === null ? 'neutral' : stats.compliance >= 85 ? 'success' : stats.compliance >= 65 ? 'warning' : 'danger'} hint="Approved on time ÷ due" />
            <SummaryCard label="Tasks due" value={stats.due} icon={<ClipboardList />} hint={`${stats.scheduled} scheduled`} />
            <SummaryCard label="Approved" value={stats.approvedOnTime + stats.approvedLate} icon={<CheckCircle2 />} tone="success" hint={`${stats.approvedLate} late`} />
            <SummaryCard label="Awaiting review" value={stats.awaitingReview} icon={<Clock />} tone="info" />
            <SummaryCard label="Rejected" value={stats.rejected} icon={<XCircle />} tone="danger" />
            <SummaryCard label="Overdue" value={stats.overdue} icon={<Clock />} tone="warning" />
          </KpiGrid>
        </div>
      </div>

      <ChartPanel title="Daily task compliance" table={{ columns: ['Date', 'Compliance', 'Due'], rows: data.trend.map((point) => [shortDate(point.date), pct(point.compliance), point.due]) }}>
        <TrendLineChart data={data.trend as never} series={[{ key: 'compliance', label: 'Compliance', color: SERIES[0] }]} unit="%" yMax={100} thresholds={[{ y: 85, label: '85%' }, { y: 65, label: '65%' }]} />
      </ChartPanel>

      <Panel title="Submissions" description={data.submissionTotal > data.submissions.length ? `Latest ${data.submissions.length} of ${data.submissionTotal} in the period` : 'In the period, latest first'}>
        <SubmissionTable rows={data.submissions} caption="Worker submissions and review outcomes" />
      </Panel>

      <Panel title="Account activity">
        <ActivityList items={data.activity} empty="No account changes recorded" />
      </Panel>
      <MockDataNote>Worker performance and review data are generated management-side mock records, separate from the Worker App store.</MockDataNote>
    </div>
  );
}

function DetailRow({ icon, label, value }: { icon?: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      {icon ? <span className="mt-0.5 text-ink-muted">{icon}</span> : <span className="w-4" />}
      <div>
        <dt className="text-xs text-ink-muted">{label}</dt>
        <dd>{value}</dd>
      </div>
    </div>
  );
}
