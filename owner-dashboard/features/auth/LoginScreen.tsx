'use client';

import { LogIn } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { safeNextPath } from '@/config/navigation';
import { useAsync } from '@/hooks/useAsync';
import { listDemoAccounts, login } from '@/services/authService';
import { DEMO_PASSWORD } from '@/data/org/people';
import { ROLE_LABEL } from '@/types/roles';
import { BrandMark, FullScreenLoader } from './AccessScreens';
import { useAccess } from './AccessProvider';

const inputClass = 'h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20';

export function LoginScreen() {
  const { state } = useAccess();
  const router = useRouter();
  const next = useSearchParams().get('next');
  const demo = useAsync(listDemoAccounts, []);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Already signed in → straight to the right workspace.
  useEffect(() => {
    if (state.status === 'ready') router.replace(safeNextPath(state.access.user.role, next));
  }, [state, router, next]);

  if (state.status === 'loading' || state.status === 'ready') return <FullScreenLoader />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      // AccessProvider picks the new session up and the effect above redirects.
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <BrandMark />
          <div>
            <h1 className="text-lg font-semibold">SOP Compliance</h1>
            <p className="text-sm text-ink-soft">Owner, Admin and Supervisor sign-in</p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-xl border border-line bg-surface p-6 shadow-sm" noValidate>
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium">
              Email
            </label>
            <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} required />
          </div>
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
              required
            />
          </div>
          {state.status === 'denied' && !error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{state.message}</p>}
          {error && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" icon={<LogIn />} loading={submitting} disabled={!email || !password}>
            Sign in
          </Button>
          <p className="text-xs text-ink-muted">Workers sign in on the worker app with their employee ID.</p>
        </form>

        <section className="mt-6 rounded-xl border border-dashed border-line bg-surface/60 p-4">
          <h2 className="text-sm font-semibold">Demo accounts</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Mock sign-in only — no real authentication. Password for every account: <code className="font-mono">{DEMO_PASSWORD}</code>
          </p>
          <ul className="mt-3 space-y-1.5">
            {(demo.data ?? []).map((a) => (
              <li key={a.userId}>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(a.email);
                    setPassword(DEMO_PASSWORD);
                    setError(null);
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-line-soft"
                >
                  <span className="w-20 shrink-0 text-xs font-medium text-ink-muted">{ROLE_LABEL[a.role]}</span>
                  <span className="min-w-0">
                    <span className={`block font-medium ${a.status === 'INACTIVE' ? 'text-ink-muted line-through' : ''}`}>{a.name}</span>
                    <span className="block truncate text-xs text-ink-muted">{a.note}</span>
                  </span>
                </button>
              </li>
            ))}
            {demo.loading && <li className="text-xs text-ink-muted">Loading…</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
