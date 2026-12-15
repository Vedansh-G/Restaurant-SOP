import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { FullScreenLoader } from '../../components/ui/FullScreenLoader';
import { useAuth } from './AuthContext';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, restoring } = useAuth();
  if (restoring) return <FullScreenLoader label="Opening…" />;
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}
