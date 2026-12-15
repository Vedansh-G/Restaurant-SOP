'use client';

import { AlertTriangle, CheckCircle2, ClipboardCheck, Clock, Inbox, RotateCcw, Store, Timer, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { SearchInput, Select } from '@/components/ui/FilterControls';
import { EmptyState } from '@/components/ui/States';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { pct } from '@/components/ui/charts/chartTheme';
import { DecisionTable } from '@/features/admin/AdminScreens';
import { KpiGrid, MockDataNote, PersonCell, QueryView, RiskBadge } from '@/features/org/OrgBits';
import { WorkerTable } from '@/features/org/OrgTables';
import { OwnerSupervisorDetailScreen } from '@/features/owner/OwnerSupervisorDetailScreen';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { SubmissionDetailDrawer } from '@/features/reviews/SubmissionReview';
import { useReadyAccess } from '@/features/auth/AccessProvider';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { REVIEW_OVERDUE_THRESHOLD_MINUTES } from '@/config/reviewPolicy';
import type { DecisionView, PendingView } from '@/services/internal/orgViews';
import { presetRange, rangeLabel } from '@/services/reportRange';
import { getMyQueue, getMyReviewHistory, getSupervisorHome, type MyQueue } from '@/services/reviewQueueService';
import { listWorkers } from '@/services/userService';
import { formatMinutes } from '@/utils/compliance';
import { formatDateTime, relativeTime } from '@/utils/date';
import { CHECKLIST_LABEL } from '@/utils/labels';

/**
 * Supervisor area (ARCHITECTURE.md §6). A Supervisor sees the outlets they are assigned to and
 * decides only the submissions assigned to them right now; the service refuses anything else.
 */

// ---------- dashboard ----------

export function SupervisorHomeScreen() {
  const access = useReadyAccess();
  const week = presetRange('7d');
  const q = useOrgQuery((actor) => getSupervisorHome(actor, week), [week.from, week.to]);
  const [open, setOpen] = useState<PendingView | DecisionView | null>(null);
  const first = access.user.name.split(' ')[0];
  return (
    <div className="space-y-6">
      <PageHeader title={`Hello, ${first}`} subtitle="Your outlets and reviews today" />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            {d.queue.total > 0 ? (
              <div className={`flex flex-col gap-2 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center ${d.queue.overdue ? 'border-danger/30 bg-danger-soft' : 'border-line bg-surface'}`}>
                {d.queue.overdue ? <AlertTriangle className="h-4 w-4 shrink-0 text-danger" /> : <Inbox className="h-4 w-4 shrink-0 text-primary" />}
                <p className="flex-1">
                  <span className="font-medium">
                    {d.queue.total} submission{d.queue.total > 1 ? 's' : ''} waiting for your review
                  </span>
                  {d.queue.overdue > 0 && <span className="text-danger"> · {d.queue.overdue} overdue</span>}
                  {d.queue.oldestAssignedAt && <span className="text-ink-soft"> · oldest {relativeTime(d.queue.oldestAssignedAt)}</span>}
                </p>
                <Link href="/supervisor/reviews" className="font-medium text-primary hover:underline">
                  Start reviewing
                </Link>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
                <CheckCircle2 className="h-4 w-4 text-success" /> You’re all caught up. New submissions are assigned to you by rotation.
              </div>
            )}

            <KpiGrid cols={5}>
              <SummaryCard label="Waiting for you" value={d.queue.total} icon={<Inbox />} tone="info" hint={d.queue.overdue ? `${d.queue.overdue} overdue` : 'None overdue'} />
              <SummaryCard label="Reviewed today" value={d.today.reviewed} icon={<ClipboardCheck />} tone="primary" hint={`${d.today.approved} approved · ${d.today.rejected} rejected`} />
              <SummaryCard label="Reviewed, 7 days" value={d.week.reviewed} icon={<ClipboardCheck />} hint={`${d.week.rejected} rejected`} />
              <SummaryCard label="Avg review time" value={formatMinutes(d.week.avgReviewMinutes)} icon={<Timer />} hint="Last 7 days" />
              <SummaryCard label="Outlets" value={d.outlets.length} icon={<Store />} tone="primary" hint="Assigned to you" />
            </KpiGrid>

            <Panel title="Your outlets today" description="Today’s checklist tasks at each outlet you review for">
              {d.outlets.length === 0 ? (
                <EmptyState title="No outlets assigned" message="An Admin adds you to an outlet; until then nothing is assigned to you." />
              ) : (
                <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                  {d.outlets.map((o) => (
                    <li key={o.outlet.id} className="rounded-xl border border-line p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">
                            {o.outlet.name} – {o.outlet.area}
                          </p>
                          <p className="text-xs text-ink-muted">Admin: {o.admin?.name ?? 'none assigned'}</p>
                        </div>
                        <RiskBadge level={o.band} />
                      </div>
                      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                        <div>
                          <dt className="text-xs text-ink-muted">Compliance</dt>
                          <dd className="font-semibold tabular-nums">{pct(o.today.compliance)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-muted">Due · done</dt>
                          <dd className="tabular-nums">
                            {o.today.due} · {o.today.approvedOnTime + o.today.approvedLate}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-muted">With you</dt>
                          <dd className={`tabular-nums ${o.mine.overdue ? 'font-medium text-danger' : ''}`}>{o.mine.assigned}</dd>
                        </div>
                      </dl>
                      <p className="mt-2 text-xs text-ink-muted">
                        {o.activeSupervisors === 1 ? 'You are the only active Supervisor here' : `${o.activeSupervisors} active Supervisors share reviews here`}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <div className="grid gap-6 xl:grid-cols-2">
              <Panel title="Next in your queue" description="Oldest first">
                {d.next.length === 0 ? (
                  <EmptyState title="Nothing waiting" />
                ) : (
                  <ul className="divide-y divide-line-soft">
                    {d.next.map((p) => (
                      <li key={p.id}>
                        <button type="button" onClick={() => setOpen(p)} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-sm hover:bg-canvas">
                          <PersonCell name={p.taskTitle} sub={`${p.worker.name} · ${p.outlet.name} – ${p.outlet.area}`} />
                          <span className={`shrink-0 text-xs ${p.overdue ? 'font-medium text-danger' : 'text-ink-muted'}`}>{relativeTime(p.assignedAt)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel title="Your recent decisions" description="Last 7 days">
                {d.recent.length === 0 ? (
                  <EmptyState title="No decisions yet" />
                ) : (
                  <ul className="divide-y divide-line-soft">
                    {d.recent.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => setOpen(r)} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-sm hover:bg-canvas">
                          <PersonCell name={r.taskTitle} sub={`${r.worker.name} · ${r.decidedAt ? formatDateTime(r.decidedAt) : ''}`} />
                          {r.state === 'APPROVED' ? <Badge tone="success">Approved</Badge> : <Badge tone="danger">Rejected</Badge>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
            <MockDataNote />
          </div>
        )}
      </QueryView>
      {open && <SubmissionDetailDrawer submissionId={open.id} preview={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

// ---------- review queue ----------

type QueueItem = MyQueue['items'][number];

export function SupervisorReviewsScreen() {
  const q = useOrgQuery((actor) => getMyQueue(actor), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const [outlet, setOutlet] = useState('ALL');
  const [only, setOnly] = useState<'ALL' | 'OVERDUE' | 'RESUBMITTED'>('ALL');
  const rows = useMemo(
    () => (q.data?.items ?? []).filter((i) => (outlet === 'ALL' || i.outlet.id === outlet) && (only === 'ALL' || (only === 'OVERDUE' ? i.overdue : i.previousAttempts > 0))),
    [q.data, outlet, only],
  );
  const open = rows.find((r) => r.id === openId) ?? q.data?.items.find((r) => r.id === openId);

  function openNext() {
    const next = rows.find((r) => r.id !== openId);
    setOpenId(next ? next.id : null);
  }

  const columns: Column<QueueItem>[] = [
    {
      key: 'task',
      header: 'Task',
      cell: (i) => <PersonCell name={i.taskTitle} sub={`${i.sopName} · ${CHECKLIST_LABEL[i.checklistType]}`} />,
    },
    { key: 'worker', header: 'Worker', cell: (i) => i.worker.name },
    { key: 'outlet', header: 'Outlet', cell: (i) => <span className="whitespace-nowrap">{i.outlet.name} – {i.outlet.area}</span> },
    {
      key: 'attempt',
      header: 'Attempt',
      cell: (i) =>
        i.previousAttempts > 0 ? (
          <span className="flex items-center gap-1 whitespace-nowrap text-warning">
            <RotateCcw className="h-3.5 w-3.5" /> Resubmission #{i.attempt}
          </span>
        ) : (
          'First'
        ),
    },
    {
      key: 'captured',
      header: 'Captured',
      className: 'hidden xl:table-cell',
      cell: (i) => (
        <span className="whitespace-nowrap">
          {formatDateTime(i.capturedAt)}
          {i.late && <span className="ml-1 text-xs text-warning">late</span>}
        </span>
      ),
    },
    {
      key: 'waiting',
      header: 'Waiting',
      cell: (i) => (
        <span className={`whitespace-nowrap ${i.overdue ? 'font-medium text-danger' : ''}`} title={formatDateTime(i.assignedAt)}>
          {relativeTime(i.assignedAt)}
          {i.overdue && ' · overdue'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Pending Reviews" subtitle="Submissions assigned to you, oldest first" />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            <KpiGrid cols={3}>
              <SummaryCard label="Waiting for you" value={d.counts.total} icon={<Inbox />} tone="info" />
              <SummaryCard label="Overdue" value={d.counts.overdue} icon={<Clock />} tone={d.counts.overdue ? 'danger' : 'neutral'} hint={`Waiting over ${REVIEW_OVERDUE_THRESHOLD_MINUTES / 60} h`} />
              <SummaryCard label="Resubmissions" value={d.items.filter((i) => i.previousAttempts > 0).length} icon={<RotateCcw />} tone="warning" hint="Rejected before" />
            </KpiGrid>
            <Panel
              title={`Queue (${rows.length})`}
              description="Open an item to see the photo and its history, then approve or reject. After a decision the next item opens."
              actions={
                <div className="flex flex-wrap gap-2">
                  <Select value={outlet} onChange={setOutlet} label="Outlet" className="w-52" options={[{ value: 'ALL', label: 'All my outlets' }, ...d.outlets.map((o) => ({ value: o.id, label: `${o.name} – ${o.area}` }))]} />
                  <Select<'ALL' | 'OVERDUE' | 'RESUBMITTED'>
                    value={only}
                    onChange={setOnly}
                    label="Show"
                    className="w-40"
                    options={[
                      { value: 'ALL', label: 'All' },
                      { value: 'OVERDUE', label: 'Overdue' },
                      { value: 'RESUBMITTED', label: 'Resubmissions' },
                    ]}
                  />
                </div>
              }
            >
              <DataTable
                rows={rows}
                columns={columns}
                rowKey={(i) => i.id}
                onRowClick={(i) => setOpenId(i.id)}
                caption="Your review queue"
                empty={<EmptyState title="Nothing to review" message="New submissions at your outlets are shared between their active Supervisors in turn." />}
                mobileCard={(i) => (
                  <div className="flex items-center justify-between gap-3">
                    <PersonCell name={i.taskTitle} sub={`${i.worker.name} · ${i.outlet.name} – ${i.outlet.area}`} />
                    <span className={`shrink-0 text-xs ${i.overdue ? 'font-medium text-danger' : 'text-ink-muted'}`}>{relativeTime(i.assignedAt)}</span>
                  </div>
                )}
              />
            </Panel>
            <MockDataNote>Only items assigned to you appear here. Items in an outlet’s unassigned pool are handled by its Admin.</MockDataNote>
          </div>
        )}
      </QueryView>
      {openId && <SubmissionDetailDrawer key={openId} submissionId={openId} preview={open} onClose={() => setOpenId(null)} onDone={openNext} />}
    </div>
  );
}

// ---------- history ----------

export function SupervisorHistoryScreen() {
  const { range } = useReportRange();
  const q = useOrgQuery((actor) => getMyReviewHistory(actor, range), [range.from, range.to]);
  const [open, setOpen] = useState<DecisionView | null>(null);
  const [result, setResult] = useState<'ALL' | 'APPROVED' | 'REJECTED'>('ALL');
  const [search, setSearch] = useState('');
  const rows = (q.data?.decisions ?? []).filter((r) => {
    const needle = search.trim().toLowerCase();
    return (result === 'ALL' || r.state === result) && (!needle || `${r.taskTitle} ${r.worker.name} ${r.outlet.name}`.toLowerCase().includes(needle));
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Review History" subtitle={`Your decisions · ${rangeLabel(range)}`} actions={<DateRangeFilter />} />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            <KpiGrid cols={4}>
              <SummaryCard label="Reviewed" value={d.stats.reviewed} icon={<ClipboardCheck />} tone="primary" />
              <SummaryCard label="Approved" value={d.stats.approved} icon={<CheckCircle2 />} tone="success" />
              <SummaryCard label="Rejected" value={d.stats.rejected} icon={<XCircle />} tone="danger" hint={d.stats.reviewed ? `${Math.round((d.stats.rejected / d.stats.reviewed) * 100)}% of reviews` : undefined} />
              <SummaryCard label="Avg review time" value={formatMinutes(d.stats.avgReviewMinutes)} icon={<Timer />} hint="From reaching you to decision" />
            </KpiGrid>
            <Panel
              title={`Decisions (${rows.length})`}
              description="Decisions can’t be changed. A rejected task can be resubmitted by the Worker as a new attempt."
              actions={
                <div className="flex flex-wrap gap-2">
                  <SearchInput value={search} onChange={setSearch} label="Search decisions" placeholder="Task, worker or outlet…" />
                  <Select<'ALL' | 'APPROVED' | 'REJECTED'> value={result} onChange={setResult} label="Result" className="w-36" options={[{ value: 'ALL', label: 'Any result' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' }]} />
                </div>
              }
            >
              <DecisionTable rows={rows} caption="Your decisions" showReviewer={false} onOpen={(r) => setOpen(r)} />
            </Panel>
            <MockDataNote>Shows decisions at the outlets you are assigned to now.</MockDataNote>
          </div>
        )}
      </QueryView>
      {open && <SubmissionDetailDrawer submissionId={open.id} preview={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

// ---------- performance ----------

export function SupervisorPerformanceScreen() {
  const access = useReadyAccess();
  return <OwnerSupervisorDetailScreen supervisorId={access.user.id} mode="self" />;
}

// ---------- workers (read-only) ----------

export function SupervisorWorkersScreen() {
  const { range, withRange } = useReportRange();
  const q = useOrgQuery((actor) => listWorkers(actor, range), [range.from, range.to]);
  const [outlet, setOutlet] = useState('ALL');
  const [search, setSearch] = useState('');
  const rows = (q.data?.workers ?? []).filter((w) => {
    const needle = search.trim().toLowerCase();
    return w.status === 'ACTIVE' && (outlet === 'ALL' || w.outlet.id === outlet) && (!needle || `${w.name} ${w.employeeId}`.toLowerCase().includes(needle));
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Workers" subtitle={`Active Workers at your outlets · ${rangeLabel(range)}`} actions={<DateRangeFilter />} />
      <QueryView state={q}>
        {(d) => (
          <Panel
            title={`Workers (${rows.length})`}
            description="Read-only. Their Admin manages accounts."
            actions={
              <div className="flex flex-wrap gap-2">
                <SearchInput value={search} onChange={setSearch} label="Search Workers" placeholder="Name or employee ID…" />
                <Select value={outlet} onChange={setOutlet} label="Outlet" className="w-52" options={[{ value: 'ALL', label: 'All my outlets' }, ...d.outlets.map((o) => ({ value: o.id, label: `${o.name} – ${o.area}` }))]} />
              </div>
            }
          >
            <WorkerTable rows={rows} showOutlet hrefFor={(id) => withRange(`/supervisor/workers/${id}`)} />
          </Panel>
        )}
      </QueryView>
      <MockDataNote />
    </div>
  );
}

