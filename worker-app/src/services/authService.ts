import { MOCK_ACCOUNTS } from '../data/mockWorkers';
import type { Session } from '../types/domain';
import { sleep } from '../utils/id';
import { AccessError, assertWorkerAccess, revalidateSession } from './accessService';
import { storage } from './storage';

const SESSION_KEY = 'session';

export class AuthError extends Error {}

/**
 * MOCK authentication. Later: POST /auth/login → { token, worker, outlet }.
 * Nothing here is secure; it only simulates the flow, including the access checks
 * the server will make (active Worker account, existing outlet).
 */
export const authService = {
  async login(identifier: string, password: string): Promise<Session> {
    await sleep(600);
    const id = identifier.trim().toLowerCase();
    const account = MOCK_ACCOUNTS.find(
      (a) => a.worker.employeeId.toLowerCase() === id || a.worker.email.toLowerCase() === id,
    );
    if (!account || account.password !== password) {
      throw new AuthError('Employee ID or password is wrong. Please try again.');
    }
    const { worker, outlet } = assertWorkerAccess(account.worker);

    const session: Session = {
      worker,
      outlet,
      token: `mock-token-${worker.id}`,
      signedInAt: new Date().toISOString(),
    };
    await storage.setJSON(SESSION_KEY, session);
    return session;
  },

  /**
   * Restore and re-check a saved session. If the account was deactivated (or no longer exists)
   * the session is removed and the AccessError is passed on so the app can explain why.
   */
  async restoreSession(): Promise<Session | null> {
    const saved = await storage.getJSON<Session>(SESSION_KEY);
    if (!saved) return null;
    try {
      const fresh = revalidateSession(saved);
      await storage.setJSON(SESSION_KEY, fresh);
      return fresh;
    } catch (err) {
      if (err instanceof AccessError) await storage.remove(SESSION_KEY);
      throw err;
    }
  },

  async logout(): Promise<void> {
    await storage.remove(SESSION_KEY);
  },
};
