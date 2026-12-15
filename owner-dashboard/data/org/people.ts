import type { AdminUser, OwnerUser, Shift, SupervisorUser, WorkerUser } from '@/types/model';
import { generateWorkers, type WorkerSeed } from '../generator';
import { OUTLET_SEEDS } from '../outlets';

/**
 * MOCK DATA — the organisation's people and their relationships (ARCHITECTURE.md §11).
 * Relationship *records* (ownership, supervisor links) are not stored here as current state:
 * history.ts creates them through the business-rule functions at the right moments, so the
 * seeded history obeys exactly the same rules as live actions.
 */

export const DEMO_PASSWORD = 'demo1234';

const created = '2026-01-05T04:30:00.000Z';

function base(id: string, name: string, phone: string) {
  const [first, last] = name.toLowerCase().split(' ');
  return {
    id,
    name,
    email: `${first}.${last}@spiceroute.in`,
    phone,
    status: 'ACTIVE' as const,
    createdAt: created,
    deactivatedAt: null,
    lastActiveAt: null,
  };
}

// ---------- Owner ----------

export const OWNER: OwnerUser = { ...base('usr-owner', 'Vikram Mehta', '+91 98200 11111'), role: 'OWNER' };

// ---------- Admins ----------

export const ADMINS: AdminUser[] = [
  { ...base('adm-01', 'Ananya Krishnan', '+91 98201 22001'), role: 'ADMIN' },
  { ...base('adm-02', 'Rajeev Menon', '+91 98451 22002'), role: 'ADMIN' },
  { ...base('adm-03', 'Sameer Kapoor', '+91 98110 22003'), role: 'ADMIN' },
  { ...base('adm-04', 'Farah Siddiqui', '+91 98490 22004'), role: 'ADMIN' },
  // Becomes inactive with no outlets (history.ts releases out-20 and deactivates her).
  { ...base('adm-05', 'Deepa Rao', '+91 98860 22005'), role: 'ADMIN' },
];

/** Who owned what when the history starts. history.ts applies the later changes. */
export const INITIAL_OWNERSHIP: Record<string, string[]> = {
  'adm-01': ['out-01', 'out-02', 'out-03', 'out-04', 'out-15', 'out-16'],
  'adm-02': ['out-05', 'out-06', 'out-07', 'out-13', 'out-14'],
  'adm-03': ['out-11', 'out-12'],
  'adm-04': ['out-08', 'out-09', 'out-10', 'out-17', 'out-18', 'out-19'],
  'adm-05': ['out-20'],
};

// ---------- Supervisors ----------

const SUPERVISOR_NAMES = [
  'Anil Kapoor', 'Meera Pillai', 'Sandeep Rawat', 'Fatima Sheikh', 'Rohit Bhatia', 'Nisha Agarwal',
  'Vivek Chandra', 'Swati Kulkarni', 'Harish Nambiar', 'Lata Deshmukh', 'Kunal Sethi', 'Rekha Pillai',
  'Arvind Saxena', 'Bhavna Trivedi', 'Tarun Ahuja', 'Geeta Raman', 'Nitin Chauhan', 'Pallavi Joshi',
  'Yusuf Merchant', 'Sangeeta Bose', 'Ashok Pandey', 'Madhuri Patil', 'Ravi Shankar', 'Smita Kamath',
  'Jatin Malhotra', 'Uma Srinivasan', 'Pradeep Nair', 'Aparna Sen', 'Irfan Khan', 'Shobha Hegde',
  'Mukesh Yadav', 'Neelam Arora', 'Satish Reddy', 'Kiran Shetty', 'Gautam Das', 'Rupa Banerjee',
  'Dev Mathur', 'Tanvi Shah', 'Om Prakash',
];

/**
 * Supervisor → outlets. Usually two per outlet, with these deliberate cases:
 *  - sup-01, sup-28 and sup-29 cover two outlets each;
 *  - out-01, out-03 and out-10 have three;
 *  - out-12 has a single Supervisor, deactivated yesterday → its pool fills up;
 *  - out-20 has a single Supervisor;
 *  - sup-39 at out-03 is deactivated 20 days ago;
 *  - sup-14 moves from out-06 to out-07 15 days ago.
 */
export const SUPERVISOR_LINKS: Record<string, string[]> = {
  'sup-01': ['out-01', 'out-02'],
  'sup-02': ['out-01'],
  'sup-03': ['out-02'],
  'sup-04': ['out-03'],
  'sup-05': ['out-03'],
  'sup-06': ['out-04'],
  'sup-07': ['out-04'],
  'sup-08': ['out-05'],
  'sup-09': ['out-05'],
  'sup-10': ['out-06'],
  'sup-11': ['out-06'],
  'sup-12': ['out-07'],
  'sup-13': ['out-08'],
  'sup-14': ['out-06'],
  'sup-15': ['out-08'],
  'sup-16': ['out-09'],
  'sup-17': ['out-09'],
  'sup-18': ['out-10'],
  'sup-19': ['out-10'],
  'sup-20': ['out-11'],
  'sup-21': ['out-11'],
  'sup-22': ['out-12'],
  'sup-23': ['out-13'],
  'sup-24': ['out-13'],
  'sup-25': ['out-14'],
  'sup-26': ['out-14'],
  'sup-27': ['out-15'],
  'sup-28': ['out-15', 'out-16'],
  'sup-29': ['out-16', 'out-17'],
  'sup-30': ['out-17'],
  'sup-31': ['out-18'],
  'sup-32': ['out-18'],
  'sup-33': ['out-19'],
  'sup-34': ['out-19'],
  'sup-35': ['out-20'],
  'sup-36': ['out-01'],
  'sup-37': ['out-07'],
  'sup-38': ['out-10'],
  'sup-39': ['out-03'],
};

export const SUPERVISORS: SupervisorUser[] = SUPERVISOR_NAMES.map((name, i) => ({
  ...base(`sup-${String(i + 1).padStart(2, '0')}`, name, `+91 9${(870000000 + i * 7919).toString()}`),
  role: 'SUPERVISOR',
}));

/** How quickly each Supervisor tends to review (1 = average). Mock behaviour only. */
export function supervisorSpeed(id: string): number {
  const n = Number(id.slice(4));
  return [0.6, 0.8, 1, 1, 1.2, 1.5, 0.9, 1.1][n % 8];
}

// ---------- Workers ----------

/** Workers deactivated during the history window (one per fourth outlet). */
export function isInactiveWorkerSeed(outletIndex: number, i: number): boolean {
  return outletIndex % 4 === 3 && i === 14;
}

export interface WorkerProfile {
  user: WorkerUser;
  reliability: number;
}

function toWorkerUser(w: WorkerSeed, outletIndex: number, i: number, inactiveSince: string | null): WorkerUser {
  return {
    ...base(w.id, w.name, w.phone),
    // Names repeat across outlets, so the employee number keeps addresses unique.
    email: w.email.replace('@', `.${w.employeeId.slice(4)}@`),
    role: 'WORKER',
    employeeId: w.employeeId,
    outletId: w.outletId,
    shift: w.shift as Shift,
    jobTitle: w.role,
    joinedAt: new Date(Date.parse(created) + (outletIndex * 15 + i) * 86_400_000).toISOString(),
    status: inactiveSince ? 'INACTIVE' : 'ACTIVE',
    deactivatedAt: inactiveSince,
  };
}

/** 300 Workers (15 per outlet), same ids, names and employee numbers as v1 and the worker app. */
export function buildWorkers(inactiveSince: string): WorkerProfile[] {
  return OUTLET_SEEDS.flatMap((outlet, oi) =>
    generateWorkers(outlet, oi).map((w, i) => ({
      user: toWorkerUser(w, oi, i, isInactiveWorkerSeed(oi, i) ? inactiveSince : null),
      reliability: w.reliability,
    })),
  );
}
