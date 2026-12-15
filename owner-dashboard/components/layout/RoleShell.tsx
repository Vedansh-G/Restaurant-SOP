'use client';

import { ChevronsLeft, ChevronsRight, LogOut, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NAV, navHref, ROLE_ROOT, type NavItem } from '@/config/navigation';
import { BrandMark } from '@/features/auth/AccessScreens';
import { useAccess, useReadyAccess } from '@/features/auth/AccessProvider';
import { ROLE_LABEL, type ManagementRole } from '@/types/roles';

const COLLAPSE_KEY = 'sop-dash:sidebar-collapsed';

function initials(name: string) {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2);
}

function Brand({ role, compact = false }: { role: ManagementRole; compact?: boolean }) {
  return (
    <Link href={ROLE_ROOT[role]} className="flex items-center gap-2.5 px-1.5">
      <BrandMark />
      {!compact && (
        <span className="leading-tight">
          <span className="block text-sm font-semibold">SOP Compliance</span>
          <span className="block text-xs text-ink-muted">{ROLE_LABEL[role]} workspace</span>
        </span>
      )}
    </Link>
  );
}

function isActive(pathname: string, role: ManagementRole, item: NavItem) {
  const href = navHref(role, item);
  return item.section === '' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ role, items, compact = false, onNavigate }: { role: ManagementRole; items: NavItem[]; compact?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="mt-6 space-y-1" aria-label={`${ROLE_LABEL[role]} navigation`}>
      {items.map((item) => {
        const active = isActive(pathname, role, item);
        const Icon = item.icon;
        return (
          <Link
            key={item.section}
            href={navHref(role, item)}
            onClick={onNavigate}
            title={compact ? item.label : undefined}
            aria-current={active ? 'page' : undefined}
            className={`flex h-9 items-center gap-2.5 rounded-lg text-sm font-medium transition-colors ${compact ? 'justify-center' : 'px-2.5'} ${
              active ? 'bg-primary-soft text-primary' : 'text-ink-soft hover:bg-line-soft hover:text-ink'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {compact ? <span className="sr-only">{item.label}</span> : item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function UserMenu() {
  const access = useReadyAccess();
  const { signOut } = useAccess();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const { user } = access;
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2.5 rounded-lg p-1 pr-2 hover:bg-line-soft"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-xs font-semibold text-white">{initials(user.name)}</span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-sm font-medium">{user.name}</span>
          <span className="block text-xs text-ink-muted">{ROLE_LABEL[user.role]}</span>
        </span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-64 rounded-xl border border-line bg-surface p-2 shadow-lg">
          <div className="px-2 py-1.5">
            <p className="text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-ink-muted">{user.email}</p>
          </div>
          <div className="my-1 border-t border-line" />
          <button role="menuitem" onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-danger hover:bg-danger-soft">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Shared app frame for Owner, Admin and Supervisor: collapsible sidebar, mobile drawer, header. */
export function RoleShell({ role, children }: { role: ManagementRole; children: ReactNode }) {
  const { can } = useAccess();
  const items = NAV[role].filter((n) => can(n.capability));
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === '1'), []);
  useEffect(() => setMobileOpen(false), [pathname]);

  const toggle = () => {
    setCollapsed((c) => {
      window.localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });
  };

  return (
    <div className={`min-h-dvh transition-[padding] ${collapsed ? 'lg:pl-16' : 'lg:pl-60'}`}>
      <aside
        className={`fixed inset-y-0 left-0 hidden flex-col border-r border-line bg-surface py-5 transition-[width] lg:flex ${collapsed ? 'w-16 px-2' : 'w-60 px-3'}`}
      >
        <Brand role={role} compact={collapsed} />
        <NavLinks role={role} items={items} compact={collapsed} />
        <div className="mt-auto space-y-3">
          {!collapsed && <p className="px-2 text-xs text-ink-muted">Demo build · mock data</p>}
          <button
            onClick={toggle}
            className={`flex h-9 w-full items-center gap-2.5 rounded-lg text-sm text-ink-muted hover:bg-line-soft hover:text-ink ${collapsed ? 'justify-center' : 'px-2.5'}`}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
            {!collapsed && 'Collapse'}
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" onClick={() => setMobileOpen(false)}>
          <aside className="h-full w-64 bg-surface px-3 py-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <Brand role={role} />
              <button onClick={() => setMobileOpen(false)} className="rounded-lg p-1.5 text-ink-muted hover:bg-line-soft" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <NavLinks role={role} items={items} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/95 px-4 backdrop-blur sm:px-6">
        <button onClick={() => setMobileOpen(true)} className="-ml-1.5 rounded-lg p-1.5 text-ink-soft hover:bg-line-soft lg:hidden" aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <div className="lg:hidden">
          <Brand role={role} compact />
        </div>
        <div className="ml-auto">
          <UserMenu />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
    </div>
  );
}
