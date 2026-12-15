import {
  Activity,
  BarChart3,
  ClipboardCheck,
  ClipboardList,
  FileStack,
  History,
  LayoutDashboard,
  ShieldCheck,
  Store,
  UserCircle,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Capability } from '@/services/rules/access';
import type { ManagementRole } from '@/types/roles';

/**
 * Sidebar navigation per role (ARCHITECTURE.md §3). Hiding a link is NOT access control:
 * every section route re-checks the capability, and every service call re-authorises.
 */
export interface NavItem {
  /** Path segment under the role root; '' = the role's home. */
  section: string;
  label: string;
  icon: LucideIcon;
  capability: Capability;
  /** Delivery phase (ARCHITECTURE.md §14). */
  phase: number;
}

export const NAV: Record<ManagementRole, NavItem[]> = {
  OWNER: [
    { section: '', label: 'Overview', icon: LayoutDashboard, capability: 'reports.view', phase: 3 },
    { section: 'outlets', label: 'Outlets', icon: Store, capability: 'outlets.view', phase: 3 },
    { section: 'admins', label: 'Admin Management', icon: ShieldCheck, capability: 'admins.view', phase: 3 },
    { section: 'supervisors', label: 'Supervisor Management', icon: UserCog, capability: 'supervisors.view', phase: 3 },
    { section: 'reports', label: 'Reports & Analytics', icon: BarChart3, capability: 'reports.view', phase: 7 },
    { section: 'activity', label: 'Activity Logs', icon: Activity, capability: 'activity.view', phase: 7 },
    { section: 'profile', label: 'Profile', icon: UserCircle, capability: 'profile.view', phase: 7 },
  ],
  ADMIN: [
    { section: '', label: 'Dashboard', icon: LayoutDashboard, capability: 'reports.view', phase: 5 },
    { section: 'sops', label: 'SOP Management', icon: FileStack, capability: 'sops.manage', phase: 4 },
    { section: 'assignments', label: 'SOP Assignments', icon: ClipboardList, capability: 'sops.assign', phase: 4 },
    { section: 'outlets', label: 'Outlets', icon: Store, capability: 'outlets.view', phase: 3 },
    { section: 'users', label: 'User Management', icon: Users, capability: 'workers.manage', phase: 3 },
    { section: 'reviews', label: 'Reviews', icon: ClipboardCheck, capability: 'reviews.reassign', phase: 5 },
    { section: 'reports', label: 'Reports', icon: BarChart3, capability: 'reports.view', phase: 7 },
    { section: 'activity', label: 'Activity Log', icon: Activity, capability: 'activity.view', phase: 7 },
    { section: 'profile', label: 'Profile', icon: UserCircle, capability: 'profile.view', phase: 7 },
  ],
  SUPERVISOR: [
    { section: '', label: 'Dashboard', icon: LayoutDashboard, capability: 'reports.view', phase: 5 },
    { section: 'reviews', label: 'Pending Reviews', icon: ClipboardCheck, capability: 'reviews.decide', phase: 5 },
    { section: 'checklists', label: 'Checklists', icon: ClipboardList, capability: 'checklists.view', phase: 5 },
    { section: 'workers', label: 'Workers', icon: Users, capability: 'workers.view', phase: 5 },
    { section: 'history', label: 'Review History', icon: History, capability: 'submissions.view', phase: 5 },
    { section: 'reports', label: 'My Performance', icon: BarChart3, capability: 'reports.view', phase: 5 },
    { section: 'profile', label: 'Profile', icon: UserCircle, capability: 'profile.view', phase: 7 },
  ],
};

export const ROLE_ROOT: Record<ManagementRole, string> = {
  OWNER: '/owner',
  ADMIN: '/admin',
  SUPERVISOR: '/supervisor',
};

export function navHref(role: ManagementRole, item: NavItem): string {
  return item.section ? `${ROLE_ROOT[role]}/${item.section}` : ROLE_ROOT[role];
}

/** The nav item a section path belongs to (first segment), or undefined. */
export function findSection(role: ManagementRole, segments: string[]): NavItem | undefined {
  return NAV[role].find((n) => n.section === (segments[0] ?? ''));
}

/** Only same-role paths are accepted as a post-login redirect. */
export function safeNextPath(role: ManagementRole, next: string | null): string {
  const root = ROLE_ROOT[role];
  if (next && (next === root || next.startsWith(`${root}/`)) && !next.includes('//')) return next;
  return root;
}
