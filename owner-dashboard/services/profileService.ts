import type { Role } from '@/types/roles';
import { latency } from './api';
import { begin } from './internal/serviceContext';
import type { AdminProfileInput } from './rules/admins';
import { execute } from './server/orgStore';

export interface OwnProfile {
  id: string;
  role: Role;
  name: string;
  email: string;
  phone: string;
}

/** Reads only the authenticated caller's profile. */
export async function getOwnProfile(actorId: string): Promise<OwnProfile> {
  await latency(40, 100);
  const { actor } = begin(actorId, 'profile.view');
  return {
    id: actor.id,
    role: actor.role,
    name: actor.name,
    email: actor.email,
    phone: actor.phone,
  };
}

/** Updates only supported contact fields on the authenticated Owner or Admin. */
export async function updateOwnProfile(actorId: string, input: AdminProfileInput): Promise<void> {
  await latency(80, 160);
  execute(actorId, {
    type: 'UPDATE_OWN_PROFILE',
    input: { name: input.name, email: input.email, phone: input.phone },
  });
}
