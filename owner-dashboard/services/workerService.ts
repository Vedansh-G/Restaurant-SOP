import type { ChecklistType, WorkerDetail, WorkerSummary } from '@/types/domain';
import { computeStats, workerStanding } from '@/utils/compliance';
import { latency, NotFoundError } from './api';
import { mockDb } from './mockDb';

export const workerService = {
  /** GET /outlets/:id/workers?date= */
  async listByOutlet(outletId: string, date: string): Promise<WorkerSummary[]> {
    await latency();
    if (!mockDb.outlet(outletId)) throw new NotFoundError('Outlet');
    const checklists = mockDb.checklists(outletId, date);
    return mockDb.workers(outletId).map((worker) => {
      const stats = computeStats(
        checklists.filter((c) => c.workerId === worker.id),
        mockDb.now(),
      );
      return { worker, stats, standing: workerStanding(stats) };
    });
  },

  /** GET /workers/:id?date= */
  async get(workerId: string, date: string): Promise<WorkerDetail> {
    await latency();
    const worker = mockDb.worker(workerId);
    const outlet = worker && mockDb.outlet(worker.outletId);
    if (!worker || !outlet) throw new NotFoundError('Worker');
    const checklists = mockDb.checklists(outlet.id, date).filter((c) => c.workerId === workerId);
    const byType: WorkerDetail['byType'] = {};
    for (const type of ['START_OF_DAY', 'END_OF_DAY'] as ChecklistType[]) {
      const ofType = checklists.filter((c) => c.type === type);
      if (ofType.length) byType[type] = computeStats(ofType, mockDb.now());
    }
    return { worker, outlet, checklists, stats: computeStats(checklists, mockDb.now()), byType };
  },
};
