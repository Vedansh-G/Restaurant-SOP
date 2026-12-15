'use client';

import { Select } from '@/components/ui/FilterControls';
import { useSelectedDate } from '@/hooks/useSelectedDate';
import { formatDateLabel, recentDateKeys } from '@/utils/date';

/**
 * v1 single-day picker used by the first-release worker screens (kept for Phase 4/5 reuse).
 * Moved here from features/dashboard when the v1 overview was retired in Phase 3.
 */
export function DateSelect() {
  const { date, setDate } = useSelectedDate();
  return <Select label="Report date" value={date} onChange={setDate} options={recentDateKeys(14).map((k) => ({ value: k, label: formatDateLabel(k) }))} className="w-52" />;
}
