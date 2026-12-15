'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback } from 'react';

/** Active tab kept in ?tab= so it survives reloads and can be linked. Needs <Suspense>. */
export function useTabParam<K extends string>(allowed: readonly K[], fallback: K): [K, (k: K) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get('tab');
  const tab = (allowed as readonly string[]).includes(raw ?? '') ? (raw as K) : fallback;
  const setTab = useCallback(
    (k: K) => {
      const next = new URLSearchParams(params.toString());
      if (k === fallback) next.delete('tab');
      else next.set('tab', k);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [fallback, params, pathname, router],
  );
  return [tab, setTab];
}
