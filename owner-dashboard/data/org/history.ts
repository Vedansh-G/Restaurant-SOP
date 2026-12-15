import type { ChecklistType, CaptureLocation, Shift, TaskInstance, User, WorkerUser } from '@/types/model';
import { adminOutletIds } from '@/services/rules/access';
import { assignOutletsToAdmin, releaseOutlet, setAdminStatus } from '@/services/rules/outletOwnership';
import { decideReview, eligibleSupervisors, openAssignment, reassignReviews } from '@/services/rules/reviewRotation';
import { createEmptyState, type OrgState } from '@/services/rules/state';
import { recordSubmission } from '@/services/rules/submissions';
import { addSupervisorToOutlet, removeSupervisorFromOutlet, setSupervisorStatus } from '@/services/rules/supervisors';
import { assignmentAppliesOn, getVersion } from '@/services/rules/sopVersioning';
import { atTime, dateKey, parseDateKey } from '@/utils/date';
import { distanceMeters, offsetPoint } from '@/utils/geo';
import { createRng, hashString } from '@/utils/random';
import { PINNED_WORKERS, REJECTION_REASONS } from '../names';
import { OUTLET_SEEDS, PROFILE_RELIABILITY } from '../outlets';
import { ADMINS, buildWorkers, INITIAL_OWNERSHIP, OWNER, SUPERVISOR_LINKS, SUPERVISORS, supervisorSpeed } from './people';
import { buildSopCatalogue } from './sops';

/**
 * MOCK DATA — builds the whole organisation with HISTORY_DAYS of activity, relative to `now`.
 *
 * Everything that changes over time (ownership moves, Supervisor deactivations, uploads,
 * round-robin assignment, reviews, resubmissions) is replayed in time order through the
 * business-rule functions in services/rules. The seeded history therefore obeys the same
 * invariants the rules enforce for live actions. Deterministic: same `now` → same data.
 */

export const HISTORY_DAYS = 60;

const MIN = 60_000;

const SHIFTS_FOR: Record<ChecklistType, Shift[]> = {
  START_OF_DAY: ['MORNING', 'FULL_DAY'],
  END_OF_DAY: ['EVENING', 'FULL_DAY'],
};

// ---------- tiny priority queue (time, then insertion order) ----------

interface Ev {
  at: string;
  seq: number;
  run: () => void;
}

class EventQueue {
  private heap: Ev[] = [];
  private seq = 0;

  push(at: string, run: () => void) {
    const h = this.heap;
    h.push({ at, seq: this.seq++, run });
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(h[i], h[p])) break;
      [h[i], h[p]] = [h[p], h[i]];
      i = p;
    }
  }

  pop(): Ev | undefined {
    const h = this.heap;
    if (h.length === 0) return undefined;
    const top = h[0];
    const last = h.pop()!;
    if (h.length > 0) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l], h[m])) m = l;
        if (r < h.length && this.less(h[r], h[m])) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m], h[i]];
        i = m;
      }
    }
    return top;
  }

  private less(a: Ev, b: Ev) {
    return a.at < b.at || (a.at === b.at && a.seq < b.seq);
  }
}

// ---------- build ----------

export function buildOrgState(now: Date, days = HISTORY_DAYS): OrgState {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const agoKey = (n: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - n);
    return dateKey(d);
  };
  const agoIso = (n: number, hhmm: string) => atTime(agoKey(n), hhmm).toISOString();

  const state = createEmptyState();
  const queue = new EventQueue();

  // --- static records ---
  const outletReliability = new Map<string, number>();
  for (const { profile, managerName: _m, ...outlet } of OUTLET_SEEDS) {
    state.outlets.set(outlet.id, outlet);
    outletReliability.set(outlet.id, PROFILE_RELIABILITY[profile]);
  }

  const owner: User = { ...OWNER };
  const users: User[] = [owner, ...ADMINS.map((a) => ({ ...a })), ...SUPERVISORS.map((s) => ({ ...s }))];
  const workerProfiles = buildWorkers(agoIso(12, '09:00'));
  const workerReliability = new Map<string, number>();
  for (const { user, reliability } of workerProfiles) {
    users.push(user);
    workerReliability.set(user.id, reliability);
  }
  users.forEach((u) => state.users.set(u.id, u));
  const user = <T extends User>(id: string) => state.users.get(id) as T;

  const catalogue = buildSopCatalogue(now);
  catalogue.sops.forEach((s) => state.sops.set(s.id, s));
  state.sopVersions.push(...catalogue.versions);
  state.sopAssignments.push(...catalogue.assignments);

  // --- organisation changes, as dated events ---
  queue.push(agoIso(150, '09:00'), () => {
    for (const [adminId, outletIds] of Object.entries(INITIAL_OWNERSHIP)) {
      assignOutletsToAdmin(state, { actor: owner, adminId, outletIds, at: agoIso(150, '09:00') });
    }
  });
  queue.push(agoIso(149, '10:00'), () => {
    const at = agoIso(149, '10:00');
    for (const [supervisorId, outletIds] of Object.entries(SUPERVISOR_LINKS)) {
      for (const outletId of outletIds) {
        const admin = Object.entries(INITIAL_OWNERSHIP).find(([, o]) => o.includes(outletId))![0];
        addSupervisorToOutlet(state, { actor: user(admin), supervisorId, outletId, at });
      }
    }
  });
  // Deepa Rao gives up out-20 and is deactivated; out-20 stays unassigned.
  queue.push(agoIso(30, '11:00'), () => {
    releaseOutlet(state, { actor: owner, outletId: 'out-20', at: agoIso(30, '11:00') });
    setAdminStatus(state, { actor: owner, adminId: 'adm-05', active: false, at: agoIso(30, '11:05') });
  });
  // A Supervisor leaves; their pending reviews go to the pool, the Admin redistributes them.
  queue.push(agoIso(20, '10:00'), () => {
    setSupervisorStatus(state, { actor: user('adm-01'), supervisorId: 'sup-39', active: false, at: agoIso(20, '10:00') });
    queue.push(agoIso(20, '11:00'), () => sweepPool('adm-01', 'out-03', agoIso(20, '11:00')));
  });
  // A Supervisor moves outlet.
  queue.push(agoIso(15, '15:00'), () => {
    const at = agoIso(15, '15:00');
    removeSupervisorFromOutlet(state, { actor: user('adm-02'), supervisorId: 'sup-14', outletId: 'out-06', at });
    addSupervisorToOutlet(state, { actor: user('adm-02'), supervisorId: 'sup-14', outletId: 'out-07', at });
    queue.push(agoIso(15, '15:45'), () => sweepPool('adm-02', 'out-06', agoIso(15, '15:45')));
  });
  // The Owner moves Connaught Place from Farah Siddiqui to Sameer Kapoor.
  queue.push(agoIso(10, '12:00'), () => {
    assignOutletsToAdmin(state, { actor: owner, adminId: 'adm-03', outletIds: ['out-08'], at: agoIso(10, '12:00') });
  });
  // An Admin rebalances work between two Supervisors.
  queue.push(agoIso(3, '10:15'), () => {
    const at = agoIso(3, '10:15');
    const [from, to] = eligibleSupervisors(state, 'out-02', at);
    const items = [...state.reviewAssignments.values()]
      .filter((a) => a.endedAt === null && a.outletId === 'out-02' && a.supervisorId === from)
      .slice(0, 3)
      .map((a) => ({ submissionId: a.submissionId, expectedSupervisorId: from }));
    if (!items.length || !to) return;
    reassignReviews(state, { actor: user('adm-01'), items, toSupervisorId: to, note: 'Balancing workload', at });
    items.forEach((i) => scheduleDecision(i.submissionId));
  });
  // out-12 loses its only Supervisor yesterday morning: new uploads collect in its pool.
  queue.push(agoIso(1, '07:00'), () => {
    setSupervisorStatus(state, { actor: user('adm-03'), supervisorId: 'sup-22', active: false, at: agoIso(1, '07:00') });
  });

  function sweepPool(adminId: string, outletId: string, at: string) {
    if (!adminOutletIds(state, adminId).includes(outletId)) return;
    const eligible = eligibleSupervisors(state, outletId, at);
    if (!eligible.length) return;
    const pooled = [...state.reviewAssignments.values()].filter((a) => a.endedAt === null && a.outletId === outletId && a.supervisorId === null);
    pooled.forEach((a, i) => {
      reassignReviews(state, {
        actor: user(adminId),
        items: [{ submissionId: a.submissionId, expectedSupervisorId: null }],
        toSupervisorId: eligible[i % eligible.length],
        note: 'Redistributed from pool',
        at,
      });
      scheduleDecision(a.submissionId);
    });
  }

  // --- reviews ---

  function scheduleDecision(submissionId: string) {
    const open = openAssignment(state, submissionId);
    if (!open || open.supervisorId === null) return;
    const rng = createRng(`review:${open.id}:${submissionId}`);
    const speed = supervisorSpeed(open.supervisorId);
    const roll = rng.next();
    const mins = roll < 0.85 ? rng.int(8, 75) * speed : roll < 0.97 ? rng.int(90, 200) * speed : rng.int(240, 480);
    const at = new Date(Date.parse(open.startedAt) + mins * MIN).toISOString();
    if (at > nowIso) return; // still pending now
    const assignmentId = open.id;
    queue.push(at, () => decide(submissionId, assignmentId, at));
  }

  function decide(submissionId: string, assignmentId: string, at: string) {
    const open = openAssignment(state, submissionId);
    // Reassigned or returned to the pool since this was scheduled.
    if (!open || open.id !== assignmentId || open.supervisorId === null) return;
    const sub = state.submissions.get(submissionId)!;
    const rel = reliabilityFor(sub.workerId, sub.outletId);
    const rng = createRng(`decide:${submissionId}`);
    const outsideFence = sub.location?.geofence === 'OUTSIDE';
    const rejected = rng.chance(0.02 + (1 - rel) * 0.3 + (outsideFence ? 0.25 : 0));
    decideReview(state, {
      actor: user(open.supervisorId),
      submissionId,
      decision: rejected ? 'REJECTED' : 'APPROVED',
      reason: rejected ? rng.pick(REJECTION_REASONS) : undefined,
      at,
    });
    if (!rejected || sub.attempt >= 3 || !rng.chance(0.55 + rel * 0.3)) return;
    const task = state.tasks.get(sub.taskInstanceId)!;
    const capturedMs = Date.parse(at) + rng.int(8, 40) * MIN;
    if (capturedMs > nowMs - 4 * MIN) return;
    scheduleCapture(task, capturedMs, sub.attempt + 1);
  }

  function reliabilityFor(workerId: string, outletId: string): number {
    return Math.min(0.995, (outletReliability.get(outletId) ?? 0.8) * (workerReliability.get(workerId) ?? 0.9));
  }

  // --- submissions ---

  function scheduleCapture(task: TaskInstance, capturedMs: number, attempt: number) {
    const rng = createRng(`capture:${task.id}:${attempt}`);
    const uploadDelayMs = rng.chance(0.07) ? rng.int(20, 240) * MIN : rng.int(10, 120) * 1000;
    const capturedAt = new Date(capturedMs).toISOString();
    const uploadMs = capturedMs + uploadDelayMs;
    const uploaded = uploadMs <= nowMs;
    const uploadedAt = uploaded ? new Date(uploadMs).toISOString() : undefined;
    const outlet = state.outlets.get(task.outletId)!;
    const rel = reliabilityFor(task.assignedWorkerId, task.outletId);
    const outside = rng.chance((0.03 + (1 - rel) * 0.25) / attempt);
    const gps = offsetPoint(outlet.location, outside ? 160 + rng.next() * 400 : rng.next() * 60, rng.next() * 360);
    const distance = distanceMeters(gps, outlet.location);
    const location: CaptureLocation = {
      gps,
      accuracyM: rng.int(6, 30),
      distanceFromOutletM: distance,
      geofence: distance <= outlet.geofenceRadiusM ? 'INSIDE' : 'OUTSIDE',
    };
    // A capture still on the phone is known to the server only as metadata (uploadedAt = null).
    queue.push(uploadedAt ?? capturedAt, () => {
      const sub = recordSubmission(state, {
        actor: user<WorkerUser>(task.assignedWorkerId),
        taskId: task.id,
        clientSubmissionId: `seed:${task.id}:${attempt}`,
        capturedAt,
        uploadedAt,
        // Resolved to an image by the UI; real photos will be object-storage URLs.
        photoUri: task.photoRequired ? `mock-photo:${hashString(task.id) % 10}` : undefined,
        location,
      });
      if (uploadedAt) scheduleDecision(sub.id);
    });
  }

  function simulateFirstAttempt(task: TaskInstance, dayFactor: number) {
    const rng = createRng(`first:${task.id}`);
    const rel = Math.min(0.995, reliabilityFor(task.assignedWorkerId, task.outletId) * dayFactor);
    const deadlineMs = Date.parse(task.deadline);
    const minsToDeadline = (deadlineMs - nowMs) / MIN;
    const doneChance = minsToDeadline > 0 ? (minsToDeadline < 90 ? 0.5 * rel : 0) : Math.min(0.995, 0.35 + 0.65 * rel);
    if (!rng.chance(doneChance)) return;
    const late = minsToDeadline <= 0 && rng.chance((1 - rel) * 0.35);
    let capturedMs = late ? deadlineMs + rng.int(10, 90) * MIN : Math.min(deadlineMs, nowMs) - rng.int(5, 80) * MIN;
    capturedMs = Math.min(capturedMs, nowMs - 4 * MIN);
    scheduleCapture(task, capturedMs, 1);
  }

  // --- daily checklists and task instances ---
  const workersByOutlet = new Map<string, WorkerUser[]>();
  for (const { user: w } of workerProfiles) {
    const list = workersByOutlet.get(w.outletId) ?? [];
    list.push(w);
    workersByOutlet.set(w.outletId, list);
  }

  for (let d = days - 1; d >= 0; d--) {
    const date = agoKey(d);
    const weekday = parseDateKey(date).getDay();
    const dayEnd = atTime(date, '23:59').toISOString();

    for (const outlet of state.outlets.values()) {
      const dayRng = createRng(`v2day:${outlet.id}:${date}`);
      const dayFactor = 0.94 + dayRng.next() * 0.08;
      const present = (workersByOutlet.get(outlet.id) ?? []).filter(
        (w) => (w.deactivatedAt === null || w.deactivatedAt > dayEnd) && (PINNED_WORKERS[w.id] || !dayRng.chance(0.06)),
      );
      if (!present.length) continue;

      for (const a of state.sopAssignments) {
        if (!assignmentAppliesOn(a, outlet.id, date, weekday)) continue;
        const sop = state.sops.get(a.sopId)!;
        const version = getVersion(state, a.sopId, a.sopVersion);
        const onShift = present.filter((w) => SHIFTS_FOR[sop.checklistType].includes(w.shift));
        const crew = onShift.length ? onShift : present;
        const offset = (hashString(`${a.id}:${date}`) % crew.length) + d;
        const checklistId = `${outlet.id}:${date}:${sop.id}`;
        const taskIds: string[] = [];

        version.tasks.forEach((def, i) => {
          const task: TaskInstance = {
            id: `${checklistId}:${def.id.slice(sop.id.length + 1)}`,
            checklistId,
            outletId: outlet.id,
            date,
            sopId: sop.id,
            sopName: sop.name,
            checklistType: sop.checklistType,
            taskDefinitionId: def.id,
            title: def.title,
            description: def.description,
            instructions: def.instructions,
            photoRequired: def.photoRequired,
            mandatory: def.mandatory,
            deadline: atTime(date, a.deadlineOverrides?.[def.id] ?? def.deadline).toISOString(),
            assignedWorkerId: crew[(i + offset) % crew.length].id,
          };
          state.tasks.set(task.id, task);
          taskIds.push(task.id);
          simulateFirstAttempt(task, dayFactor);
        });

        state.checklists.set(checklistId, {
          id: checklistId,
          outletId: outlet.id,
          date,
          sopAssignmentId: a.id,
          sopId: sop.id,
          sopName: sop.name,
          sopVersion: version.version,
          checklistType: sop.checklistType,
          taskIds,
        });
      }
    }
  }

  // --- run history ---
  for (let ev = queue.pop(); ev; ev = queue.pop()) ev.run();

  // --- last-active timestamps ---
  for (const s of state.submissions.values()) {
    const w = state.users.get(s.workerId)!;
    if (!w.lastActiveAt || s.capturedAt > w.lastActiveAt) w.lastActiveAt = s.capturedAt;
  }
  for (const r of state.reviewDecisions.values()) {
    const u = state.users.get(r.reviewerId)!;
    if (!u.lastActiveAt || r.decidedAt > u.lastActiveAt) u.lastActiveAt = r.decidedAt;
  }
  [owner, ...ADMINS.map((a) => state.users.get(a.id)!)].forEach((u, i) => {
    u.lastActiveAt = u.status === 'ACTIVE' ? new Date(nowMs - (i * 41 + 6) * MIN).toISOString() : u.deactivatedAt;
  });

  return state;
}
