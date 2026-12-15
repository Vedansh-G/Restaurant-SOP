'use client';

import { Construction, Store } from 'lucide-react';
import Link from 'next/link';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { NAV, navHref, ROLE_ROOT } from '@/config/navigation';
import { InlineAccessMessage } from '@/features/auth/AccessScreens';
import { useAccess, useReadyAccess } from '@/features/auth/AccessProvider';
import { ROLE_LABEL, type ManagementRole } from '@/types/roles';

/**
 * PHASE 2 FOUNDATION ONLY. These placeholders prove routing, guards and scope for each role.
 * The real dashboards and feature pages replace them in later phases (ARCHITECTURE.md §14).
 * Phase 3 replaced the Owner home and the Owner outlets/admins/supervisors sections. The Admin +
 * Supervisor batch replaced every Admin section except Profile, and every Supervisor section except
 * Checklists and Profile.
 */

const SCOPE_LABEL: Record<ManagementRole, string> = {
  OWNER: 'All outlets',
  ADMIN: 'Outlets you own (exclusive — no other Admin manages these)',
  SUPERVISOR: 'Outlets you are assigned to review',
};

function FoundationNotice({ phase, detail }: { phase: number; detail: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm">
      <Construction className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      <p>
        <span className="font-medium">Placeholder.</span> This screen is built in Phase {phase}. {detail}
      </p>
    </div>
  );
}

export function WorkspaceHome({ role }: { role: ManagementRole }) {
  const access = useReadyAccess();
  const { can } = useAccess();
  const sections = NAV[role].filter((n) => n.section && can(n.capability));

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${access.user.name.split(' ')[0]}`} subtitle={`${ROLE_LABEL[role]} workspace`} />
      <FoundationNotice phase={NAV[role][0].phase} detail="Navigation, access checks and the outlet scope below already run on the mock data." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Your outlet scope" description={SCOPE_LABEL[role]}>
          {access.outlets.length === 0 ? (
            <p className="px-4 py-6 text-sm text-ink-soft">No outlets are assigned to you right now.</p>
          ) : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto" data-testid="scope-list">
              {access.outlets.map((o) => (
                <li key={o.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <Store className="h-4 w-4 text-ink-muted" />
                  <span className="font-medium">
                    {o.name} – {o.area}
                  </span>
                  <span className="ml-auto text-ink-muted">{o.city}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="border-t border-line px-4 py-2.5 text-xs text-ink-muted">
            {access.outlets.length} outlet{access.outlets.length === 1 ? '' : 's'} · re-checked whenever assignments change
          </p>
        </Panel>

        <Panel title="Sections" description="What your role can open">
          <ul className="divide-y divide-line">
            {sections.map((s) => (
              <li key={s.section} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <s.icon className="h-4 w-4 text-ink-muted" />
                <Link href={navHref(role, s)} className="font-medium hover:text-primary">
                  {s.label}
                </Link>
                <span className="ml-auto text-xs text-ink-muted">Phase {s.phase}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

/** Placeholder for a nav section. The server route has already checked the section exists for the role. */
export function SectionPlaceholder({ role, section }: { role: ManagementRole; section: string }) {
  const { can } = useAccess();
  const item = NAV[role].find((n) => n.section === section)!;

  // Route-level capability check — not just a hidden link.
  if (!can(item.capability)) {
    return (
      <InlineAccessMessage
        title="You don't have access to this section"
        message={`${ROLE_LABEL[role]}s can't open ${item.label}.`}
        action={<ButtonLink href={ROLE_ROOT[role]}>Back to dashboard</ButtonLink>}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={item.label} crumbs={[{ label: 'Dashboard', href: ROLE_ROOT[role] }, { label: item.label }]} />
      <FoundationNotice phase={item.phase} detail="The route and its access check are already in place." />
    </div>
  );
}
