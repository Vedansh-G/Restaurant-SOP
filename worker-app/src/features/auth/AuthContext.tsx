import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessError } from '../../services/accessService';
import { authService } from '../../services/authService';
import { checklistService } from '../../services/checklistService';
import type { Session } from '../../types/domain';

interface AuthValue {
  session: Session | null;
  restoring: boolean;
  /** Why the user was signed out automatically (e.g. account deactivated). */
  notice: string | null;
  login(identifier: string, password: string): Promise<void>;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Re-check the account with the "server". Runs at start-up and whenever the app comes back
  // to the foreground, so a deactivated Worker is signed out without waiting for a restart.
  const revalidate = useCallback(async () => {
    try {
      setSession(await authService.restoreSession());
    } catch (err) {
      checklistService.clear();
      setSession(null);
      setNotice(err instanceof AccessError ? err.message : 'Please log in again.');
    } finally {
      setRestoring(false);
    }
  }, []);

  useEffect(() => {
    void revalidate();
    const onVisible = () => document.visibilityState === 'visible' && void revalidate();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [revalidate]);

  const login = useCallback(async (identifier: string, password: string) => {
    const s = await authService.login(identifier, password);
    setNotice(null);
    setSession(s);
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    checklistService.clear();
    setSession(null);
  }, []);

  return <AuthContext.Provider value={{ session, restoring, notice, login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** For screens behind RequireAuth, where a session is guaranteed. */
export function useSession(): Session {
  const { session } = useAuth();
  if (!session) throw new Error('No active session');
  return session;
}
