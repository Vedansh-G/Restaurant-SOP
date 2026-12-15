import { DEMO_ACCOUNTS } from '@/data/org/demoAccounts';
import { DEMO_PASSWORD } from '@/data/org/people';
import type { AccountStatus, ManagementRole } from '@/types/roles';
import { latency } from './api';
import { authenticate } from './rules/access';
import { ForbiddenError, ValidationError } from './rules/errors';
import { orgState, serverNow } from './server/orgStore';

/**
 * MOCK AUTHENTICATION — no real credentials, tokens or server sessions.
 * The "session" is just the signed-in user id in localStorage. Every service call still
 * re-checks that user against current data (active? which role? which outlets?), which is
 * what the real backend must do with its own session or token.
 */

const SESSION_KEY = 'sop-dash:v2:session';

export interface Session {
  userId: string;
  role: ManagementRole;
  issuedAt: string;
}

export interface DemoAccountView {
  userId: string;
  name: string;
  email: string;
  role: ManagementRole;
  status: AccountStatus;
  note: string;
}

const hasWindow = () => typeof window !== 'undefined';

export function getSession(): Session | null {
  if (!hasWindow()) return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

/** Sign in with email + password. Workers and inactive accounts are refused. */
export async function login(email: string, password: string): Promise<Session> {
  await latency(300, 600);
  const state = orgState();
  const needle = email.trim().toLowerCase();
  const user = [...state.users.values()].find((u) => u.email.toLowerCase() === needle);
  if (!user || password !== DEMO_PASSWORD) throw new ValidationError('INVALID_CREDENTIALS', 'Incorrect email or password.');
  if (user.role === 'WORKER') throw new ForbiddenError('WRONG_APP', 'Workers sign in on the worker app.');
  if (user.status !== 'ACTIVE') {
    throw new ForbiddenError('ACCOUNT_INACTIVE', 'This account has been deactivated. Contact the Owner or your Admin.');
  }
  authenticate(state, user.id, serverNow());
  const session: Session = { userId: user.id, role: user.role, issuedAt: serverNow() };
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  window.dispatchEvent(new Event('sop-session-change'));
  return session;
}

export function logout(): void {
  if (!hasWindow()) return;
  window.localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event('sop-session-change'));
}

/** Fires on sign-in / sign-out here and in other tabs. */
export function subscribeToSession(listener: () => void): () => void {
  if (!hasWindow()) return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === SESSION_KEY || e.key === null) listener();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('sop-session-change', listener);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('sop-session-change', listener);
  };
}

/** MOCK-ONLY endpoint: the demo accounts shown on the login page. Not part of the real API. */
export async function listDemoAccounts(): Promise<DemoAccountView[]> {
  await latency(100, 250);
  const state = orgState();
  return DEMO_ACCOUNTS.map(({ userId, note }) => {
    const u = state.users.get(userId)!;
    return { userId, name: u.name, email: u.email, role: u.role as ManagementRole, status: u.status, note };
  });
}
