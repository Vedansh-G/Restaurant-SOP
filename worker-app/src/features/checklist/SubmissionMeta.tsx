import { ChevronDown, MapPin } from 'lucide-react';
import type { Outlet, Submission } from '../../types/domain';
import { formatDateTime } from '../../utils/date';
import { formatCoords, formatDistance } from '../../utils/geo';

/** Photo metadata, folded away by default so it doesn't clutter the task. */
export function SubmissionMeta({ submission, outlet }: { submission: Submission; outlet: Outlet }) {
  const loc = submission.location;
  const rows: [string, string][] = [
    ['Captured', formatDateTime(submission.capturedAt)],
    ['Uploaded', submission.uploadedAt ? formatDateTime(submission.uploadedAt) : 'Not yet — saved on phone'],
  ];
  if (loc) {
    rows.push(
      ['GPS', formatCoords(loc.gps)],
      ['Outlet', formatCoords(outlet.location)],
      ['Distance', `${formatDistance(loc.distanceFromOutletM)} (±${loc.accuracyM} m)`],
      ['Location check', loc.geofence === 'INSIDE' ? 'Inside outlet area' : loc.geofence === 'OUTSIDE' ? 'Outside outlet area' : 'Unknown'],
    );
  }

  return (
    <details className="group text-sm">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-ink-muted">
        <MapPin className="h-4 w-4" />
        Photo details
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg bg-canvas p-3">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-muted">{k}</dt>
            <dd className={`text-ink ${k === 'Location check' && loc?.geofence === 'OUTSIDE' ? 'font-medium text-warning' : ''}`}>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-ink-muted">
        Time and location are reported by this phone{loc?.simulated ? ' (simulated in this demo)' : ''}. They are checked by the
        server after upload.
      </p>
    </details>
  );
}
