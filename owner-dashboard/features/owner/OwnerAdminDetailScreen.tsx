'use client';

import { CheckCircle2, ClipboardList, Clock, FileStack, Hourglass, Mail, MapPinned, Pencil, Percent, Phone, Power, ShieldOff, Store, UserCog, Users, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/States';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { pct } from '@/components/ui/charts/chartTheme';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { Avatar } from '@/features/workers/Avatar';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { getAdminDetail, type AdminDetail } from '@/services/adminService';
import type { OutletRef, OutletSummary } from '@/services/internal/orgViews';
import { rangeLabel } from '@/services/reportRange';
import { CHECKLIST_LABEL } from '@/utils/labels';
import { AccountStatusBadge, CompliancePct, formatDay, KpiGrid, LastActive, MockDataNote, QueryView, RiskBadge } from '@/features/org/OrgBits';
import { ActivityList, OwnershipTimeline, SupervisorTable } from '@/features/org/OrgTables';
import { AdminFormModal, AdminStatusDialog, OutletPickerModal, ReleaseOutletDialog } from './AdminDialogs';

type Dialog = { kind: 'edit' | 'assign' | 'status' } | { kind: 'release'; outlet: OutletRef } | null;

export function OwnerAdminDetailScreen({ adminId }: { adminId: string }) {
  const { range, withRange } = useReportRange();
  const q = useOrgQuery((actor) => getAdminDetail(actor, adminId, range), [adminId, range.from, range.to]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const name = q.data?.admin.name ?? 'Admin';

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
                  <AccountStatusBadge status={q.data.admin.status} />
                </span>
              )}
            </span>
          </span>
        }
        subtitle={`Admin · ${rangeLabel(range)}`}
        crumbs={[{ label: 'Admin Management', href: withRange('/owner/admins') }, { label: name }]}
        actions={
          <>
            <DateRangeFilter />
            {q.data && (
              <>
                <Button variant="secondary" icon={<Pencil />} onClick={() => setDialog({ kind: 'edit' })}>
                  Edit
                </Button>
                <Button variant="secondary" icon={<MapPinned />} disabled={q.data.admin.status !== 'ACTIVE'} onClick={() => setDialog({ kind: 'assign' })}>
                  Assign outlets
                </Button>
                {q.data.admin.status === 'ACTIVE' ? (
                  <Button variant="ghost" icon={<ShieldOff />} onClick={() => setDialog({ kind: 'status' })}>
                    Deactivate
                  </Button>
                ) : (
                  <Button variant="ghost" icon={<Power />} onClick={() => setDialog({ kind: 'status' })}>
                    Activate
                  </Button>
                )}
              </>
            )}
          </>
        }
      />
      <QueryView state={q}>{(d) => <Body d={d} withRange={withRange} onRelease={(outlet) => setDialog({ kind: 'release', outlet })} />}</QueryView>

      {q.data && dialog?.kind === 'edit' && <AdminFormModal admin={q.data.admin} onClose={() => setDialog(null)} />}
      {q.data && dialog?.kind === 'assign' && <OutletPickerModal admin={q.data.admin} onClose={() => setDialog(null)} />}
      {q.data && dialog?.kind === 'status' && (
        <AdminStatusDialog admin={q.data.admin} activate={q.data.admin.status !== 'ACTIVE'} ownedOutlets={q.data.outlets.length} onClose={() => setDialog(null)} />
      )}
      {q.data && dialog?.kind === 'release' && <ReleaseOutletDialog admin={q.data.admin} outlet={dialog.outlet} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Body({ d, withRange, onRelease }: { d: AdminDetail; withRange(href: string): string; onRelease(o: OutletRef): void }) {
  const s = d.stats;
  const a = d.admin;
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Profile">
          <dl className="space-y-3 px-4 py-4 text-sm">
            <Row icon={<Mail />} label="Email" value={a.email} />
            <Row icon={<Phone />} label="Contact number" value={a.phone || '—'} />
            <Row label="Account created" value={formatDay(a.createdAt)} />
            <Row label="Last active" value={<LastActive at={a.lastActiveAt} />} />
            {a.deactivatedAt && <Row label="Deactivated" value={formatDay(a.deactivatedAt)} />}
          </dl>
        </Panel>
        <div className="space-y-3 lg:col-span-2">
          <h2 className="text-sm font-semibold text-ink-soft">Results of the outlets {a.name.split(' ')[0]} owns now</h2>
          <KpiGrid cols={4}>
            <SummaryCard label="Outlets" value={d.outlets.length} icon={<Store />} tone="primary" />
            <SummaryCard label="Supervisors" value={a.supervisors} icon={<UserCog />} tone="primary" hint="Active, across these outlets" />
            <SummaryCard label="Workers" value={a.workers} icon={<Users />} tone="primary" hint="Active" />
            <SummaryCard label="Compliance" value={pct(s.compliance)} icon={<Percent />} tone={s.compliance === null ? 'neutral' : s.compliance >= 85 ? 'success' : s.compliance >= 65 ? 'warning' : 'danger'} hint="Approved on time ÷ due" />
            <SummaryCard label="Tasks due" value={s.due} icon={<ClipboardList />} />
            <SummaryCard label="Approved" value={s.approvedOnTime + s.approvedLate} icon={<CheckCircle2 />} tone="success" hint={`${s.approvedLate} late`} />
            <SummaryCard label="Rejected" value={s.rejected} icon={<XCircle />} tone="danger" />
            <SummaryCard label="Overdue" value={s.overdue} icon={<Clock />} tone="warning" />
            <SummaryCard label="Pending reviews" value={d.pending.assigned} icon={<Hourglass />} tone="info" hint={`${d.pending.overdue} overdue · now`} />
            <SummaryCard label="Unassigned pool" value={d.pending.pool} icon={<Hourglass />} tone={d.pending.pool ? 'warning' : 'neutral'} hint="Waiting for a Supervisor" />
          </KpiGrid>
        </div>
      </div>

      <OwnedOutlets outlets={d.outlets} withRange={withRange} onRelease={onRelease} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={`Actions taken by ${a.name.split(' ')[0]}`} description={`Personally, from the activity log · ${rangeLabel(d.range).toLowerCase()}`}>
          <div className="grid grid-cols-2 gap-px bg-line-soft sm:grid-cols-4">
            {[
              { label: 'SOP versions published', value: d.actions.sopsPublished },
              { label: 'SOP assignments', value: d.actions.sopAssignments },
              { label: 'Review reassignments', value: d.actions.reassignments },
              { label: 'Supervisor changes', value: d.actions.userChanges },
            ].map((k) => (
              <div key={k.label} className="bg-surface px-4 py-3">
                <p className="text-xl font-semibold">{k.value}</p>
                <p className="text-xs text-ink-muted">{k.label}</p>
              </div>
            ))}
          </div>
          <h3 className="border-t border-line px-4 pt-3 text-xs font-medium uppercase tracking-wide text-ink-muted">Recent activity</h3>
          <ActivityList items={d.actions.recent} empty="No actions recorded" />
        </Panel>
        <Panel title="SOP templates" description={`${d.sops.created.length} created by ${a.name.split(' ')[0]} · ${d.sops.activeAssignments} active SOP assignments across owned outlets`}>
          {d.sops.created.length === 0 ? (
            <EmptyState title="No SOP templates created" />
          ) : (
            <ul className="divide-y divide-line-soft">
              {d.sops.created.map((sop) => (
                <li key={sop.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <FileStack className="h-4 w-4 text-ink-muted" />
                  <span className="flex-1">
                    <span className="font-medium">{sop.name}</span>{' '}
                    <span className="text-xs text-ink-muted">
                      {CHECKLIST_LABEL[sop.checklistType as keyof typeof CHECKLIST_LABEL]}
                      {sop.currentVersion ? ` · v${sop.currentVersion}` : ''}
                    </span>
                  </span>
                  <Badge tone={sop.status === 'PUBLISHED' ? 'success' : sop.status === 'DRAFT' ? 'info' : 'neutral'}>{sop.status.charAt(0) + sop.status.slice(1).toLowerCase()}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Supervisors in these outlets" description="Review numbers count only these outlets. Click a Supervisor for details (read-only).">
        <SupervisorTable rows={d.supervisors} hrefFor={(id) => withRange(`/owner/supervisors/${id}`)} outletHref={(id) => withRange(`/owner/outlets/${id}`)} caption="Supervisors" />
      </Panel>

      <Panel title="Outlet ownership timeline" description="Every outlet this Admin has held. History stays with each outlet after it moves.">
        <OwnershipTimeline periods={d.timeline} perspective="admin" outletHref={(id) => withRange(`/owner/outlets/${id}`)} />
      </Panel>

      <MockDataNote />
    </div>
  );
}

function Row({ icon, label, value }: { icon?: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      {icon && <span className="mt-0.5 text-ink-muted [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
      <div className="min-w-0">
        <dt className="text-xs text-ink-muted">{label}</dt>
        <dd className="mt-0.5 break-words">{value}</dd>
      </div>
    </div>
  );
}

function OwnedOutlets({ outlets, withRange, onRelease }: { outlets: OutletSummary[]; withRange(href: string): string; onRelease(o: OutletRef): void }) {
  const columns: Column<OutletSummary>[] = [
    {
      key: 'name',
      header: 'Outlet',
      cell: (o) => (
        <Link href={withRange(`/owner/outlets/${o.id}`)} className="hover:text-primary">
          <span className="font-medium">{o.name}</span> <span className="text-ink-muted">– {o.area}</span>
        </Link>
      ),
    },
    { key: 'city', header: 'City', cell: (o) => o.city },
    { key: 'sup', header: 'Supervisors', align: 'right', cell: (o) => <span className="tabular-nums">{o.supervisors}</span> },
    { key: 'wrk', header: 'Workers', align: 'right', cell: (o) => <span className="tabular-nums">{o.workers}</span> },
    { key: 'comp', header: 'Compliance', align: 'right', cell: (o) => <CompliancePct value={o.stats.compliance} /> },
    { key: 'over', header: 'Overdue', align: 'right', cell: (o) => <span className="tabular-nums">{o.stats.overdue}</span> },
    { key: 'pend', header: 'Pending', align: 'right', cell: (o) => <span className="tabular-nums">{o.pending.assigned + o.pending.pool}</span> },
    { key: 'risk', header: 'Risk', cell: (o) => <RiskBadge level={o.band} /> },
    {
      key: 'release',
      header: <span className="sr-only">Release</span>,
      align: 'right',
      cell: (o) => (
        <Button size="sm" variant="ghost" onClick={() => onRelease(o)}>
          Release
        </Button>
      ),
    },
  ];
  return (
    <Panel title="Assigned outlets" description="Owned exclusively by this Admin. Release one to leave it unassigned, or assign it to another Admin to move it.">
      <DataTable
        rows={outlets}
        columns={columns}
        rowKey={(o) => o.id}
        caption="Assigned outlets"
        empty={<EmptyState title="No outlets" message="Use “Assign outlets” to give this Admin outlets." />}
        mobileCard={(o) => (
          <div className="flex items-center justify-between gap-3">
            <Link href={withRange(`/owner/outlets/${o.id}`)} className="font-medium">
              {o.name} – {o.area}
            </Link>
            <div className="flex items-center gap-2">
              <CompliancePct value={o.stats.compliance} />
              <Button size="sm" variant="ghost" onClick={() => onRelease(o)}>
                Release
              </Button>
            </div>
          </div>
        )}
      />
    </Panel>
  );
}
