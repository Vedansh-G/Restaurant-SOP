'use client';

import { ArrowRight, Camera, CircleDot, Clock } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/States';
import type { ActivityView, OwnershipPeriod, SubmissionView, SupervisorPerformance, WorkerPerformance } from '@/services/internal/orgViews';
import { formatMinutes } from '@/utils/compliance';
import { formatDateTime } from '@/utils/date';
import { CHECKLIST_LABEL, SHIFT_SHORT, type Tone } from '@/utils/labels';
import { SubmissionDetailDrawer } from '@/features/reviews/SubmissionReview';
import { AccountStatusBadge, CompliancePct, formatDay, LastActive, OutletChips, PersonCell } from './OrgBits';

/** Tables and lists shared by the Owner screens (and the Admin screens in Phase 4). */

// ---------- Supervisors ----------

export function SupervisorTable({
  rows,
  hrefFor,
  outletHref,
  showOutlets = true,
  caption,
}: {
  rows: SupervisorPerformance[];
  hrefFor(id: string): string;
  outletHref?(id: string): string;
  showOutlets?: boolean;
  caption: string;
}) {
  const router = useRouter();
  const columns: Column<SupervisorPerformance>[] = [
    { key: 'name', header: 'Supervisor', cell: (s) => <PersonCell name={s.name} sub={s.email} /> },
    ...(showOutlets ? [{ key: 'outlets', header: 'Outlets', cell: (s: SupervisorPerformance) => <OutletChips outlets={s.outlets} max={2} hrefFor={outletHref} empty="No outlet" /> }] : []),
    { key: 'rev', header: 'Reviewed', align: 'right', cell: (s) => <span className="tabular-nums">{s.review.reviewed}</span> },
    { key: 'app', header: 'Approved', align: 'right', className: 'hidden 2xl:table-cell', cell: (s) => <span className="tabular-nums">{s.review.approved}</span> },
    { key: 'rej', header: 'Rejected', align: 'right', cell: (s) => <span className="tabular-nums">{s.review.rejected}</span> },
    {
      key: 'pending',
      header: 'Pending',
      align: 'right',
      cell: (s) => (
        <span className="whitespace-nowrap tabular-nums">
          {s.pending.assigned}
          {s.pending.overdue > 0 && <span className="ml-1 text-xs font-medium text-danger">({s.pending.overdue} overdue)</span>}
        </span>
      ),
    },
    { key: 'avg', header: 'Avg review time', align: 'right', cell: (s) => <span className="whitespace-nowrap tabular-nums">{formatMinutes(s.review.avgReviewMinutes)}</span> },
    { key: 'last', header: 'Last active', cell: (s) => <LastActive at={s.lastActiveAt} /> },
    { key: 'status', header: 'Status', cell: (s) => <AccountStatusBadge status={s.status} /> },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(s) => s.id}
      onRowClick={(s) => router.push(hrefFor(s.id))}
      caption={caption}
      empty={<EmptyState title="No Supervisors" message="No Supervisor is assigned here right now." />}
      mobileCard={(s) => (
        <div className="flex items-center justify-between gap-3">
          <PersonCell name={s.name} sub={`${s.review.reviewed} reviewed · avg ${formatMinutes(s.review.avgReviewMinutes)}`} />
          <div className="text-right text-sm">
            <p className="tabular-nums">{s.pending.assigned} pending</p>
            <AccountStatusBadge status={s.status} />
          </div>
        </div>
      )}
    />
  );
}

// ---------- Workers ----------

export function WorkerTable({ rows, hrefFor, showOutlet = false }: { rows: (WorkerPerformance & { outlet?: { name: string; area: string } })[]; hrefFor?(id: string): string | null; showOutlet?: boolean }) {
  const router = useRouter();
  const columns: Column<WorkerPerformance>[] = [
    { key: 'name', header: 'Worker', cell: (w) => <PersonCell name={w.name} sub={`${w.employeeId} · ${w.jobTitle}`} /> },
    ...(showOutlet ? [{ key: 'outlet', header: 'Outlet', cell: (w: WorkerPerformance & { outlet?: { name: string; area: string } }) => <span className="whitespace-nowrap">{w.outlet ? `${w.outlet.name} – ${w.outlet.area}` : '—'}</span> }] : []),
    { key: 'shift', header: 'Shift', cell: (w) => SHIFT_SHORT[w.shift as keyof typeof SHIFT_SHORT] ?? w.shift },
    { key: 'tasks', header: 'Tasks', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.scheduled}</span> },
    { key: 'app', header: 'Approved', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.approvedOnTime + w.stats.approvedLate}</span> },
    { key: 'await', header: 'Awaiting', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.awaitingReview}</span> },
    { key: 'rej', header: 'Rejected', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.rejected}</span> },
    { key: 'over', header: 'Overdue', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.overdue}</span> },
    { key: 'comp', header: 'Compliance', align: 'right', cell: (w) => <CompliancePct value={w.stats.compliance} /> },
    { key: 'status', header: 'Status', cell: (w) => <AccountStatusBadge status={w.status} /> },
    { key: 'last', header: 'Last active', cell: (w) => <LastActive at={w.lastActiveAt} /> },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(w) => w.id}
      onRowClick={hrefFor ? (w) => { const href = hrefFor(w.id); if (href) router.push(href); } : undefined}
      caption="Workers"
      empty={<EmptyState title="No Workers" />}
      mobileCard={(w) => (
        <div className="flex items-center justify-between gap-3">
          <PersonCell name={w.name} sub={`${w.employeeId} · ${w.stats.overdue} overdue · ${w.stats.rejected} rejected`} />
          <CompliancePct value={w.stats.compliance} />
        </div>
      )}
    />
  );
}

// ---------- Submissions ----------

const SUB_STATE: Record<SubmissionView['state'], { label: string; tone: Tone }> = {
  AWAITING_SYNC: { label: 'Waiting for sync', tone: 'info' },
  PENDING_REVIEW: { label: 'Pending review', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};

export function SubmissionStateBadge({ state }: { state: SubmissionView['state'] }) {
  return <Badge tone={SUB_STATE[state].tone}>{SUB_STATE[state].label}</Badge>;
}

export function SubmissionTable({ rows, showOutlet = false, caption }: { rows: SubmissionView[]; showOutlet?: boolean; caption: string }) {
  const [open, setOpen] = useState<SubmissionView | null>(null);
  const columns: Column<SubmissionView>[] = [
    {
      key: 'task',
      header: 'Task',
      cell: (s) => (
        <span className="flex items-center gap-2">
          {s.photoUrl ? <Camera className="h-4 w-4 shrink-0 text-ink-muted" aria-label="Has photo" /> : <span className="w-4" />}
          <span className="min-w-0">
            <span className="block truncate font-medium">{s.taskTitle}</span>
            <span className="block truncate text-xs text-ink-muted">
              {s.sopName} · {CHECKLIST_LABEL[s.checklistType]}
              {s.attempt > 1 && ` · attempt ${s.attempt}`}
            </span>
          </span>
        </span>
      ),
    },
    ...(showOutlet ? [{ key: 'outlet', header: 'Outlet', cell: (s: SubmissionView) => `${s.outlet.name} – ${s.outlet.area}` }] : []),
    { key: 'worker', header: 'Worker', cell: (s) => s.worker.name },
    {
      key: 'captured',
      header: 'Submitted',
      cell: (s) => (
        <span className="whitespace-nowrap">
          {formatDateTime(s.capturedAt)}
          {s.late && <span className="ml-1 text-xs font-medium text-warning">late</span>}
        </span>
      ),
    },
    { key: 'state', header: 'Status', cell: (s) => <SubmissionStateBadge state={s.state} /> },
    {
      key: 'who',
      header: 'Reviewer',
      cell: (s) => (s.reviewer ? s.reviewer.name : s.state === 'PENDING_REVIEW' ? <span className="text-ink-muted">{s.assignedTo ? `With ${s.assignedTo.name}` : 'Unassigned pool'}</span> : <span className="text-ink-muted">—</span>),
    },
  ];
  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(s) => s.id}
        onRowClick={(s) => setOpen(s)}
        caption={caption}
        empty={<EmptyState title="No submissions in this period" />}
        mobileCard={(s) => (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{s.taskTitle}</p>
              <p className="text-xs text-ink-muted">
                {s.worker.name} · {formatDateTime(s.capturedAt)}
              </p>
            </div>
            <SubmissionStateBadge state={s.state} />
          </div>
        )}
      />
      {open && <SubmissionDrawer sub={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/**
 * Submission details with evidence, earlier attempts and assignment history. Approve/reject appears
 * only for the Supervisor it is assigned to, and reassign only for the outlet's Admin; the service
 * decides both and re-checks them on submit.
 */
export function SubmissionDrawer({ sub, onClose }: { sub: SubmissionView; onClose(): void }) {
  return <SubmissionDetailDrawer submissionId={sub.id} preview={sub} onClose={onClose} />;
}

// ---------- ownership timeline ----------

export function OwnershipTimeline({ periods, perspective, outletHref, adminHref }: { periods: OwnershipPeriod[]; perspective: 'outlet' | 'admin'; outletHref?(id: string): string; adminHref?(id: string): string }) {
  if (periods.length === 0) return <EmptyState title="No ownership records" />;
  return (
    <ol className="relative space-y-0 px-4 py-4">
      {periods.map((p, i) => {
        const current = p.endedAt === null;
        const subject =
          perspective === 'outlet' ? (
            adminHref ? <Link href={adminHref(p.admin.id)} className="font-medium hover:text-primary">{p.admin.name}</Link> : <span className="font-medium">{p.admin.name}</span>
          ) : outletHref ? (
            <Link href={outletHref(p.outlet.id)} className="font-medium hover:text-primary">
              {p.outlet.name} – {p.outlet.area}
            </Link>
          ) : (
            <span className="font-medium">
              {p.outlet.name} – {p.outlet.area}
            </span>
          );
        return (
          <li key={p.id} className="relative flex gap-3 pb-5 last:pb-0">
            {i < periods.length - 1 && <span className="absolute top-5 bottom-0 left-[7px] w-px bg-line" aria-hidden />}
            <CircleDot className={`relative mt-0.5 h-4 w-4 shrink-0 ${current ? 'text-success' : 'text-ink-muted'}`} />
            <div className="min-w-0 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                {subject}
                {current ? <Badge tone="success">Current</Badge> : <Badge tone="neutral">{p.endReason === 'RELEASED' ? 'Released' : 'Moved away'}</Badge>}
              </p>
              <p className="mt-0.5 text-ink-soft">
                {formatDay(p.startedAt)} → {p.endedAt ? formatDay(p.endedAt) : 'now'}
              </p>
              <p className="mt-0.5 text-xs text-ink-muted">
                {p.previousAdmin ? `Moved from ${p.previousAdmin.name}` : 'Assigned'} by {p.assignedBy.name}
                {p.nextAdmin && (
                  <>
                    {' '}
                    · then moved <ArrowRight className="inline h-3 w-3" /> {p.nextAdmin.name}
                  </>
                )}
                {p.endReason === 'RELEASED' && ' · then released (no Admin)'}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------- activity ----------

export function ActivityList({ items, empty = 'No recent activity' }: { items: ActivityView[]; empty?: string }) {
  if (items.length === 0) return <EmptyState title={empty} />;
  return (
    <ul className="divide-y divide-line-soft">
      {items.map((a) => (
        <li key={a.id} className="flex items-start gap-3 px-4 py-3 text-sm">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <p>{a.summary}</p>
            <p className="mt-0.5 text-xs text-ink-muted">
              {a.actor.name} · {formatDateTime(a.at)}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
