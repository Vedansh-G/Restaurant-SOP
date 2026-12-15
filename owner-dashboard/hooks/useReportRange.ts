'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { normalizeRange, type DateRange } from '@/services/reportRange';

/**
 * The report period lives in the URL (?from=&to=) so it survives reloads and drill-down
 * (ARCHITECTURE.md §3). Components using this must sit inside <Suspense>.
 */
export function useReportRange() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const from = params.get('from');
  const to = params.get('to');
  const range = useMemo(() => normalizeRange(from, to), [from, to]);

  const setRange = useCallback(
    (r: DateRange) => {
      const next = new URLSearchParams(params.toString());
      next.set('from', r.from);
      next.set('to', r.to);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  /** Carry the current period into a drill-down link. */
  const withRange = useCallback((href: string) => `${href}${href.includes('?') ? '&' : '?'}from=${range.from}&to=${range.to}`, [range]);

  return { range, setRange, withRange };
}
