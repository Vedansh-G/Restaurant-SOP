'use client';

import { ArrowUpCircle, CalendarPlus, CircleStop } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState, type FormEvent } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Select } from '@/components/ui/FilterControls';
import { ActionMenu } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Overlay';
import { EmptyState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { formatDay, MockDataNote, OutletChips, QueryView } from '@/features/org/OrgBits';
import { messageOf } from '@/features/reviews/SubmissionReview';
import { useActorId, useOrgQuery } from '@/hooks/useOrgQuery';
import { assignSop, endAssignment, listAssignments, upgradeAssignment, type AssignmentView } from '@/services/sopLibraryService';
import { dateKey } from '@/utils/date';
import { CHECKLIST_LABEL } from '@/utils/labels';
import { CheckList, FormError, MockNote, SelectField } from './FormFields';

/**
 * Which SOP version runs at which of the Admin's outlets (ARCHITECTURE.md §4). An assignment pins a
 * version; moving to a newer one ends the old assignment and starts a new one from tomorrow, so
 * past checklists keep the version they were made from. Records shared with another Admin's
 * outlets are split, never ended for them.
 */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const STATE_TONE = { LIVE: 'success', SCHEDULED: 'info', ENDED: 'neutral' } as const;
const STATE_LABEL = { LIVE: 'Live', SCHEDULED: 'Starts later', ENDED: 'Ended' } as const;

function daysLabel(days: number[], frequency: 'DAILY' | 'WEEKLY' = 'DAILY') {
  if (frequency === 'DAILY' && days.length === 7) return 'Every day';
  const sorted = [...days].sort((a, b) => a - b).map((d) => DAYS[d]).join(', ');
  return frequency === 'WEEKLY' ? `Weekly · ${sorted}` : sorted;
}

export function AdminAssignmentsScreen() {
  const q = useOrgQuery((actor) => listAssignments(actor), []);
  const [assigning, setAssigning] = useState(false);
  const [show, setShow] = useState<'CURRENT' | 'ALL'>('CURRENT');
  const rows = (q.data?.assignments ?? []).filter((a) => show === 'ALL' || a.state !== 'ENDED');
  return (
    <div className="space-y-6">
      <PageHeader
        title="SOP Assignments"
        subtitle="Which SOP version each of your outlets follows"
        actions={
          <Button icon={<CalendarPlus className="h-4 w-4" />} onClick={() => setAssigning(true)}>
            Assign SOP
          </Button>
        }
      />
      <QueryView state={q}>
        {() => (
          <Panel
            title={`Assignments (${rows.length})`}
            description="An assignment uses one fixed version. When a newer version is published, use “Move to latest version”; it takes effect from tomorrow."
            actions={<Select<'CURRENT' | 'ALL'> value={show} onChange={setShow} label="Show" className="w-44" options={[{ value: 'CURRENT', label: 'Live and upcoming' }, { value: 'ALL', label: 'Include ended' }]} />}
          >
            <AssignmentTable rows={rows} />
          </Panel>
        )}
      </QueryView>
      <MockDataNote />
      {assigning && <AssignSopModal onClose={() => setAssigning(false)} />}
    </div>
  );
}

export function AssignmentTable({ rows, showSop = true }: { rows: AssignmentView[]; showSop?: boolean }) {
  const actorId = useActorId();
  const toast = useToast();
  const [dialog, setDialog] = useState<{ kind: 'end' | 'upgrade'; row: AssignmentView } | null>(null);

  const columns: Column<AssignmentView>[] = [
    ...(showSop
      ? [
          {
            key: 'sop',
            header: 'SOP',
            cell: (a: AssignmentView) => (
              <Link href={`/admin/sops/${a.sopId}`} className="font-medium hover:text-primary" onClick={(e) => e.stopPropagation()}>
                {a.sopName}
              </Link>
            ),
          },
        ]
      : []),
    {
      key: 'version',
      header: 'Version',
      cell: (a) => (
        <span className="whitespace-nowrap">
          v{a.version}
          {a.state !== 'ENDED' && a.latestVersion !== null && a.latestVersion > a.version && <span className="ml-1.5 text-xs font-medium text-warning">v{a.latestVersion} available</span>}
          {a.sopStatus === 'INACTIVE' && <span className="ml-1.5 text-xs text-ink-muted">SOP archived</span>}
        </span>
      ),
    },
    {
      key: 'outlets',
      header: 'Your outlets',
      className: 'min-w-56',
      cell: (a) => (
        <span className="flex flex-wrap items-center gap-1">
          <OutletChips outlets={a.outlets} max={3} />
          {a.otherOutlets > 0 && <span className="text-xs text-ink-muted">+{a.otherOutlets} of another Admin</span>}
        </span>
      ),
    },
    { key: 'days', header: 'Days', className: 'hidden xl:table-cell', cell: (a) => daysLabel(a.applicableDays, a.frequency) },
    {
      key: 'dates',
      header: 'Dates',
      cell: (a) => (
        <span className="whitespace-nowrap text-sm">
          {formatDay(a.effectiveFrom)} → {a.effectiveTo ? formatDay(a.effectiveTo) : 'open'}
        </span>
      ),
    },
    { key: 'state', header: 'Status', cell: (a) => <Badge tone={STATE_TONE[a.state]}>{STATE_LABEL[a.state]}</Badge> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (a) =>
        a.state === 'ENDED' ? null : (
          <ActionMenu
            label={`Actions for ${a.sopName}`}
            items={[
              {
                label: `Move to latest version${a.latestVersion && a.latestVersion > a.version ? ` (v${a.latestVersion})` : ''}`,
                icon: <ArrowUpCircle className="h-4 w-4" />,
                disabled: !(a.latestVersion && a.latestVersion > a.version) || a.sopStatus !== 'PUBLISHED',
                onSelect: () => setDialog({ kind: 'upgrade', row: a }),
              },
              { label: 'End at my outlets', icon: <CircleStop className="h-4 w-4" />, tone: 'danger', onSelect: () => setDialog({ kind: 'end', row: a }) },
            ]}
          />
        ),
    },
  ];

  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(a) => a.id}
        caption="SOP assignments"
        empty={<EmptyState title="No assignments" message="Assign a published SOP to your outlets to start generating checklists." />}
        mobileCard={(a) => (
          <div className="flex items-center justify-between gap-3">
            <span>
              <span className="font-medium">
                {a.sopName} v{a.version}
              </span>
              <span className="block text-xs text-ink-muted">{a.outlets.map((o) => o.name).join(', ')}</span>
            </span>
            <Badge tone={STATE_TONE[a.state]}>{STATE_LABEL[a.state]}</Badge>
          </div>
        )}
      />
      {dialog?.kind === 'end' && (
        <ConfirmDialog
          title={`End “${dialog.row.sopName}” at your outlets?`}
          message={
            <>
              {dialog.row.state === 'SCHEDULED' ? 'It hasn’t started, so it is cancelled.' : 'Today is its last day; no checklists are generated from tomorrow.'} Past checklists and submissions are kept.
              {dialog.row.otherOutlets > 0 && ' Outlets of another Admin on the same assignment continue unchanged.'}
            </>
          }
          confirmLabel="End assignment"
          onConfirm={async () => {
            await endAssignment(actorId, dialog.row.id);
            toast.show('success', 'Assignment ended');
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'upgrade' && (
        <ConfirmDialog
          title={`Move to version ${dialog.row.latestVersion}?`}
          tone="primary"
          message={`Your outlets on v${dialog.row.version} switch to v${dialog.row.latestVersion} from tomorrow. Today’s checklists and everything before stay on v${dialog.row.version}.${dialog.row.otherOutlets > 0 ? ' Another Admin’s outlets on this assignment are not changed.' : ''}`}
          confirmLabel="Move to latest"
          onConfirm={async () => {
            await upgradeAssignment(actorId, dialog.row.id);
            toast.show('success', `Moved to v${dialog.row.latestVersion}`, 'Takes effect from tomorrow.');
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

export function AssignSopModal({ presetSopId, onClose }: { presetSopId?: string; onClose(): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const q = useOrgQuery((actor) => listAssignments(actor), []);
  const today = dateKey(new Date());
  const [sopId, setSopId] = useState(presetSopId ?? '');
  const [outlets, setOutlets] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState(() => dateKey(new Date(Date.now() + 86_400_000)));
  const [frequency, setFrequency] = useState<'DAILY' | 'WEEKLY'>('DAILY');
  const [days, setDays] = useState<Set<number>>(new Set([0, 1, 2, 3, 4, 5, 6]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sops = q.data?.sops ?? [];
  const chosen = sops.find((s) => s.id === (sopId || sops[0]?.id));
  /** Outlets that already run this SOP (any version) on or after the start date. */
  const busyOutlets = useMemo(() => {
    const set = new Set<string>();
    for (const a of q.data?.assignments ?? []) {
      if (a.sopId !== chosen?.id || a.state === 'ENDED') continue;
      if (a.effectiveTo && a.effectiveTo < from) continue;
      for (const o of a.outlets) set.add(o.id);
    }
    return set;
  }, [q.data, chosen, from]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      await assignSop(actorId, { sopId: chosen.id, outletIds: [...outlets], effectiveFrom: from, applicableDays: [...days].sort((a, b) => a - b), frequency });
      toast.show('success', 'SOP assigned', `v${chosen.currentVersion} at ${outlets.size} outlet${outlets.size === 1 ? '' : 's'} from ${formatDay(from)}.`);
      onClose();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };

  return (
    <Modal
      title="Assign SOP to outlets"
      description="The current published version is pinned. Later versions don’t change this assignment until you move it."
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="assign-sop" loading={busy} disabled={!chosen || outlets.size === 0 || days.size === 0}>
            Assign
          </Button>
        </>
      }
    >
      {!q.data ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : sops.length === 0 ? (
        <p className="text-sm text-ink-muted">No published SOPs to assign.</p>
      ) : (
        <form id="assign-sop" onSubmit={submit} className="space-y-4" noValidate>
          <SelectField
            label="SOP"
            value={chosen?.id ?? ''}
            onChange={(v) => {
              setSopId(v);
              setOutlets(new Set());
            }}
            options={sops.map((s) => ({ value: s.id, label: `${s.name} · v${s.currentVersion} · ${CHECKLIST_LABEL[s.checklistType]}` }))}
          />
          <CheckList
            label="Your outlets"
            options={q.data.outlets.map((o) => ({
              value: o.id,
              label: (
                <span>
                  {o.name} – {o.area}
                  {busyOutlets.has(o.id) && <span className="ml-2 text-xs text-ink-muted">already assigned</span>}
                </span>
              ),
            }))}
            selected={outlets}
            onToggle={(id) => setOutlets((s) => toggle(s, id))}
            empty="You don’t own any outlets."
          />
          <label className="block text-sm">
            <span className="font-medium">Starts on</span>
            <input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
            <span className="mt-1 block text-xs text-ink-muted">Today or later. Past dates can’t be changed.</span>
          </label>
          <SelectField<'DAILY' | 'WEEKLY'>
            label="Frequency"
            value={frequency}
            onChange={(next) => {
              setFrequency(next);
              if (next === 'DAILY') {
                setDays(new Set([0, 1, 2, 3, 4, 5, 6]));
              } else {
                const first = days.size === 7 || days.size === 0 ? 1 : [...days].sort((a, b) => a - b)[0];
                setDays(new Set([first]));
              }
            }}
            options={[
              { value: 'DAILY', label: 'Daily' },
              { value: 'WEEKLY', label: 'Weekly' },
            ]}
          />
          <fieldset className="text-sm">
            <legend className="font-medium">{frequency === 'WEEKLY' ? 'Day of the week' : 'Days'}</legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {DAYS.map((label, d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={days.has(d)}
                  onClick={() => setDays((s) => (frequency === 'WEEKLY' ? new Set([d]) : toggle(s, d)))}
                  className={`h-9 w-12 rounded-lg border text-sm ${days.has(d) ? 'border-primary bg-primary-soft font-medium text-primary' : 'border-line text-ink-soft'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <MockNote>Mock only: checklists exist as pre-generated history, so a new assignment is recorded but doesn’t create tasks in this demo.</MockNote>
          <FormError error={error} />
        </form>
      )}
    </Modal>
  );
}
