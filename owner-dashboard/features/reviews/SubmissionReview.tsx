'use client';

import { Check, History, Lock, MapPin, Shuffle, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/FilterControls';
import { Drawer } from '@/components/ui/Overlay';
import { PhotoPreview } from '@/components/ui/PhotoPreview';
import { Skeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useActorId, useOrgQuery } from '@/hooks/useOrgQuery';
import type { SubmissionView } from '@/services/internal/orgViews';
import { decideSubmission, getSubmissionDetail, reassignSubmissions, type SubmissionDetail } from '@/services/reviewQueueService';
import type { ReviewAssignmentReason } from '@/types/model';
import { formatDateTime } from '@/utils/date';
import { CHECKLIST_LABEL } from '@/utils/labels';
import { formatDay } from '@/features/org/OrgBits';
import { SubmissionStateBadge } from '@/features/org/OrgTables';

/**
 * One submission with its evidence and full history (ARCHITECTURE.md §6). What the caller may do
 * comes from the service (`canDecide`, `canReassign`), and the service re-checks it on submit:
 *  - the Supervisor it is assigned to now can approve (optional remark) or reject (reason required);
 *  - the outlet's Admin can reassign a pending item; Admins never approve or reject;
 *  - everyone else sees it read-only.
 */

export const ASSIGNMENT_REASON: Record<ReviewAssignmentReason, string> = {
  ROUND_ROBIN: 'Assigned by rotation',
  NO_ACTIVE_SUPERVISOR: 'No active Supervisor: sent to pool',
  ADMIN_REASSIGNED: 'Reassigned',
  SUPERVISOR_DEACTIVATED: 'Supervisor deactivated: returned to pool',
  SUPERVISOR_REMOVED_FROM_OUTLET: 'Supervisor removed from outlet: returned to pool',
};

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong.';
}

/** onDone runs after a decision or reassignment (defaults to closing), e.g. to open the next item. */
export function SubmissionDetailDrawer({ submissionId, preview, onClose, onDone }: { submissionId: string; preview?: SubmissionView; onClose(): void; onDone?(): void }) {
  const q = useOrgQuery((actor) => getSubmissionDetail(actor, submissionId), [submissionId]);
  const title = q.data?.task.title ?? preview?.taskTitle ?? 'Submission';
  const outlet = q.data?.submission.outlet ?? preview?.outlet;
  return (
    <Drawer title={title} subtitle={outlet ? `${outlet.name} – ${outlet.area} · ${q.data?.task.sopName ?? preview?.sopName ?? ''}` : undefined} onClose={onClose}>
      {q.error ? (
        <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{messageOf(q.error)}</p>
      ) : !q.data ? (
        <div className="space-y-4">
          <Skeleton className="aspect-[4/3] w-full rounded-xl" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <DetailBody d={q.data} onDone={onDone ?? onClose} />
      )}
    </Drawer>
  );
}

function DetailBody({ d, onDone }: { d: SubmissionDetail; onDone(): void }) {
  const s = d.submission;
  const earlier = d.attempts.filter((a) => a.attempt < s.attempt);
  return (
    <div className="space-y-5">
      <PhotoPreview src={s.photoUrl} alt={`Photo for ${d.task.title}`} />
      {!s.photoUrl && d.task.photoRequired && <p className="text-xs text-warning">A photo is required for this task but none was attached.</p>}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <Field label="Status" value={<SubmissionStateBadge state={s.state} />} />
        <Field label="Attempt" value={s.attempt > 1 ? `${s.attempt} (resubmission)` : '1'} />
        <Field label="Worker" value={s.worker.name} />
        <Field label="Checklist" value={`${CHECKLIST_LABEL[d.task.checklistType]} · ${formatDay(d.task.date)}`} />
        <Field label="Deadline" value={formatDateTime(d.task.deadline)} />
        <Field
          label="Captured on phone"
          value={
            <>
              {formatDateTime(s.capturedAt)}
              {s.late && <span className="ml-1 text-xs font-medium text-warning">after deadline</span>}
            </>
          }
        />
        <Field label="Uploaded" value={s.uploadedAt ? formatDateTime(s.uploadedAt) : 'Not yet — still on the phone'} />
        {s.state === 'PENDING_REVIEW' && <Field label="With" value={s.assignedTo?.name ?? 'Unassigned review pool'} />}
        {s.reviewer && <Field label="Reviewed by" value={s.reviewer.name} />}
        {s.decidedAt && <Field label="Decided" value={formatDateTime(s.decidedAt)} />}
        {s.location && (
          <Field
            label="Location"
            value={
              <span className="flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-ink-muted" />
                {s.location.distanceFromOutletM} m from outlet{' '}
                <Badge tone={s.location.geofence === 'INSIDE' ? 'success' : s.location.geofence === 'OUTSIDE' ? 'danger' : 'neutral'} dot={false}>
                  {s.location.geofence === 'INSIDE' ? 'Inside geofence' : s.location.geofence === 'OUTSIDE' ? 'Outside geofence' : 'Unknown'}
                </Badge>
              </span>
            }
          />
        )}
      </dl>
      <p className="text-xs text-ink-muted">{s.deviceNote}</p>

      {s.reason && (
        <div className={`rounded-xl px-4 py-3 text-sm ${s.state === 'REJECTED' ? 'bg-danger-soft' : 'bg-success-soft'}`}>
          <p className={`font-medium ${s.state === 'REJECTED' ? 'text-danger' : 'text-success'}`}>{s.state === 'REJECTED' ? 'Rejection reason' : 'Reviewer remark'}</p>
          <p className="mt-0.5">{s.reason}</p>
        </div>
      )}

      <section>
        <h3 className="text-sm font-semibold">Task instructions</h3>
        {d.task.description && <p className="mt-1 text-sm text-ink-soft">{d.task.description}</p>}
        {d.task.instructions.length > 0 ? (
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            {d.task.instructions.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ol>
        ) : (
          <p className="mt-1 text-sm text-ink-muted">No step-by-step instructions.</p>
        )}
      </section>

      {earlier.length > 0 && (
        <section>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <History className="h-4 w-4" /> Earlier attempts
          </h3>
          <ul className="mt-2 space-y-3">
            {earlier.map((a) => (
              <li key={a.id} className="flex gap-3 rounded-xl border border-line p-3 text-sm">
                <PhotoPreview src={a.photoUrl} alt={`Attempt ${a.attempt}`} className="h-16 w-20 shrink-0" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">Attempt {a.attempt}</span>
                    <SubmissionStateBadge state={a.state} />
                  </p>
                  <p className="text-xs text-ink-muted">
                    Captured {formatDateTime(a.capturedAt)}
                    {a.reviewer && ` · ${a.reviewer.name}`}
                  </p>
                  {a.reason && <p className="mt-1 text-xs">“{a.reason}”</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="text-sm font-semibold">Review assignment history</h3>
        {d.assignments.length === 0 ? (
          <p className="mt-1 text-sm text-ink-muted">Not assigned yet: the photo hasn’t reached the server.</p>
        ) : (
          <ol className="mt-2 space-y-2 text-sm">
            {d.assignments.map((a, i) => (
              <li key={i} className="border-l-2 border-line pl-3">
                <p>
                  <span className="font-medium">{a.supervisor?.name ?? 'Unassigned pool'}</span> · {ASSIGNMENT_REASON[a.reason]}
                  {a.assignedBy && ` by ${a.assignedBy.name}`}
                </p>
                <p className="text-xs text-ink-muted">
                  {formatDateTime(a.startedAt)} → {a.endedAt ? formatDateTime(a.endedAt) : 'now'}
                </p>
                {a.note && <p className="text-xs">Note: {a.note}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>

      {d.canDecide && <DecisionForm submissionId={s.id} onDone={onDone} />}
      {d.canReassign && <ReassignForm d={d} onDone={onDone} />}
      {!d.canDecide && !d.canReassign && (
        <p className="flex items-start gap-2 rounded-xl bg-line-soft px-4 py-3 text-xs text-ink-soft">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {s.state === 'PENDING_REVIEW' ? 'Read-only. Only the Supervisor this submission is assigned to can approve or reject it.' : 'Read-only. Decisions and evidence are never changed.'}
        </p>
      )}
    </div>
  );
}

function DecisionForm({ submissionId, onDone }: { submissionId: string; onDone(): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState<'APPROVED' | 'REJECTED' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'APPROVED' | 'REJECTED') {
    if (decision === 'REJECTED' && !remark.trim()) {
      setError('Write the reason for rejecting, so the Worker knows what to fix.');
      return;
    }
    setBusy(decision);
    setError(null);
    try {
      await decideSubmission(actorId, submissionId, decision, remark.trim() || undefined);
      toast.show(decision === 'APPROVED' ? 'success' : 'info', decision === 'APPROVED' ? 'Approved' : 'Rejected', decision === 'REJECTED' ? 'The Worker can resubmit; the next attempt goes through the rotation.' : undefined);
      onDone();
    } catch (e) {
      setError(messageOf(e));
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-primary/30 bg-primary-soft/40 p-4" aria-label="Review decision">
      <h3 className="text-sm font-semibold">Your decision</h3>
      <label className="block text-sm">
        <span className="font-medium">Remarks</span>
        <span className="ml-1 text-xs text-ink-muted">(required to reject)</span>
        <textarea
          value={remark}
          maxLength={500}
          onChange={(e) => setRemark(e.target.value)}
          rows={3}
          placeholder="e.g. Photo is blurry; retake showing the whole counter."
          className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
        />
      </label>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button icon={<Check className="h-4 w-4" />} loading={busy === 'APPROVED'} disabled={busy !== null} onClick={() => decide('APPROVED')}>
          Approve
        </Button>
        <Button variant="danger" icon={<X className="h-4 w-4" />} loading={busy === 'REJECTED'} disabled={busy !== null} onClick={() => decide('REJECTED')}>
          Reject
        </Button>
      </div>
    </section>
  );
}

function ReassignForm({ d, onDone }: { d: SubmissionDetail; onDone(): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const current = d.submission.assignedTo?.id ?? null;
  const options = [
    ...d.reassignTargets.filter((t) => t.id !== current).map((t) => ({ value: t.id, label: t.name })),
    ...(current !== null ? [{ value: 'POOL', label: 'Unassigned pool' }] : []),
  ];
  const [to, setTo] = useState(options[0]?.value ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await reassignSubmissions(actorId, [{ submissionId: d.submission.id, expectedSupervisorId: current }], to === 'POOL' ? null : to, note);
      toast.show('success', 'Reassigned', 'The review timer restarts for the new Supervisor.');
      onDone();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-line p-4" aria-label="Reassign review">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <Shuffle className="h-4 w-4" /> Reassign
      </h3>
      {options.length === 0 ? (
        <p className="text-sm text-ink-muted">No other active Supervisor is assigned to this outlet. Add one in User Management first.</p>
      ) : (
        <>
          <Select value={to} onChange={setTo} options={options} label="Reassign to" />
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            placeholder="Note (optional)"
            aria-label="Reassignment note"
            className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <Button loading={busy} onClick={submit} disabled={!to}>
            Reassign
          </Button>
          <p className="text-xs text-ink-muted">Admins can move reviews but can’t approve or reject them.</p>
        </>
      )}
    </section>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}
