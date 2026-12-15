'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { ErrorState, PageSkeleton } from '@/components/ui/States';
import { Avatar } from '@/features/workers/Avatar';
import type { ComplianceLevel } from '@/types/domain';
import type { AccountStatus } from '@/types/roles';
import { complianceLevel } from '@/utils/compliance';
import { formatDateTime, relativeTime } from '@/utils/date';
import { COMPLIANCE_LEVEL, complianceTone } from '@/utils/labels';

/** Small presentational pieces shared by the management screens. */

export function RiskBadge({ level }: { level: ComplianceLevel }) {
  const s = COMPLIANCE_LEVEL[level];
  return <Badge tone={s.tone}>{level === 'NO_DATA' ? 'N/A' : s.label}</Badge>;
}

/** "86%" coloured by band, or "N/A". Text colour is backed by the band label elsewhere on the row. */
export function CompliancePct({ value, showBand = false }: { value: number | null; showBand?: boolean }) {
  if (value === null) return <span className="text-ink-muted">N/A</span>;
  const tone = complianceTone(value);
  const cls = tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-danger';
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`font-semibold tabular-nums ${cls}`}>{value}%</span>
      {showBand && <RiskBadge level={complianceLevel(value)} />}
    </span>
  );
}

export function AccountStatusBadge({ status }: { status: AccountStatus }) {
  return status === 'ACTIVE' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>;
}

export function PersonCell({ name, sub, href }: { name: string; sub?: ReactNode; href?: string }) {
  const body = (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar name={name} />
      <span className="min-w-0">
        <span className="block truncate font-medium text-ink">{name}</span>
        {sub && <span className="block truncate text-xs text-ink-muted">{sub}</span>}
      </span>
    </span>
  );
  return href ? (
    <Link href={href} className="hover:[&_span.font-medium]:text-primary" onClick={(e) => e.stopPropagation()}>
      {body}
    </Link>
  ) : (
    body
  );
}

export function OutletChips({ outlets, empty = 'None', max = 3, hrefFor }: { outlets: { id: string; name: string; area: string }[]; empty?: string; max?: number; hrefFor?(id: string): string }) {
  if (outlets.length === 0) return <span className="text-ink-muted">{empty}</span>;
  const shown = outlets.slice(0, max);
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((o) => {
        const chip = (
          <span className="inline-flex items-center whitespace-nowrap rounded-md bg-line-soft px-1.5 py-0.5 text-xs text-ink-soft">
            {o.name} – {o.area}
          </span>
        );
        return hrefFor ? (
          <Link key={o.id} href={hrefFor(o.id)} onClick={(e) => e.stopPropagation()} className="hover:[&>span]:bg-primary-soft hover:[&>span]:text-primary">
            {chip}
          </Link>
        ) : (
          <span key={o.id}>{chip}</span>
        );
      })}
      {outlets.length > max && <span className="inline-flex items-center rounded-md px-1 text-xs text-ink-muted">+{outlets.length - max} more</span>}
    </span>
  );
}

export function LastActive({ at }: { at: string | null }) {
  if (!at) return <span className="text-ink-muted">Never</span>;
  return (
    <time dateTime={at} title={formatDateTime(at)} className="whitespace-nowrap text-ink-soft">
      {relativeTime(at)}
    </time>
  );
}

export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Loading / error / data, keeping old data visible (dimmed) while it refreshes. */
export function QueryView<T>({
  state,
  skeleton = <PageSkeleton />,
  children,
}: {
  state: { data: T | undefined; loading: boolean; error: Error | null; reload(silent?: boolean): void };
  skeleton?: ReactNode;
  children(data: T): ReactNode;
}) {
  if (state.error) return <ErrorState error={state.error} onRetry={() => state.reload()} />;
  if (!state.data) return <>{skeleton}</>;
  return <div className={`transition-opacity ${state.loading ? 'opacity-60' : ''}`}>{children(state.data)}</div>;
}

/** A row of KPI cards. */
export function KpiGrid({ children, cols = 5 }: { children: ReactNode; cols?: 3 | 4 | 5 | 6 }) {
  const c = { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-6' }[cols];
  return <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${c}`}>{children}</div>;
}

/** Small "mock data" marker so nobody mistakes a figure for live data. */
export function MockDataNote({ children }: { children?: ReactNode }) {
  return (
    <p className="text-xs text-ink-muted">
      <span className="rounded bg-line-soft px-1.5 py-0.5 font-medium text-ink-soft">Mock data</span> {children ?? 'Figures are generated in the browser; no backend is connected yet.'}
    </p>
  );
}
