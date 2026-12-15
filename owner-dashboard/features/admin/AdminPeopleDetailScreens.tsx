'use client';

import { ArrowRightLeft, CheckCircle2, ClipboardList, Clock, Mail, Pencil, Percent, Phone, Power, Store, XCircle } from 'lucide-react';
import { useState } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { useToast } from '@/components/ui/Toast';
import { ChartPanel } from '@/components/ui/charts/ChartPanel';
import { TrendLineChart } from '@/components/ui/charts/Charts';
import { SERIES, pct, shortDate } from '@/components/ui/charts/chartTheme';
import { OwnerSupervisorDetailScreen } from '@/features/owner/OwnerSupervisorDetailScreen';
import { AccountStatusBadge, formatDay, KpiGrid, LastActive, MockDataNote, QueryView } from '@/features/org/OrgBits';
import { ActivityList, SubmissionTable } from '@/features/org/OrgTables';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { Avatar } from '@/features/workers/Avatar';
import { useActorId, useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { rangeLabel } from '@/services/reportRange';
import { getSupervisorManagement, getWorkerDetail, setSupervisorStatus, setWorkerStatus, type WorkerDetail } from '@/services/userService';
import type { SupervisorDetail } from '@/services/supervisorService';
import type { Shift } from '@/types/model';
import { SHIFT_SHORT } from '@/utils/labels';
import { SupervisorFormModal, SupervisorOutletModal, TransferWorkerModal, WorkerFormModal } from './PeopleDialogs';

// ---------- Worker ----------

export function AdminWorkerDetailScreen({ workerId }: { workerId: string }) {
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
              {q.data && (
                <span className="ml-3 align-middle">
                  <AccountStatusBadge status={q.data.worker.status} />
                </span>
              )}
            </span>
          </span>
        }
        subtitle={q.data ? `${q.data.worker.employeeId} · ${q.data.worker.outlet.name} – ${q.data.worker.outlet.area} · ${rangeLabel(range)}` : rangeLabel(range)}
        crumbs={[{ label: 'User Management', href: withRange('/admin/users?tab=workers') }, { label: name }]}
        actions={<DateRangeFilter />}
      />
      <QueryView state={q}>{(d) => <WorkerBody d={d} />}</QueryView>
    </div>
  );
}

function WorkerBody({ d }: { d: WorkerDetail }) {
  const actorId = useActorId();
  const toast = useToast();
  const [dialog, setDialog] = useState<'edit' | 'transfer' | 'status' | null>(null);
  const w = d.worker;
  const s = d.stats;
  const active = w.status === 'ACTIVE';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setDialog('edit')}>
          Edit
        </Button>
        <Button variant="secondary" icon={<ArrowRightLeft className="h-4 w-4" />} onClick={() => setDialog('transfer')} disabled={d.transferTargets.length === 0}>
          Transfer
        </Button>
        <Button variant={active ? 'danger' : 'secondary'} icon={<Power className="h-4 w-4" />} onClick={() => setDialog('status')}>
          {active ? 'Deactivate' : 'Activate'}
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Profile">
          <dl className="space-y-3 px-4 py-4 text-sm">
            <Row icon={<Mail className="h-4 w-4" />} label="Email" value={w.email} />
            <Row icon={<Phone className="h-4 w-4" />} label="Contact number" value={w.phone || '—'} />
            <Row icon={<Store className="h-4 w-4" />} label="Outlet" value={`${w.outlet.name} – ${w.outlet.area}`} />
            <Row label="Job title · shift" value={`${w.jobTitle} · ${SHIFT_SHORT[w.shift as Shift] ?? w.shift}`} />
            <Row label="Joined" value={formatDay(w.joinedAt)} />
            <Row label="Last active" value={<LastActive at={w.lastActiveAt} />} />
            {w.deactivatedAt && <Row label="Deactivated" value={formatDay(w.deactivatedAt)} />}
          </dl>
        </Panel>
        <div className="lg:col-span-2">
          <KpiGrid cols={3}>
            <SummaryCard label="Compliance" value={pct(s.compliance)} icon={<Percent />} tone={s.compliance === null ? 'neutral' : s.compliance >= 85 ? 'success' : s.compliance >= 65 ? 'warning' : 'danger'} hint="Approved on time ÷ due" />
            <SummaryCard label="Tasks due" value={s.due} icon={<ClipboardList />} hint={`${s.scheduled} scheduled`} />
            <SummaryCard label="Approved" value={s.approvedOnTime + s.approvedLate} icon={<CheckCircle2 />} tone="success" hint={`${s.approvedLate} late`} />
            <SummaryCard label="Awaiting review" value={s.awaitingReview} icon={<Clock />} tone="info" />
            <SummaryCard label="Rejected" value={s.rejected} icon={<XCircle />} tone="danger" />
            <SummaryCard label="Overdue" value={s.overdue} icon={<Clock />} tone="warning" />
          </KpiGrid>
        </div>
      </div>

      <ChartPanel title="Daily compliance" table={{ columns: ['Date', 'Compliance', 'Due'], rows: d.trend.map((p) => [shortDate(p.date), pct(p.compliance), p.due]) }}>
        <TrendLineChart data={d.trend as never} series={[{ key: 'compliance', label: 'Compliance', color: SERIES[0] }]} unit="%" yMax={100} thresholds={[{ y: 85, label: '85%' }, { y: 65, label: '65%' }]} />
      </ChartPanel>

      <Panel title="Submissions" description={d.submissionTotal > d.submissions.length ? `Latest ${d.submissions.length} of ${d.submissionTotal} in the period` : 'In the period, latest first'}>
        <SubmissionTable rows={d.submissions} caption="Worker submissions" />
      </Panel>

      <Panel title="Account history">
        <ActivityList items={d.activity} empty="No account changes recorded" />
      </Panel>
      <MockDataNote />

      {dialog === 'edit' && (
        <WorkerFormModal worker={{ id: w.id, name: w.name, email: w.email, phone: w.phone, jobTitle: w.jobTitle, shift: w.shift as Shift }} outlets={[w.outlet]} onClose={() => setDialog(null)} />
      )}
      {dialog === 'transfer' && <TransferWorkerModal worker={w} targets={d.transferTargets} onClose={() => setDialog(null)} />}
      {dialog === 'status' && (
        <ConfirmDialog
          title={active ? `Deactivate ${w.name}?` : `Activate ${w.name}?`}
          message={active ? 'They will no longer be able to sign in to the worker app. Their tasks, photos and review history are kept.' : 'They can sign in again.'}
          confirmLabel={active ? 'Deactivate' : 'Activate'}
          tone={active ? 'danger' : 'primary'}
          onConfirm={async () => {
            await setWorkerStatus(actorId, w.id, !active);
            toast.show('success', active ? 'Worker deactivated' : 'Worker activated');
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function Row({ icon, label, value }: { icon?: React.ReactNode; label: string; value: React.ReactNode }) {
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

// ---------- Supervisor (Admin view = shared Supervisor page + management actions) ----------

export function AdminSupervisorDetailScreen({ supervisorId }: { supervisorId: string }) {
  return <OwnerSupervisorDetailScreen supervisorId={supervisorId} mode="admin" manage={(d) => <SupervisorActions d={d} />} />;
}

function SupervisorActions({ d }: { d: SupervisorDetail }) {
  const actorId = useActorId();
  const toast = useToast();
  const m = useOrgQuery((actor) => getSupervisorManagement(actor, d.supervisor.id), [d.supervisor.id]);
  const [dialog, setDialog] = useState<'edit' | 'add' | 'remove' | 'status' | null>(null);
  const s = d.supervisor;
  const active = s.status === 'ACTIVE';
  if (!m.data) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setDialog('edit')}>
          Edit
        </Button>
        <Button variant="secondary" icon={<Store className="h-4 w-4" />} onClick={() => setDialog('add')} disabled={m.data.addable.length === 0}>
          Add to outlet
        </Button>
        <Button variant="secondary" icon={<Store className="h-4 w-4" />} onClick={() => setDialog('remove')} disabled={m.data.myOutlets.length === 0}>
          Remove from outlet
        </Button>
        <Button variant={active ? 'danger' : 'secondary'} icon={<Power className="h-4 w-4" />} onClick={() => setDialog('status')} disabled={m.data.shared}>
          {active ? 'Deactivate' : 'Activate'}
        </Button>
      </div>
      {m.data.shared && <p className="text-xs text-ink-muted">This Supervisor also works at another Admin’s outlet. You can remove them from your outlets, but you can’t deactivate the account.</p>}
      {dialog === 'edit' && <SupervisorFormModal supervisor={s} outlets={m.data.myOutlets} onClose={() => setDialog(null)} />}
      {(dialog === 'add' || dialog === 'remove') && (
        <SupervisorOutletModal supervisor={s} mode={dialog} outlets={dialog === 'add' ? m.data.addable : m.data.myOutlets} onClose={() => setDialog(null)} />
      )}
      {dialog === 'status' && (
        <ConfirmDialog
          title={active ? `Deactivate ${s.name}?` : `Activate ${s.name}?`}
          message={
            active
              ? `Their ${s.pending.assigned} pending review${s.pending.assigned === 1 ? '' : 's'} go back to the outlet pool and they leave the review rotation. Completed reviews keep their name.`
              : 'They rejoin the review rotation of their outlets.'
          }
          confirmLabel={active ? 'Deactivate' : 'Activate'}
          tone={active ? 'danger' : 'primary'}
          onConfirm={async () => {
            await setSupervisorStatus(actorId, s.id, !active);
            toast.show('success', active ? 'Supervisor deactivated' : 'Supervisor activated');
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
