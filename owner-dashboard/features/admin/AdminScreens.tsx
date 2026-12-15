'use client';

import { ClipboardCheck, Download, Inbox, Shuffle } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Select } from '@/components/ui/FilterControls';
import { Modal } from '@/components/ui/Overlay';
import { EmptyState } from '@/components/ui/States';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { ChartPanel } from '@/components/ui/charts/ChartPanel';
import { RankedBarChart } from '@/components/ui/charts/Charts';
import { pct, SERIES } from '@/components/ui/charts/chartTheme';
import { OverviewBody } from '@/features/owner/OwnerOverviewScreen';
import { CompliancePct, KpiGrid, MockDataNote, PersonCell, QueryView } from '@/features/org/OrgBits';
import { SubmissionStateBadge } from '@/features/org/OrgTables';
import { useOrgLinks } from '@/features/org/useOrgLinks';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { downloadCsvFile } from '@/utils/csv';
import { buildComplianceReportCsv } from '@/features/reports/reportCsv';
import { messageOf, SubmissionDetailDrawer } from '@/features/reviews/SubmissionReview';
import { useActorId, useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { useTabParam } from '@/hooks/useTabParam';
import { listActivity } from '@/services/activityService';
import type { DecisionView, OutletRef, PendingView } from '@/services/internal/orgViews';
import { listOutlets } from '@/services/orgOutletService';
import { getComplianceReport, getOverview, type ComplianceReport } from '@/services/reportService';
import { rangeLabel } from '@/services/reportRange';
import { getReviewBoard, reassignSubmissions, type ReviewBoard } from '@/services/reviewQueueService';
import { formatMinutes } from '@/utils/compliance';
import { formatDateTime, relativeTime } from '@/utils/date';
import { CHECKLIST_LABEL } from '@/utils/labels';

/**
 * Admin dashboard, review oversight, reports and activity. Every query is scoped by the service to
 * the outlets the Admin owns now; an outlet id from the URL that isn't theirs is refused there.
 */

/** Outlet picker kept in `?outlet=` so a filtered view can be shared or reloaded. */
function useOutletParam(): [string, (id: string) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const value = params.get('outlet') ?? 'ALL';
  return [
    value,
    (id) => {
      const next = new URLSearchParams(params.toString());
      if (id === 'ALL') next.delete('outlet');
      else next.set('outlet', id);
      const qs = next.toString();
      router.replace(qs ? `?${qs}` : '?', { scroll: false });
    },
  ];
}

function OutletPicker({ outlets, value, onChange, allLabel = 'All my outlets' }: { outlets: OutletRef[]; value: string; onChange(id: string): void; allLabel?: string }) {
  return <Select value={value} onChange={onChange} label="Outlet" className="w-full sm:w-64" options={[{ value: 'ALL', label: allLabel }, ...outlets.map((o) => ({ value: o.id, label: `${o.name} – ${o.area}` }))]} />;
}

function useMyOutlets() {
  const { range } = useReportRange();
  return useOrgQuery(async (actor) => (await listOutlets(actor, range)).map((o) => ({ id: o.id, name: o.name, area: o.area, city: o.city })), [range.from, range.to]);
}

// ---------- dashboard ----------

export function AdminDashboardScreen() {
  const { range, withRange } = useReportRange();
  const [outlet, setOutlet] = useOutletParam();
  const mine = useMyOutlets();
  const q = useOrgQuery((actor) => getOverview(actor, range, outlet === 'ALL' ? undefined : outlet), [range.from, range.to, outlet]);
  const label = outlet === 'ALL' ? 'All your outlets' : (mine.data?.find((o) => o.id === outlet)?.name ?? 'Outlet');
  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle={`${label} · ${rangeLabel(range)}`}
        actions={
          <div className="flex flex-col gap-2 sm:flex-row">
            {mine.data && <OutletPicker outlets={mine.data} value={outlet} onChange={setOutlet} />}
            <DateRangeFilter />
          </div>
        }
      />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            {d.pending.assigned + d.pending.pool > 0 && (
              <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-sm sm:flex-row sm:items-center">
                <Inbox className="h-4 w-4 shrink-0 text-primary" />
                <p className="flex-1">
                  <span className="font-medium">{d.pending.assigned + d.pending.pool} submissions waiting for review</span>
                  {d.pending.overdue > 0 && <span className="text-danger"> · {d.pending.overdue} overdue</span>}
                  {d.pending.pool > 0 && <span className="text-warning"> · {d.pending.pool} in the unassigned pool</span>}
                </p>
                <Link href={withRange('/admin/reviews')} className="font-medium text-primary hover:underline">
                  Open reviews
                </Link>
              </div>
            )}
            <OverviewBody d={d} withRange={withRange} />
          </div>
        )}
      </QueryView>
    </div>
  );
}

// ---------- reviews ----------

const REVIEW_TABS = ['pending', 'decided'] as const;
type ReviewTab = (typeof REVIEW_TABS)[number];

export function AdminReviewsScreen() {
  const { range } = useReportRange();
  const [tab, setTab] = useTabParam(REVIEW_TABS, 'pending');
  const [outlet, setOutlet] = useOutletParam();
  const q = useOrgQuery((actor) => getReviewBoard(actor, range), [range.from, range.to]);
  return (
    <div className="space-y-6">
      <PageHeader title="Reviews" subtitle={`Submissions at your outlets · decided ${rangeLabel(range)}`} actions={<DateRangeFilter />} />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            <KpiGrid cols={5}>
              <SummaryCard label="With Supervisors" value={d.counts.assigned} icon={<Inbox />} tone="info" hint="Pending now" />
              <SummaryCard label="Overdue" value={d.counts.overdue} icon={<Inbox />} tone={d.counts.overdue ? 'danger' : 'neutral'} hint="Over 2 h with one Supervisor" />
              <SummaryCard label="Unassigned pool" value={d.counts.pool} icon={<Inbox />} tone={d.counts.pool ? 'warning' : 'neutral'} hint="Needs you to reassign" />
              <SummaryCard label="Approved" value={d.decidedTotals.approved} icon={<ClipboardCheck />} tone="success" hint={rangeLabel(range)} />
              <SummaryCard label="Rejected" value={d.decidedTotals.rejected} icon={<ClipboardCheck />} tone="danger" hint={`Avg review ${formatMinutes(d.decidedTotals.avgReviewMinutes)}`} />
            </KpiGrid>
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <Tabs<ReviewTab>
                label="Review lists"
                active={tab}
                onChange={setTab}
                tabs={[
                  { key: 'pending', label: `Pending (${d.pending.length})` },
                  { key: 'decided', label: `Approved & rejected (${d.decided.length})` },
                ]}
              />
              <OutletPicker outlets={d.outlets} value={outlet} onChange={setOutlet} />
            </div>
            {tab === 'pending' ? <PendingBoard d={d} outlet={outlet} /> : <DecidedBoard d={d} outlet={outlet} />}
            <MockDataNote>Admins can reassign pending reviews but never approve or reject them.</MockDataNote>
          </div>
        )}
      </QueryView>
    </div>
  );
}

function PendingBoard({ d, outlet }: { d: ReviewBoard; outlet: string }) {
  const [open, setOpen] = useState<PendingView | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reassigning, setReassigning] = useState(false);
  const [only, setOnly] = useState<'ALL' | 'OVERDUE' | 'POOL'>('ALL');
  const rows = d.pending.filter((p) => (outlet === 'ALL' || p.outlet.id === outlet) && (only === 'ALL' || (only === 'POOL' ? !p.assignedTo : p.overdue)));
  const chosen = rows.filter((r) => selected.has(r.id));
  const sameOutlet = chosen.length > 0 && chosen.every((r) => r.outlet.id === chosen[0].outlet.id);

  const columns: Column<PendingView>[] = [
    {
      key: 'pick',
      header: <span className="sr-only">Select</span>,
      cell: (p) => (
        <input
          type="checkbox"
          aria-label={`Select ${p.taskTitle} by ${p.worker.name}`}
          className="h-4 w-4 accent-[var(--color-primary)]"
          checked={selected.has(p.id)}
          onClick={(e) => e.stopPropagation()}
          onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })}
        />
      ),
    },
    { key: 'task', header: 'Task', cell: (p) => <PersonCell name={p.taskTitle} sub={`${p.worker.name} · ${CHECKLIST_LABEL[p.checklistType]}${p.attempt > 1 ? ` · attempt ${p.attempt}` : ''}`} /> },
    { key: 'outlet', header: 'Outlet', cell: (p) => <span className="whitespace-nowrap">{p.outlet.name} – {p.outlet.area}</span> },
    { key: 'with', header: 'With', cell: (p) => (p.assignedTo ? p.assignedTo.name : <Badge tone="warning">Unassigned pool</Badge>) },
    {
      key: 'waiting',
      header: 'Waiting',
      cell: (p) => (
        <span className={`whitespace-nowrap ${p.overdue ? 'font-medium text-danger' : ''}`} title={formatDateTime(p.assignedAt)}>
          {relativeTime(p.assignedAt)}
          {p.overdue && ' · overdue'}
        </span>
      ),
    },
  ];

  return (
    <Panel
      title="Pending reviews"
      description="Oldest first. Select items at one outlet to reassign them together."
      actions={
        <div className="flex gap-2">
          <Select<'ALL' | 'OVERDUE' | 'POOL'> value={only} onChange={setOnly} label="Show" className="w-40" options={[{ value: 'ALL', label: 'All pending' }, { value: 'OVERDUE', label: 'Overdue' }, { value: 'POOL', label: 'Unassigned pool' }]} />
          <Button icon={<Shuffle className="h-4 w-4" />} disabled={!sameOutlet} onClick={() => setReassigning(true)} title={chosen.length && !sameOutlet ? 'Choose items from one outlet' : undefined}>
            Reassign{chosen.length ? ` (${chosen.length})` : ''}
          </Button>
        </div>
      }
    >
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(p) => p.id}
        onRowClick={(r) => setOpen(r)}
        caption="Pending reviews"
        empty={<EmptyState title="Nothing pending" message="All submissions at your outlets have been reviewed." />}
        mobileCard={(p) => (
          <div className="flex items-center justify-between gap-3">
            <PersonCell name={p.taskTitle} sub={`${p.outlet.name} – ${p.outlet.area} · ${p.assignedTo?.name ?? 'Pool'}`} />
            <span className={`text-xs ${p.overdue ? 'text-danger' : 'text-ink-muted'}`}>{relativeTime(p.assignedAt)}</span>
          </div>
        )}
      />
      {open && <SubmissionDetailDrawer submissionId={open.id} preview={open} onClose={() => setOpen(null)} />}
      {reassigning && sameOutlet && (
        <BulkReassignModal
          items={chosen}
          targets={d.outlets.find((o) => o.id === chosen[0].outlet.id)?.supervisors ?? []}
          onClose={(done) => {
            setReassigning(false);
            if (done) setSelected(new Set());
          }}
        />
      )}
    </Panel>
  );
}

function BulkReassignModal({ items, targets, onClose }: { items: PendingView[]; targets: { id: string; name: string }[]; onClose(done: boolean): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const currentAssignees = new Set(items.map((i) => i.assignedTo?.id ?? 'POOL'));
  const options = [
    ...targets.filter((t) => !currentAssignees.has(t.id)).map((t) => ({ value: t.id, label: t.name })),
    ...(!currentAssignees.has('POOL') ? [{ value: 'POOL', label: 'Unassigned pool' }] : []),
  ];
  const [to, setTo] = useState(options[0]?.value ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (!to) return;
    setBusy(true);
    setError(null);
    try {
      await reassignSubmissions(
        actorId,
        items.map((i) => ({ submissionId: i.id, expectedSupervisorId: i.assignedTo?.id ?? null })),
        to === 'POOL' ? null : to,
        note,
      );
      toast.show('success', `${items.length} review${items.length > 1 ? 's' : ''} reassigned`);
      onClose(true);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`Reassign ${items.length} review${items.length > 1 ? 's' : ''}`}
      description={`At ${items[0].outlet.name} – ${items[0].outlet.area}. The review timer restarts for the new Supervisor.`}
      onClose={busy ? () => undefined : () => onClose(false)}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={!to}>
            Reassign
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {options.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {targets.length === 0
              ? 'This outlet has no active Supervisor. Add one in User Management.'
              : 'No single destination differs from every selected item. Select items with the same current assignee or add another Supervisor.'}
          </p>
        ) : (
          <>
            <Select value={to} onChange={setTo} label="Reassign to" options={options} />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder="Note (optional)"
              aria-label="Reassignment note"
              className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </>
        )}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

export function DecisionTable({ rows, caption, showReviewer = true, onOpen }: { rows: DecisionView[]; caption: string; showReviewer?: boolean; onOpen(r: DecisionView): void }) {
  const columns: Column<DecisionView>[] = [
    { key: 'task', header: 'Task', cell: (r) => <PersonCell name={r.taskTitle} sub={`${r.worker.name} · ${r.outlet.name} – ${r.outlet.area}${r.attempt > 1 ? ` · attempt ${r.attempt}` : ''}`} /> },
    ...(showReviewer ? [{ key: 'by', header: 'Reviewed by', cell: (r: DecisionView) => r.reviewer?.name ?? '—' }] : []),
    { key: 'result', header: 'Result', cell: (r) => <SubmissionStateBadge state={r.state} /> },
    { key: 'remark', header: 'Reason / remark', className: 'hidden lg:table-cell max-w-72', cell: (r) => <span className="line-clamp-2 text-sm text-ink-soft">{r.reason ?? '—'}</span> },
    { key: 'time', header: 'Review time', align: 'right', className: 'hidden xl:table-cell', cell: (r) => <span className="tabular-nums">{formatMinutes(r.reviewMinutes)}</span> },
    { key: 'at', header: 'Decided', cell: (r) => <span className="whitespace-nowrap">{r.decidedAt ? formatDateTime(r.decidedAt) : '—'}</span> },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      onRowClick={onOpen}
      caption={caption}
      empty={<EmptyState title="No decisions in this period" />}
      mobileCard={(r) => (
        <div className="flex items-center justify-between gap-3">
          <PersonCell name={r.taskTitle} sub={`${r.worker.name} · ${r.reviewer?.name ?? ''}`} />
          <SubmissionStateBadge state={r.state} />
        </div>
      )}
    />
  );
}

function DecidedBoard({ d, outlet }: { d: ReviewBoard; outlet: string }) {
  const [open, setOpen] = useState<DecisionView | null>(null);
  const [result, setResult] = useState<'ALL' | 'APPROVED' | 'REJECTED'>('ALL');
  const [sup, setSup] = useState('ALL');
  const reviewers = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of d.decided) if (r.reviewer) m.set(r.reviewer.id, r.reviewer.name);
    return [...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [d.decided]);
  const rows = d.decided.filter((r) => (outlet === 'ALL' || r.outlet.id === outlet) && (result === 'ALL' || r.state === result) && (sup === 'ALL' || r.reviewer?.id === sup));
  return (
    <Panel
      title="Approved & rejected"
      description={d.decided.length < d.decidedTotals.reviewed ? `Latest ${d.decided.length} of ${d.decidedTotals.reviewed} decisions in the period` : 'Latest first'}
      actions={
        <div className="flex flex-wrap gap-2">
          <Select<'ALL' | 'APPROVED' | 'REJECTED'> value={result} onChange={setResult} label="Result" className="w-36" options={[{ value: 'ALL', label: 'Any result' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' }]} />
          <Select value={sup} onChange={setSup} label="Supervisor" className="w-48" options={[{ value: 'ALL', label: 'Any Supervisor' }, ...reviewers]} />
        </div>
      }
    >
      <DecisionTable rows={rows} caption="Decided submissions" onOpen={setOpen} />
      {open && <SubmissionDetailDrawer submissionId={open.id} preview={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

// ---------- reports ----------

export function AdminReportsScreen() {
  return <ReportsScreen role="ADMIN" />;
}

export function OwnerReportsScreen() {
  return <ReportsScreen role="OWNER" />;
}

function ReportsScreen({ role }: { role: 'OWNER' | 'ADMIN' }) {
  const { range, withRange } = useReportRange();
  const [outlet, setOutlet] = useOutletParam();
  const mine = useMyOutlets();
  const q = useOrgQuery((actor) => getComplianceReport(actor, range, outlet === 'ALL' ? undefined : outlet), [range.from, range.to, outlet]);
  const isOwner = role === 'OWNER';
  const filename = `restaurant-sop-${role.toLowerCase()}-compliance-${range.from}-to-${range.to}.csv`;
  return (
    <div className="space-y-6">
      <PageHeader
        title={isOwner ? 'Reports & Analytics' : 'Reports'}
        subtitle={`${isOwner ? 'Compliance across the organisation' : `Compliance at ${outlet === 'ALL' ? 'your outlets' : (mine.data?.find((o) => o.id === outlet)?.name ?? 'the outlet')}`} · ${rangeLabel(range)}`}
        actions={
          <div className="flex flex-col gap-2 sm:flex-row">
            {mine.data && <OutletPicker outlets={mine.data} value={outlet} onChange={setOutlet} allLabel={isOwner ? 'All outlets' : 'All my outlets'} />}
            <DateRangeFilter />
          </div>
        }
      />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            <div className="flex justify-end">
              <Button
                icon={<Download className="h-4 w-4" />}
                onClick={() => downloadCsvFile(filename, buildComplianceReportCsv(d, role))}
              >
                Export CSV
              </Button>
            </div>
            <OverviewBody d={d} withRange={withRange} />
            <ComplianceBreakdown d={d} />
          </div>
        )}
      </QueryView>
    </div>
  );
}

export function ComplianceBreakdown({ d }: { d: ComplianceReport }) {
  const links = useOrgLinks();
  const { withRange } = useReportRange();
  const sops = d.bySop.filter((s) => s.stats.due > 0);
  type W = ComplianceReport['workers'][number];
  const workerColumns: Column<W>[] = [
    { key: 'name', header: 'Worker', cell: (w) => <PersonCell name={w.name} sub={w.outlet} href={links.worker?.(w.id) ? withRange(links.worker(w.id)!) : undefined} /> },
    { key: 'due', header: 'Due', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.due}</span> },
    { key: 'rej', header: 'Rejected', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.rejected}</span> },
    { key: 'over', header: 'Overdue', align: 'right', cell: (w) => <span className="tabular-nums">{w.stats.overdue}</span> },
    { key: 'comp', header: 'Compliance', align: 'right', cell: (w) => <CompliancePct value={w.stats.compliance} /> },
  ];
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <ChartPanel
        title="Compliance by SOP"
        description="Approved on time ÷ due, lowest first"
        table={{ columns: ['SOP', 'Checklist', 'Due', 'Compliance'], rows: sops.map((s) => [s.sopName, CHECKLIST_LABEL[s.checklistType], s.stats.due, pct(s.stats.compliance)]) }}
      >
        {sops.length === 0 ? <EmptyState title="No tasks due in this period" /> : <RankedBarChart data={sops.map((s) => ({ id: s.sopName, label: s.sopName, value: s.stats.compliance ?? 0 }))} color={SERIES[0]} unit="%" max={100} thresholds={[{ x: 85, label: '85%' }]} />}
      </ChartPanel>
      <Panel title="Workers by compliance" description="Workers with tasks due in the period, lowest first">
        <DataTable rows={d.workers.slice(0, 15)} columns={workerColumns} rowKey={(w) => w.id} caption="Workers by compliance" empty={<EmptyState title="No tasks due in this period" />} mobileCard={(w) => (<div className="flex items-center justify-between gap-3"><PersonCell name={w.name} sub={w.outlet} /><CompliancePct value={w.stats.compliance} /></div>)} />
      </Panel>
    </div>
  );
}

// ---------- activity ----------

export function AdminActivityScreen() {
  return <ActivityScreen role="ADMIN" />;
}

export function OwnerActivityScreen() {
  return <ActivityScreen role="OWNER" />;
}

function ActivityScreen({ role }: { role: 'OWNER' | 'ADMIN' }) {
  const { range } = useReportRange();
  const [outlet, setOutlet] = useOutletParam();
  const [mineOnly, setMineOnly] = useState<'ALL' | 'MINE'>('ALL');
  const [limit, setLimit] = useState(300);
  const mine = useMyOutlets();
  const links = useOrgLinks();
  const isOwner = role === 'OWNER';
  const q = useOrgQuery(
    (actor) => listActivity(actor, { from: range.from, to: range.to, mineOnly: mineOnly === 'MINE', outletId: outlet === 'ALL' ? undefined : outlet, limit }),
    [range.from, range.to, outlet, mineOnly, limit],
  );
  return (
    <div className="space-y-6">
      <PageHeader
        title={isOwner ? 'Activity Logs' : 'Activity'}
        subtitle={`${isOwner ? 'Organisation-wide activity' : 'Your actions and changes at your outlets'} · ${rangeLabel(range)}`}
        actions={<DateRangeFilter />}
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        {mine.data && <OutletPicker outlets={mine.data} value={outlet} onChange={setOutlet} allLabel={isOwner ? 'All outlets' : 'All my outlets'} />}
        <Select<'ALL' | 'MINE'> value={mineOnly} onChange={setMineOnly} label="Who" className="w-full sm:w-48" options={[{ value: 'ALL', label: 'Everyone' }, { value: 'MINE', label: 'Only my actions' }]} />
      </div>
      <QueryView state={q}>
        {(d) => (
          <Panel title="History" description={d.total > d.entries.length ? `Latest ${d.entries.length} of ${d.total}` : `${d.total} entries`}>
            {d.entries.length === 0 ? (
              <EmptyState title="No activity in this period" />
            ) : (
              <ol className="divide-y divide-line-soft">
                {d.entries.map((e) => (
                  <li key={e.id} className="flex flex-col gap-0.5 px-5 py-3 text-sm sm:flex-row sm:items-baseline sm:gap-4">
                    <span className="w-40 shrink-0 text-xs text-ink-muted tabular-nums">{formatDateTime(e.at)}</span>
                    <span className="flex-1">
                      <span className="font-medium">{e.actor.name}</span> <span className="text-ink-soft">{e.summary}</span>
                    </span>
                    {e.outlet &&
                      (e.outletLinked ? (
                        <Link href={links.outlet(e.outlet.id)} className="text-xs text-primary hover:underline">
                          {e.outlet.name}
                        </Link>
                      ) : (
                        <span className="text-xs text-ink-muted">{e.outlet.name}</span>
                      ))}
                  </li>
                ))}
              </ol>
            )}
            {d.entries.length < d.total && (
              <div className="flex justify-center border-t border-line p-4">
                <Button variant="secondary" onClick={() => setLimit((current) => current + 300)}>
                  Load older activity
                </Button>
              </div>
            )}
          </Panel>
        )}
      </QueryView>
      <MockDataNote>The activity log is append-only. Entries from outlets you no longer own are hidden, except your own actions.</MockDataNote>
    </div>
  );
}

