'use client';

import { Eye, MapPinned, Pencil, Plus, Power, ShieldCheck, ShieldOff, Store, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { SearchInput, Select } from '@/components/ui/FilterControls';
import { ActionMenu } from '@/components/ui/Menu';
import { EmptyState } from '@/components/ui/States';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { listAdmins } from '@/services/adminService';
import type { AdminPerformance } from '@/services/internal/orgViews';
import { rangeLabel } from '@/services/reportRange';
import { AccountStatusBadge, CompliancePct, formatDay, KpiGrid, LastActive, MockDataNote, OutletChips, PersonCell, QueryView } from '@/features/org/OrgBits';
import { AdminFormModal, AdminStatusDialog, OutletPickerModal } from './AdminDialogs';

type Dialog = { kind: 'create' } | { kind: 'edit' | 'assign' | 'status'; admin: AdminPerformance } | null;

export function OwnerAdminsScreen() {
  const { range, withRange } = useReportRange();
  const q = useOrgQuery((actor) => listAdmins(actor, range), [range.from, range.to]);
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  const columns: Column<AdminPerformance>[] = [
    { key: 'name', header: 'Admin', cell: (a) => <PersonCell name={a.name} sub={a.email} /> },
    { key: 'phone', header: 'Contact', className: 'hidden 2xl:table-cell', cell: (a) => <span className="whitespace-nowrap text-ink-soft">{a.phone}</span> },
    {
      key: 'outlets',
      header: 'Assigned outlets',
      className: 'min-w-64',
      cell: (a) => <OutletChips outlets={a.outlets} max={2} empty="No outlets" hrefFor={(id) => withRange(`/owner/outlets/${id}`)} />,
    },
    { key: 'sup', header: 'Supervisors', align: 'right', cell: (a) => <span className="tabular-nums">{a.supervisors}</span> },
    { key: 'wrk', header: 'Workers', align: 'right', cell: (a) => <span className="tabular-nums">{a.workers}</span> },
    { key: 'comp', header: 'Compliance', align: 'right', cell: (a) => <CompliancePct value={a.stats.compliance} /> },
    { key: 'status', header: 'Status', cell: (a) => <AccountStatusBadge status={a.status} /> },
    { key: 'created', header: 'Created', className: 'hidden 2xl:table-cell', cell: (a) => <span className="whitespace-nowrap text-ink-soft">{formatDay(a.createdAt)}</span> },
    { key: 'last', header: 'Last active', cell: (a) => <LastActive at={a.lastActiveAt} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (a) => (
        <ActionMenu
          label={`Actions for ${a.name}`}
          items={[
            { label: 'View details', icon: <Eye />, onSelect: () => router.push(withRange(`/owner/admins/${a.id}`)) },
            { label: 'Edit', icon: <Pencil />, onSelect: () => setDialog({ kind: 'edit', admin: a }) },
            { label: a.status === 'ACTIVE' ? 'Assign outlets' : 'Assign outlets (activate first)', icon: <MapPinned />, disabled: a.status !== 'ACTIVE', onSelect: () => setDialog({ kind: 'assign', admin: a }) },
            a.status === 'ACTIVE'
              ? { label: 'Deactivate', icon: <ShieldOff />, tone: 'danger', onSelect: () => setDialog({ kind: 'status', admin: a }) }
              : { label: 'Activate', icon: <Power />, onSelect: () => setDialog({ kind: 'status', admin: a }) },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Management"
        subtitle={`Admins and the outlets they own · compliance for ${rangeLabel(range).toLowerCase()}`}
        actions={
          <>
            <DateRangeFilter />
            <Button icon={<Plus />} onClick={() => setDialog({ kind: 'create' })}>
              Create Admin
            </Button>
          </>
        }
      />
      <QueryView state={q}>
        {(d) => {
          const needle = search.trim().toLowerCase();
          const rows = d.admins.filter(
            (a) =>
              (status === 'ALL' || a.status === status) &&
              (!needle || `${a.name} ${a.email} ${a.outlets.map((o) => `${o.name} ${o.area}`).join(' ')}`.toLowerCase().includes(needle)),
          );
          return (
            <div className="space-y-6">
              <KpiGrid cols={4}>
                <SummaryCard label="Total Admins" value={d.kpis.total} icon={<Users />} tone="primary" />
                <SummaryCard label="Active Admins" value={d.kpis.active} icon={<ShieldCheck />} tone="success" />
                <SummaryCard label="Inactive Admins" value={d.kpis.inactive} icon={<ShieldOff />} tone="neutral" />
                <SummaryCard
                  label="Assigned outlets"
                  value={`${d.kpis.assignedOutlets} / ${d.kpis.totalOutlets}`}
                  icon={<Store />}
                  tone={d.kpis.unassignedOutlets ? 'warning' : 'success'}
                  hint={d.kpis.unassignedOutlets ? `${d.kpis.unassignedOutlets} without an Admin` : 'Every outlet has an Admin'}
                />
              </KpiGrid>
              <Panel
                title="Admins"
                description="Each outlet belongs to exactly one Admin. Assigning an outlet held by someone else moves it."
                actions={
                  <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                    <SearchInput value={search} onChange={setSearch} label="Search Admins" placeholder="Search name, email, outlet…" />
                    <Select
                      value={status}
                      onChange={setStatus}
                      label="Filter by status"
                      className="sm:w-36"
                      options={[
                        { value: 'ALL', label: 'All statuses' },
                        { value: 'ACTIVE', label: 'Active' },
                        { value: 'INACTIVE', label: 'Inactive' },
                      ]}
                    />
                  </div>
                }
              >
                <DataTable
                  rows={rows}
                  columns={columns}
                  rowKey={(a) => a.id}
                  onRowClick={(a) => router.push(withRange(`/owner/admins/${a.id}`))}
                  caption="Admins"
                  empty={<EmptyState title="No Admins match" />}
                  mobileCard={(a) => (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <PersonCell name={a.name} sub={a.email} />
                        <AccountStatusBadge status={a.status} />
                      </div>
                      <OutletChips outlets={a.outlets} max={4} empty="No outlets" />
                    </div>
                  )}
                />
              </Panel>
            </div>
          );
        }}
      </QueryView>
      <MockDataNote>Admin changes are saved in this browser only (mock store); no backend is connected yet.</MockDataNote>

      {dialog?.kind === 'create' && <AdminFormModal onClose={() => setDialog(null)} onSaved={(id) => router.push(`/owner/admins/${id}`)} />}
      {dialog?.kind === 'edit' && <AdminFormModal admin={dialog.admin} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'assign' && <OutletPickerModal admin={dialog.admin} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'status' && (
        <AdminStatusDialog admin={dialog.admin} activate={dialog.admin.status !== 'ACTIVE'} ownedOutlets={dialog.admin.outlets.length} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
