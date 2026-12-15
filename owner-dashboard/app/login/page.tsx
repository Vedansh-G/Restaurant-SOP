import { Suspense } from 'react';
import { LoginScreen } from '@/features/auth/LoginScreen';
import { FullScreenLoader } from '@/features/auth/AccessScreens';

export default function LoginPage() {
  return (
    <Suspense fallback={<FullScreenLoader label="Loading…" />}>
      <LoginScreen />
    </Suspense>
  );
}
