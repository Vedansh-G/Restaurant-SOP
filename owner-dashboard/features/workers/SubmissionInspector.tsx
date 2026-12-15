'use client';

import { Check, CloudOff, ShieldAlert, X } from 'lucide-react';
import { useState } from 'react';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Overlay';
import { PhotoPreview } from '@/components/ui/PhotoPreview';
import { useAccess } from '@/features/auth/AccessProvider';
import { reviewService } from '@/services/reviewService';
import type { ChecklistTask, Outlet, Submission } from '@/types/domain';
import { deriveTaskStatus } from '@/utils/compliance';
import { formatDateTime, formatDeadline } from '@/utils/date';
import { formatCoords, formatDistance } from '@/utils/geo';

const QUICK_REASONS = [
  'Photo is blurry. Please capture again.',
  'The area is not clearly visible. Please capture another photo.',
  'Task is not complete. Please finish it and send a new photo.',
];

function Meta({ submission, outlet }: { submission: Submission; outlet: Outlet }) {
  const loc = submission.location;
  const rows: [string, React.ReactNode][] = [
    ['Captured', formatDateTime(submission.capturedAt)],
    ['Uploaded', submission.uploadedAt ? formatDateTime(submission.uploadedAt) : <span className="text-info">Not yet — still on worker’s phone</span>],
    ['GPS', loc ? formatCoords(loc.gps) : '—'],
    ['Outlet location', formatCoords(outlet.location)],
    ['Distance', loc ? `${formatDistance(loc.distanceFromOutletM)} (±${loc.accuracyM} m)` : '—'],
    [
      'Geofence',
      loc ? (
        loc.geofence === 'INSIDE' ? (
          <Badge tone="success">Inside {outlet.geofenceRadiusM} m radius</Badge>
        ) : (
          <Badge tone="warning">Outside outlet area</Badge>
        )
      ) : (
        '—'
      ),
    ],
  ];
  return (
    <div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-muted">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 flex gap-1.5 text-xs text-ink-muted">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        Device-reported values (simulated in this demo). Trusted server timestamps and geofence checks come with the backend.
      </p>
    </div>
  );
}

interface Props {
  task: ChecklistTask;
  date: string;
  outlet: Outlet;
  onClose(): void;
  onReviewed(): void;
}

export function SubmissionInspector({ task, date, outlet, onClose, onReviewed }: Props) {
  const latest = task.submissions[task.submissions.length - 1];
  const [selectedId, setSelectedId] = useState(latest?.id);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selected = task.submissions.find((s) => s.id === selectedId) ?? latest;
  const status = deriveTaskStatus(task, date);
  const { can } = useAccess();
  const pendingReview = latest && !latest.awaitingSync && latest.review.status === 'PENDING';
  // Owners monitor; only Supervisors decide (v2 permission matrix).
  const canReview = pendingReview && can('reviews.decide');

  async function act(kind: 'approve' | 'reject') {
    if (!latest) return;
    if (kind === 'reject' && !reason.trim()) {
      setError('Write a reason so the worker knows what to fix.');
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'approve') await reviewService.approve(latest.id);
      else await reviewService.reject(latest.id, reason);
      onReviewed();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the review.');
      setBusy(null);
    }
  }

  return (
    <Drawer
      title={task.title}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={status} /> Due {formatDeadline(task.deadline)}
        </span>
      }
      onClose={onClose}
      footer={
        canReview ? (
          rejecting ? (
            <div className="space-y-3">
              <label htmlFor="reject-reason" className="block text-sm font-medium">
                Reason for rejection <span className="font-normal text-ink-muted">(the worker will see this)</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REASONS.map((r) => (
                  <button key={r} onClick={() => setReason(r)} className="rounded-full border border-line px-2.5 py-1 text-xs text-ink-soft hover:bg-canvas">
                    {r}
                  </button>
                ))}
              </div>
              <textarea
                id="reject-reason"
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                autoFocus
                className="block w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
              {error && <p className="text-sm text-danger">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => (setRejecting(false), setError(null))} disabled={!!busy}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={() => act('reject')} loading={busy === 'reject'}>
                  Reject & ask to redo
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {error && <p className="text-sm text-danger">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="secondary" icon={<X />} onClick={() => setRejecting(true)} disabled={!!busy}>
                  Reject
                </Button>
                <Button icon={<Check />} onClick={() => act('approve')} loading={busy === 'approve'}>
                  Approve
                </Button>
              </div>
            </div>
          )
        ) : pendingReview ? (
          <p className="text-sm text-ink-soft">Waiting for the outlet’s Supervisor to review. Owners can view submissions but not approve or reject them.</p>
        ) : undefined
      }
    >
      {!selected ? (
        <p className="text-sm text-ink-soft">Nothing has been submitted for this task yet.</p>
      ) : (
        <div className="space-y-6">
          {selected.id !== latest?.id && (
            <p className="rounded-lg bg-line-soft px-3 py-2 text-sm text-ink-soft">
              Viewing earlier attempt {selected.attempt}.{' '}
              <button className="font-medium text-primary" onClick={() => setSelectedId(latest?.id)}>
                Show latest
              </button>
            </p>
          )}
          {selected.awaitingSync && (
            <p className="flex items-center gap-2 rounded-lg bg-info-soft px-3 py-2 text-sm text-info">
              <CloudOff className="h-4 w-4" /> The worker’s phone is offline. The photo will appear once it syncs.
            </p>
          )}
          <PhotoPreview src={selected.awaitingSync ? undefined : selected.photoUri} alt={`${task.title} — attempt ${selected.attempt}`} />

          {selected.review.status === 'REJECTED' && selected.review.reason && (
            <div className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-sm">
              <p className="font-medium text-danger">Rejected by {selected.review.reviewerName}</p>
              <p className="mt-0.5 text-ink">{selected.review.reason}</p>
            </div>
          )}

          <section>
            <h3 className="mb-3 text-sm font-semibold">Submission details</h3>
            <Meta submission={selected} outlet={outlet} />
          </section>

          <section>
            <h3 className="mb-3 text-sm font-semibold">Submission history</h3>
            <ol className="space-y-2">
              {[...task.submissions].reverse().map((s) => (
                <li key={s.id}>
                  <button
                    onClick={() => setSelectedId(s.id)}
                    className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm ${
                      s.id === selected.id ? 'border-primary/40 bg-primary-soft' : 'border-line hover:bg-canvas'
                    }`}
                  >
                    <span className="font-medium">Attempt {s.attempt}</span>
                    <span className="text-ink-muted">{formatDateTime(s.capturedAt)}</span>
                    <span className="ml-auto">
                      {s.awaitingSync ? (
                        <Badge tone="info">Waiting for sync</Badge>
                      ) : s.review.status === 'APPROVED' ? (
                        <Badge tone="success">Approved</Badge>
                      ) : s.review.status === 'REJECTED' ? (
                        <Badge tone="danger">Rejected</Badge>
                      ) : (
                        <Badge tone="warning">Pending review</Badge>
                      )}
                    </span>
                  </button>
                  {s.review.reviewedAt && s.id === selected.id && (
                    <p className="mt-1 px-3 text-xs text-ink-muted">
                      Reviewed by {s.review.reviewerName} · {formatDateTime(s.review.reviewedAt)}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </Drawer>
  );
}
