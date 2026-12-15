import type {
  ChecklistTask,
  ChecklistType,
  DailyChecklist,
  Shift,
  SopTemplate,
  SopTemplateTask,
  Submission,
  Worker,
} from '@/types/domain';
import { atTime, dateKey } from '@/utils/date';
import { distanceMeters, offsetPoint } from '@/utils/geo';
import { mockPhotoUri } from '@/utils/mockPhoto';
import { createRng, type Rng } from '@/utils/random';
import { FIRST_NAMES, LAST_NAMES, PINNED_WORKERS, REJECTION_REASONS, REVIEWERS, ROLES } from './names';
import { PROFILE_RELIABILITY, type OutletSeed } from './outlets';
import { END_OF_DAY_LIBRARY, START_OF_DAY_LIBRARY, type LibraryTask } from './taskLibrary';

/**
 * Deterministic mock-data generator. Same inputs → same output, so the demo is stable
 * across reloads without shipping megabytes of JSON.
 */

export const WORKERS_PER_OUTLET = 15;

const CHECKLISTS_FOR_SHIFT: Record<Shift, ChecklistType[]> = {
  MORNING: ['START_OF_DAY'],
  EVENING: ['END_OF_DAY'],
  FULL_DAY: ['START_OF_DAY', 'END_OF_DAY'],
};

const SHIFT_PATTERN: Shift[] = ['FULL_DAY', 'MORNING', 'EVENING', 'MORNING', 'EVENING'];

// ---------- workers ----------

export interface WorkerSeed extends Worker {
  reliability: number;
}

export function generateWorkers(outlet: OutletSeed, outletIndex: number): WorkerSeed[] {
  const rng = createRng(`workers:${outlet.id}`);
  const used = new Set<string>();
  return Array.from({ length: WORKERS_PER_OUTLET }, (_, i) => {
    const id = `wrk-${outlet.id}-${String(i + 1).padStart(2, '0')}`;
    const pinned = PINNED_WORKERS[id];
    let name = pinned?.name ?? '';
    while (!name || used.has(name)) name = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
    used.add(name);
    const [first, last] = name.toLowerCase().split(' ');
    // A couple of weak performers per outlet, a few stars, most in between.
    const reliability = i % 7 === 5 ? 0.6 + rng.next() * 0.15 : 0.88 + rng.next() * 0.18;
    return {
      id,
      employeeId: `EMP-${1000 + outletIndex * WORKERS_PER_OUTLET + i + 1}`,
      name,
      email: `${first}.${last}@spiceroute.in`,
      phone: `+91 9${rng.int(100000000, 999999999)}`,
      outletId: outlet.id,
      shift: pinned?.shift ?? SHIFT_PATTERN[i % SHIFT_PATTERN.length],
      role: pinned?.role ?? rng.pick(ROLES),
      reliability,
    };
  });
}

// ---------- templates ----------

function pickTasks(rng: Rng, library: LibraryTask[], outletId: string): SopTemplateTask[] {
  const core = library.filter((t) => t.core);
  const extras = library.filter((t) => !t.core).filter(() => rng.chance(0.45)).slice(0, 3);
  return [...core, ...extras]
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .map(({ key, core: _core, ...rest }) => ({ ...rest, id: `${outletId}-${key}` }));
}

export function generateTemplates(outlet: OutletSeed): Record<ChecklistType, SopTemplate> {
  const rng = createRng(`templates:${outlet.id}`);
  const updated = new Date();
  updated.setDate(updated.getDate() - rng.int(8, 40));
  const base = { outletId: outlet.id, updatedAt: updated.toISOString(), updatedBy: 'Vikram Mehta' };
  return {
    START_OF_DAY: { ...base, type: 'START_OF_DAY', version: rng.int(1, 4), tasks: pickTasks(rng, START_OF_DAY_LIBRARY, outlet.id) },
    END_OF_DAY: { ...base, type: 'END_OF_DAY', version: rng.int(1, 3), tasks: pickTasks(rng, END_OF_DAY_LIBRARY, outlet.id) },
  };
}

// ---------- daily checklists ----------

const MIN = 60_000;

function buildSubmission(
  rng: Rng,
  taskId: string,
  task: SopTemplateTask,
  outlet: OutletSeed,
  attempt: number,
  capturedAt: Date,
  outsideChance: number,
): Omit<Submission, 'review' | 'awaitingSync'> {
  const outside = rng.chance(outsideChance);
  const gps = offsetPoint(outlet.location, outside ? 160 + rng.next() * 400 : rng.next() * 60, rng.next() * 360);
  const distance = distanceMeters(gps, outlet.location);
  return {
    id: `${taskId}:a${attempt}`,
    attempt,
    photoUri: task.photoRequired ? mockPhotoUri(task.title, capturedAt.toISOString(), rng.int(0, 9)) : undefined,
    capturedAt: capturedAt.toISOString(),
    uploadedAt: new Date(capturedAt.getTime() + rng.int(10, 120) * 1000).toISOString(),
    location: {
      gps,
      accuracyM: rng.int(6, 30),
      distanceFromOutletM: distance,
      geofence: distance <= outlet.geofenceRadiusM ? 'INSIDE' : 'OUTSIDE',
    },
  };
}

function simulateTask(
  rng: Rng,
  task: SopTemplateTask,
  taskId: string,
  date: string,
  outlet: OutletSeed,
  reliability: number,
  now: Date,
): Submission[] {
  const deadline = atTime(date, task.deadline);
  const minsToDeadline = (deadline.getTime() - now.getTime()) / MIN;
  const notYetDue = minsToDeadline > 0;

  // Will this worker have done the task by now?
  const doneChance = notYetDue ? (minsToDeadline < 90 ? 0.5 * reliability : 0) : Math.min(0.995, 0.35 + 0.65 * reliability);
  if (!rng.chance(doneChance)) return [];

  const latestPossible = Math.min(deadline.getTime(), now.getTime() - 4 * MIN);
  const capturedAt = new Date(latestPossible - rng.int(5, 80) * MIN);
  const minsSince = (now.getTime() - capturedAt.getTime()) / MIN;
  const outsideChance = 0.03 + (1 - reliability) * 0.25;
  const reviewer = rng.pick(REVIEWERS);
  const first = buildSubmission(rng, taskId, task, outlet, 1, capturedAt, outsideChance);

  // Recent captures on a flaky connection haven't uploaded yet.
  if (minsSince < 180 && rng.chance(0.07)) {
    return [{ ...first, uploadedAt: undefined, awaitingSync: true, review: { status: 'PENDING' } }];
  }

  const reviewDelay = rng.int(10, 70);
  const reviewed = minsSince > reviewDelay && rng.chance(minsSince > 24 * 60 ? 0.98 : 0.75);
  if (!reviewed) return [{ ...first, awaitingSync: false, review: { status: 'PENDING' } }];

  const reviewedAt = new Date(capturedAt.getTime() + reviewDelay * MIN);
  const rejected = rng.chance(0.02 + (1 - reliability) * 0.3);
  if (!rejected) {
    return [{ ...first, awaitingSync: false, review: { status: 'APPROVED', reviewerName: reviewer, reviewedAt: reviewedAt.toISOString() } }];
  }

  const rejection: Submission = {
    ...first,
    awaitingSync: false,
    review: { status: 'REJECTED', reviewerName: reviewer, reviewedAt: reviewedAt.toISOString(), reason: rng.pick(REJECTION_REASONS) },
  };

  // Did they redo it?
  const minsSinceRejection = (now.getTime() - reviewedAt.getTime()) / MIN;
  if (minsSinceRejection < 20 || !rng.chance(0.55 + reliability * 0.3)) return [rejection];
  const redoAt = new Date(reviewedAt.getTime() + rng.int(8, Math.min(18, minsSinceRejection - 2)) * MIN);
  const redo = buildSubmission(rng, taskId, task, outlet, 2, redoAt, outsideChance / 2);
  const redoReviewed = (now.getTime() - redoAt.getTime()) / MIN > 30 && rng.chance(0.85);
  return [
    rejection,
    {
      ...redo,
      awaitingSync: false,
      review: redoReviewed
        ? { status: 'APPROVED', reviewerName: reviewer, reviewedAt: new Date(redoAt.getTime() + 25 * MIN).toISOString() }
        : { status: 'PENDING' },
    },
  ];
}

/**
 * Generate every worker's checklists for one outlet and day, from the template *as it was*
 * (the seed version). Later template edits don't rewrite these — that's the point.
 */
export function generateOutletDay(
  outlet: OutletSeed,
  workers: WorkerSeed[],
  templates: Record<ChecklistType, SopTemplate>,
  date: string,
  now: Date,
): DailyChecklist[] {
  const isFuture = date > dateKey(now);
  if (isFuture) return [];
  const outletRel = PROFILE_RELIABILITY[outlet.profile];
  const dayRng = createRng(`day:${outlet.id}:${date}`);
  // Some days are just worse than others.
  const dayFactor = 0.94 + dayRng.next() * 0.08;

  return workers.flatMap((w) => {
    // Roughly one worker in fifteen is on leave on any given day.
    if (dayRng.chance(0.06) && !PINNED_WORKERS[w.id]) return [];
    const reliability = Math.min(0.995, outletRel * w.reliability * dayFactor);
    return CHECKLISTS_FOR_SHIFT[w.shift].map((type): DailyChecklist => {
      const template = templates[type];
      const id = `${w.id}:${date}:${type}`;
      const rng = createRng(id);
      const tasks: ChecklistTask[] = template.tasks.map((t) => {
        const taskId = `${id}:${t.id}`;
        return {
          id: taskId,
          templateTaskId: t.id,
          title: t.title,
          description: t.description,
          photoRequired: t.photoRequired,
          deadline: t.deadline,
          submissions: simulateTask(rng, t, taskId, date, outlet, reliability, now),
        };
      });
      return { id, workerId: w.id, outletId: outlet.id, date, type, templateVersion: template.version, tasks };
    });
  });
}
