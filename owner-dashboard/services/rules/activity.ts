import type { ActivityLogEntry, User } from '@/types/model';
import { nextId, type OrgState } from './state';

export function logActivity(
  state: OrgState,
  actor: User | 'SYSTEM',
  entry: Omit<ActivityLogEntry, 'id' | 'actorId' | 'actorRole'>,
): void {
  state.activity.push({
    id: nextId(state, 'act'),
    actorId: actor === 'SYSTEM' ? 'SYSTEM' : actor.id,
    actorRole: actor === 'SYSTEM' ? 'SYSTEM' : actor.role,
    ...entry,
  });
}
