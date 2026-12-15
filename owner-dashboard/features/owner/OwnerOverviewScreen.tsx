'use client';

import { AlertTriangle, CheckCircle2, ClipboardList, Clock, Hourglass, Inbox, Percent, ShieldCheck, Store, UserCog, Users, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/States';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { ChartPanel } from '@/components/ui/charts/ChartPanel';
import { DonutChart, GroupedBarChart, RankedBarChart, TrendLineChart } from '@/components/ui/charts/Charts';
import { OUTCOME_COLOR, RISK_COLOR, SERIES, pct, shortDate } from '@/components/ui/charts/chartTheme';
import { REVIEW_OVERDUE_THRESHOLD_MINUTES } from '@/config/reviewPolicy';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import type { AdminPerformance, OutletSummary, SupervisorPerformance } from '@/services/internal/orgViews';
import { rangeLabel } from '@/services/reportRange';
import { getOverview, type OverviewData } from '@/services/reportService';
import type { ComplianceLevel } from '@/types/domain';
import { formatMinutes, type ComplianceStats } from '@/utils/compliance';
import { CompliancePct, KpiGrid, MockDataNote, OutletChips, PersonCell, QueryView, RiskBadge } from '@/features/org/OrgBits';
import { useOrgLinks } from '@/features/org/useOrgLinks';

const THRESHOLDS = [
  { y: 85, label: 'On track 85%' },
  { y: 65, label: '65%' },
];

export function OwnerOverviewScreen() {
  const { range, withRange } = useReportRange();
  const q = useOrgQuery((actor) => getOverview(actor, range), [range.from, range.to]);

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" subtitle={`Whole organisation · ${rangeLabel(range)}`} actions={<DateRangeFilter />} />
      <QueryView state={q}>{(d) => <OverviewBody d={d} withRange={withRange} />}</QueryView>
    </div>
  );
}

/** Shared by the Owner overview and the Admin dashboard; links and Owner-only parts follow the signed-in role. */
export function OverviewBody({ d, withRange }: { d: OverviewData; withRange(href: string): string }) {
  const router = useRouter();
  const links = useOrgLinks();
  const isOwner = links.role === 'OWNER';
  const s = d.stats;
  const outletHref = (id: string) => withRange(links.outlet(id));

  return (
    <div className="space-y-6">
      {d.counts.unassignedOutlets > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm sm:flex-row sm:items-center">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
          <p className="flex-1">
            <span className="font-medium">
              {d.counts.unassignedOutlets} outlet{d.counts.unassignedOutlets > 1 ? 's have' : ' has'} no Admin:
            </span>{' '}
            {d.outlets
              .filter((o) => !o.admin)
              .map((o) => `${o.name} – ${o.area}`)
              .join(', ')}
            . Nobody can manage SOPs or staff there until you assign one.
          </p>
          <Link href="/owner/admins" className="font-medium text-primary hover:underline">
            Assign an Admin
          </Link>
        </div>
      )}

      <KpiGrid cols={5}>
        <SummaryCard label="Outlets" value={d.counts.outlets} icon={<Store />} tone="primary" hint={d.counts.unassignedOutlets ? `${d.counts.unassignedOutlets} without an Admin` : 'All have an Admin'} />
        {isOwner ? (
          <SummaryCard label="Admins" value={d.counts.admins} icon={<ShieldCheck />} tone="primary" hint="Active" />
        ) : (
          <SummaryCard label="Unassigned pool" value={d.pending.pool} icon={<Inbox />} tone={d.pending.pool ? 'warning' : 'neutral'} hint="Pending reviews with no Supervisor" />
        )}
        <SummaryCard label="Supervisors" value={d.counts.supervisors} icon={<UserCog />} tone="primary" hint="Active, assigned to outlets" />
        <SummaryCard label="Workers" value={d.counts.workers} icon={<Users />} tone="primary" hint="Active" />
        <SummaryCard label="Overall compliance" value={pct(s.compliance)} icon={<Percent />} tone={toneFor(d.band)} hint="Approved on time ÷ due" />
        <SummaryCard label="Tasks due" value={s.due} icon={<ClipboardList />} hint={`${s.scheduled - s.due} more not yet due`} />
        <SummaryCard label="Approved" value={s.approvedOnTime + s.approvedLate} icon={<CheckCircle2 />} tone="success" hint={`${s.approvedOnTime} on time · ${s.approvedLate} late`} />
        <SummaryCard label="Awaiting review" value={s.awaitingReview} icon={<Hourglass />} tone="info" hint={s.awaitingSync ? `${s.awaitingSync} photos not yet synced` : 'Submitted, not yet decided'} />
        <SummaryCard label="Rejected" value={s.rejected} icon={<XCircle />} tone="danger" hint="Latest attempt rejected" />
        <SummaryCard label="Overdue" value={s.overdue} icon={<Clock />} tone="warning" hint="Past deadline, nothing valid in time" />
      </KpiGrid>

      <PendingStrip d={d} />

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <ChartPanel
            title={isOwner ? 'Organisation compliance trend' : 'Compliance trend'}
            description={d.trendRange.from === d.range.from ? (d.counts.outlets === 1 ? 'Daily compliance' : 'Daily compliance across these outlets') : 'Last 7 days, so a short period still shows a trend'}
            table={{ columns: ['Date', 'Compliance', 'Tasks due'], rows: d.trend.map((p) => [shortDate(p.date), pct(p.compliance), p.due]) }}
          >
            <TrendLineChart data={d.trend as never} series={[{ key: 'compliance', label: 'Compliance', color: SERIES[0] }]} unit="%" yMax={100} thresholds={THRESHOLDS} />
          </ChartPanel>
        </div>
        <div className="xl:col-span-2">
          <StatusDonut stats={s} />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <ChartPanel
            title="Start of Day vs End of Day"
            description="Daily compliance by checklist type"
            table={{ columns: ['Date', 'Start of Day', 'End of Day'], rows: d.trend.map((p) => [shortDate(p.date), pct(p.sod), pct(p.eod)]) }}
            footer={`Period total: Start of Day ${pct(d.byType.START_OF_DAY.compliance)} · End of Day ${pct(d.byType.END_OF_DAY.compliance)}`}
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
        <div className="xl:col-span-2">
          <RiskOverview outlets={d.outlets} outletHref={outletHref} />
        </div>
      </div>

      <OutletComparison outlets={d.outlets} onSelect={(id) => router.push(outletHref(id))} />

      <OutletAttentionTable outlets={d.outlets} outletHref={outletHref} />
      {isOwner && <AdminPerformanceTable admins={d.admins} withRange={withRange} />}
      <SupervisorPerformanceTable supervisors={d.supervisors} withRange={withRange} />

      <MockDataNote />
    </div>
  );
}

function toneFor(level: ComplianceLevel) {
  return level === 'ON_TRACK' ? 'success' : level === 'NEEDS_ATTENTION' ? 'warning' : level === 'CRITICAL' ? 'danger' : 'neutral';
}

function PendingStrip({ d }: { d: OverviewData }) {
  return (
    <div className="grid gap-3 rounded-xl border border-line bg-surface p-4 text-sm sm:grid-cols-3">
      <div>
        <p className="text-ink-soft">Pending with Supervisors</p>
        <p className="text-xl font-semibold tabular-nums">{d.pending.assigned}</p>
        <p className="text-xs text-ink-muted">Each item counts once, against the Supervisor it is assigned to</p>
      </div>
      <div>
        <p className="text-ink-soft">Overdue reviews</p>
        <p className={`text-xl font-semibold tabular-nums ${d.pending.overdue ? 'text-danger' : ''}`}>{d.pending.overdue}</p>
        <p className="text-xs text-ink-muted">With the same Supervisor for over {REVIEW_OVERDUE_THRESHOLD_MINUTES / 60} h</p>
      </div>
      <div>
        <p className="text-ink-soft">Unassigned review pool</p>
        <p className={`text-xl font-semibold tabular-nums ${d.pending.pool ? 'text-warning' : ''}`}>{d.pending.pool}</p>
        <p className="text-xs text-ink-muted">Outlets with no active Supervisor — Admins reassign these</p>
      </div>
    </div>
  );
}

function StatusDonut({ stats: s }: { stats: ComplianceStats }) {
  const segments = [
    { key: 'ontime', label: 'Approved on time', value: s.approvedOnTime, color: OUTCOME_COLOR.APPROVED_ON_TIME },
    { key: 'awaiting', label: 'Awaiting review', value: s.awaitingReview, color: OUTCOME_COLOR.AWAITING_REVIEW },
    { key: 'late', label: 'Approved late', value: s.approvedLate, color: OUTCOME_COLOR.APPROVED_LATE },
    { key: 'rejected', label: 'Rejected', value: s.rejected, color: OUTCOME_COLOR.REJECTED },
    { key: 'none', label: 'Not submitted', value: s.notSubmitted, color: OUTCOME_COLOR.NOT_SUBMITTED },
  ];
  return (
    <ChartPanel
      title="Task status distribution"
      description="Due tasks by their latest status"
      table={{ columns: ['Status', 'Tasks', 'Share'], rows: segments.map((g) => [g.label, g.value, s.due ? `${Math.round((g.value / s.due) * 100)}%` : '—']) }}
      footer="Only “approved on time” counts towards compliance. Overdue is a separate flag."
    >
      <div className="px-2 pb-2">
        <DonutChart segments={segments} centerValue={String(s.due)} centerLabel="tasks due" />
      </div>
    </ChartPanel>
  );
}

const RISK_ORDER: ComplianceLevel[] = ['CRITICAL', 'NEEDS_ATTENTION', 'ON_TRACK', 'NO_DATA'];
const RISK_TITLE: Record<ComplianceLevel, string> = { CRITICAL: 'Critical', NEEDS_ATTENTION: 'Needs attention', ON_TRACK: 'On track', NO_DATA: 'N/A' };
const RISK_HINT: Record<ComplianceLevel, string> = { CRITICAL: 'below 65%', NEEDS_ATTENTION: '65–84%', ON_TRACK: '85% and above', NO_DATA: 'nothing due' };

function RiskOverview({ outlets, outletHref }: { outlets: OutletSummary[]; outletHref(id: string): string }) {
  const groups = RISK_ORDER.map((level) => ({ level, list: outlets.filter((o) => o.band === level).sort((a, b) => (a.stats.compliance ?? 0) - (b.stats.compliance ?? 0)) })).filter(
    (g) => g.level !== 'NO_DATA' || g.list.length > 0,
  );
  return (
    <Panel title="Outlet risk overview" description="Outlets by compliance band for the period">
      <div className="space-y-3 p-4">
        <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {groups.map((g) => (g.list.length ? <span key={g.level} style={{ flex: g.list.length, background: RISK_COLOR[g.level] }} /> : null))}
        </div>
        <ul className="space-y-3">
          {groups.map((g) => (
            <li key={g.level}>
              <div className="flex items-center gap-2">
                <RiskBadge level={g.level} />
                <span className="text-sm font-semibold tabular-nums">{g.list.length}</span>
                <span className="text-xs text-ink-muted">{RISK_HINT[g.level]}</span>
              </div>
              {g.list.length > 0 && (
                <p className="mt-1 text-sm text-ink-soft">
                  {g.list.map((o, i) => (
                    <span key={o.id}>
                      {i > 0 && ', '}
                      <Link href={outletHref(o.id)} className="hover:text-primary hover:underline">
                        {o.name} – {o.area}
                      </Link>
                      {g.level !== 'ON_TRACK' && g.level !== 'NO_DATA' && <span className="text-ink-muted"> ({pct(o.stats.compliance)})</span>}
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>
        <p className="sr-only">{groups.map((g) => `${RISK_TITLE[g.level]}: ${g.list.length}`).join('. ')}</p>
      </div>
    </Panel>
  );
}

function OutletComparison({ outlets, onSelect }: { outlets: OutletSummary[]; onSelect(id: string): void }) {
  const ranked = outlets.filter((o) => o.stats.compliance !== null).sort((a, b) => a.stats.compliance! - b.stats.compliance!);
  const na = outlets.filter((o) => o.stats.compliance === null);
  return (
    <ChartPanel
      title="Outlet-wise compliance"
      description="Lowest first · click a bar to open the outlet"
      table={{
        columns: ['Outlet', 'Compliance', 'Due', 'Approved on time'],
        rows: [...ranked, ...na].map((o) => [`${o.name} – ${o.area}`, pct(o.stats.compliance), o.stats.due, o.stats.approvedOnTime]),
      }}
      footer={na.length ? `No tasks due in this period: ${na.map((o) => `${o.name} – ${o.area}`).join(', ')}` : 'Lines mark the 65% and 85% band limits.'}
    >
      <RankedBarChart
        data={ranked.map((o) => ({ id: o.id, label: `${o.name} – ${o.area}`, value: o.stats.compliance! }))}
        color={SERIES[0]}
        unit="%"
        max={100}
        thresholds={[
          { x: 65, label: '65' },
          { x: 85, label: '85' },
        ]}
        onSelect={onSelect}
      />
    </ChartPanel>
  );
}

function bandRank(o: OutletSummary) {
  return o.stats.compliance === null ? 1000 : o.stats.compliance;
}

export function OutletAttentionTable({ outlets, outletHref, title = 'Outlets needing attention' }: { outlets: OutletSummary[]; outletHref(id: string): string; title?: string }) {
  const router = useRouter();
  const rows = [...outlets].sort((a, b) => bandRank(a) - bandRank(b) || b.stats.overdue - a.stats.overdue);
  const columns: Column<OutletSummary>[] = [
    {
      key: 'outlet',
      header: 'Outlet',
      cell: (o) => (
        <span>
          <span className="font-medium">{o.name}</span> <span className="text-ink-muted">– {o.area}</span>
        </span>
      ),
    },
    { key: 'admin', header: 'Admin', cell: (o) => (o.admin ? <span className="whitespace-nowrap">{o.admin.name}</span> : <span className="font-medium text-warning">Unassigned</span>) },
    { key: 'sup', header: 'Supervisors', align: 'right', cell: (o) => <span className="tabular-nums">{o.supervisors}</span> },
    { key: 'wrk', header: 'Workers', align: 'right', cell: (o) => <span className="tabular-nums">{o.workers}</span> },
    { key: 'comp', header: 'Compliance', align: 'right', cell: (o) => <CompliancePct value={o.stats.compliance} /> },
    { key: 'overdue', header: 'Overdue', align: 'right', cell: (o) => <span className="tabular-nums">{o.stats.overdue}</span> },
    { key: 'rej', header: 'Rejected', align: 'right', cell: (o) => <span className="tabular-nums">{o.stats.rejected}</span> },
    {
      key: 'pending',
      header: 'Pending reviews',
      align: 'right',
      cell: (o) => (
        <span className="tabular-nums">
          {o.pending.assigned}
          {o.pending.pool > 0 && <span className="ml-1 text-xs text-warning">+{o.pending.pool} pool</span>}
        </span>
      ),
    },
    { key: 'risk', header: 'Risk', cell: (o) => <RiskBadge level={o.band} /> },
  ];
  return (
    <Panel title={title} description="Lowest compliance first. Pending reviews are counted now; “pool” items have no Supervisor.">
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(o) => o.id}
        onRowClick={(o) => router.push(outletHref(o.id))}
        caption={title}
        empty={<EmptyState title="No outlets" />}
        mobileCard={(o) => (
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">
                {o.name} – {o.area}
              </p>
              <p className="text-xs text-ink-muted">
                {o.admin?.name ?? 'Unassigned'} · {o.stats.overdue} overdue · {o.pending.assigned + o.pending.pool} pending
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <CompliancePct value={o.stats.compliance} />
              <RiskBadge level={o.band} />
            </div>
          </div>
        )}
      />
    </Panel>
  );
}

function AdminPerformanceTable({ admins, withRange }: { admins: AdminPerformance[]; withRange(href: string): string }) {
  const router = useRouter();
  const columns: Column<AdminPerformance>[] = [
    { key: 'name', header: 'Admin', cell: (a) => <PersonCell name={a.name} sub={a.status === 'ACTIVE' ? a.email : 'Inactive'} /> },
    { key: 'outlets', header: 'Outlets', cell: (a) => <OutletChips outlets={a.outlets} max={2} empty="No outlets" /> },
    { key: 'sup', header: 'Supervisors', align: 'right', cell: (a) => <span className="tabular-nums">{a.supervisors}</span> },
    { key: 'wrk', header: 'Workers', align: 'right', cell: (a) => <span className="tabular-nums">{a.workers}</span> },
    { key: 'comp', header: 'Compliance', align: 'right', cell: (a) => <CompliancePct value={a.stats.compliance} /> },
    { key: 'overdue', header: 'Overdue', align: 'right', cell: (a) => <span className="tabular-nums">{a.stats.overdue}</span> },
    { key: 'pending', header: 'Pending reviews', align: 'right', cell: (a) => <span className="tabular-nums">{a.pending.assigned + a.pending.pool}</span> },
  ];
  return (
    <Panel
      title="Admin performance"
      description="Results of the outlets each Admin owns now"
      actions={
        <Link href="/owner/admins" className="text-sm font-medium text-primary hover:underline">
          Manage Admins
        </Link>
      }
    >
      <DataTable
        rows={admins}
        columns={columns}
        rowKey={(a) => a.id}
        onRowClick={(a) => router.push(withRange(`/owner/admins/${a.id}`))}
        caption="Admin performance"
        empty={<EmptyState title="No Admins yet" />}
        mobileCard={(a) => (
          <div className="flex items-center justify-between gap-3">
            <PersonCell name={a.name} sub={`${a.outlets.length} outlets · ${a.workers} workers`} />
            <CompliancePct value={a.stats.compliance} />
          </div>
        )}
      />
    </Panel>
  );
}

const SUPERVISOR_LIMIT = 10;

function SupervisorPerformanceTable({ supervisors, withRange }: { supervisors: SupervisorPerformance[]; withRange(href: string): string }) {
  const router = useRouter();
  const links = useOrgLinks();
  const rows = [...supervisors].sort((a, b) => b.pending.overdue - a.pending.overdue || b.pending.assigned - a.pending.assigned || (b.review.avgReviewMinutes ?? 0) - (a.review.avgReviewMinutes ?? 0));
  const columns: Column<SupervisorPerformance>[] = [
    { key: 'name', header: 'Supervisor', cell: (s) => <PersonCell name={s.name} /> },
    { key: 'outlet', header: 'Outlet', cell: (s) => <OutletChips outlets={s.outlets} max={2} /> },
    { key: 'done', header: 'Reviews', align: 'right', cell: (s) => <span className="tabular-nums">{s.review.reviewed}</span> },
    { key: 'app', header: 'Approved', align: 'right', cell: (s) => <span className="tabular-nums">{s.review.approved}</span> },
    { key: 'rej', header: 'Rejected', align: 'right', cell: (s) => <span className="tabular-nums">{s.review.rejected}</span> },
    {
      key: 'pending',
      header: 'Pending',
      align: 'right',
      cell: (s) => (
        <span className="tabular-nums">
          {s.pending.assigned}
          {s.pending.overdue > 0 && <span className="ml-1 text-xs font-medium text-danger">{s.pending.overdue} overdue</span>}
        </span>
      ),
    },
    { key: 'avg', header: 'Avg review time', align: 'right', cell: (s) => <span className="tabular-nums">{formatMinutes(s.review.avgReviewMinutes)}</span> },
  ];
  return (
    <Panel
      title="Supervisor performance"
      description={`Largest backlog first · top ${Math.min(SUPERVISOR_LIMIT, rows.length)} of ${rows.length}`}
      actions={
        links.supervisors && (
          <Link href={withRange(links.supervisors)} className="text-sm font-medium text-primary hover:underline">
            View all Supervisors
          </Link>
        )
      }
    >
      <DataTable
        rows={rows.slice(0, SUPERVISOR_LIMIT)}
        columns={columns}
        rowKey={(s) => s.id}
        onRowClick={(s) => {
          const href = links.supervisor(s.id);
          if (href) router.push(withRange(href));
        }}
        caption="Supervisor performance"
        empty={<EmptyState title="No Supervisors" />}
        mobileCard={(s) => (
          <div className="flex items-center justify-between gap-3">
            <PersonCell name={s.name} sub={`${s.review.reviewed} reviews · avg ${formatMinutes(s.review.avgReviewMinutes)}`} />
            <span className="text-sm tabular-nums">{s.pending.assigned} pending</span>
          </div>
        )}
      />
    </Panel>
  );
}
