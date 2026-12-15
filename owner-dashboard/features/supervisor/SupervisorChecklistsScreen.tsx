'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardList, ClipboardCheck, Clock, RefreshCw } from 'lucide-react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/States';
import { SummaryCard } from '@/components/ui/SummaryCard';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { MockDataNote, QueryView } from '@/features/org/OrgBits';
import { SubmissionTable } from '@/features/org/OrgTables';
import { useOrgQuery } from '@/hooks/useOrgQuery';
import { useReportRange } from '@/hooks/useReportRange';
import { countPendingTaskOutcomes, getSupervisorChecklists, type ChecklistInspectionView, type ChecklistTaskInspection } from '@/services/checklistInspectionService';
import { rangeLabel } from '@/services/reportRange';
import { mergeComplianceStats, type TaskOutcome } from '@/utils/compliance';
import { formatDateTime } from '@/utils/date';
import { CHECKLIST_LABEL, type Tone } from '@/utils/labels';
import { Select } from '@/components/ui/FilterControls';

const OUTCOME: Record<TaskOutcome, { label: string; tone: Tone }> = {
  NOT_SUBMITTED: { label: 'Not submitted', tone: 'neutral' },
  AWAITING_SYNC: { label: 'Waiting for sync', tone: 'info' },
  AWAITING_REVIEW: { label: 'Awaiting review', tone: 'warning' },
  APPROVED_ON_TIME: { label: 'Approved on time', tone: 'success' },
  APPROVED_LATE: { label: 'Approved late', tone: 'warning' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};

export function SupervisorChecklistsScreen() {
  const { range } = useReportRange();
  const q = useOrgQuery((actor) => getSupervisorChecklists(actor, range), [range.from, range.to]);
  const [outletId, setOutletId] = useState('ALL');
  const checklists = useMemo(
    () => (q.data?.checklists ?? []).filter((item) => outletId === 'ALL' || item.outlet.id === outletId),
    [q.data, outletId],
  );
  const stats = mergeComplianceStats(checklists.map((item) => item.stats));
  const pendingCounts = countPendingTaskOutcomes(checklists.flatMap((item) => item.tasks.map((task) => task.evaluation.outcome)));

  return (
    <div className="space-y-6">
      <PageHeader title="Checklists" subtitle={`Assigned outlets · ${rangeLabel(range)}`} actions={<DateRangeFilter />} />
      <QueryView state={q}>
        {(d) => (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <SummaryCard label="Checklists" value={checklists.length} icon={<ClipboardList />} />
              <SummaryCard label="Tasks" value={stats.scheduled} icon={<ClipboardCheck />} />
              <SummaryCard label="Approved" value={stats.approvedOnTime + stats.approvedLate} icon={<CheckCircle2 />} tone="success" />
              <SummaryCard label="Awaiting review" value={pendingCounts.awaitingReview} icon={<Clock />} tone="info" />
              <SummaryCard label="Waiting for sync" value={pendingCounts.awaitingSync} icon={<RefreshCw />} tone="info" />
              <SummaryCard label="Overdue" value={stats.overdue} icon={<AlertCircle />} tone="warning" />
            </div>
            <Panel
              title={`Checklist inspection (${checklists.length})`}
              description="Generated task status and recorded submission attempts in your currently assigned outlets."
              actions={
                <Select
                  value={outletId}
                  onChange={setOutletId}
                  label="Outlet"
                  className="w-56"
                  options={[
                    { value: 'ALL', label: 'All my outlets' },
                    ...d.outlets.map((outlet) => ({ value: outlet.id, label: `${outlet.name} – ${outlet.area}` })),
                  ]}
                />
              }
            >
              {checklists.length === 0 ? (
                <EmptyState title="No checklists in this period" message="Try another date range or outlet." />
              ) : (
                <div className="space-y-4 p-4">
                  {checklists.map((item) => (
                    <ChecklistCard key={item.checklist.id} item={item} />
                  ))}
                </div>
              )}
            </Panel>
            <MockDataNote>
              These are management-side mock records. Uploads from the separate Worker App do not appear here.
            </MockDataNote>
          </div>
        )}
      </QueryView>
    </div>
  );
}

function ChecklistCard({ item }: { item: ChecklistInspectionView }) {
  const pendingCounts = countPendingTaskOutcomes(item.tasks.map((task) => task.evaluation.outcome));
  return (
    <section className="overflow-hidden rounded-xl border border-line">
      <div className="flex flex-col gap-2 bg-canvas/60 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-semibold">{item.checklist.sopName}</h2>
          <p className="text-sm text-ink-soft">
            {item.outlet.name} – {item.outlet.area} · {item.checklist.date} · {CHECKLIST_LABEL[item.checklist.checklistType]}
          </p>
        </div>
        <p className="text-sm text-ink-muted">
          {item.stats.approvedOnTime + item.stats.approvedLate}/{item.stats.scheduled} approved · {pendingCounts.awaitingReview} awaiting review · {pendingCounts.awaitingSync} waiting for sync · {item.stats.overdue} overdue
        </p>
      </div>
      <ul className="divide-y divide-line">
        {item.tasks.map((task) => (
          <TaskInspectionRow key={task.task.id} item={task} />
        ))}
      </ul>
    </section>
  );
}

function TaskInspectionRow({ item }: { item: ChecklistTaskInspection }) {
  const outcome = OUTCOME[item.evaluation.outcome];
  return (
    <li className="px-4 py-3">
      <details>
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{item.task.title}</span>
            <span className="block text-xs text-ink-muted">{item.worker.name} · Due {formatDateTime(item.task.deadline)}</span>
          </span>
          <Badge tone={outcome.tone}>{outcome.label}</Badge>
          {item.evaluation.overdue && <Badge tone="danger">Overdue</Badge>}
        </summary>
        <div className="mt-3 space-y-3 border-l-2 border-line pl-3 text-sm">
          {item.task.description && <p className="text-ink-soft">{item.task.description}</p>}
          <p>
            {item.task.mandatory ? 'Required task' : 'Optional task'} · {item.task.photoRequired ? 'Photo evidence required' : 'No photo evidence required'}
          </p>
          {item.task.instructions.length > 0 && (
            <ol className="list-decimal space-y-1 pl-5 text-ink-soft">
              {item.task.instructions.map((instruction, index) => <li key={`${index}-${instruction}`}>{instruction}</li>)}
            </ol>
          )}
          {item.submissions.length > 0 ? (
            <div>
              <h3 className="mb-2 font-medium">Submission attempts ({item.submissions.length})</h3>
              <SubmissionTable rows={item.submissions} caption={`${item.task.title} submission attempts`} />
            </div>
          ) : (
            <p className="text-ink-muted">No submission attempts recorded.</p>
          )}
        </div>
      </details>
    </li>
  );
}
