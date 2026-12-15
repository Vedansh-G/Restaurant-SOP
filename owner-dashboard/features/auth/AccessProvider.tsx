'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getAccessContext, getAccessContextSync, type AccessContext } from '@/services/accessService';
import { getSession, logout, subscribeToSession } from '@/services/authService';
import type { Capability } from '@/services/rules/access';
import { DomainError } from '@/services/rules/errors';
import { subscribeToStore } from '@/services/server/orgStore';

/**
 * Who is signed in and what they may do now. Re-checked whenever the session or the org data
 * changes — in this tab or another — so revoked access takes effect on pages already open.
 * This is a convenience for the UI; the services enforce the same rules on every call.
 */

export type AccessState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'denied'; code: string; message: string }
  | { status: 'ready'; access: AccessContext };

interface AccessApi {
  state: AccessState;
  can: (cap: Capability) => boolean;
  hasOutlet: (outletId: string) => boolean;
  signOut: () => void;
}

const Ctx = createContext<AccessApi | null>(null);

function deniedFrom(err: unknown): AccessState {
  if (err instanceof DomainError && err.code !== 'UNAUTHENTICATED') return { status: 'denied', code: err.code, message: err.message };
  return { status: 'signed-out' };
}

export function AccessProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AccessState>({ status: 'loading' });
  const sessionUser = useRef<string | null>(null);

  // Full (async) load: first visit and sign-in/out.
  const load = useCallback(async () => {
    const session = getSession();
    sessionUser.current = session?.userId ?? null;
    if (!session) {
      setState({ status: 'signed-out' });
      return;
    }
    setState((s) => (s.status === 'ready' && s.access.user.id === session.userId ? s : { status: 'loading' }));
    try {
      const access = await getAccessContext(session.userId);
      if (sessionUser.current === session.userId) setState({ status: 'ready', access });
    } catch (err) {
      if (sessionUser.current === session.userId) setState(deniedFrom(err));
    }
  }, []);

  // Quick re-check after an org change (ownership move, deactivation, …).
  const recheck = useCallback(() => {
    const userId = sessionUser.current;
    if (!userId) return;
    try {
      setState({ status: 'ready', access: getAccessContextSync(userId) });
    } catch (err) {
      setState(deniedFrom(err));
    }
  }, []);

  useEffect(() => {
    void load();
    const offSession = subscribeToSession(() => void load());
    const offStore = subscribeToStore(recheck);
    return () => {
      offSession();
      offStore();
    };
  }, [load, recheck]);

  const api = useMemo<AccessApi>(() => {
    const access = state.status === 'ready' ? state.access : null;
    return {
      state,
      can: (cap) => !!access?.capabilities.includes(cap),
      hasOutlet: (id) => !!access?.outlets.some((o) => o.id === id),
      signOut: logout,
    };
  }, [state]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useAccess(): AccessApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAccess must be used inside <AccessProvider>');
  return ctx;
}

/** Ready access context, for components rendered inside a RoleArea. */
export function useReadyAccess(): AccessContext {
  const { state } = useAccess();
  if (state.status !== 'ready') throw new Error('useReadyAccess used outside a ready RoleArea');
  return state.access;
}
