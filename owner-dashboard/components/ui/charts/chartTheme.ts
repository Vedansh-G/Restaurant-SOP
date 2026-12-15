/**
 * Chart colours and chrome (validated with the dataviz palette checker, light mode).
 * - SERIES: categorical identity, fixed order, never cycled. Slot 2 is below 3:1 contrast, so
 *   every chart ships a legend with values or a table view.
 * - OUTCOME: task status. Order green, blue, amber, red keeps adjacent segments CVD-separable;
 *   gray is the deliberate neutral for "not submitted".
 */
export const SERIES = ['#257de0', '#f47230'] as const;

export const OUTCOME_COLOR = {
  APPROVED_ON_TIME: '#16a34a',
  AWAITING_REVIEW: '#0284c7',
  APPROVED_LATE: '#e8a33d',
  REJECTED: '#dc2626',
  NOT_SUBMITTED: '#98a2b3',
} as const;

export const RISK_COLOR = { ON_TRACK: '#16a34a', NEEDS_ATTENTION: '#d97706', CRITICAL: '#dc2626', NO_DATA: '#98a2b3' } as const;

export const CHROME = {
  grid: '#eef0f3',
  axis: '#d0d5dd',
  tick: '#667085',
  surface: '#ffffff',
} as const;

export const AXIS_TICK = { fill: CHROME.tick, fontSize: 12 } as const;

export function shortDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? 'N/A' : `${v}%`;
}
