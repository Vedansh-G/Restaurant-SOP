import { Clock, MapPin } from 'lucide-react';
import type { CaptureResult } from '../../types/domain';
import { formatTime } from '../../utils/date';
import { formatDistance } from '../../utils/geo';

/** One quiet line under the preview: when and where. */
export function CaptureMetaSummary({ result }: { result: CaptureResult }) {
  const { location } = result;
  const inside = location.geofence === 'INSIDE';
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-white/75">
      <span className="inline-flex items-center gap-1">
        <Clock className="h-4 w-4" /> {formatTime(result.capturedAt)}
      </span>
      <span className={`inline-flex items-center gap-1 ${inside ? '' : 'text-amber-300'}`}>
        <MapPin className="h-4 w-4" />
        {formatDistance(location.distanceFromOutletM)} from outlet{inside ? '' : ' · outside outlet area'}
      </span>
    </div>
  );
}
