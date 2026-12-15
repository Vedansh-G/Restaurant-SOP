import type { Worker } from '../types/domain';

export interface MockAccount {
  worker: Worker;
  /** Mock only. Real authentication will happen on the server. */
  password: string;
}

const worker = (w: Omit<Worker, 'role' | 'status'> & { status?: Worker['status'] }): Worker => ({ role: 'WORKER', status: 'ACTIVE', ...w });

// MOCK DATA — demo accounts, matching the same Workers in the management app's data.
// All use the password "1234".
export const MOCK_ACCOUNTS: MockAccount[] = [
  {
    password: '1234',
    worker: worker({
      id: 'wrk-out-01-01',
      employeeId: 'EMP-1001',
      name: 'Rahul Sharma',
      email: 'rahul.sharma@spiceroute.in',
      outletId: 'out-01',
      shift: 'FULL_DAY',
      jobTitle: 'Kitchen Staff',
    }),
  },
  {
    password: '1234',
    worker: worker({
      id: 'wrk-out-05-03',
      employeeId: 'EMP-1063',
      name: 'Priya Nair',
      email: 'priya.nair@spiceroute.in',
      outletId: 'out-05',
      shift: 'MORNING',
      jobTitle: 'Service Staff',
    }),
  },
  {
    password: '1234',
    worker: worker({
      id: 'wrk-out-09-07',
      employeeId: 'EMP-1127',
      name: 'Imran Qureshi',
      email: 'imran.qureshi@spiceroute.in',
      outletId: 'out-09',
      shift: 'EVENING',
      jobTitle: 'Kitchen Staff',
    }),
  },
  {
    // Deactivated by an Admin — sign-in must be refused.
    password: '1234',
    worker: worker({
      id: 'wrk-out-04-15',
      employeeId: 'EMP-1060',
      name: 'Sunil Pawar',
      email: 'sunil.pawar@spiceroute.in',
      outletId: 'out-04',
      shift: 'MORNING',
      jobTitle: 'Housekeeping',
      status: 'INACTIVE',
    }),
  },
];
