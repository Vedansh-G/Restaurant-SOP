import { LogOut, RefreshCw, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth, useSession } from '../../features/auth/AuthContext';
import { useSync } from '../../features/sync/SyncContext';
import { Button } from '../ui/Button';

const SHIFT_LABEL = { MORNING: 'Morning shift', EVENING: 'Evening shift', FULL_DAY: 'Full-day shift' } as const;

/** Bottom sheet with account info, sync controls and sign-out. */
export function AccountSheet({ onClose }: { onClose(): void }) {
  const { worker, outlet } = useSession();
  const { logout } = useAuth();
  const { isOnline, pendingCount, isSyncing, syncNow, simulatedOffline, setSimulatedOffline, syncError } = useSync();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={onClose}>
      <div
        className="w-full rounded-t-2xl bg-surface px-5 pt-4 pb-[max(env(safe-area-inset-bottom),20px)]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal
        aria-label="Account"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-lg font-bold">{worker.name}</p>
            <p className="text-base text-ink-soft">
              {worker.employeeId} · {worker.jobTitle}
            </p>
            <p className="text-base text-ink-soft">
              {outlet.name}, {outlet.area} · {SHIFT_LABEL[worker.shift]}
            </p>
          </div>
          <button onClick={onClose} className="-mt-1 -mr-2 flex h-12 w-12 items-center justify-center rounded-full active:bg-canvas" aria-label="Close">
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="mt-5 space-y-3">
          <Button
            variant="secondary"
            fullWidth
            icon={<RefreshCw className="h-5 w-5" />}
            onClick={syncNow}
            disabled={!isOnline || pendingCount === 0 || isSyncing}
          >
            {isSyncing
              ? 'Mock upload in progress…'
              : pendingCount === 0
                ? 'No demo uploads waiting'
                : isOnline
                  ? `Retry mock upload (${pendingCount})`
                  : `${pendingCount} queued until online`}
          </Button>
          <p className="text-center text-xs text-ink-muted">Demo only — no submission is sent to a server.</p>
          {syncError && (
            <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
              Last mock upload failed: {syncError}. Your saved submission will be retried automatically.
            </p>
          )}

          <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-line px-4 py-2">
            <span className="flex items-center gap-2 text-base">
              <WifiOff className="h-5 w-5 text-ink-muted" />
              <span>
                Simulate offline
                <span className="block text-xs text-ink-muted">Demo only — test working without internet</span>
              </span>
            </span>
            <input
              type="checkbox"
              className="h-6 w-6 accent-[var(--color-primary)]"
              checked={simulatedOffline}
              onChange={(e) => setSimulatedOffline(e.target.checked)}
            />
          </label>

          {confirmLogout ? (
            <div className="rounded-xl bg-danger-soft p-3">
              <p className="text-base text-ink">
                {pendingCount > 0
                  ? `${pendingCount} submission${pendingCount > 1 ? 's are' : ' is'} still queued on this device. They remain saved after logout; demo sync does not send them to a server.`
                  : 'Log out of this device?'}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setConfirmLogout(false)}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={handleLogout}>
                  Log out
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" fullWidth icon={<LogOut className="h-5 w-5" />} onClick={() => setConfirmLogout(true)} className="text-danger">
              Log out
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
