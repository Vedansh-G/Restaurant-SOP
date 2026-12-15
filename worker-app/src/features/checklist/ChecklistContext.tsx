import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { checklistService } from '../../services/checklistService';
import type { CaptureResult, DailyChecklist, Submission } from '../../types/domain';
import { todayKey } from '../../utils/date';
import { createId } from '../../utils/id';
import { useSession } from '../auth/AuthContext';

interface ChecklistValue {
  /** All loaded checklists, newest first (today + recent history). */
  checklists: DailyChecklist[];
  today: DailyChecklist[];
  ready: boolean;
  error: string | null;
  reload(): void;
  submitPhoto(taskId: string, capture: CaptureResult): Promise<void>;
  /** For tasks where photo proof is optional. */
  markDone(taskId: string): Promise<void>;
}

const ChecklistContext = createContext<ChecklistValue | null>(null);

export function ChecklistProvider({ children }: { children: ReactNode }) {
  const { worker, outlet } = useSession();
  const [checklists, setChecklists] = useState<DailyChecklist[]>(checklistService.getSnapshot());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => checklistService.subscribe(setChecklists), []);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    checklistService
      .load(worker, outlet)
      .then(() => !cancelled && setReady(true))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load your checklists.'));
    return () => {
      cancelled = true;
    };
  }, [worker, outlet, attempt]);

  const addSubmission = useCallback(
    async (taskId: string, partial: Omit<Submission, 'id' | 'taskId' | 'attempt' | 'syncState' | 'review'>) => {
      const task = checklistService
        .getSnapshot()
        .flatMap((c) => c.tasks)
        .find((t) => t.id === taskId);
      if (!task) throw new Error('Task not found');
      await checklistService.addSubmission(worker, taskId, {
        ...partial,
        id: createId('sub'),
        taskId,
        attempt: task.submissions.length + 1,
        syncState: 'LOCAL',
        review: { status: 'PENDING' },
      });
    },
    [worker],
  );

  const value = useMemo<ChecklistValue>(() => {
    const key = todayKey();
    return {
      checklists,
      today: checklists.filter((c) => c.date === key),
      ready,
      error,
      reload: () => setAttempt((n) => n + 1),
      submitPhoto: (taskId, capture) =>
        addSubmission(taskId, {
          photoUri: capture.photoUri,
          capturedAt: capture.capturedAt,
          location: capture.location,
        }),
      markDone: (taskId) => addSubmission(taskId, { capturedAt: new Date().toISOString() }),
    };
  }, [checklists, ready, error, addSubmission]);

  return <ChecklistContext.Provider value={value}>{children}</ChecklistContext.Provider>;
}

export function useChecklists(): ChecklistValue {
  const ctx = useContext(ChecklistContext);
  if (!ctx) throw new Error('useChecklists must be used inside ChecklistProvider');
  return ctx;
}
