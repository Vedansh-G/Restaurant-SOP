import {
  CHECKLISTS_FOR_SHIFT,
  END_OF_DAY_TASKS,
  MOCK_REVIEWER,
  PAST_DAYS_TO_SEED,
  SEEDED_OUTCOMES,
  START_OF_DAY_TASKS,
  TEMPLATE_VERSION,
  type TemplateTaskSeed,
} from '../data/mockChecklists';
import type {
  CaptureLocation,
  ChecklistType,
  DailyChecklist,
  Outlet,
  Submission,
  Worker,
} from '../types/domain';
import { todayKey } from '../utils/date';
import { distanceMeters, offsetPoint } from '../utils/geo';
import { createId } from '../utils/id';
import { mockPhotoDataUri } from '../utils/mockPhoto';
import { assertOwnsTask, ownsChecklist } from './accessService';
import { storage } from './storage';

/**
 * Local checklist repository — the phone's "database".
 *
 * Holds today's checklists plus recent history for one worker, persisted to device storage.
 * Today it's seeded from mock data; later `fetchFromServer()` will replace generation, while
 * local submissions (not yet uploaded) are still kept here so the app works offline.
 */

type Listener = (checklists: DailyChecklist[]) => void;

const storageKey = (workerId: string) => `checklists:${workerId}`;

let current: { workerId: string; outletId: string; checklists: DailyChecklist[] } | null = null;
const listeners = new Set<Listener>();

function emit() {
  if (!current) return;
  const snapshot = current.checklists.filter((checklist) => checklist.outletId === current?.outletId);
  listeners.forEach((l) => l(snapshot));
}

async function persist() {
  if (current) await storage.setJSON(storageKey(current.workerId), current.checklists);
}

function seedLocation(outlet: Outlet): CaptureLocation {
  const gps = offsetPoint(outlet.location, 10 + Math.random() * 35, Math.random() * 360);
  return {
    gps,
    accuracyM: 12,
    distanceFromOutletM: distanceMeters(gps, outlet.location),
    geofence: 'INSIDE',
    simulated: true,
  };
}

function seededSubmission(
  taskId: string,
  seed: TemplateTaskSeed,
  outlet: Outlet,
  capturedAt: Date,
  attempt: number,
  review: Submission['review'],
): Submission {
  const uploaded = new Date(capturedAt.getTime() + 45_000);
  return {
    id: createId('sub'),
    taskId,
    attempt,
    photoUri: seed.photoRequired ? mockPhotoDataUri(seed.title) : undefined,
    capturedAt: capturedAt.toISOString(),
    uploadedAt: uploaded.toISOString(),
    location: seedLocation(outlet),
    syncState: 'SYNCED',
    review,
  };
}

function at(date: Date, hhmm: string, minutesBefore: number): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return new Date(d.getTime() - minutesBefore * 60_000);
}

function buildChecklist(
  worker: Worker,
  outlet: Outlet,
  type: ChecklistType,
  date: Date,
  isToday: boolean,
): DailyChecklist {
  const seeds = type === 'START_OF_DAY' ? START_OF_DAY_TASKS : END_OF_DAY_TASKS;
  const dateKey = todayKey(date);

  const tasks = seeds.map((seed) => {
    const taskId = `${worker.id}:${dateKey}:${seed.templateTaskId}`;
    const submissions: Submission[] = [];

    if (isToday) {
      const outcome = SEEDED_OUTCOMES[seed.templateTaskId];
      if (outcome) {
        const capturedAt = new Date(Date.now() - outcome.minutesAgo * 60_000);
        const reviewedAt = new Date(capturedAt.getTime() + 20 * 60_000).toISOString();
        submissions.push(
          seededSubmission(
            taskId,
            seed,
            outlet,
            capturedAt,
            1,
            outcome.kind === 'approved'
              ? { status: 'APPROVED', reviewerName: MOCK_REVIEWER, reviewedAt }
              : outcome.kind === 'rejected'
                ? { status: 'REJECTED', reviewerName: MOCK_REVIEWER, reviewedAt, reason: outcome.reason }
                : { status: 'PENDING' },
          ),
        );
      }
    } else {
      // History: mostly approved; occasionally a rejected first attempt followed by an approved redo.
      const redo = Math.random() < 0.15;
      if (redo) {
        submissions.push(
          seededSubmission(taskId, seed, outlet, at(date, seed.deadline, 75), 1, {
            status: 'REJECTED',
            reviewerName: MOCK_REVIEWER,
            reviewedAt: at(date, seed.deadline, 50).toISOString(),
            reason: 'Photo is blurry. Please hold the phone steady and capture again.',
          }),
        );
      }
      submissions.push(
        seededSubmission(taskId, seed, outlet, at(date, seed.deadline, redo ? 35 : 40 + Math.random() * 60), submissions.length + 1, {
          status: 'APPROVED',
          reviewerName: MOCK_REVIEWER,
          reviewedAt: at(date, seed.deadline, 5).toISOString(),
        }),
      );
    }

    return {
      id: taskId,
      templateTaskId: seed.templateTaskId,
      title: seed.title,
      description: seed.description,
      instructions: seed.instructions,
      photoRequired: seed.photoRequired,
      deadline: seed.deadline,
      submissions,
    };
  });

  return {
    id: `${worker.id}:${dateKey}:${type}`,
    workerId: worker.id,
    outletId: outlet.id,
    date: dateKey,
    type,
    templateVersion: TEMPLATE_VERSION[type],
    tasks,
  };
}

function generateMissing(worker: Worker, outlet: Outlet, existing: DailyChecklist[]): DailyChecklist[] {
  const result = [...existing];
  const types = CHECKLISTS_FOR_SHIFT[worker.shift];
  for (let offset = PAST_DAYS_TO_SEED; offset >= 0; offset--) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    const key = todayKey(date);
    for (const type of types) {
      if (!result.some((c) => c.date === key && c.type === type)) {
        result.push(buildChecklist(worker, outlet, type, date, offset === 0));
      }
    }
  }
  const typeOrder = (t: ChecklistType) => (t === 'START_OF_DAY' ? 0 : 1);
  return result.sort((a, b) => (a.date === b.date ? typeOrder(a.type) - typeOrder(b.type) : b.date.localeCompare(a.date)));
}

function mapSubmissions(fn: (s: Submission) => Submission): void {
  if (!current) return;
  current = {
    ...current,
    checklists: current.checklists.map((c) => ({
      ...c,
      tasks: c.tasks.map((t) => ({ ...t, submissions: t.submissions.map(fn) })),
    })),
  };
}

export const checklistService = {
  /** Load (or create) checklists for the signed-in worker. Includes recent history. */
  async load(worker: Worker, outlet: Outlet): Promise<DailyChecklist[]> {
    // Keep this Worker's prior-outlet records locally so queued work survives transfers.
    const saved = ((await storage.getJSON<DailyChecklist[]>(storageKey(worker.id))) ?? [])
      .filter((checklist) => checklist.workerId === worker.id);
    const currentOutlet = saved.filter((checklist) => ownsChecklist(worker, checklist));
    const priorOutlets = saved.filter((checklist) => checklist.outletId !== outlet.id);
    // Anything that was mid-upload when the app closed goes back in the queue.
    current = {
      workerId: worker.id,
      outletId: outlet.id,
      checklists: [...priorOutlets, ...generateMissing(worker, outlet, currentOutlet)],
    };
    mapSubmissions((s) => (s.syncState === 'UPLOADING' ? { ...s, syncState: 'QUEUED' } : s));
    await persist();
    emit();
    return current.checklists.filter((checklist) => checklist.outletId === outlet.id);
  },

  getSnapshot(): DailyChecklist[] {
    return current?.checklists.filter((checklist) => checklist.outletId === current?.outletId) ?? [];
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  async addSubmission(worker: Worker, taskId: string, submission: Submission): Promise<void> {
    if (!current || current.workerId !== worker.id) throw new Error('Checklists not loaded');
    assertOwnsTask(worker, current.checklists, taskId);
    current = {
      ...current,
      checklists: current.checklists.map((c) => ({
        ...c,
        tasks: c.tasks.map((t) => (t.id === taskId ? { ...t, submissions: [...t.submissions, submission] } : t)),
      })),
    };
    await persist();
    emit();
  },

  async updateSubmission(submissionId: string, patch: Partial<Submission>): Promise<void> {
    mapSubmissions((s) => (s.id === submissionId ? { ...s, ...patch } : s));
    await persist();
    emit();
  },

  /** Submissions that still need to reach the server. */
  unsynced(): Submission[] {
    return (current?.checklists ?? []).flatMap((c) =>
      c.tasks.flatMap((t) => t.submissions.filter((s) => s.syncState !== 'SYNCED')),
    );
  },

  clear(): void {
    current = null;
  },
};
