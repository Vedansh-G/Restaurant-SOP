import { afterEach, describe, expect, it } from 'vitest';
import { getOwnProfile, updateOwnProfile } from '@/services/profileService';
import { ForbiddenError, ValidationError } from '@/services/rules/errors';
import { applyCommand } from '@/services/server/commands';
import { orgState, resetOrgData } from '@/services/server/orgStore';
import type { User } from '@/types/model';
import { smallOrg, T } from './fixtures';

afterEach(() => resetOrgData());

function actorId(role: User['role']): string {
  const user = [...orgState().users.values()].find((candidate) => candidate.role === role && candidate.status === 'ACTIVE');
  if (!user) throw new Error(`Missing active ${role} fixture`);
  return user.id;
}

describe('Owner and Admin self profiles', () => {
  it('loads the signed-in Owner profile without exposing other account fields', async () => {
    const profile = await getOwnProfile('usr-owner');
    expect(profile).toMatchObject({ id: 'usr-owner', role: 'OWNER', name: expect.any(String), email: expect.any(String), phone: expect.any(String) });
    expect(profile).not.toHaveProperty('status');
  });

  it('loads the signed-in Admin profile', async () => {
    const profile = await getOwnProfile('adm-01');
    expect(profile).toMatchObject({ id: 'adm-01', role: 'ADMIN', name: expect.any(String), email: expect.any(String), phone: expect.any(String) });
  });

  it.each(['OWNER', 'ADMIN'] as const)('%s can update only their supported profile fields', async (role) => {
    const id = actorId(role);
    const before = await getOwnProfile(id);
    await updateOwnProfile(id, { name: 'Updated Profile', email: `updated-${id}@example.test`, phone: '+1 (415) 555-0199' });
    expect(await getOwnProfile(id)).toMatchObject({
      id,
      role,
      name: 'Updated Profile',
      email: `updated-${id}@example.test`,
      phone: '+1 (415) 555-0199',
    });
    expect((await getOwnProfile(id)).id).toBe(before.id);
  });

  it('does not apply role, status, identity, or outlet fields supplied as extras', () => {
    const state = smallOrg();
    const input = {
      name: 'Updated Owner',
      email: 'new-owner@example.test',
      phone: '4155550199',
      id: 'admB',
      role: 'ADMIN' as const,
      status: 'INACTIVE' as const,
      outletId: 'o3',
    };

    applyCommand(state, 'owner', { type: 'UPDATE_OWN_PROFILE', input }, T(6));

    const owner = state.users.get('owner')!;
    expect(owner).toMatchObject({ id: 'owner', role: 'OWNER', status: 'ACTIVE', name: 'Updated Owner' });
    expect(owner).not.toHaveProperty('outletId');
    expect(state.users.get('admB')?.name).toBe('Admin B');
  });

  it('does not apply extra fields passed through the profile service', async () => {
    const ownerId = actorId('OWNER');
    const input = {
      name: 'Updated Owner',
      email: 'new-owner@example.test',
      phone: '4155550199',
      role: 'ADMIN' as const,
      status: 'INACTIVE' as const,
      outletId: 'o3',
    };

    await updateOwnProfile(ownerId, input);

    expect(await getOwnProfile(ownerId)).toMatchObject({ role: 'OWNER', name: 'Updated Owner' });
    expect(orgState().users.get(ownerId)).not.toHaveProperty('outletId');
  });

  it('rejects invalid profile values and duplicate email addresses', async () => {
    const ownerId = actorId('OWNER');
    const otherEmail = [...orgState().users.values()].find((user) => user.role === 'ADMIN')!.email;
    await expect(updateOwnProfile(ownerId, { name: 'A', email: 'bad', phone: '123' })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateOwnProfile(ownerId, { name: 'Owner Name', email: otherEmail, phone: '4155550199' })).rejects.toThrow('Another account already uses this email.');
  });

  it('refuses self-edits by roles without profile-edit permission', () => {
    const state = smallOrg();
    for (const id of ['s1', 'w1']) {
      expect(() => applyCommand(state, id, {
        type: 'UPDATE_OWN_PROFILE',
        input: { name: 'Changed', email: `${id}@example.test`, phone: '4155550199' },
      }, T(6))).toThrow(ForbiddenError);
    }
  });
});
