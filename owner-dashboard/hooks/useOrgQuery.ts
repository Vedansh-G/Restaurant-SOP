'use client';

import { useReadyAccess } from '@/features/auth/AccessProvider';
import { useAsync, type AsyncState } from './useAsync';

/**
 * Load data for the signed-in user. Re-runs when org data changes (here or in another tab), so
 * an open page re-asks the service — which re-checks access — instead of trusting what it loaded.
 * Existing data stays on screen while it refreshes.
 */
export function useOrgQuery<T>(load: (actorId: string) => Promise<T>, deps: unknown[]): AsyncState<T> {
  const access = useReadyAccess();
  return useAsync(() => load(access.user.id), [access.user.id, access.revision, ...deps]);
}

/** The signed-in user's id, for calling services from event handlers. */
export function useActorId(): string {
  return useReadyAccess().user.id;
}
