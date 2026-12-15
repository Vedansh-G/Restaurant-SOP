'use client';

import { ArrowRightLeft, Pencil, Plus, Power, Store } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { SearchInput, Select } from '@/components/ui/FilterControls';
import { ActionMenu } from '@/components/ui/Menu';
import { EmptyState } from '@/components/ui/States';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { AccountStatusBadge, CompliancePct, LastActive, MockDataNote, OutletChips, PersonCell, QueryView } from '@/features/org/OrgBits';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useActorId, useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { useTabParam } from '@/hooks/useTabParam';
import type { SupervisorPerformance } from '@/services/internal/orgViews';
import { rangeLabel } from '@/services/reportRange';
import { listManagedSupervisors, listWorkers, setSupervisorStatus, setWorkerStatus, type WorkerRow } from '@/services/userService';
import { formatMinutes } from '@/utils/compliance';
import type { Shift } from '@/types/model';
import { SHIFT_SHORT } from '@/utils/labels';
import { SupervisorFormModal, SupervisorOutletModal, TransferWorkerModal, WorkerFormModal } from './PeopleDialogs';

const TABS = ['workers', 'supervisors'] as const;
type Tab = (typeof TABS)[number];

/** Workers and Supervisors of the outlets this Admin owns. The services refuse anything else. */
export function AdminUsersScreen() {
  const { range } = useReportRange();
  const [tab, setTab] = useTabParam(TABS, 'workers');
  return (
    <div className="space-y-6">
      <PageHeader title="User Management" subtitle={`Workers and Supervisors of your outlets · ${rangeLabel(range)}`} actions={<DateRangeFilter />} />
      <Tabs<Tab>
        label="User type"
        active={tab}
        onChange={setTab}
        tabs={[
          { key: 'workers', label: 'Workers' },
          { key: 'supervisors', label: 'Supervisors' },
        ]}
      />
      {tab === 'workers' ? <WorkersTab /> : <SupervisorsTab />}
      <MockDataNote />
    </div>
  );
}

type Dialog<T> = { kind: 'create' } | { kind: 'edit'; row: T } | { kind: 'transfer'; row: T } | { kind: 'status'; row: T } | { kind: 'add' | 'remove'; row: T } | null;

function WorkersTab() {
  const { range, withRange } = useReportRange();
  const actorId = useActorId();
  const toast = useToast();
  const router = useRouter();
  const q = useOrgQuery((actor) => listWorkers(actor, range), [range.from, range.to]);
  const [search, setSearch] = useState('');
  const [outlet, setOutlet] = useState('ALL');
  const [status, setStatus] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [dialog, setDialog] = useState<Dialog<WorkerRow>>(null);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (q.data?.workers ?? []).filter(
      (w) =>
        (outlet === 'ALL' || w.outlet.id === outlet) &&
        (status === 'ALL' || w.status === status) &&
        (!needle || `${w.name} ${w.email} ${w.employeeId} ${w.jobTitle}`.toLowerCase().includes(needle)),
    );
  }, [q.data, search, outlet, status]);

  const columns: Column<WorkerRow>[] = [
    { key: 'name', header: 'Worker', cell: (w) => <PersonCell name={w.name} sub={`${w.employeeId} · ${w.jobTitle}`} /> },
    { key: 'outlet', header: 'Outlet', cell: (w) => <span className="whitespace-nowrap">{`${w.outlet.name} – ${w.outlet.area}`}</span> },
    { key: 'shift', header: 'Shift', className: 'hidden xl:table-cell', cell: (w) => SHIFT_SHORT[w.shift as keyof typeof SHIFT_SHORT] ?? w.shift },
    { key: 'due', header: 'Due', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.due}</span> },
    { key: 'rej', header: 'Rejected', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.rejected}</span> },
    { key: 'over', header: 'Overdue', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.overdue}</span> },
    { key: 'comp', header: 'Compliance', align: 'right', cell: (w) => <CompliancePct value={w.stats.compliance} /> },
    { key: 'status', header: 'Status', cell: (w) => <AccountStatusBadge status={w.status} /> },
    { key: 'last', header: 'Last active', className: 'hidden 2xl:table-cell', cell: (w) => <LastActive at={w.lastActiveAt} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (w) => (
        <ActionMenu
          label={`Actions for ${w.name}`}
          items={[
            { label: 'Edit details', icon: <Pencil className="h-4 w-4" />, onSelect: () => setDialog({ kind: 'edit', row: w }) },
            { label: 'Transfer to another outlet', icon: <ArrowRightLeft className="h-4 w-4" />, onSelect: () => setDialog({ kind: 'transfer', row: w }), disabled: (q.data?.outlets.length ?? 0) < 2 },
            { label: w.status === 'ACTIVE' ? 'Deactivate' : 'Activate', icon: <Power className="h-4 w-4" />, tone: w.status === 'ACTIVE' ? 'danger' : undefined, onSelect: () => setDialog({ kind: 'status', row: w }) },
          ]}
        />
      ),
    },
  ];

  return (
    <QueryView state={q}>
      {(d) => (
        <Panel
          title={`Workers (${rows.length})`}
          description="Task numbers cover the selected period. Deactivated Workers can’t sign in; their history is kept."
          actions={
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'create' })} disabled={d.outlets.length === 0}>
              Add Worker
            </Button>
          }
        >
          <div className="flex flex-col gap-2 border-b border-line px-5 py-3 lg:flex-row">
            <SearchInput value={search} onChange={setSearch} label="Search Workers" placeholder="Search name, email, employee ID…" />
            <Select value={outlet} onChange={setOutlet} label="Filter by outlet" className="lg:w-60" options={[{ value: 'ALL', label: 'All my outlets' }, ...d.outlets.map((o) => ({ value: o.id, label: `${o.name} – ${o.area}` }))]} />
            <Select<'ALL' | 'ACTIVE' | 'INACTIVE'>
              value={status}
              onChange={setStatus}
              label="Filter by status"
              className="lg:w-36"
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
                { value: 'ALL', label: 'All' },
              ]}
            />
          </div>
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(w) => w.id}
            onRowClick={(w) => router.push(withRange(`/admin/users/workers/${w.id}`))}
            caption="Workers"
            empty={<EmptyState title={d.outlets.length ? 'No Workers match' : 'You don’t own any outlets yet'} message={d.outlets.length ? undefined : 'The Owner assigns outlets to Admins.'} />}
            mobileCard={(w) => (
              <div className="flex items-center justify-between gap-3">
                <PersonCell name={w.name} sub={`${w.outlet.name} – ${w.outlet.area}`} />
                <CompliancePct value={w.stats.compliance} />
              </div>
            )}
          />
          {dialog?.kind === 'create' && <WorkerFormModal outlets={d.outlets} defaultOutletId={outlet === 'ALL' ? undefined : outlet} onClose={() => setDialog(null)} />}
          {dialog?.kind === 'edit' && (
            <WorkerFormModal
              worker={{ id: dialog.row.id, name: dialog.row.name, email: dialog.row.email, phone: dialog.row.phone, jobTitle: dialog.row.jobTitle, shift: dialog.row.shift as Shift }}
              outlets={d.outlets}
              onClose={() => setDialog(null)}
            />
          )}
          {dialog?.kind === 'transfer' && <TransferWorkerModal worker={dialog.row} targets={d.outlets.filter((o) => o.id !== dialog.row.outlet.id)} onClose={() => setDialog(null)} />}
          {dialog?.kind === 'status' && (
            <ConfirmDialog
              title={dialog.row.status === 'ACTIVE' ? `Deactivate ${dialog.row.name}?` : `Activate ${dialog.row.name}?`}
              message={dialog.row.status === 'ACTIVE' ? 'They will no longer be able to sign in to the worker app. Their tasks, photos and review history are kept.' : 'They can sign in again.'}
              confirmLabel={dialog.row.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
              tone={dialog.row.status === 'ACTIVE' ? 'danger' : 'primary'}
              onConfirm={async () => {
                await setWorkerStatus(actorId, dialog.row.id, dialog.row.status !== 'ACTIVE');
                toast.show('success', dialog.row.status === 'ACTIVE' ? 'Worker deactivated' : 'Worker activated');
              }}
              onClose={() => setDialog(null)}
            />
          )}
        </Panel>
      )}
    </QueryView>
  );
}

function SupervisorsTab() {
  const { range, withRange } = useReportRange();
  const actorId = useActorId();
  const toast = useToast();
  const router = useRouter();
  const q = useOrgQuery((actor) => listManagedSupervisors(actor, range), [range.from, range.to]);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<Dialog<SupervisorPerformance>>(null);
  const shared = new Set(q.data?.shared ?? []);

  const rows = (q.data?.supervisors ?? []).filter((s) => {
    const needle = search.trim().toLowerCase();
    return !needle || `${s.name} ${s.email}`.toLowerCase().includes(needle);
  });

  const columns: Column<SupervisorPerformance>[] = [
    { key: 'name', header: 'Supervisor', cell: (s) => <PersonCell name={s.name} sub={s.email} /> },
    {
      key: 'outlets',
      header: 'Your outlets',
      className: 'min-w-56',
      cell: (s) => (
        <span className="flex flex-wrap items-center gap-1">
          <OutletChips outlets={s.outlets} max={2} />
          {shared.has(s.id) && <span className="text-xs text-ink-muted">+ another Admin’s outlet</span>}
        </span>
      ),
    },
    { key: 'rev', header: 'Reviewed', align: 'right', cell: (s) => <span className="tabular-nums">{s.review.reviewed}</span> },
    { key: 'rej', header: 'Rejected', align: 'right', cell: (s) => <span className="tabular-nums">{s.review.rejected}</span> },
    {
      key: 'pending',
      header: 'Pending',
      align: 'right',
      cell: (s) => (
        <span className="tabular-nums">
          {s.pending.assigned}
          {s.pending.overdue > 0 && <span className="ml-1 text-xs font-medium text-danger">({s.pending.overdue} overdue)</span>}
        </span>
      ),
    },
    { key: 'avg', header: 'Avg review time', align: 'right', className: 'hidden xl:table-cell', cell: (s) => <span className="whitespace-nowrap tabular-nums">{formatMinutes(s.review.avgReviewMinutes)}</span> },
    { key: 'status', header: 'Status', cell: (s) => <AccountStatusBadge status={s.status} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (s) => (
        <ActionMenu
          label={`Actions for ${s.name}`}
          items={[
            { label: 'Edit details', icon: <Pencil className="h-4 w-4" />, onSelect: () => setDialog({ kind: 'edit', row: s }) },
            { label: 'Add to an outlet', icon: <Store className="h-4 w-4" />, onSelect: () => setDialog({ kind: 'add', row: s }), disabled: s.outlets.length >= (q.data?.outlets.length ?? 0) },
            { label: 'Remove from an outlet', icon: <Store className="h-4 w-4" />, tone: 'danger', onSelect: () => setDialog({ kind: 'remove', row: s }) },
            {
              label: s.status === 'ACTIVE' ? 'Deactivate' : 'Activate',
              icon: <Power className="h-4 w-4" />,
              tone: s.status === 'ACTIVE' ? 'danger' : undefined,
              disabled: shared.has(s.id),
              onSelect: () => setDialog({ kind: 'status', row: s }),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <QueryView state={q}>
      {(d) => (
        <Panel
          title={`Supervisors (${rows.length})`}
          description="Review numbers count only your outlets. A Supervisor who also works for another Admin can’t be deactivated here; remove them from your outlets instead."
          actions={
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'create' })} disabled={d.outlets.length === 0}>
              Add Supervisor
            </Button>
          }
        >
          <div className="border-b border-line px-5 py-3">
            <SearchInput value={search} onChange={setSearch} label="Search Supervisors" placeholder="Search name or email…" />
          </div>
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(s) => s.id}
            onRowClick={(s) => router.push(withRange(`/admin/users/supervisors/${s.id}`))}
            caption="Supervisors"
            empty={<EmptyState title="No Supervisors at your outlets" />}
            mobileCard={(s) => (
              <div className="flex items-center justify-between gap-3">
                <PersonCell name={s.name} sub={`${s.review.reviewed} reviews · ${s.pending.assigned} pending`} />
                <AccountStatusBadge status={s.status} />
              </div>
            )}
          />
          {dialog?.kind === 'create' && <SupervisorFormModal outlets={d.outlets} onClose={() => setDialog(null)} />}
          {dialog?.kind === 'edit' && <SupervisorFormModal supervisor={dialog.row} outlets={d.outlets} onClose={() => setDialog(null)} />}
          {(dialog?.kind === 'add' || dialog?.kind === 'remove') && (
            <SupervisorOutletModal
              supervisor={dialog.row}
              mode={dialog.kind}
              outlets={dialog.kind === 'add' ? d.outlets.filter((o) => !dialog.row.outlets.some((x) => x.id === o.id)) : dialog.row.outlets}
              onClose={() => setDialog(null)}
            />
          )}
          {dialog?.kind === 'status' && (
            <ConfirmDialog
              title={dialog.row.status === 'ACTIVE' ? `Deactivate ${dialog.row.name}?` : `Activate ${dialog.row.name}?`}
              message={
                dialog.row.status === 'ACTIVE'
                  ? `Their ${dialog.row.pending.assigned} pending review${dialog.row.pending.assigned === 1 ? '' : 's'} go back to the outlet pool, and they leave the review rotation. Completed reviews keep their name.`
                  : 'They rejoin the review rotation of their outlets.'
              }
              confirmLabel={dialog.row.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
              tone={dialog.row.status === 'ACTIVE' ? 'danger' : 'primary'}
              onConfirm={async () => {
                await setSupervisorStatus(actorId, dialog.row.id, dialog.row.status !== 'ACTIVE');
                toast.show('success', dialog.row.status === 'ACTIVE' ? 'Supervisor deactivated' : 'Supervisor activated');
              }}
              onClose={() => setDialog(null)}
            />
          )}
        </Panel>
      )}
    </QueryView>
  );
}
