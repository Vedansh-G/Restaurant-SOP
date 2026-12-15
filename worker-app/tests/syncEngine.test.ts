import { describe, expect, it, vi } from 'vitest';
import { createSyncEngine } from '../src/features/sync/syncEngine';
import type { Submission } from '../src/types/domain';

describe('mock upload feedback', () => {
  it('keeps failed submissions queued and reports failure, then reports simulated completion', async () => {
    const submission: Submission = {
      id: 'sub-1',
      taskId: 'task-1',
      attempt: 1,
      capturedAt: '2026-01-01T10:00:00.000Z',
      syncState: 'LOCAL',
      review: { status: 'PENDING' },
    };
    const updates: Array<Partial<Submission>> = [];
    const onUploadError = vi.fn();
    const onUploadSuccess = vi.fn();
    let shouldFail = true;
    const engine = createSyncEngine({
      isOnline: () => true,
      subscribeConnectivity: () => () => undefined,
      listUnsynced: () => [submission],
      update: async (_id, patch) => {
        updates.push(patch);
        Object.assign(submission, patch);
      },
      upload: async () => {
        if (shouldFail) throw new Error('simulated network error');
        return { uploadedAt: '2026-01-01T10:01:00.000Z', simulated: true };
      },
      onUploadError,
      onUploadSuccess,
    });

    await engine.flush();
    expect(submission.syncState).toBe('QUEUED');
    expect(onUploadError).toHaveBeenCalledWith(new Error('simulated network error'));
    expect(onUploadSuccess).not.toHaveBeenCalled();

    shouldFail = false;
    await engine.flush();
    expect(submission.syncState).toBe('SYNCED');
    expect(onUploadSuccess).toHaveBeenCalledWith({
      uploadedAt: '2026-01-01T10:01:00.000Z',
      simulated: true,
    });
    expect(updates.some((patch) => patch.syncState === 'QUEUED')).toBe(true);
  });
});
