'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ROLE_ROOT } from '@/config/navigation';
import { FullScreenLoader } from './AccessScreens';
import { useAccess } from './AccessProvider';

/** Role home for a signed-in user; /login otherwise (an inactive account sees why at /login). */
export function HomeRedirect() {
  const { state } = useAccess();
  const router = useRouter();
  useEffect(() => {
    if (state.status === 'ready') router.replace(ROLE_ROOT[state.access.user.role]);
    else if (state.status === 'signed-out' || state.status === 'denied') router.replace('/login');
  }, [state, router]);
  return <FullScreenLoader />;
}
