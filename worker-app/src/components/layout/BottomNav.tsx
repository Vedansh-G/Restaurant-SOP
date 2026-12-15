import { ClipboardList, Home, Images, UserRound } from 'lucide-react';
import { NavLink } from 'react-router';

/** Worker app primary navigation (ARCHITECTURE.md §3). Large targets for one-handed use. */
const ITEMS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/tasks', label: 'My Tasks', icon: ClipboardList, end: false },
  { to: '/submissions', label: 'My Submissions', icon: Images, end: false },
  { to: '/profile', label: 'Profile', icon: UserRound, end: false },
];

export const BOTTOM_NAV_SPACE = 'pb-[calc(4.5rem+env(safe-area-inset-bottom))]';

export function BottomNav() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {ITEMS.map(({ to, label, icon: Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium ${isActive ? 'text-primary' : 'text-ink-muted active:bg-canvas'}`
              }
            >
              <Icon className="h-6 w-6" />
              <span className="text-center leading-tight">{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
