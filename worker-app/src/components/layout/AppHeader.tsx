import { ArrowLeft, CloudUpload, Menu, Wifi, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { useSession } from '../../features/auth/AuthContext';
import { useSync } from '../../features/sync/SyncContext';
import { AccountSheet } from './AccountSheet';

export function ConnectivityPill() {
  const { isOnline, pendingCount, isSyncing, syncError } = useSync();
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium ${
            isOnline ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'
          }`}
        >
          {isOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
          {isOnline ? 'Online' : 'Offline'}
        </span>
        {pendingCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-sm font-medium text-warning">
            <CloudUpload className="h-4 w-4" />
            {isSyncing ? 'Mock upload' : 'Queued'} {pendingCount}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-muted">Demo sync only; submissions are not sent to a server.</p>
      {syncError && (
        <p className="mt-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
          Mock upload failed: {syncError}. Your submission remains saved and will be retried automatically.
        </p>
      )}
      {!isOnline && pendingCount > 0 && (
        <p className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning" role="status">
          {pendingCount} submission{pendingCount === 1 ? '' : 's'} saved on this device and queued until internet returns.
        </p>
      )}
    </>
  );
}

interface Props {
  /** Show a back arrow and a title instead of the greeting. */
  title?: string;
  backTo?: string;
  children?: React.ReactNode;
}

export function AppHeader({ title, backTo = '/', children }: Props) {
  const { outlet } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/95 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 backdrop-blur">
      <div className="flex items-start gap-3">
        {title && (
          <Link to={backTo} className="-ml-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full active:bg-canvas" aria-label="Back">
            <ArrowLeft className="h-6 w-6" />
          </Link>
        )}
        <div className="min-w-0 flex-1">
          {title ? <h1 className="pt-2.5 text-xl font-bold">{title}</h1> : children}
          {!title && (
            <p className="mt-0.5 truncate text-base text-ink-soft">
              {outlet.name} · {outlet.area}
            </p>
          )}
        </div>
        <button
          onClick={() => setMenuOpen(true)}
          className="-mr-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full active:bg-canvas"
          aria-label="Open menu"
        >
          <Menu className="h-6 w-6" />
        </button>
      </div>
      <div className="mt-2">
        <ConnectivityPill />
      </div>
      {/* Portal: the header's backdrop blur would otherwise trap position:fixed children. */}
      {menuOpen && createPortal(<AccountSheet onClose={() => setMenuOpen(false)} />, document.body)}
    </header>
  );
}
