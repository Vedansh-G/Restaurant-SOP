import type { ActivityLogEntry } from '@/types/model';
import { latency } from './api';
import { begin } from './internal/serviceContext';
import { activityView, type ActivityView } from './internal/orgViews';

/**
 * Activity log (ARCHITECTURE.md §2, §5.5).
 *  - Owner: everything.
 *  - Admin: their own actions, plus anything recorded against an outlet they own now (including
 *    the time before they owned it). Their own entries about an outlet that has since moved away
 *    are kept, but shown without the outlet link.
 * Future endpoint: GET /activity?from&to&outletId&mine. MOCK: read from the browser's mock store.
 */

export interface ActivityPage {
  entries: (ActivityView & { outletLinked: boolean })[];
  total: number;
}

export async function listActivity(actorId: string, filter: { from?: string; to?: string; mineOnly?: boolean; outletId?: string; limit?: number } = {}): Promise<ActivityPage> {
  await latency(80, 160);
  const { state, actor, scope } = begin(actorId, 'activity.view', filter.outletId ? { outletId: filter.outletId } : {});
  const owned = new Set(scope);
  const visible = (e: ActivityLogEntry) =>
    actor.role === 'OWNER' || e.actorId === actor.id || (!!e.outletId && owned.has(e.outletId));
  const inDates = (e: ActivityLogEntry) => (!filter.from || e.at.slice(0, 10) >= filter.from) && (!filter.to || e.at.slice(0, 10) <= filter.to);
  const keep = (e: ActivityLogEntry) =>
    visible(e) && inDates(e) && (!filter.mineOnly || e.actorId === actor.id) && (!filter.outletId || e.outletId === filter.outletId);

  const matched: ActivityLogEntry[] = [];
  for (let i = state.activity.length - 1; i >= 0; i--) if (keep(state.activity[i])) matched.push(state.activity[i]);
  matched.sort((a, b) => b.at.localeCompare(a.at));
  const limit = filter.limit ?? 200;
  return {
    total: matched.length,
    entries: matched.slice(0, limit).map((e) => {
      const linked = !!e.outletId && (actor.role === 'OWNER' || owned.has(e.outletId));
      return { ...activityView(state, e), outletLinked: linked };
    }),
  };
}
