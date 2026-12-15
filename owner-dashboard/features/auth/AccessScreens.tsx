'use client';

import { ClipboardCheck, LoaderCircle, LockKeyhole, ShieldX } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';

export function FullScreenLoader({ label = 'Checking your access…' }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-ink-soft" role="status">
      <LoaderCircle className="h-6 w-6 animate-spin text-primary" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function BrandMark() {
  return (
    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white">
      <ClipboardCheck className="h-5 w-5" />
    </span>
  );
}

/** Full-page message used when access is refused or has been revoked. */
export function AccessMessage({
  title,
  message,
  tone = 'danger',
  actions,
}: {
  title: string;
  message: string;
  tone?: 'danger' | 'warning';
  actions?: ReactNode;
}) {
  const Icon = tone === 'danger' ? ShieldX : LockKeyhole;
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface p-8 text-center shadow-sm" role="alert">
        <span
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${
            tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'
          }`}
        >
          <Icon className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-lg font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-ink-soft">{message}</p>
        {actions && <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** In-page variant for a section the user can no longer see (e.g. an outlet moved away). */
export function InlineAccessMessage({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-line bg-surface px-6 py-14 text-center" role="alert">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-warning-soft text-warning">
        <LockKeyhole className="h-5 w-5" />
      </span>
      <p className="mt-3 font-medium">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-ink-soft">{message}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SignOutButton({ onClick, label = 'Sign in with another account' }: { onClick: () => void; label?: string }) {
  return (
    <Button variant="secondary" onClick={onClick}>
      {label}
    </Button>
  );
}
