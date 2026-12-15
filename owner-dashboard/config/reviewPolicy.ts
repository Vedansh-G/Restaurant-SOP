/**
 * Central tunables for review and compliance rules (ARCHITECTURE.md §7).
 * Change values here only — every screen and rule reads them from this file.
 */

/** A pending review is overdue once its *current* assignment is older than this. */
export const REVIEW_OVERDUE_THRESHOLD_MINUTES = 120;

/** Compliance risk bands (percent). */
export const COMPLIANCE_BANDS = {
  onTrack: 85,
  needsAttention: 65,
} as const;
