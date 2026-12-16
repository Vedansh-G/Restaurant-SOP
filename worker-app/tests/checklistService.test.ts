import { afterEach, describe, expect, it, vi } from 'vitest';
import { checklistService } from '../src/services/checklistService';
import type { DailyChecklist } from '../src/types/domain';
import { MOCK_ACCOUNTS } from '../src/data/mockWorkers';
import { MOCK_OUTLETS } from '../src/data/mockOutlets';

const worker = MOCK_ACCOUNTS[0].worker;
const outlet = MOCK_OUTLETS.find((candidate) => candidate.id === worker.outletId)!;
const storageKey = `sop-worker:checklists:${worker.id}`;

function priorOutletChecklist(): DailyChecklist {
  return {
    id: 'old-outlet-checklist',
    workerId: worker.id,
    outletId: 'out-99',
    date: '2026-12-15',
    type: 'START_OF_DAY',
    templateVersion: 3,
    tasks: [{
      id: 'old-outlet-task',
      templateTaskId: 'tt-sod-gas',
      title: 'Check gas connections',
      description: 'Check connections.',
      instructions: [],
      photoRequired: true,
      deadline: '09:00',
      submissions: [{
        id: 'pending-old-outlet-submission',
        taskId: 'old-outlet-task',
        attempt: 1,
        capturedAt: '2026-12-15T08:30:00.000Z',
        syncState: 'QUEUED',
        review: { status: 'PENDING' },
      }],
    }],
  };
}

describe('checklist persistence across outlet transfers', () => {
  afterEach(() => {
    checklistService.clear();
    vi.unstubAllGlobals();
  });

  it('retains a prior-outlet queued submission for sync without exposing its tasks in the current outlet UI', async () => {
    const stored = new Map<string, string>([[storageKey, JSON.stringify([priorOutletChecklist()])]]);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
        removeItem: (key: string) => stored.delete(key),
      },
    });

    const visible = await checklistService.load(worker, outlet);

    expect(visible.every((checklist) => checklist.outletId === outlet.id)).toBe(true);
    expect(checklistService.getSnapshot().some((checklist) => checklist.id === 'old-outlet-checklist')).toBe(false);
    expect(checklistService.unsynced().map((submission) => submission.id)).toContain('pending-old-outlet-submission');

    await checklistService.updateSubmission('pending-old-outlet-submission', { syncState: 'SYNCED' });

    const persisted = JSON.parse(stored.get(storageKey)!) as DailyChecklist[];
    const oldSubmission = persisted
      .find((checklist) => checklist.id === 'old-outlet-checklist')
      ?.tasks[0]
      .submissions[0];
    expect(oldSubmission?.syncState).toBe('SYNCED');
    expect(checklistService.unsynced()).not.toContainEqual(expect.objectContaining({ id: 'pending-old-outlet-submission' }));
  });
});
