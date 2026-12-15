import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { checklistService } from '../../services/checklistService';
import { uploadService } from '../../services/uploadService';
import { useChecklists } from '../checklist/ChecklistContext';
import { connectivity } from './connectivity';
import { createSyncEngine } from './syncEngine';

interface SyncValue {
  isOnline: boolean;
  /** Submissions saved locally that the mock sync process has not completed. */
  pendingCount: number;
  isSyncing: boolean;
  syncError: string | null;
  simulatedOffline: boolean;
  setSimulatedOffline(value: boolean): void;
  syncNow(): void;
}

const SyncContext = createContext<SyncValue | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const { checklists, ready } = useChecklists();
  const [isOnline, setIsOnline] = useState(connectivity.isOnline());
  const [simulatedOffline, setSim] = useState(connectivity.isSimulatedOffline());
  const [syncError, setSyncError] = useState<string | null>(null);

  const engine = useMemo(
    () =>
      createSyncEngine({
        isOnline: connectivity.isOnline,
        subscribeConnectivity: connectivity.subscribe,
        listUnsynced: checklistService.unsynced,
        update: checklistService.updateSubmission,
        upload: uploadService.upload,
        onUploadError(error) {
          setSyncError(error instanceof Error ? error.message : 'Unexpected mock upload error');
        },
        onUploadSuccess() {
          if (checklistService.unsynced().length === 0) setSyncError(null);
        },
      }),
    [],
  );

  useEffect(() => connectivity.subscribe(setIsOnline), []);

  useEffect(() => {
    if (!ready) return;
    engine.start();
    return () => engine.stop();
  }, [ready]);

  // Any newly captured (LOCAL) submission triggers a mock upload attempt.
  const unsynced = useMemo(
    () => checklists.flatMap((c) => c.tasks.flatMap((t) => t.submissions.filter((s) => s.syncState !== 'SYNCED'))),
    [checklists],
  );
  const hasLocal = unsynced.some((s) => s.syncState === 'LOCAL');
  useEffect(() => {
    if (ready && hasLocal) void engine.flush();
  }, [ready, hasLocal]);

  const value: SyncValue = {
    isOnline,
    pendingCount: unsynced.length,
    isSyncing: unsynced.some((s) => s.syncState === 'UPLOADING'),
    syncError,
    simulatedOffline,
    setSimulatedOffline(v) {
      setSim(v);
      connectivity.setSimulatedOffline(v);
    },
    syncNow() {
      void engine.flush();
    },
  };

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used inside SyncProvider');
  return ctx;
}
