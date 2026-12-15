'use client';

import type { ReactNode } from 'react';
import { ButtonLink } from '@/components/ui/Button';
import { ROLE_ROOT } from '@/config/navigation';
import { InlineAccessMessage } from './AccessScreens';
import { useAccess } from './AccessProvider';

/**
 * Wrap any outlet-specific page (Phase 3+). If the outlet leaves the user's scope while the page
 * is open — e.g. the Owner moves it to another Admin — the content is replaced immediately.
 * Services also refuse the data, so this is not the only protection.
 */
export function RequireOutletAccess({ outletId, children }: { outletId: string; children: ReactNode }) {
  const { state, hasOutlet } = useAccess();
  if (state.status !== 'ready') return null;
  if (!hasOutlet(outletId)) {
    return (
      <InlineAccessMessage
        title="You no longer have access to this outlet"
        message="It isn't assigned to you, or it was reassigned while this page was open."
        action={<ButtonLink href={ROLE_ROOT[state.access.user.role]}>Back to dashboard</ButtonLink>}
      />
    );
  }
  return <>{children}</>;
}
