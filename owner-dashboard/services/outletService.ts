import type { OutletSummary, TaskStats } from '@/types/domain';
import { complianceLevel, computeStats, mergeStats } from '@/utils/compliance';
import { latency, NotFoundError } from './api';
import { mockDb } from './mockDb';

function summarize(outletId: string, date: string): OutletSummary {
  const outlet = mockDb.outlet(outletId);
  if (!outlet) throw new NotFoundError('Outlet');
  const stats = computeStats(mockDb.checklists(outletId, date), mockDb.now());
  return {
    outlet,
    workerCount: mockDb.workers(outletId).length,
    stats,
    level: complianceLevel(stats.compliance),
  };
}

export interface Overview {
  outlets: OutletSummary[];
  totals: TaskStats;
}

export const outletService = {
  /** GET /outlets?date= */
  async overview(date: string): Promise<Overview> {
    await latency();
    const outlets = mockDb.outlets().map((o) => summarize(o.id, date));
    return { outlets, totals: mergeStats(outlets.map((o) => o.stats)) };
  },

  /** GET /outlets/:id?date= */
  async get(outletId: string, date: string): Promise<OutletSummary> {
    await latency();
    return summarize(outletId, date);
  },
};
