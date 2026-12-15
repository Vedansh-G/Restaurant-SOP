import type { ManagementRole } from '@/types/roles';
import { latency } from './api';
import { authenticate, CAPABILITIES, scopedOutletIds, type Capability } from './rules/access';
import { ForbiddenError } from './rules/errors';
import { orgState, serverNow, storeRevision } from './server/orgStore';

/**
 * What the signed-in user may do *right now*. Future endpoint: GET /me/access.
 * Always recomputed from current relationship records, never cached on the user, so an
 * Admin who loses an outlet or a Supervisor who is deactivated loses access immediately.
 */

export interface AccessContext {
  user: { id: string; name: string; email: string; role: ManagementRole };
  capabilities: Capability[];
  /** Outlets in scope. Owner: all. Admin: currently owned. Supervisor: currently assigned. */
  outlets: { id: string; name: string; area: string; city: string }[];
  revision: number;
}

export async function getAccessContext(userId: string): Promise<AccessContext> {
  await latency(60, 160);
  return getAccessContextSync(userId);
}

/** Synchronous variant for re-checks triggered by store changes. */
export function getAccessContextSync(userId: string): AccessContext {
  const state = orgState();
  const user = authenticate(state, userId, serverNow());
  if (user.role === 'WORKER') throw new ForbiddenError('WRONG_APP', 'Workers sign in on the worker app.');
  const outlets = scopedOutletIds(state, user).map((id) => {
    const o = state.outlets.get(id)!;
    return { id: o.id, name: o.name, area: o.area, city: o.city };
  });
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    capabilities: [...CAPABILITIES[user.role]],
    outlets,
    revision: storeRevision(),
  };
}
