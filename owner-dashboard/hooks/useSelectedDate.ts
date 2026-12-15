'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback } from 'react';
import { isValidDateKey, todayKey } from '@/utils/date';

/** The report date lives in the URL (?date=YYYY-MM-DD) so it survives drill-down and sharing. */
export function useSelectedDate() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get('date');
  const date = isValidDateKey(raw) ? raw : todayKey();

  const setDate = useCallback(
    (next: string) => {
      const sp = new URLSearchParams(params.toString());
      if (next === todayKey()) sp.delete('date');
      else sp.set('date', next);
      const qs = sp.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  /** Append the current date to a link so drill-down keeps the same day. */
  const withDate = useCallback((href: string) => (date === todayKey() ? href : `${href}?date=${date}`), [date]);

  return { date, setDate, withDate, isToday: date === todayKey() };
}
