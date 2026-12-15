'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { ButtonLink } from '@/components/ui/Button';
import { ROLE_ROOT } from '@/config/navigation';
import { ROLE_LABEL, type ManagementRole } from '@/types/roles';
import { AccessMessage, FullScreenLoader, SignOutButton } from './AccessScreens';
import { useAccess } from './AccessProvider';

/**
 * Route guard for a role's area. Renders children only for a signed-in, active user of that role.
 * Signed-out users go to /login; inactive or wrong-role users see an explanation, never the page.
 */
export function RoleGuard({ role, children }: { role: ManagementRole; children: ReactNode }) {
  const { state, signOut } = useAccess();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (state.status === 'signed-out') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [state.status, router, pathname]);

  if (state.status === 'loading' || state.status === 'signed-out') return <FullScreenLoader />;

  if (state.status === 'denied') {
    const inactive = state.code === 'ACCOUNT_INACTIVE';
    return (
      <AccessMessage
        title={inactive ? 'Your account is inactive' : 'Access denied'}
        message={inactive ? 'This account has been deactivated, so you have been signed out of this area. Contact the Owner or your Admin.' : state.message}
        actions={<SignOutButton onClick={signOut} />}
      />
    );
  }

  const myRole = state.access.user.role;
  if (myRole !== role) {
    return (
      <AccessMessage
        tone="warning"
        title={`This area is for ${ROLE_LABEL[role]}s`}
        message={`You are signed in as ${state.access.user.name} (${ROLE_LABEL[myRole]}). This page isn't available to your role.`}
        actions={
          <>
            <ButtonLink href={ROLE_ROOT[myRole]}>Go to my workspace</ButtonLink>
            <SignOutButton onClick={signOut} label="Switch account" />
          </>
        }
      />
    );
  }

  return <>{children}</>;
}
