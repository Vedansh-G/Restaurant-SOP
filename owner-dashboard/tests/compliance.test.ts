import { describe, expect, it } from 'vitest';
import { addEvaluation, complianceLevel, emptyComplianceStats, evaluateTask, finishCompliance, formatMinutes, type AttemptFacts } from '@/utils/compliance';

/** ARCHITECTURE.md §7 — the compliance formula and its edge cases. */

const DEADLINE = '2026-12-15T04:00:00.000Z';
const BEFORE = '2026-12-15T03:30:00.000Z';
const AFTER = '2026-12-15T05:00:00.000Z';
const NOW_LATER = '2026-12-15T09:00:00.000Z';
const NOW_EARLY = '2026-12-15T02:00:00.000Z';

const att = (capturedAt: string, decision: AttemptFacts['decision'], uploadedAt: string | null = capturedAt): AttemptFacts => ({ capturedAt, uploadedAt, decision });

describe('evaluateTask', () => {
  it('excludes tasks whose deadline has not passed', () => {
    expect(evaluateTask(DEADLINE, [], NOW_EARLY)).toMatchObject({ due: false, overdue: false, outcome: 'NOT_SUBMITTED' });
    expect(evaluateTask(DEADLINE, [att(NOW_EARLY, null)], NOW_EARLY)).toMatchObject({ due: false, outcome: 'AWAITING_REVIEW' });
  });

  it('counts a task approved on time before its deadline as due (and compliant)', () => {
    expect(evaluateTask(DEADLINE, [att(NOW_EARLY, 'APPROVED')], NOW_EARLY)).toMatchObject({ due: true, approvedOnTime: true, outcome: 'APPROVED_ON_TIME' });
  });

  it('uses the capture time, never the approval time, for "on time"', () => {
    // Captured before the deadline, approved hours later: still on time.
    expect(evaluateTask(DEADLINE, [att(BEFORE, 'APPROVED')], NOW_LATER)).toMatchObject({ approvedOnTime: true, overdue: false });
  });

  it('a late approved resubmission after an on-time rejection is not on time, and is overdue', () => {
    const e = evaluateTask(DEADLINE, [att(BEFORE, 'REJECTED'), att(AFTER, 'APPROVED')], NOW_LATER);
    expect(e).toMatchObject({ due: true, approvedOnTime: false, outcome: 'APPROVED_LATE', overdue: true });
  });

  it('an on-time submission still awaiting review is not overdue but not compliant', () => {
    expect(evaluateTask(DEADLINE, [att(BEFORE, null)], NOW_LATER)).toMatchObject({ due: true, approvedOnTime: false, overdue: false, outcome: 'AWAITING_REVIEW' });
  });

  it('a photo still on the phone is awaiting sync', () => {
    expect(evaluateTask(DEADLINE, [att(BEFORE, null, null)], NOW_LATER).outcome).toBe('AWAITING_SYNC');
  });

  it('rejected and not-submitted tasks past the deadline are overdue', () => {
    expect(evaluateTask(DEADLINE, [att(BEFORE, 'REJECTED')], NOW_LATER)).toMatchObject({ outcome: 'REJECTED', overdue: true });
    expect(evaluateTask(DEADLINE, [], NOW_LATER)).toMatchObject({ outcome: 'NOT_SUBMITTED', overdue: true, due: true });
  });
});

describe('ComplianceStats', () => {
  it('is N/A when nothing is due, and outcome counts add up to due', () => {
    const empty = finishCompliance(emptyComplianceStats());
    expect(empty.compliance).toBeNull();
    expect(complianceLevel(empty.compliance)).toBe('NO_DATA');

    const s = emptyComplianceStats();
    [
      evaluateTask(DEADLINE, [att(BEFORE, 'APPROVED')], NOW_LATER),
      evaluateTask(DEADLINE, [att(BEFORE, 'REJECTED'), att(AFTER, 'APPROVED')], NOW_LATER),
      evaluateTask(DEADLINE, [att(BEFORE, null)], NOW_LATER),
      evaluateTask(DEADLINE, [], NOW_LATER),
      evaluateTask('2026-12-15T23:00:00.000Z', [], NOW_LATER), // not yet due
    ].forEach((e) => addEvaluation(s, e));
    finishCompliance(s);
    expect(s).toMatchObject({ scheduled: 5, due: 4, approvedOnTime: 1, approvedLate: 1, awaitingReview: 1, notSubmitted: 1, overdue: 2, compliance: 25 });
    expect(s.approvedOnTime + s.approvedLate + s.awaitingReview + s.rejected + s.notSubmitted).toBe(s.due);
  });

  it('uses the configured risk bands', () => {
    expect([85, 84, 65, 64].map(complianceLevel)).toEqual(['ON_TRACK', 'NEEDS_ATTENTION', 'NEEDS_ATTENTION', 'CRITICAL']);
  });

  it('formats durations', () => {
    expect([null, 45, 60, 130].map(formatMinutes)).toEqual(['—', '45 min', '1 h', '2 h 10 min']);
  });
});
