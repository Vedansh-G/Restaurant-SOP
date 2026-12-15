import type { User } from '@/types/model';
import { authorize, scopedOutletIds, type Capability, type Resource } from '../rules/access';
import type { OrgState } from '../rules/state';
import { orgState, serverNow } from '../server/orgStore';

/**
 * Every v2 service call starts here: authenticate + authorise the caller against the *current*
 * store, then work only inside their outlet scope. A real API does this per request.
 */
export interface CallContext {
  state: OrgState;
  now: string;
  actor: User;
  /** Outlets the caller may see right now. */
  scope: string[];
}

export function begin(actorId: string, capability: Capability, resource: Resource = {}): CallContext {
  const state = orgState();
  const now = serverNow();
  const actor = authorize(state, actorId, capability, resource, now);
  return { state, now, actor, scope: scopedOutletIds(state, actor) };
}
