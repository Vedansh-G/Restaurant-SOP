import { ClipboardCheck, Eye, EyeOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Button } from '../components/ui/Button';
import { useAuth } from '../features/auth/AuthContext';

export function LoginPage() {
  const { session, login, notice } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (session) return <Navigate to="/" replace />;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setError('Please enter your Employee ID and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await login(identifier, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log in. Please try again.');
      setLoading(false);
    }
  }

  const inputCls =
    'block min-h-14 w-full rounded-xl border border-line bg-surface px-4 text-lg outline-none focus:border-primary focus:ring-2 focus:ring-primary/20';

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-white">
          <ClipboardCheck className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-bold">Daily Checklist</h1>
        <p className="mt-1 text-base text-ink-soft">Log in to see today’s tasks</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="identifier" className="mb-1.5 block text-base font-medium">
            Employee ID or Email
          </label>
          <input
            id="identifier"
            className={inputCls}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            autoComplete="username"
            autoCapitalize="characters"
            placeholder="EMP-1001"
          />
        </div>
        <div>
          <label htmlFor="password" className="mb-1.5 block text-base font-medium">
            Password
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              className={`${inputCls} pr-14`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="absolute inset-y-0 right-1 flex w-12 items-center justify-center text-ink-muted"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {(error ?? notice) && (
          <p className="rounded-xl bg-danger-soft px-4 py-3 text-base text-danger" role="alert">
            {error ?? notice}
          </p>
        )}

        <Button type="submit" size="lg" fullWidth loading={loading}>
          Log In
        </Button>
      </form>

      <div className="mt-8 rounded-xl border border-dashed border-line p-4 text-sm text-ink-soft">
        <p className="font-semibold text-ink">Demo accounts (password 1234)</p>
        <p className="mt-1">EMP-1001 · Rahul — full day</p>
        <p>EMP-1063 · Priya — morning</p>
        <p>EMP-1127 · Imran — evening</p>
        <p>EMP-1060 · Sunil — deactivated, login is refused</p>
      </div>
    </main>
  );
}
