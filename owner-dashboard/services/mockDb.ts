import { generateOutletDay, generateTemplates, generateWorkers, type WorkerSeed } from '@/data/generator';
import { OUTLET_SEEDS, type OutletSeed } from '@/data/outlets';
import type { ChecklistType, DailyChecklist, Outlet, Review, SopTemplate, Worker } from '@/types/domain';

/**
 * In-browser stand-in for the backend. Only `services/*` may import this.
 *
 * - Seed data is generated deterministically.
 * - Owner edits (SOP templates, review decisions) are kept in localStorage so they survive reloads.
 */

type Templates = Record<ChecklistType, SopTemplate>;

const TEMPLATE_KEY = 'sop-dash:templates:v1';
const REVIEW_KEY = 'sop-dash:reviews:v1';

function read<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  if (typeof window !== 'undefined') window.localStorage.setItem(key, JSON.stringify(value));
}

function strip<T extends object, K extends keyof T>(obj: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...obj };
  keys.forEach((k) => delete copy[k]);
  return copy;
}

// ---- seed (lazy) ----
let workersByOutlet: Map<string, WorkerSeed[]> | null = null;
const seedTemplates = new Map<string, Templates>();
const dayCache = new Map<string, DailyChecklist[]>();
const sessionNow = new Date();

function seeds() {
  if (!workersByOutlet) {
    workersByOutlet = new Map(OUTLET_SEEDS.map((o, i) => [o.id, generateWorkers(o, i)]));
  }
  return workersByOutlet;
}

function seedTemplatesFor(outlet: OutletSeed): Templates {
  let t = seedTemplates.get(outlet.id);
  if (!t) {
    t = generateTemplates(outlet);
    seedTemplates.set(outlet.id, t);
  }
  return t;
}

function outletSeed(id: string): OutletSeed | undefined {
  return OUTLET_SEEDS.find((o) => o.id === id);
}

// ---- persisted owner edits ----
let templateEdits: Record<string, Templates> = read(TEMPLATE_KEY, {});
let reviewOverrides: Record<string, Review> = read(REVIEW_KEY, {});

export const mockDb = {
  outlets(): Outlet[] {
    return OUTLET_SEEDS.map((o) => strip(o, 'profile'));
  },

  outlet(id: string): Outlet | undefined {
    const o = outletSeed(id);
    return o && strip(o, 'profile');
  },

  workers(outletId: string): Worker[] {
    return (seeds().get(outletId) ?? []).map((w) => strip(w, 'reliability'));
  },

  worker(workerId: string): Worker | undefined {
    for (const list of seeds().values()) {
      const w = list.find((x) => x.id === workerId);
      if (w) return strip(w, 'reliability');
    }
    return undefined;
  },

  /** Current (editable) templates. */
  templates(outletId: string): Templates | undefined {
    const o = outletSeed(outletId);
    if (!o) return undefined;
    return templateEdits[outletId] ?? seedTemplatesFor(o);
  },

  saveTemplate(template: SopTemplate) {
    const current = this.templates(template.outletId);
    if (!current) throw new Error('Outlet not found');
    templateEdits = { ...templateEdits, [template.outletId]: { ...current, [template.type]: template } };
    write(TEMPLATE_KEY, templateEdits);
  },

  /** Generated checklists for an outlet + day, with any review decisions applied. */
  checklists(outletId: string, date: string): DailyChecklist[] {
    const o = outletSeed(outletId);
    if (!o) return [];
    const key = `${outletId}:${date}`;
    let base = dayCache.get(key);
    if (!base) {
      base = generateOutletDay(o, seeds().get(outletId) ?? [], seedTemplatesFor(o), date, sessionNow);
      dayCache.set(key, base);
    }
    if (Object.keys(reviewOverrides).length === 0) return base;
    return base.map((c) => ({
      ...c,
      tasks: c.tasks.map((t) => ({
        ...t,
        submissions: t.submissions.map((s) => (reviewOverrides[s.id] ? { ...s, review: reviewOverrides[s.id] } : s)),
      })),
    }));
  },

  setReview(submissionId: string, review: Review) {
    reviewOverrides = { ...reviewOverrides, [submissionId]: review };
    write(REVIEW_KEY, reviewOverrides);
  },

  /** The instant the mock data was generated for; used as "now" everywhere for consistency. */
  now(): Date {
    return sessionNow;
  },

  resetDemoData() {
    templateEdits = {};
    reviewOverrides = {};
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(TEMPLATE_KEY);
      window.localStorage.removeItem(REVIEW_KEY);
    }
  },
};
