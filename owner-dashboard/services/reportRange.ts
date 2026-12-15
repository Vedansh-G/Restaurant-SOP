import { HISTORY_DAYS } from '@/data/org/history';
import { dateKey, isValidDateKey, parseDateKey } from '@/utils/date';
import type { DateRange } from './rules/metrics';

/**
 * Report date ranges (ARCHITECTURE.md §3: kept in the URL as ?from=&to=).
 * The mock data covers the last HISTORY_DAYS days; a backend would report its own window.
 */

export type { DateRange };

export type RangePreset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
];

export const DEFAULT_PRESET = '7d' satisfies RangePreset;

function shift(key: string, days: number): string {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}

/** Earliest and latest dates that have data. */
export function availableRange(today = dateKey()): DateRange {
  return { from: shift(today, -(HISTORY_DAYS - 1)), to: today };
}

export function presetRange(preset: Exclude<RangePreset, 'custom'>, today = dateKey()): DateRange {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday':
      return { from: shift(today, -1), to: shift(today, -1) };
    case '7d':
      return { from: shift(today, -6), to: today };
    case '30d':
      return { from: shift(today, -29), to: today };
  }
}

export function matchPreset(range: DateRange, today = dateKey()): RangePreset {
  for (const p of ['today', 'yesterday', '7d', '30d'] as const) {
    const r = presetRange(p, today);
    if (r.from === range.from && r.to === range.to) return p;
  }
  return 'custom';
}

/** Read ?from=&to= safely: invalid or missing values fall back to the default; dates are clamped to the data window. */
export function normalizeRange(from: string | null | undefined, to: string | null | undefined, today = dateKey()): DateRange {
  if (!isValidDateKey(from) || !isValidDateKey(to)) return presetRange(DEFAULT_PRESET, today);
  const window = availableRange(today);
  const clamp = (k: string) => (k < window.from ? window.from : k > window.to ? window.to : k);
  const a = clamp(from);
  const b = clamp(to);
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

export function rangeLength(range: DateRange): number {
  return Math.round((parseDateKey(range.to).getTime() - parseDateKey(range.from).getTime()) / 86_400_000) + 1;
}

/** At least `minDays` ending on range.to, so a one-day report still shows a trend. */
export function trendRange(range: DateRange, minDays = 7, today = dateKey()): DateRange {
  if (rangeLength(range) >= minDays) return range;
  const from = shift(range.to, -(minDays - 1));
  const earliest = availableRange(today).from;
  return { from: from < earliest ? earliest : from, to: range.to };
}

export function rangeLabel(range: DateRange, today = dateKey()): string {
  const preset = matchPreset(range, today);
  if (preset !== 'custom') return RANGE_PRESETS.find((p) => p.value === preset)!.label;
  const fmt = (k: string) => parseDateKey(k).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return range.from === range.to ? fmt(range.from) : `${fmt(range.from)} – ${fmt(range.to)}`;
}
