import { describe, expect, it } from 'vitest';
import { getAdminDetail, listAdmins, previewOutletAssignment } from '@/services/adminService';
import { getOutletDetail, listOutletHolders, listOutlets } from '@/services/orgOutletService';
import { presetRange } from '@/services/reportRange';
import { getOverview } from '@/services/reportService';
import { DomainError, ForbiddenError, NotFoundError } from '@/services/rules/errors';
import { orgState } from '@/services/server/orgStore';
import { getSupervisorDetail, listSupervisors } from '@/services/supervisorService';

/**
 * Phase 3 services on the full generated organisation (60 days, 20 outlets). Every call
 * re-authorises the caller; these check the refusals and that the numbers reconcile.
 */

const RANGE = presetRange('7d');

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return e instanceof DomainError ? e.code : String(e);
  }
}

describe('Owner overview', () => {
  it('covers all outlets and reconciles task and review counts', async () => {
    const d = await getOverview('usr-owner', RANGE);
    expect(d.counts.outlets).toBe(20);
    const s = d.stats;
    expect(s.approvedOnTime + s.approvedLate + s.awaitingReview + s.rejected + s.notSubmitted).toBe(s.due);
    expect(d.outlets.reduce((n, o) => n + o.stats.due, 0)).toBe(s.due);

    // Each pending submission counts once: per-Supervisor pending + pools = all open assignments.
    let open = 0;
    for (const a of orgState().reviewAssignments.values()) if (a.endedAt === null) open++;
    const perOutlet = d.outlets.reduce((n, o) => n + o.pending.assigned + o.pending.pool, 0);
    expect(perOutlet).toBe(open);
    expect(d.pending.assigned + d.pending.pool).toBe(open);
    expect(d.admins.length).toBeGreaterThan(0);
  }, 30_000);

  it('gives an Admin only their own outlets and no Admin table', async () => {
    const d = await getOverview('adm-01', RANGE);
    expect(d.outlets.map((o) => o.id).sort()).toEqual(['out-01', 'out-02', 'out-03', 'out-04', 'out-15', 'out-16']);
    expect(d.admins).toEqual([]);
  });
});

describe('access to Owner services', () => {
  it('refuses Admin management to everyone but the Owner', async () => {
    expect(await code(listAdmins('adm-01', RANGE))).toBe('FORBIDDEN');
    expect(await code(listAdmins('sup-01', RANGE))).toBe('FORBIDDEN');
    expect(await code(getAdminDetail('adm-01', 'adm-01', RANGE))).toBe('FORBIDDEN');
    expect(await code(listOutletHolders('adm-01'))).toBe('FORBIDDEN');
    expect(await code(previewOutletAssignment('adm-01', 'adm-01', ['out-05']))).toBe('FORBIDDEN');
  });

  it('refuses inactive accounts on every call', async () => {
    expect(await code(getOverview('adm-05', RANGE))).toBe('ACCOUNT_INACTIVE');
    expect(await code(listOutlets('sup-22', RANGE))).toBe('ACCOUNT_INACTIVE');
  });

  it('treats out-of-scope or wrong-type ids as not found', async () => {
    await expect(getOutletDetail('adm-03', 'out-01', RANGE)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getAdminDetail('usr-owner', 'sup-01', RANGE)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getSupervisorDetail('usr-owner', 'adm-01', RANGE)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getSupervisorDetail('adm-03', 'sup-01', RANGE)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getOutletDetail('usr-owner', 'out-99', RANGE)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lets a Supervisor see their outlet but not Supervisor directories', async () => {
    expect(await code(getOutletDetail('sup-01', 'out-01', RANGE))).toBe('OK');
    await expect(listSupervisors('sup-01', RANGE)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Owner detail pages', () => {
  it('shows the out-08 move in both Admins’ timelines', async () => {
    const from = await getAdminDetail('usr-owner', 'adm-04', RANGE);
    const to = await getAdminDetail('usr-owner', 'adm-03', RANGE);
    const left = from.timeline.find((p) => p.outlet.id === 'out-08')!;
    const joined = to.timeline.find((p) => p.outlet.id === 'out-08')!;
    expect(left).toMatchObject({ endReason: 'REASSIGNED', nextAdmin: { id: 'adm-03' } });
    expect(joined).toMatchObject({ endedAt: null, previousAdmin: { id: 'adm-04' } });
    expect(to.outlets.map((o) => o.id)).toContain('out-08');
    expect(from.outlets.map((o) => o.id)).not.toContain('out-08');
  });

  it('lists every Supervisor for the Owner with pending counted once', async () => {
    const d = await listSupervisors('usr-owner', RANGE);
    expect(d.kpis.total).toBe(39);
    expect(d.supervisors.reduce((n, s) => n + s.pending.assigned, 0)).toBe(d.kpis.pendingAssigned);
    const detail = await getSupervisorDetail('usr-owner', 'sup-01', RANGE);
    expect(detail.queue.length).toBe(detail.supervisor.pending.assigned);
    expect(detail.byOutlet.reduce((n, o) => n + o.review.reviewed, 0)).toBe(detail.supervisor.review.reviewed);
  });

  it('resolves mock photos to displayable images', async () => {
    const d = await getOutletDetail('usr-owner', 'out-01', RANGE);
    const withPhoto = d.submissions.find((s) => s.photoUrl);
    expect(withPhoto?.photoUrl).toMatch(/^data:image\/svg\+xml/);
  });
});
