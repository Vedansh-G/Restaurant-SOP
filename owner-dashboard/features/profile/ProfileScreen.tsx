'use client';

import { useState, type FormEvent } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { PageSkeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { MockDataNote, QueryView } from '@/features/org/OrgBits';
import { InlineAccessMessage } from '@/features/auth/AccessScreens';
import { FormError, TextField } from '@/features/admin/FormFields';
import { useActorId, useOrgQuery } from '@/hooks/useOrgQuery';
import { getOwnProfile, updateOwnProfile, type OwnProfile } from '@/services/profileService';
import type { AdminProfileInput } from '@/services/rules/admins';
import { ROLE_LABEL, type ManagementRole } from '@/types/roles';
import { ROLE_ROOT } from '@/config/navigation';
import { messageOf } from '@/features/reviews/SubmissionReview';

type ProfileRole = Extract<ManagementRole, 'OWNER' | 'ADMIN'>;

export function ManagementProfileScreen({ role }: { role: ProfileRole }) {
  const query = useOrgQuery(getOwnProfile, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile"
        subtitle={`Personal details for your ${ROLE_LABEL[role]} account.`}
        crumbs={[{ label: 'Dashboard', href: ROLE_ROOT[role] }, { label: 'Profile' }]}
      />
      <QueryView state={query} skeleton={<PageSkeleton cards={0} />}>
        {(profile) =>
          profile.role !== role ? (
            <InlineAccessMessage
              title="You don't have access to this profile"
              message="Sign in with the account for this workspace to view its profile."
              action={<ButtonLink href={ROLE_ROOT[role]}>Back to dashboard</ButtonLink>}
            />
          ) : (
            <ProfileForm
              key={`${profile.id}:${profile.name}:${profile.email}:${profile.phone}`}
              profile={profile}
              role={role}
              onSaved={() => query.reload(true)}
            />
          )
        }
      </QueryView>
    </div>
  );
}

function ProfileForm({ profile, role, onSaved }: { profile: OwnProfile; role: ProfileRole; onSaved(): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const [form, setForm] = useState<AdminProfileInput>({
    name: profile.name,
    email: profile.email,
    phone: profile.phone,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof AdminProfileInput>(key: K) => (value: AdminProfileInput[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await updateOwnProfile(actorId, form);
      toast.show('success', 'Profile updated');
      onSaved();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Personal information" description="Your role and organization access cannot be changed here.">
      <form onSubmit={submit} className="max-w-2xl space-y-4 p-4 sm:p-5">
        <p className="text-sm text-ink-soft">
          Role: <span className="font-medium text-ink">{ROLE_LABEL[role]}</span>
        </p>
        <TextField label="Full name" value={form.name} onChange={set('name')} autoComplete="name" required />
        <TextField label="Email" type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
        <TextField label="Contact number" type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" maxLength={20} required />
        <FormError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>
            Save changes
          </Button>
        </div>
      </form>
      <div className="border-t border-line px-4 py-3 sm:px-5">
        <MockDataNote>Profile changes are saved in this browser’s mock data; no backend is connected.</MockDataNote>
      </div>
    </Panel>
  );
}
