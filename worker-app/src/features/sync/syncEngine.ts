import type { Submission } from '../../types/domain';

/**
 * Offline-first upload queue. Pure TypeScript: no React, no DOM — ports to React Native as is.
 *
 *   LOCAL ──(offline)──► QUEUED ──(online)──► UPLOADING ──ok──► SYNCED
 *     └────(online)──────────────────────────────┘        └─fail─► QUEUED (retry with backoff)
 */
export interface SyncDeps {
  isOnline(): boolean;
  subscribeConnectivity(listener: (online: boolean) => void): () => void;
  listUnsynced(): Submission[];
  update(submissionId: string, patch: Partial<Submission>): Promise<void>;
  upload(submission: Submission): Promise<{ uploadedAt: string; simulated: boolean }>;
  onUploadError?(error: unknown): void;
  onUploadSuccess?(result: { uploadedAt: string; simulated: boolean }): void;
}

export interface SyncEngine {
  start(): void;
  stop(): void;
  /** Try to upload everything that's waiting. Safe to call any time. */
  flush(): Promise<void>;
}

const BASE_RETRY_MS = 3_000;
const MAX_RETRY_MS = 60_000;

export function createSyncEngine(deps: SyncDeps): SyncEngine {
  let running = false;
  let flushing = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let unsubscribe: (() => void) | null = null;

  function scheduleRetry() {
    if (retryTimer || !running) return;
    const delay = Math.min(MAX_RETRY_MS, BASE_RETRY_MS * 2 ** failures);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void flush();
    }, delay);
  }

  async function flush(): Promise<void> {
    if (flushing) return;
    flushing = true;
    try {
      let hadFailure = false;
      for (const sub of deps.listUnsynced()) {
        if (!deps.isOnline()) {
          if (sub.syncState !== 'QUEUED') await deps.update(sub.id, { syncState: 'QUEUED' });
          continue;
        }
        await deps.update(sub.id, { syncState: 'UPLOADING' });
        try {
          const result = await deps.upload(sub);
          const { uploadedAt } = result;
          await deps.update(sub.id, { syncState: 'SYNCED', uploadedAt, review: { status: 'PENDING' } });
          deps.onUploadSuccess?.(result);
        } catch (error) {
          hadFailure = true;
          await deps.update(sub.id, { syncState: 'QUEUED' });
          deps.onUploadError?.(error);
        }
      }
      failures = hadFailure ? failures + 1 : 0;
      if (hadFailure) scheduleRetry();
    } finally {
      flushing = false;
    }
    // Something may have been added while we were busy.
    if (deps.isOnline() && deps.listUnsynced().some((s) => s.syncState === 'LOCAL')) void flush();
  }

  return {
    start() {
      if (running) return;
      running = true;
      unsubscribe = deps.subscribeConnectivity((online) => {
        if (online) {
          failures = 0;
          void flush();
        }
      });
      void flush();
    },
    stop() {
      running = false;
      unsubscribe?.();
      unsubscribe = null;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
    },
    flush,
  };
}
