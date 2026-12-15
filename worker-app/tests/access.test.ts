import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory stand-in for the phone's storage.
const mem = new Map<string, unknown>();
vi.mock('../src/services/storage', () => ({
  storage: {
    getJSON: async (k: string) => (mem.has(k) ? structuredClone(mem.get(k)) : null),
    setJSON: async (k: string, v: unknown) => void mem.set(k, structuredClone(v)),
    remove: async (k: string) => void mem.delete(k),
  },
}));

const { MOCK_ACCOUNTS } = await import('../src/data/mockWorkers');
const { AccessError, assertOwnsTask, assertWorkerAccess, ownsChecklist } = await import('../src/services/accessService');
const { AuthError, authService } = await import('../src/services/authService');
type DailyChecklist = import('../src/types/domain').DailyChecklist;

const rahul = MOCK_ACCOUNTS.find((a) => a.worker.employeeId === 'EMP-1001')!;
const sunil = MOCK_ACCOUNTS.find((a) => a.worker.employeeId === 'EMP-1060')!;

beforeEach(() => {
  mem.clear();
  rahul.worker.status = 'ACTIVE';
});

describe('Worker sign-in', () => {
  it('lets an active Worker in with a session for their own outlet', async () => {
    const session = await authService.login('emp-1001', '1234');
    expect(session.worker).toMatchObject({ id: rahul.worker.id, role: 'WORKER', status: 'ACTIVE' });
    expect(session.outlet.id).toBe(rahul.worker.outletId);
  });

  it('refuses a wrong password', async () => {
    await expect(authService.login('EMP-1001', 'nope')).rejects.toBeInstanceOf(AuthError);
  });

  it('refuses an inactive Worker and stores no session', async () => {
    expect(sunil.worker.status).toBe('INACTIVE');
    await expect(authService.login('EMP-1060', '1234')).rejects.toMatchObject({ code: 'ACCOUNT_INACTIVE' });
    expect(mem.size).toBe(0);
  });

  it('signs out a saved session once the account is deactivated', async () => {
    await authService.login('EMP-1001', '1234');
    expect(await authService.restoreSession()).not.toBeNull();
    rahul.worker.status = 'INACTIVE';
    await expect(authService.restoreSession()).rejects.toBeInstanceOf(AccessError);
    expect(await authService.restoreSession()).toBeNull(); // session was removed
  });

  it('refreshes a saved session from the current account record', async () => {
    mem.set('session', { worker: { ...rahul.worker, jobTitle: 'Old title' }, outlet: { id: 'x' }, token: 't', signedInAt: '' });
    const s = await authService.restoreSession();
    expect(s!.worker.jobTitle).toBe(rahul.worker.jobTitle);
    expect(s!.outlet.id).toBe(rahul.worker.outletId);
  });

  it('refuses management accounts (they have no Worker account here)', () => {
    expect(() => assertWorkerAccess({ id: 'adm-01' })).toThrow(expect.objectContaining({ code: 'UNKNOWN_ACCOUNT' }));
  });
});

describe('task ownership', () => {
  const checklist = (workerId: string, outletId: string): DailyChecklist => ({
    id: `${workerId}:c`,
    workerId,
    outletId,
    date: '2026-12-15',
    type: 'START_OF_DAY',
    templateVersion: 1,
    tasks: [{ id: `${workerId}:t1`, templateTaskId: 't1', title: 'T', description: '', instructions: [], photoRequired: false, deadline: '09:00', submissions: [] }],
  });

  it('a Worker owns only their own checklists at their own outlet', () => {
    const w = rahul.worker;
    expect(ownsChecklist(w, checklist(w.id, w.outletId))).toBe(true);
    expect(ownsChecklist(w, checklist('someone-else', w.outletId))).toBe(false);
    expect(ownsChecklist(w, checklist(w.id, 'out-99'))).toBe(false);
  });

  it('cannot submit for a task that is not theirs', () => {
    const w = rahul.worker;
    const lists = [checklist(w.id, w.outletId), checklist('someone-else', w.outletId)];
    expect(() => assertOwnsTask(w, lists, `${w.id}:t1`)).not.toThrow();
    expect(() => assertOwnsTask(w, lists, 'someone-else:t1')).toThrow(expect.objectContaining({ code: 'NOT_YOURS' }));
  });
});
