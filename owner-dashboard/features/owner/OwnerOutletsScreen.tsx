'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { SearchInput, Select } from '@/components/ui/FilterControls';
import { EmptyState, TableSkeleton } from '@/components/ui/States';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import type { OutletSummary } from '@/services/internal/orgViews';
import { listOutlets } from '@/services/orgOutletService';
import { rangeLabel } from '@/services/reportRange';
import type { ComplianceLevel } from '@/types/domain';
import { CompliancePct, MockDataNote, QueryView, RiskBadge } from '@/features/org/OrgBits';
import { useOrgLinks } from '@/features/org/useOrgLinks';

type RiskFilter = 'ALL' | ComplianceLevel | 'UNASSIGNED';

export function OwnerOutletsScreen() {
  const { range, withRange } = useReportRange();
  const q = useOrgQuery((actor) => listOutlets(actor, range), [range.from, range.to]);
  const router = useRouter();
  const links = useOrgLinks();
  const isOwner = links.role === 'OWNER';
  const [search, setSearch] = useState('');
  const [admin, setAdmin] = useState('ALL');
  const [risk, setRisk] = useState<RiskFilter>('ALL');

  const adminOptions = useMemo(() => {
    const names = new Map<string, string>();
    q.data?.forEach((o) => o.admin && names.set(o.admin.id, o.admin.name));
    return [{ value: 'ALL', label: 'All Admins' }, ...[...names].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label })), { value: 'NONE', label: 'No Admin' }];
  }, [q.data]);

  const filter = (list: OutletSummary[]) => {
    const needle = search.trim().toLowerCase();
    return list.filter(
      (o) =>
        (!needle || `${o.name} ${o.area} ${o.city}`.toLowerCase().includes(needle)) &&
        (admin === 'ALL' || (admin === 'NONE' ? !o.admin : o.admin?.id === admin)) &&
        (risk === 'ALL' || (risk === 'UNASSIGNED' ? !o.admin : o.band === risk)),
    );
  };

  const columns: Column<OutletSummary>[] = [
    {
      key: 'name',
      header: 'Outlet',
      cell: (o) => (
        <span className="whitespace-nowrap">
          <span className="font-medium">{o.name}</span> <span className="text-ink-muted">– {o.area}</span>
        </span>
      ),
    },
    { key: 'city', header: 'City', className: 'hidden 2xl:table-cell', cell: (o) => o.city },
    ...(isOwner ? [] : ([{ key: 'city2', header: 'City', cell: (o: OutletSummary) => o.city }] as Column<OutletSummary>[])),
    ...(!isOwner ? [] : ([{ key: 'admin', header: 'Admin', cell: (o: OutletSummary) => (o.admin ? <span className="whitespace-nowrap">{o.admin.name}</span> : <span className="font-medium text-warning">Unassigned</span>) }] as Column<OutletSummary>[])),
    { key: 'sup', header: 'Supervisors', align: 'right', cell: (o) => <span className="tabular-nums">{o.supervisors}</span> },
    { key: 'wrk', header: 'Workers', align: 'right', cell: (o) => <span className="tabular-nums">{o.workers}</span> },
    { key: 'sops', header: 'Active SOPs', align: 'right', cell: (o) => <span className="tabular-nums">{o.activeSops}</span> },
    { key: 'comp', header: 'Compliance', align: 'right', cell: (o) => <CompliancePct value={o.stats.compliance} /> },
    {
      key: 'pending',
      header: 'Pending',
      align: 'right',
      cell: (o) => (
        <span className="tabular-nums">
          {o.pending.assigned}
          {o.pending.pool > 0 && <span className="ml-1 text-xs text-warning">+{o.pending.pool} pool</span>}
        </span>
      ),
    },
    { key: 'overdue', header: 'Overdue', align: 'right', cell: (o) => <span className="tabular-nums">{o.stats.overdue}</span> },
    { key: 'status', header: 'Status', cell: (o) => <RiskBadge level={o.band} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Outlets" subtitle={`${isOwner ? 'All' : 'Your'} ${q.data?.length ?? ''} outlets · ${rangeLabel(range)}`} actions={<DateRangeFilter />} />
      <Panel
        title={isOwner ? 'All outlets' : 'Outlets you own'}
        description="Compliance, overdue and rejected counts cover the period; pending reviews are as of now."
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <SearchInput value={search} onChange={setSearch} label="Search outlets" placeholder="Search outlet or city…" />
            {isOwner && <Select value={admin} onChange={setAdmin} options={adminOptions} label="Filter by Admin" className="sm:w-44" />}
            <Select<RiskFilter>
              value={risk}
              onChange={setRisk}
              label="Filter by status"
              className="sm:w-44"
              options={[
                { value: 'ALL', label: 'Any status' },
                { value: 'CRITICAL', label: 'Critical' },
                { value: 'NEEDS_ATTENTION', label: 'Needs attention' },
                { value: 'ON_TRACK', label: 'On track' },
                { value: 'NO_DATA', label: 'N/A (nothing due)' },
              ]}
            />
          </div>
        }
      >
        <QueryView state={q} skeleton={<TableSkeleton rows={10} />}>
          {(list) => {
            const rows = filter(list);
            return (
              <DataTable
                rows={rows}
                columns={columns}
                rowKey={(o) => o.id}
                onRowClick={(o) => router.push(withRange(links.outlet(o.id)))}
                caption="Outlets"
                empty={<EmptyState title="No outlets match" message="Try a different search or filter." />}
                mobileCard={(o) => (
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">
                        {o.name} – {o.area}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {o.city} · {o.admin?.name ?? 'Unassigned'} · {o.supervisors} supervisors · {o.workers} workers
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <CompliancePct value={o.stats.compliance} />
                      <RiskBadge level={o.band} />
                    </div>
                  </div>
                )}
              />
            );
          }}
        </QueryView>
      </Panel>
      <MockDataNote />
    </div>
  );
}
