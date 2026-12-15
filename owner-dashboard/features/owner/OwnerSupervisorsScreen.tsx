'use client';

import { CheckCircle2, Hourglass, Inbox, Lock, TimerOff, UserCheck, UserCog, UserX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { SearchInput, Select } from '@/components/ui/FilterControls';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { REVIEW_OVERDUE_THRESHOLD_MINUTES } from '@/config/reviewPolicy';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { rangeLabel } from '@/services/reportRange';
import { listSupervisors } from '@/services/supervisorService';
import { KpiGrid, MockDataNote, QueryView } from '@/features/org/OrgBits';
import { SupervisorTable } from '@/features/org/OrgTables';

type Sort = 'backlog' | 'slowest' | 'reviews' | 'name';

/** Owner: read-only visibility into every Supervisor. Admins manage them (Phase 4). */
export function OwnerSupervisorsScreen() {
  const { range, withRange } = useReportRange();
  const q = useOrgQuery((actor) => listSupervisors(actor, range), [range.from, range.to]);
  const [search, setSearch] = useState('');
  const [outlet, setOutlet] = useState('ALL');
  const [admin, setAdmin] = useState('ALL');
  const [status, setStatus] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [sort, setSort] = useState<Sort>('backlog');

  const options = useMemo(() => {
    const outlets = new Map<string, string>();
    const admins = new Map<string, string>();
    q.data?.supervisors.forEach((s) => {
      s.outlets.forEach((o) => outlets.set(o.id, `${o.name} – ${o.area}`));
      s.admins.forEach((a) => admins.set(a.id, a.name));
    });
    const sorted = (m: Map<string, string>) => [...m].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }));
    return { outlets: [{ value: 'ALL', label: 'All outlets' }, ...sorted(outlets)], admins: [{ value: 'ALL', label: 'All Admins' }, ...sorted(admins)] };
  }, [q.data]);

  return (
    <div className="space-y-6">
      <PageHeader title="Supervisor Management" subtitle={`Read-only · review numbers for ${rangeLabel(range).toLowerCase()}`} actions={<DateRangeFilter />} />
      <p className="flex items-start gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-soft">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
        You can see every Supervisor and their review performance. Creating, editing and assigning Supervisors is done by the Admin who owns their outlets.
      </p>
      <QueryView state={q}>
        {(d) => {
          const needle = search.trim().toLowerCase();
          const rows = d.supervisors
            .filter(
              (s) =>
                (status === 'ALL' || s.status === status) &&
                (outlet === 'ALL' || s.outlets.some((o) => o.id === outlet)) &&
                (admin === 'ALL' || s.admins.some((a) => a.id === admin)) &&
                (!needle || `${s.name} ${s.email}`.toLowerCase().includes(needle)),
            )
            .sort((a, b) => {
              switch (sort) {
                case 'backlog':
                  return b.pending.overdue - a.pending.overdue || b.pending.assigned - a.pending.assigned || a.name.localeCompare(b.name);
                case 'slowest':
                  return (b.review.avgReviewMinutes ?? -1) - (a.review.avgReviewMinutes ?? -1);
                case 'reviews':
                  return b.review.reviewed - a.review.reviewed;
                case 'name':
                  return a.name.localeCompare(b.name);
              }
            });
          return (
            <div className="space-y-6">
              <KpiGrid cols={6}>
                <SummaryCard label="Total Supervisors" value={d.kpis.total} icon={<UserCog />} tone="primary" />
                <SummaryCard label="Active" value={d.kpis.active} icon={<UserCheck />} tone="success" />
                <SummaryCard label="Inactive" value={d.kpis.inactive} icon={<UserX />} tone="neutral" />
                <SummaryCard label="Reviews completed" value={d.kpis.reviewed} icon={<CheckCircle2 />} tone="success" hint="In the period" />
                <SummaryCard label="Pending with Supervisors" value={d.kpis.pendingAssigned} icon={<Hourglass />} tone="info" hint={`${d.kpis.overduePending} waiting over ${REVIEW_OVERDUE_THRESHOLD_MINUTES / 60} h`} />
                <SummaryCard label="Unassigned pool" value={d.kpis.pool} icon={d.kpis.pool ? <Inbox /> : <TimerOff />} tone={d.kpis.pool ? 'warning' : 'neutral'} hint="Not counted against anyone" />
              </KpiGrid>
              <Panel
                title="Supervisors"
                description="Pending counts each submission once, against the Supervisor it is assigned to now. Average review time runs from when the item reached them."
              >
                  <div className="flex flex-col gap-2 border-b border-line px-5 py-3 lg:flex-row lg:flex-wrap">
                    <SearchInput value={search} onChange={setSearch} label="Search Supervisors" placeholder="Search name or email…" />
                    <Select value={outlet} onChange={setOutlet} options={options.outlets} label="Filter by outlet" className="lg:w-48" />
                    <Select value={admin} onChange={setAdmin} options={options.admins} label="Filter by Admin" className="lg:w-40" />
                    <Select
                      value={status}
                      onChange={setStatus}
                      label="Filter by status"
                      className="lg:w-32"
                      options={[
                        { value: 'ALL', label: 'All' },
                        { value: 'ACTIVE', label: 'Active' },
                        { value: 'INACTIVE', label: 'Inactive' },
                      ]}
                    />
                    <Select<Sort>
                      value={sort}
                      onChange={setSort}
                      label="Sort"
                      className="lg:w-44"
                      options={[
                        { value: 'backlog', label: 'Largest backlog' },
                        { value: 'slowest', label: 'Slowest reviews' },
                        { value: 'reviews', label: 'Most reviews' },
                        { value: 'name', label: 'Name' },
                      ]}
                    />
                  </div>
                <SupervisorTable rows={rows} hrefFor={(id) => withRange(`/owner/supervisors/${id}`)} outletHref={(id) => withRange(`/owner/outlets/${id}`)} caption="Supervisors" />
              </Panel>
            </div>
          );
        }}
      </QueryView>
      <MockDataNote />
    </div>
  );
}
