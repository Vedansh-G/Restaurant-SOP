import type { OrgState } from '@/services/rules/state';
import { createEmptyState } from '@/services/rules/state';
import type { AdminUser, OwnerUser, SupervisorUser, TaskInstance, User, WorkerUser } from '@/types/model';

/** A fixed instant so every run sees the same seeded history. */
export const NOW = new Date('2026-12-15T14:30:00+05:30');

export const T = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 15, h, m)).toISOString();

const person = (id: string, name: string) => ({
  id,
  name,
  email: `${id}@test.local`,
  phone: '',
  status: 'ACTIVE' as const,
  createdAt: T(0),
  deactivatedAt: null,
  lastActiveAt: null,
});

/**
 * Small hand-built organisation for rule tests, covering all four roles:
 *   owner; admins A (o1, o2) and B (o3) and an Admin with nothing;
 *   supervisors s1, s2 at o1 (s2 since later), s3 at o2 and o3, s4 at o3;
 *   workers w1 (o1), w2 (o2), w3 (o3).
 */
export function smallOrg(): OrgState {
  const s = createEmptyState();
  const users: User[] = [
    { ...person('owner', 'Owner'), role: 'OWNER' } satisfies OwnerUser,
    { ...person('admA', 'Admin A'), role: 'ADMIN' } satisfies AdminUser,
    { ...person('admB', 'Admin B'), role: 'ADMIN' } satisfies AdminUser,
    { ...person('admC', 'Admin C'), role: 'ADMIN' } satisfies AdminUser,
    { ...person('s1', 'Sup One'), role: 'SUPERVISOR' } satisfies SupervisorUser,
    { ...person('s2', 'Sup Two'), role: 'SUPERVISOR' } satisfies SupervisorUser,
    { ...person('s3', 'Sup Three'), role: 'SUPERVISOR' } satisfies SupervisorUser,
    { ...person('s4', 'Sup Four'), role: 'SUPERVISOR' } satisfies SupervisorUser,
    ...(['o1', 'o2', 'o3'] as const).map(
      (o, i): WorkerUser => ({
        ...person(`w${i + 1}`, `Worker ${i + 1}`),
        role: 'WORKER',
        employeeId: `EMP-${i + 1}`,
        outletId: o,
        shift: 'FULL_DAY',
        jobTitle: 'Kitchen Staff',
        joinedAt: T(0),
      }),
    ),
  ];
  users.forEach((u) => s.users.set(u.id, u));
  for (const id of ['o1', 'o2', 'o3']) {
    s.outlets.set(id, { id, name: `Outlet ${id}`, area: 'Area', city: 'City', address: '', location: { lat: 19, lng: 72 }, geofenceRadiusM: 100 });
  }
  s.outletAdminAssignments.push(
    { id: 'own1', outletId: 'o1', adminId: 'admA', startedAt: T(0), endedAt: null, assignedBy: 'owner' },
    { id: 'own2', outletId: 'o2', adminId: 'admA', startedAt: T(0), endedAt: null, assignedBy: 'owner' },
    { id: 'own3', outletId: 'o3', adminId: 'admB', startedAt: T(0), endedAt: null, assignedBy: 'owner' },
  );
  s.supervisorOutlets.push(
    { id: 'l1', supervisorId: 's1', outletId: 'o1', since: T(0), until: null },
    { id: 'l2', supervisorId: 's2', outletId: 'o1', since: T(1), until: null },
    { id: 'l3', supervisorId: 's3', outletId: 'o2', since: T(0), until: null },
    { id: 'l4', supervisorId: 's3', outletId: 'o3', since: T(0), until: null },
    { id: 'l5', supervisorId: 's4', outletId: 'o3', since: T(0), until: null },
  );
  return s;
}

let taskSeq = 0;

export function addTask(s: OrgState, outletId: string, workerId: string, photoRequired = false): TaskInstance {
  const t: TaskInstance = {
    id: `task-${++taskSeq}`,
    checklistId: 'cl',
    outletId,
    date: '2026-12-15',
    sopId: 'sop',
    sopName: 'SOP',
    checklistType: 'START_OF_DAY',
    taskDefinitionId: 'def',
    title: 'Task',
    description: '',
    instructions: [],
    photoRequired,
    mandatory: true,
    deadline: T(4),
    assignedWorkerId: workerId,
  };
  s.tasks.set(t.id, t);
  return t;
}

export const u = <T extends User>(s: OrgState, id: string) => s.users.get(id) as T;
