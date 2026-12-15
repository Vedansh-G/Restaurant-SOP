import type { User } from '@/types/model';
import { validateAdminProfile, type AdminProfileInput } from './admins';
import { ForbiddenError } from './errors';
import type { OrgState } from './state';

/** Owner and Admin self-edits are limited to the supported contact fields. */
export function updateOwnProfile(state: OrgState, args: { actor: User; input: AdminProfileInput }): void {
  if (args.actor.role !== 'OWNER' && args.actor.role !== 'ADMIN') {
    throw new ForbiddenError('PROFILE_EDIT_FORBIDDEN', 'Only Owners and Admins can edit these profile fields.');
  }

  const profile = validateAdminProfile(state, args.input, args.actor.id);
  Object.assign(args.actor, profile);
}
