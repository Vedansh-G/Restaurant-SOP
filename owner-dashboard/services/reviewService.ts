import { CURRENT_USER, latency } from './api';
import { getSession } from './authService';
import { hasCapability } from './rules/access';
import { ForbiddenError } from './rules/errors';
import { mockDb } from './mockDb';

/**
 * v1 review actions on the v1 data. Per the v2 permission matrix only Supervisors review, and
 * the v1 screens are Owner-only, so these now refuse every caller. Supervisor reviewing on the
 * v2 model arrives in Phase 5 (DECIDE_REVIEW command).
 */
function assertMayReview() {
  const session = getSession();
  if (!session || !hasCapability(session.role, 'reviews.decide')) {
    throw new ForbiddenError('SUPERVISOR_ONLY', 'Only the assigned Supervisor can review submissions.');
  }
}

export const reviewService = {
  /** POST /submissions/:id/approve */
  async approve(submissionId: string): Promise<void> {
    assertMayReview();
    await latency(250, 500);
    mockDb.setReview(submissionId, { status: 'APPROVED', reviewerName: CURRENT_USER.name, reviewedAt: new Date().toISOString() });
  },

  /** POST /submissions/:id/reject — the worker sees `reason` and must redo the task. */
  async reject(submissionId: string, reason: string): Promise<void> {
    assertMayReview();
    if (!reason.trim()) throw new Error('A reason is required so the worker knows what to fix.');
    await latency(250, 500);
    mockDb.setReview(submissionId, {
      status: 'REJECTED',
      reviewerName: CURRENT_USER.name,
      reviewedAt: new Date().toISOString(),
      reason: reason.trim(),
    });
  },
};
