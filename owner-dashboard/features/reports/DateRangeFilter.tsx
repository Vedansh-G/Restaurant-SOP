'use client';

import { CalendarDays } from 'lucide-react';
import { Select } from '@/components/ui/FilterControls';
import { useReportRange } from '@/hooks/useReportRange';
import { availableRange, matchPreset, presetRange, RANGE_PRESETS, type RangePreset } from '@/services/reportRange';

/** Today / Yesterday / Last 7 / Last 30 / Custom. Writes ?from=&to= to the URL. */
export function DateRangeFilter() {
  const { range, setRange } = useReportRange();
  const preset = matchPreset(range);
  const window = availableRange();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select<RangePreset>
        label="Report period"
        value={preset}
        options={RANGE_PRESETS}
        className="w-44"
        onChange={(p) => {
          if (p !== 'custom') setRange(presetRange(p));
          else setRange({ from: range.from === range.to ? presetRange('7d').from : range.from, to: range.to });
        }}
      />
      {preset === 'custom' && (
        <div className="flex items-center gap-1.5 text-sm">
          <CalendarDays className="h-4 w-4 text-ink-muted" aria-hidden />
          <input
            type="date"
            aria-label="From date"
            value={range.from}
            min={window.from}
            max={range.to}
            onChange={(e) => e.target.value && setRange({ from: e.target.value, to: range.to })}
            className="h-10 rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-primary"
          />
          <span className="text-ink-muted">to</span>
          <input
            type="date"
            aria-label="To date"
            value={range.to}
            min={range.from}
            max={window.to}
            onChange={(e) => e.target.value && setRange({ from: range.from, to: e.target.value })}
            className="h-10 rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-primary"
          />
        </div>
      )}
    </div>
  );
}
