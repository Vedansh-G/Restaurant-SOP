'use client';

import { outletService } from '@/services/outletService';
import { sopService } from '@/services/sopService';
import { workerService } from '@/services/workerService';
import { useAsync } from './useAsync';

export const useOverview = (date: string) => useAsync(() => outletService.overview(date), [date]);

export const useOutlet = (outletId: string, date: string) => useAsync(() => outletService.get(outletId, date), [outletId, date]);

export const useOutletWorkers = (outletId: string, date: string) =>
  useAsync(() => workerService.listByOutlet(outletId, date), [outletId, date]);

export const useWorker = (workerId: string, date: string) => useAsync(() => workerService.get(workerId, date), [workerId, date]);

export const useSopTemplates = (outletId: string) => useAsync(() => sopService.getTemplates(outletId), [outletId]);
