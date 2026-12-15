import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AppHeader } from '../components/layout/AppHeader';
import { Button } from '../components/ui/Button';
import { useAuth, useSession } from '../features/auth/AuthContext';
import { useSync } from '../features/sync/SyncContext';
import type { Shift } from '../types/domain';

const SHIFT_LABEL: Record<Shift, string> = {
  MORNING: 'Morning shift',
  EVENING: 'Evening shift',
  FULL_DAY: 'Full-day shift',
};

export function ProfilePage() {
  const { worker, outlet, signedInAt } = useSession();
  const { logout } = useAuth();
  const { pendingCount } = useSync();
  const navigate = useNavigate();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogout() {
    setLoggingOut(true);
    setError(null);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not log out. Please try again.');
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="min-h-dvh">
      <AppHeader title="Profile" />
      <main className="mx-auto max-w-xl space-y-4 px-4 py-4 pb-10">
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
          <h2 className="text-lg font-bold">Worker account</h2>
          <dl className="mt-4 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-3 text-base">
            <dt className="text-ink-muted">Name</dt>
            <dd className="font-medium">{worker.name}</dd>
            <dt className="text-ink-muted">Role</dt>
            <dd>Worker</dd>
            <dt className="text-ink-muted">Employee ID</dt>
            <dd>{worker.employeeId}</dd>
            <dt className="text-ink-muted">Job title</dt>
            <dd>{worker.jobTitle}</dd>
            <dt className="text-ink-muted">Email</dt>
            <dd className="break-all">{worker.email}</dd>
            <dt className="text-ink-muted">Shift</dt>
            <dd>{SHIFT_LABEL[worker.shift]}</dd>
            <dt className="text-ink-muted">Status</dt>
            <dd>{worker.status === 'ACTIVE' ? 'Active' : 'Inactive'}</dd>
            <dt className="text-ink-muted">Signed in</dt>
            <dd>{new Date(signedInAt).toLocaleString()}</dd>
          </dl>
        </section>

        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
          <h2 className="text-lg font-bold">Your outlet</h2>
          <dl className="mt-4 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-3 text-base">
            <dt className="text-ink-muted">Outlet</dt>
            <dd className="font-medium">{outlet.name}</dd>
            <dt className="text-ink-muted">Area</dt>
            <dd>{outlet.area}</dd>
            <dt className="text-ink-muted">City</dt>
            <dd>{outlet.city}</dd>
            <dt className="text-ink-muted">Address</dt>
            <dd>{outlet.address}</dd>
          </dl>
        </section>

        <section className="space-y-3 rounded-[var(--radius-card)] border border-line bg-surface p-4">
          <h2 className="text-lg font-bold">Sign out</h2>
          {!confirmLogout ? (
            <Button variant="danger" fullWidth onClick={() => setConfirmLogout(true)}>
              Log out
            </Button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-ink-soft">
                {pendingCount > 0
                  ? `${pendingCount} submission${pendingCount === 1 ? ' is' : 's are'} saved on this device. They remain available after logout; demo sync does not send them to a server.`
                  : 'Log out of this device?'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setConfirmLogout(false)} disabled={loggingOut}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={handleLogout} loading={loggingOut}>
                  Log out
                </Button>
              </div>
            </div>
          )}
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        </section>
      </main>
    </div>
  );
}
